// Revision / lifecycle control HTTP surface. Reads use the session's Fusion Manage headers; the only write
// (POST /execute) is gated by REVISION_RELEASE_WRITES, needs confirm + a session user on the server-side approver list
// (config.releaseApprovers, identity from FM /users/@me) and is journaled. Body fields never grant authority.

const express = require('express');
const axios = require('axios');
const router = express.Router();
const config = require('../services/revision/config');
const { createAdapter } = require('../services/revision/lifecycleAdapter');
const { createRevisionService } = require('../services/revision/service');
const { createJournal } = require('../services/revision/journal');
const { resolvePolicy, MODES } = require('../services/revision/policy');

const journal = createJournal({ path: config.journalPath });
let httpOverride = null;   // tests inject a mock client
router._setHttp = function(h) { httpOverride = h; };
let vaultAdapterOverride;   // undefined = build from config; tests inject an adapter or null
router._setVaultAdapter = function(a) { vaultAdapterOverride = a; };
let sharedOverride = null;   // tests inject isolated proof/lock/state
router._setShared = function(s) { sharedOverride = s; };

const ID_RE = /^\d{1,12}$/;
const ALLOWED = ['wsId', 'dmsId', 'link', 'descriptor', 'mode', 'targetRevision', 'source', 'confirm', 'approvedBy', 'planId', 'previewToken', 'ackUnverified', 'vault'];
const LINK_RE = /^\/api\/v3\/workspaces\/(\d{1,12})\/items\/(\d{1,12})$/;

// Server-side, read-only Vault access from the deployment config (see services/revision/vaultAdapter.js; endpoint and auth are OPEN).
function configuredVaultAdapter() {
    const v = config.vault;
    if (!v || !v.urlTemplate) return null;
    const { createVaultAdapter, createHttpFetchItem } = require('../services/revision/vaultAdapter');
    return createVaultAdapter({ fetchItem: createHttpFetchItem({ urlTemplate: v.urlTemplate, headers: () => ({ Authorization: v.authHeader, Accept: 'application/json' }), http: httpOverride || axios, timeoutMs: config.httpTimeoutMs }) });
}

function service(req) {
    const tenant = req.app.locals.tenant;
    const adapter = createAdapter({ tenantLink: req.app.locals.tenantLink, headers: () => ({
        'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Tenant': tenant,
        'token': req.session.headers.token, 'Authorization': req.session.headers.Authorization,
    }), http: httpOverride || axios, timeoutMs: config.httpTimeoutMs });
    return createRevisionService({ adapter, config, journal, tenant, shared: sharedOverride || undefined, vaultAdapter: vaultAdapterOverride !== undefined ? vaultAdapterOverride : configuredVaultAdapter() });
}

// Untrusted body -> exact request shape, or a 400 message.
function parse(body) {
    if (!body || typeof body !== 'object') return { error: 'JSON body required' };
    for (const k of Object.keys(body)) if (!ALLOWED.includes(k)) return { error: 'Unexpected field ' + k };
    // The /data page addresses records by link; API clients may pass wsId + dmsId instead. A link must match exactly.
    let { wsId, dmsId } = body;
    if (body.link != null) {
        const m = LINK_RE.exec(String(body.link));
        if (!m) return { error: 'link must be /api/v3/workspaces/{wsId}/items/{dmsId}' };
        wsId = m[1]; dmsId = m[2];
    }
    if (!ID_RE.test(String(wsId)) || !ID_RE.test(String(dmsId))) return { error: 'wsId and dmsId must be numeric' };
    if (body.descriptor != null && String(body.descriptor).length > 200) return { error: 'descriptor too long' };
    if (body.vault != null) {
        const v = body.vault, KEYS = ['masterId', 'itemId', 'sourceType', 'sourceId', 'vaultName', 'number', 'revision', 'lifecycleState', 'itemVersion', 'history'];
        const scalar = (x) => (typeof x === 'string' || typeof x === 'number') && String(x).length <= 100;
        const ok = v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => KEYS.includes(k)) &&
            Object.entries(v).every(([k, x]) => k === 'history' ? (Array.isArray(x) && x.length <= 50 && x.every(scalar)) : scalar(x)) &&
            v.masterId != null && body.mode !== 'WORKING_ONLY';
        if (!ok) return { error: 'vault must be a flat object (' + KEYS.join(', ') + ') with a masterId, used with a release mode (the Vault state itself is read on the server)' };
    }
    if (!MODES.includes(body.mode)) return { error: 'mode must be one of ' + MODES.join(', ') };
    if (body.planId != null && !/^[0-9a-f]{16}$/.test(String(body.planId))) return { error: 'planId must be the 16 hex characters returned by the preview' };
    if (body.previewToken != null && (typeof body.previewToken !== 'string' || body.previewToken.length > 1000)) return { error: 'previewToken must be the string returned by the preview' };
    if (body.ackUnverified != null && typeof body.ackUnverified !== 'boolean') return { error: 'ackUnverified must be a boolean' };
    if (body.source != null) {
        const s = body.source;
        const ok = s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length <= 10 &&
            Object.values(s).every(v => (typeof v === 'string' || typeof v === 'number') && String(v).length <= 100);
        if (!ok) return { error: 'source must be a flat object (max 10 string/number values)' };
    }
    return { value: Object.assign({}, body, { wsId: String(wsId), dmsId: String(dmsId) }) };
}

// Same envelope as routes/plm.js sendResponse (params, url, error, message, data) so /data's batch loop can consume it.
function envelope(req, error, message, data) {
    const b = req.body || {};
    return { params: { link: b.link, descriptor: b.descriptor }, url: req.originalUrl, error, message, data };
}

router.use(function(req, res, next) {
    if (!req.session || !req.session.headers) return res.status(401).json({ error: true, message: 'NOT_AUTHENTICATED' });
    next();
});

// CSRF: the session cookie authenticates, so a state-changing POST must prove it came from our own page.
// JSON content type + X-Requested-With cannot be sent cross-site without a CORS preflight (none is configured);
// a present Origin must match the Host.
router.use(function(req, res, next) {
    if (req.method !== 'POST') return next();
    const fail = (m) => res.status(403).json({ error: true, message: 'CSRF_REJECTED ' + m });
    if (!req.is('application/json')) return fail('content-type');
    if (req.get('x-requested-with') !== 'XMLHttpRequest') return fail('x-requested-with');
    const origin = req.get('origin');
    if (origin) { let h = null; try { h = new URL(origin).host; } catch (e) {} if (h !== req.get('host')) return fail('origin'); }
    next();
});

router.get('/config', function(req, res) {
    res.json({ error: false, url: '/revision/config', params: {}, message: '', data: { releaseWrites: config.releaseWrites, modes: MODES, executableModes: ['RELEASE_TO_TARGET'],
        requiredPermissions: config.requiredPermissions, policy: req.query.wsId && ID_RE.test(req.query.wsId) ? resolvePolicy(config.policies, req.app.locals.tenant, req.query.wsId) : undefined } });
});

// Audit data: auditors (config.auditReaders) see everything, release approvers only their own entries, others get 403.
router.get('/journal', async function(req, res) {
    const q = req.query;
    if ((q.wsId && !ID_RE.test(q.wsId)) || (q.dmsId && !ID_RE.test(q.dmsId)) || (q.result && !/^[A-Z_]{2,32}$/.test(q.result))) return res.status(400).json({ error: true, message: 'invalid filter' });
    try {
        const r = await service(req).readJournal({ wsId: q.wsId, dmsId: q.dmsId, result: q.result, limit: parseInt(q.limit, 10) });
        if (r.status === 'FORBIDDEN') return res.status(403).json({ error: true, message: 'NOT_AUTHORIZED' });
        res.json({ error: false, scope: r.scope, data: r.rows });
    } catch (e) { res.status(502).json({ error: true, message: 'FM_READ_FAILED ' + ((e.response && e.response.status) || e.message) }); }
});

// Items blocked because their last release could not be verified (same audience as the journal).
router.get('/unverified', async function(req, res) {
    try {
        const r = await service(req).readUnverified();
        if (r.status === 'FORBIDDEN') return res.status(403).json({ error: true, message: 'NOT_AUTHORIZED' });
        res.json({ error: false, data: r.rows });
    } catch (e) { res.status(502).json({ error: true, message: 'FM_READ_FAILED ' + ((e.response && e.response.status) || e.message) }); }
});

router.post('/preview', async function(req, res) {
    const p = parse(req.body); if (p.error) return res.status(400).json(envelope(req, true, p.error, null));
    try {
        const plan = await service(req).preview(p.value);
        res.json(envelope(req, plan.status === 'BLOCK', plan.status === 'BLOCK' ? plan.blockers.map(b => b.code).join(', ') : '', plan));
    } catch (e) { res.status(502).json(envelope(req, true, 'FM_READ_FAILED ' + ((e.response && e.response.status) || e.message), null)); }
});

router.post('/execute', async function(req, res) {
    const p = parse(req.body); if (p.error) return res.status(400).json(envelope(req, true, p.error, null));
    try {
        const r = await service(req).execute(p.value);
        const http = { RELEASED: 200, NOOP: 200, WRITE_DISABLED: 503, REJECTED: 400, FORBIDDEN: 403, BLOCK: 409, WRITE_FAILED: 502, WRITE_UNVERIFIED: 502 }[r.status] || 500;
        res.status(http).json(envelope(req, http >= 400, r.code ? r.code + ': ' + r.message : '', r));
    } catch (e) { res.status(502).json(envelope(req, true, 'FM_READ_FAILED ' + ((e.response && e.response.status) || e.message), null)); }
});

module.exports = router;
