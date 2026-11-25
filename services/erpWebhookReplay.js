// Wiederholungssperre für den Lean-Change-Order-Webhook (Plan PLAT-034).
// Eine gültig signierte Nachricht darf nur einmal einen Transfer auslösen – auch nach Neustart (persistiert)
// und bei gleichzeitigen Wiederholungen (Prüfen und Merken passieren synchron in einem Schritt).

const crypto    = require('crypto');
const dataStore = require('../lib/data-store');

const KEEP_MS    = 7 * 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function eventKey(body, rawBody) {
    const id = body && (body.id || body.eventId || body.deliveryId || (body.hook && body.hook.eventId));
    return id ? 'id:' + id : 'sha256:' + crypto.createHash('sha256').update(rawBody || '').digest('hex');
}

function transferKey(body) {
    const scope = body && body.hook && body.hook.scope ? JSON.stringify(body.hook.scope) : '';
    const stamp = eventTime(body) || '';
    return 'transfer:' + (body && body.resourceUrn) + '|' + scope + '|' + stamp;
}

function eventTime(body) {
    const p = body && body.payload;
    return (p && (p.timestamp || p.ts || p.createdAt)) || (body && (body.timestamp || body.ts)) || null;
}

// true = neu (Transfer darf laufen), false = schon gesehen
function claim(body, rawBody) {
    const now  = Date.now();
    const seen = dataStore.readJson('erp', 'processed.json', {}, null);
    for(const key of Object.keys(seen)) if(now - seen[key] > KEEP_MS) delete seen[key];
    const keys = [eventKey(body, rawBody), transferKey(body)];
    if(keys.some(function(k) { return seen[k]; })) { dataStore.writeJson('erp', 'processed.json', seen); return false; }
    for(const k of keys) seen[k] = now;
    dataStore.writeJson('erp', 'processed.json', seen);
    return true;
}

// Zeitstempel im Payload älter als 24 h -> zu alt (ohne Zeitstempel: nicht prüfbar, dann nur die Sperre)
function tooOld(body) {
    const t = Date.parse(eventTime(body));
    return Number.isFinite(t) && (Date.now() - t) > MAX_AGE_MS;
}

module.exports = { claim, tooOld, eventKey, transferKey };
