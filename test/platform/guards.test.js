// Phase 0 Schritte 6/7/7c: Maschinen-Eingänge, CSRF, Session-Pflicht (docs/platform/PLAN-platform.md, Kriterien 1, 3d, 3f)
// Aufbau wie in app.js: Fake-Session -> Ingress -> JSON-Parser -> CSRF -> Router mit Session-Pflicht.
const test    = require('node:test');
const assert  = require('node:assert/strict');
const crypto  = require('node:crypto');
const express = require('express');

process.env.IOT_INGRESS_SECRET     = 'iot-test-secret';
process.env.LEAN_CO_WEBHOOK_SECRET = 'erp-test-secret';

const guards = require('../../lib/platform-guards');

function buildApp({ loggedIn }) {
    const app = express();
    app.use(function(req, res, next) {   // Session wie express-session, ohne Store
        req.session = loggedIn ? { headers : { token : 't', expires : Date.now() + 3600000 } } : {};
        req.sessionID = 's1';
        next();
    });
    app.use('/iot/uplink', guards.iotIngress);
    app.use('/erp/webhooks/lean-change-order', guards.erpIngress);
    app.use(express.json());
    app.use(guards.csrfProtection);
    const iot = express.Router();
    iot.post('/uplink', (req, res) => res.json({ ok : true, body : req.body }));
    iot.post('/reset', (req, res) => res.json({ ok : true }));
    iot.post('/admin/rebaseline', (req, res) => res.json({ ok : true }));
    app.use('/iot', guards.requireSessionExcept(['/uplink']), iot);
    const erp = express.Router();
    erp.post('/webhooks/lean-change-order', (req, res) => res.json({ ok : true, raw : req.rawBody.length }));
    erp.get('/transfer-history', (req, res) => res.json({ ok : true }));
    app.use('/erp', guards.requireSessionExcept(['/webhooks/lean-change-order']), erp);
    app.get('/plm/archive', (req, res) => res.json({ ok : true }));
    app.post('/plm/edit', (req, res) => res.json({ ok : true }));
    return app;
}

async function withServer(app, fn) {
    const server = app.listen(0);
    const base = 'http://127.0.0.1:' + server.address().port;
    try { await fn(base); } finally { server.close(); }
}

const json = (o) => JSON.stringify(o);

test('IoT-Uplink: ohne/mit falschem Secret 401, zu groß 413 ohne Parsen, mit Secret und ohne Origin angenommen', async () => {
    await withServer(buildApp({ loggedIn : false }), async (b) => {
        const post = (headers, body) => fetch(b + '/iot/uplink', { method : 'POST', headers : Object.assign({ 'content-type' : 'application/json' }, headers), body });
        assert.equal((await post({}, json({ a : 1 }))).status, 401);
        assert.equal((await post({ 'x-iot-ingress-secret' : 'falsch' }, json({ a : 1 }))).status, 401);
        assert.equal((await post({ 'x-iot-ingress-secret' : 'iot-test-secret' }, 'x'.repeat(20000))).status, 413);
        assert.equal((await post({}, 'x'.repeat(1024 * 1024))).status, 413);   // auch ohne Secret: Größe zuerst, nichts geparst
        const ok = await post({ 'x-iot-ingress-secret' : 'iot-test-secret' }, json({ end_device_ids : { dev_eui : 'A1' }, v : 2 }));
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).body.v, 2);
    });
});

test('ERP-Webhook: falsche/fehlende Signatur 401, gültige HMAC ohne Origin angenommen', async () => {
    await withServer(buildApp({ loggedIn : false }), async (b) => {
        const body = json({ resourceUrn : 'urn:x', transition : 1 });
        const sig  = 'sha1hash=' + crypto.createHmac('sha1', 'erp-test-secret').update(body).digest('hex');
        const post = (headers) => fetch(b + '/erp/webhooks/lean-change-order', { method : 'POST', headers : Object.assign({ 'content-type' : 'application/json' }, headers), body });
        assert.equal((await post({})).status, 401);
        assert.equal((await post({ 'x-adsk-signature' : 'sha1hash=00' })).status, 401);
        const ok = await post({ 'x-adsk-signature' : sig });
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).raw, Buffer.byteLength(body));
    });
});

test('Session-Pflicht: /iot/reset, /iot/admin/rebaseline, /erp/transfer-history ohne Session 401', async () => {
    await withServer(buildApp({ loggedIn : false }), async (b) => {
        const same = { origin : b };
        assert.equal((await fetch(b + '/iot/reset', { method : 'POST', headers : same })).status, 401);
        assert.equal((await fetch(b + '/iot/admin/rebaseline', { method : 'POST', headers : same })).status, 401);   // auch über 127.0.0.1
        assert.equal((await fetch(b + '/erp/transfer-history')).status, 401);
    });
});

test('CSRF: POST mit fremdem/ohne Origin 403, gleicher Origin ok; verändernder GET nur per Ajax', async () => {
    await withServer(buildApp({ loggedIn : true }), async (b) => {
        assert.equal((await fetch(b + '/plm/edit', { method : 'POST', headers : { origin : 'https://evil.example' } })).status, 403);
        assert.equal((await fetch(b + '/plm/edit', { method : 'POST' })).status, 403);
        assert.equal((await fetch(b + '/plm/edit', { method : 'POST', headers : { origin : b } })).status, 200);
        assert.equal((await fetch(b + '/plm/edit', { method : 'POST', headers : { referer : b + '/portal' } })).status, 200);
        assert.equal((await fetch(b + '/plm/archive')).status, 403);
        assert.equal((await fetch(b + '/plm/archive', { headers : { 'x-requested-with' : 'XMLHttpRequest' } })).status, 200);
        assert.equal((await fetch(b + '/iot/reset', { method : 'POST', headers : { origin : b } })).status, 200);
    });
});
