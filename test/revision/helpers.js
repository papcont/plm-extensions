// Shared fixtures for the revision tests. Each setup() gets its own shared state (proofs, locks, unverified list).
const { createFakeFm } = require('./fakeFm');
const { createAdapter } = require('../../services/revision/lifecycleAdapter');
const { createRevisionService, CONFIRM } = require('../../services/revision/service');
const { createJournal } = require('../../services/revision/journal');
const { createShared } = require('../../services/revision/shared');
const { createFileStore } = require('../../services/revision/stateStore');
const os = require('os');
const fs = require('fs');
const path = require('path');

const BASE_CONFIG = () => ({
    releaseWrites: true, requiredPermissions: ['edit_items'], instances: 1,
    releaseApprovers: ['approver@example.com'], auditReaders: [],
    releaseGate: { tenant: 't', vaultName: 'Vault' }, deploymentVault: 'vault',   // Sperre je Mandant/Vault offen (Schritt 4)
    policies: { default: { sequence: ['0', 'A', 'B', 'C'], releaseTransition: '10' }, tenants: {} },
});

function setup(fakeOpts, cfg, extra) {
    const fm = createFakeFm(fakeOpts);
    const config = Object.assign(BASE_CONFIG(), cfg);
    const journal = createJournal();
    const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rev-state-')), 'state.jsonl');   // durable, like production
    const shared = createShared({ store: createFileStore(statePath) });
    const adapter = createAdapter({ tenantLink: 'https://t.example', headers: () => ({ Authorization: 'Bearer secret' }), http: fm });
    return { fm, journal, shared, config, statePath, svc: createRevisionService({ adapter, config, journal, tenant: 't', shared, vaultAdapter: (extra && extra.vaultAdapter) || null }) };
}
// Same service for another FM session user (same server state).
function asUser(s, user, cfg) {
    const http = Object.assign(Object.create(s.fm), { get: (u) => /users\/@me$/.test(u) ? (user ? Promise.resolve({ data: { email: user } }) : Promise.reject(new Error('401'))) : s.fm.get(u) });
    const adapter = createAdapter({ tenantLink: 'https://t.example', headers: () => ({}), http });
    return createRevisionService({ adapter, config: cfg || s.config, journal: s.journal, tenant: 't', shared: s.shared });
}
const REQ = (over) => Object.assign({ wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' }, over);
// Normal path: preview first, then execute with the proof, like the /data page.
async function exec(svc, req, extra) {
    const p = await svc.preview(req);
    return svc.execute(Object.assign({ confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken }, req, extra));
}

// A "restart": a new shared state rebuilt from the same state file.
function restart(s) { return createShared({ store: createFileStore(s.statePath) }); }

module.exports = { BASE_CONFIG, restart, createFileStore, setup, asUser, REQ, exec, CONFIRM, createShared, createRevisionService, createAdapter, createJournal, createFakeFm };
