// HTTP surface of /revision: auth, strict body validation, envelope for the /data page, write gate, retired GET route.
const { test } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');

const config = require('../../services/revision/config');
const router = require('../../routes/revision');
const policies0 = JSON.stringify(config.policies);
const { createFakeFm } = require('./fakeFm');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createShared } = require('../../services/revision/shared');
const { createFileStore } = require('../../services/revision/stateStore');

// Isolated durable state + declared single instance for each test that may write; undone by reset().
function isolate() {
    config.instances = 1;
    config.releaseGate = { tenant: 't', vaultName: 'Vault' }; config.deploymentVault = 'vault';   // Sperre je Mandant/Vault (Schritt 4)
    router._setShared(createShared({ store: createFileStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev-route-')), 'state.jsonl')) }));
}
function reset() { config.instances = null; config.releaseGate = null; config.deploymentVault = null; router._setShared(null); router._setHttp(null); }

function start(authenticated = true) {
    const app = express(); app.use(express.json());
    app.locals.tenant = 't'; app.locals.tenantLink = 'https://t.example';
    app.use((req, res, next) => { req.session = authenticated ? { headers: { token: 'x', Authorization: 'Bearer secret' } } : {}; next(); });
    app.use('/revision', router);
    return new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
}
function call(server, method, path, body, extraHeaders, raw) {
    return new Promise((resolve, reject) => {
        const data = body === undefined ? null : (raw ? body : JSON.stringify(body));
        const headers = data ? Object.assign({ 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest', 'content-length': Buffer.byteLength(data) }, extraHeaders) : {};
        const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path, headers }, res => {
            let buf = ''; res.on('data', d => buf += d); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(buf) }); } catch (e) { reject(e); } });
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
}

test('route: unauthenticated is 401; bad bodies are 400; gate default is OFF', async () => {
    assert.strictEqual(config.releaseWrites, false, 'default gate OFF');
    const anon = await start(false);
    try { assert.strictEqual((await call(anon, 'GET', '/revision/config')).status, 401); } finally { anon.close(); }

    const server = await start();
    try {
        const cfg = await call(server, 'GET', '/revision/config?wsId=1');
        assert.strictEqual(cfg.json.data.releaseWrites, false);
        assert.deepStrictEqual(cfg.json.data.policy.sequence, ['0', 'A', 'B', 'C']);
        for (const body of [{}, { wsId: '1', dmsId: 'x', mode: 'WORKING_ONLY' }, { wsId: '1', dmsId: '2', mode: 'NOPE' }, { wsId: '1', dmsId: '2', mode: 'WORKING_ONLY', extra: 1 },
            { link: '/api/v3/workspaces/1/items/2/../3', mode: 'WORKING_ONLY' }, { wsId: '1', dmsId: '2', mode: 'WORKING_ONLY', source: { a: { b: 1 } } }]) {
            const r = await call(server, 'POST', '/revision/preview', body);
            assert.strictEqual(r.status, 400, JSON.stringify(body)); assert.strictEqual(r.json.error, true);
        }
    } finally { server.close(); }
});

test('route: preview returns the /data envelope + proof; execute needs the proof; gate OFF refuses; journal is access controlled', async () => {
    config.policies = { default: { sequence: ['0', 'A', 'B', 'C'], releaseTransition: '10' }, tenants: {} };
    const fm = createFakeFm(); fm.setItem('100', [{ label: null }]);
    router._setHttp(fm); isolate();
    const server = await start();
    const J = (o) => Object.assign({ confirm: 'RELEASE_REVISION', approvedBy: 'Test Approver' }, body0, o);
    const body0 = { link: '/api/v3/workspaces/1/items/100', descriptor: 'P-100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' };
    try {
        // not an approver: a preview works (read-only) but carries no proof and says why
        const p0 = await call(server, 'POST', '/revision/preview', body0);
        assert.strictEqual(p0.status, 200); assert.strictEqual(p0.json.data.status, 'READY');
        assert.strictEqual(p0.json.data.canExecute, false); assert.strictEqual(p0.json.data.previewToken, undefined);
        assert.strictEqual((await call(server, 'GET', '/revision/journal')).status, 403);        // no audit data for strangers

        config.releaseApprovers = ['approver@example.com'];
        const p = await call(server, 'POST', '/revision/preview', body0);
        assert.strictEqual(p.json.url, '/revision/preview'); assert.strictEqual(p.json.params.link, body0.link);
        assert.strictEqual(p.json.data.canExecute, true); assert.ok(p.json.data.previewToken && p.json.data.planId);
        const proof = { planId: p.json.data.planId, previewToken: p.json.data.previewToken };

        // gate OFF: even a valid proof is refused (503) and consumes nothing
        const x = await call(server, 'POST', '/revision/execute', J(proof));
        assert.strictEqual(x.status, 503); assert.strictEqual(x.json.data.status, 'WRITE_DISABLED'); assert.strictEqual(x.json.error, true);
        assert.strictEqual(fm.calls.puts.length, 0);

        config.releaseWrites = true;
        try {
            // "Preview only = No" alone is not enough: no proof / no planId / garbage -> no write
            assert.strictEqual((await call(server, 'POST', '/revision/execute', J({}))).json.data.code, 'PREVIEW_REQUIRED');
            assert.strictEqual((await call(server, 'POST', '/revision/execute', J({ planId: proof.planId }))).json.data.code, 'PREVIEW_REQUIRED');
            assert.strictEqual((await call(server, 'POST', '/revision/execute', J({ planId: 'zz', previewToken: 'x' }))).status, 400);
            assert.strictEqual((await call(server, 'POST', '/revision/execute', body0)).status, 400);
            assert.strictEqual(fm.calls.puts.length, 0);

            config.releaseApprovers = [];
            const denied = await call(server, 'POST', '/revision/execute', J(Object.assign({ approvedBy: 'approver@example.com' }, proof)));   // approvedBy is worthless
            assert.strictEqual(denied.status, 403); assert.strictEqual(denied.json.data.code, 'NOT_AUTHORIZED');
            config.releaseApprovers = ['approver@example.com'];

            const ok = await call(server, 'POST', '/revision/execute', J(proof));
            assert.strictEqual(ok.status, 200); assert.strictEqual(ok.json.data.status, 'RELEASED'); assert.deepStrictEqual(ok.json.data.readback.released, ['0']);
            const replay = await call(server, 'POST', '/revision/execute', J(proof));
            assert.notStrictEqual(replay.json.data.status, 'RELEASED'); assert.strictEqual(fm.calls.puts.length, 1);

            const j = await call(server, 'GET', '/revision/journal');
            assert.strictEqual(j.status, 200); assert.strictEqual(j.json.scope, 'OWN');
            assert.ok(j.json.data.some(e => e.result === 'RELEASED') && !JSON.stringify(j.json).includes('secret'));
            assert.strictEqual((await call(server, 'GET', '/revision/journal?dmsId=x')).status, 400);
            assert.strictEqual((await call(server, 'GET', '/revision/journal?dmsId=999')).json.data.length, 0);
        } finally { config.releaseWrites = false; }
    } finally { config.releaseApprovers = []; server.close(); reset(); }
});

test('route: CSRF - cross-site form posts, missing XHR header and foreign Origin never reach the service', async () => {
    const fm = createFakeFm(); fm.setItem('100', [{ label: null }]);
    router._setHttp(fm); isolate();
    const server = await start();
    const body = { link: '/api/v3/workspaces/1/items/100', mode: 'RELEASE_TO_TARGET', targetRevision: '0', confirm: 'RELEASE_REVISION' };
    config.releaseWrites = true; config.releaseApprovers = ['approver@example.com'];
    try {
        const form = 'link=%2Fapi%2Fv3%2Fworkspaces%2F1%2Fitems%2F100&mode=RELEASE_TO_TARGET&targetRevision=0&confirm=RELEASE_REVISION';
        const f = await call(server, 'POST', '/revision/execute', form, { 'content-type': 'application/x-www-form-urlencoded' }, true);
        assert.strictEqual(f.status, 403); assert.match(f.json.message, /CSRF/);
        const plain = await call(server, 'POST', '/revision/execute', JSON.stringify(body), { 'content-type': 'text/plain' }, true);
        assert.strictEqual(plain.status, 403);
        const noXhr = await call(server, 'POST', '/revision/execute', body, { 'x-requested-with': '' });
        assert.strictEqual(noXhr.status, 403);
        const foreign = await call(server, 'POST', '/revision/execute', body, { origin: 'https://evil.example' });
        assert.strictEqual(foreign.status, 403);
        const same = await call(server, 'POST', '/revision/preview', body, { origin: 'http://127.0.0.1:' + server.address().port });
        assert.strictEqual(same.status, 200);
        assert.strictEqual(fm.calls.puts.length, 0);
    } finally { config.releaseWrites = false; config.releaseApprovers = []; server.close(); reset(); }
});

test('route: two parallel HTTP requests with the same proof (separate service instances) release exactly once', async () => {
    const fm = createFakeFm({ putDelay: 40 }); fm.setItem('100', [{ label: null }]);
    router._setHttp(fm); isolate();
    const server = await start();
    const body = { link: '/api/v3/workspaces/1/items/100', mode: 'RELEASE_TO_TARGET', targetRevision: '0', confirm: 'RELEASE_REVISION' };
    config.releaseWrites = true; config.releaseApprovers = ['approver@example.com'];
    config.policies = { default: { sequence: ['0', 'A', 'B', 'C'], releaseTransition: '10' }, tenants: {} };
    try {
        const p = (await call(server, 'POST', '/revision/preview', body)).json.data;
        const full = Object.assign({ planId: p.planId, previewToken: p.previewToken }, body);
        const rs = await Promise.all([call(server, 'POST', '/revision/execute', full), call(server, 'POST', '/revision/execute', full)]);
        assert.strictEqual(fm.calls.puts.length, 1, JSON.stringify(rs.map(r => r.json.data && r.json.data.status)));
        assert.deepStrictEqual(rs.map(r => r.status).sort((a, b) => a - b).map(s => s < 400), [true, false]);
    } finally { config.releaseWrites = false; config.releaseApprovers = []; server.close(); reset(); }
});
