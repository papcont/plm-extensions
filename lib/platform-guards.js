// Schutzschichten der Plattform (docs/platform/PLAN-platform.md, Phase 0 Schritte 6, 7, 7b, 7c).
// Reihenfolge in app.js: Session -> Maschinen-Eingänge (vor dem globalen Body-Parser) -> Body-Parser -> CSRF -> Router mit Session-Pflicht.

const express = require('express');
const crypto  = require('crypto');
const { validatePLMSession } = require('../routes/landing');

const IOT_MAX_BYTES = 16 * 1024;
const ERP_MAX_BYTES = 256 * 1024;

// GET-Routen, die in FM etwas verändern: nur per Ajax (X-Requested-With setzt jQuery automatisch; fremde Seiten können
// diesen Header ohne CORS-Freigabe nicht senden). Umbau auf POST wäre eine größere Abweichung vom Upstream.
const MUTATING_GETS = new Set([
    '/plm/archive', '/plm/unarchive', '/plm/lifecycle-transition', '/plm/add-bookmark', '/plm/remove-bookmark',
    '/plm/remove-managed-item', '/plm/delete-attachments', '/plm/remove-relationship', '/plm/update-relationship',
    '/plm/preference', '/aps/add-xref', '/services/submit-print-job', '/services/resupply'
]);

function safeEqual(a, b) {
    const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
    return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function tooLarge(req, max) {
    const length = Number(req.headers['content-length']);
    return Number.isFinite(length) && length > max;
}

function parseRaw(max) {
    return express.raw({ type : '*/*', limit : max });
}


// ---------- IoT-Uplink: Secret-Header, ≤ 16 kB, Rate-Limit je Gerät ----------

const uplinkCounts = new Map();   // Geräteschlüssel -> { minute, count }
const UPLINKS_PER_MINUTE = 120;

function deviceKey(body) {
    return (body && (body.end_device_ids?.dev_eui || body.end_device_ids?.device_id || body.deviceInfo?.devEui || body.devEUI || body.deviceId)) || 'unknown';
}

function iotIngress(req, res, next) {
    if(req.method !== 'POST') return next();
    if(tooLarge(req, IOT_MAX_BYTES)) return res.status(413).json({ success : false, message : 'Payload too large' });
    if(!process.env.IOT_INGRESS_SECRET || !safeEqual(req.headers['x-iot-ingress-secret'], process.env.IOT_INGRESS_SECRET)) {
        return res.status(401).json({ success : false, message : 'Ingress secret required' });
    }
    parseRaw(IOT_MAX_BYTES)(req, res, function(error) {
        if(error) return res.status(error.status || 400).json({ success : false, message : 'Invalid payload' });
        try { req.body = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '{}'); } catch(e) { return res.status(400).json({ success : false, message : 'Invalid JSON' }); }
        const key = deviceKey(req.body), minute = Math.floor(Date.now() / 60000), entry = uplinkCounts.get(key);
        if(entry && entry.minute === minute && entry.count >= UPLINKS_PER_MINUTE) return res.status(429).json({ success : false, message : 'Rate limit' });
        uplinkCounts.set(key, entry && entry.minute === minute ? { minute, count : entry.count + 1 } : { minute, count : 1 });
        if(uplinkCounts.size > 10000) uplinkCounts.clear();   // ponytail: grobe Obergrenze, kein LRU
        req.machineAuthenticated = true;
        next();
    });
}


// ---------- ERP-Webhook: HMAC über den Rohtext, ≤ 256 kB ----------

function erpIngress(req, res, next) {
    if(req.method !== 'POST') return next();
    if(tooLarge(req, ERP_MAX_BYTES)) return res.status(413).json({ success : false, message : 'Payload too large' });
    const signature = req.headers['x-adsk-signature'];
    if(!signature) return res.status(401).json({ success : false, message : 'Invalid signature' });
    parseRaw(ERP_MAX_BYTES)(req, res, function(error) {
        if(error) return res.status(error.status || 400).json({ success : false, message : 'Invalid payload' });
        const webhookManager = require('../services/erpWebhookManager');
        const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if(!webhookManager.verifySignature(webhookManager.getWebhookSecret(), raw, signature)) return res.status(401).json({ success : false, message : 'Invalid signature' });
        try { req.body = JSON.parse(raw.toString('utf8')); } catch(e) { return res.status(400).json({ success : false, message : 'Invalid JSON' }); }
        req.rawBody = raw;
        req.machineAuthenticated = true;
        next();
    });
}


// ---------- CSRF: Herkunft bei Nicht-GET, Ajax-Pflicht bei verändernden GETs ----------

function sameHost(value, req) {
    try { return new URL(value).host === req.get('host'); } catch(e) { return false; }
}

function csrfProtection(req, res, next) {
    if(req.machineAuthenticated) return next();
    const method = req.method.toUpperCase();
    if(method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
        if(MUTATING_GETS.has(req.path) && req.get('x-requested-with') !== 'XMLHttpRequest') return res.status(403).json({ error : true, message : 'Request not allowed' });
        return next();
    }
    const origin = req.get('origin'), referer = req.get('referer');
    if(origin ? sameHost(origin, req) : (referer && sameHost(referer, req))) return next();
    return res.status(403).json({ error : true, message : 'Cross-site request blocked' });
}


// ---------- Session-Pflicht für API-Router, Maschinen-Eingänge ausgenommen ----------

function requireSessionExcept(paths) {
    const open = new Set(paths || []);
    return function(req, res, next) {
        if(req.machineAuthenticated && open.has(req.path)) return next();
        return validatePLMSession(req, res, next);
    };
}

module.exports = { iotIngress, erpIngress, csrfProtection, requireSessionExcept, MUTATING_GETS, _uplinkCounts : uplinkCounts };
