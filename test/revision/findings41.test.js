// Phase 4.1 review findings, one focused regression test group each (no new end-to-end simulation).
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, exec, CONFIRM } = require('./helpers');
const { createVault, connectorSync, vaultAdapterFor } = require('./connectorStandIn');
const { normalizeVaultItem } = require('../../services/revision/vaultAdapter');
const { checkConnectorSync, compareClaims } = require('../../services/revision/vaultMapping');
const { resolvePolicy } = require('../../services/revision/policy');

const POLICY = { sequence: ['0', 'A', 'B'], releaseTransition: '10', revisionMapping: { type: 'ordinal', vaultSequence: ['1', '2', '3'] } };
const pol = (extra) => resolvePolicy({ default: { ...POLICY, ...extra }, tenants: {} }, 't', 1);
const REL = (vault, over) => Object.assign({ wsId: '1', dmsId: '300', mode: 'RELEASE_TO_TARGET', vault }, over);
function make(policyExtra, adapterWrap) {
    const vault = createVault('TestVault'); vault.create('M1', 'TEST-0001', '1'); vault.release('M1');
    const base = vaultAdapterFor(vault);
    const s = setup({}, { policies: { default: { ...POLICY, ...policyExtra }, tenants: {} } }, { vaultAdapter: adapterWrap ? adapterWrap(base) : base });
    s.fm.setItem('300', [{ label: null, id: '3001' }]); connectorSync(s.fm, vault, 'M1', '3001');
    return { vault, s };
}

// ---------- Finding 1: PDM identity ----------
test('identity: the Vault adapter keeps itemId (and source identity) and refuses items without it', () => {
    const raw = { masterId: 'M1', itemId: 'I1', vaultName: 'V', number: 'N', revision: '1', lifecycleState: 'Released', itemVersion: 2, history: ['1'], sourceType: 'ITEM', sourceId: 'S1' };
    const n = normalizeVaultItem(raw);
    assert.deepStrictEqual([n.itemId, n.sourceType, n.sourceId], ['I1', 'ITEM', 'S1']);
    const { itemId, ...noId } = raw;
    assert.throws(() => normalizeVaultItem(noId), /no usable itemId/);
    assert.strictEqual(normalizeVaultItem({ ...raw, sourceType: undefined, sourceId: undefined }).sourceType, undefined);   // optional
    assert.deepStrictEqual(compareClaims({ itemId: 'X', sourceType: 'FILE', sourceId: 'S1' }, n), ['itemId', 'sourceType']);
});

test('identity: every required characteristic must exist on both sides; nothing missing is silently valid', () => {
    const v = { masterId: 'M1', itemId: 'I1', vaultName: 'V', lifecycleState: 'Released', itemVersion: 2, sourceType: 'ITEM', sourceId: 'S1' };
    const f = { masterId: 'M1', itemId: 'I1', vaultName: 'V', itemVersion: 2 };
    const codes = (policy, vault, fields) => checkConnectorSync(policy, vault, fields).map(b => b.code);
    assert.deepStrictEqual(codes(pol(), v, f), []);
    for (const k of ['masterId', 'itemId', 'vaultName', 'itemVersion']) {                       // missing on the FM side
        const { [k]: _drop, ...fm } = f;
        assert.deepStrictEqual(codes(pol(), v, fm), ['CONNECTOR_IDENTITY_MISSING'], 'FM ' + k);
    }
    for (const k of ['masterId', 'itemId', 'vaultName', 'itemVersion']) {                       // missing on the Vault side
        const { [k]: _drop, ...vv } = v;
        assert.deepStrictEqual(codes(pol(), vv, f), ['CONNECTOR_IDENTITY_MISSING'], 'Vault ' + k);
    }
    assert.deepStrictEqual(codes(pol(), v, { ...f, itemId: 'I2' }), ['IDENTITY_MISMATCH']);
    assert.deepStrictEqual(codes(pol(), v, { ...f, vaultName: 'W' }), ['IDENTITY_MISMATCH']);
    assert.match(checkConnectorSync(pol(), v, { ...f, itemId: undefined })[0].message, /PDM_ITEM_ID/);
    // source identity is compared only when the policy asks for it (meaning of PDM_SOURCE_TYPE/ID is OPEN)
    assert.deepStrictEqual(codes(pol(), v, f), []);
    const strict = pol({ connector: { requireSourceIdentity: true } });
    assert.deepStrictEqual(strict.connector.requireIdentity, ['masterId', 'itemId', 'vaultName', 'sourceType', 'sourceId']);
    assert.deepStrictEqual(codes(strict, v, f), ['CONNECTOR_IDENTITY_MISSING']);
    assert.deepStrictEqual(codes(strict, v, { ...f, sourceType: 'ITEM', sourceId: 'S1' }), []);
    assert.deepStrictEqual(codes(strict, v, { ...f, sourceType: 'FILE', sourceId: 'S1' }), ['IDENTITY_MISMATCH']);
    assert.deepStrictEqual(codes(strict, { ...v, sourceId: undefined }, { ...f, sourceType: 'ITEM', sourceId: 'S1' }), ['CONNECTOR_IDENTITY_MISSING']);
    assert.deepStrictEqual(pol({ connector: { requireIdentity: ['sourceId'] } }).connector.requireIdentity, ['masterId', 'itemId', 'vaultName']);   // the core three cannot be configured away
});

test('identity: through the service, an FM item without PDM_ITEM_ID cannot be released as Vault-controlled', async () => {
    const { vault, s } = make();
    s.fm.content['3001'].fields = s.fm.content['3001'].fields.filter(f => f.id !== 'PDM_ITEM_ID');
    const p = await s.svc.preview(REL({ masterId: 'M1' }));
    assert.deepStrictEqual(p.blockers.map(b => b.code), ['CONNECTOR_IDENTITY_MISSING']); assert.strictEqual(p.canExecute, false);
    assert.strictEqual((await exec(s.svc, REL({ masterId: 'M1' }))).status !== 'RELEASED', true); assert.strictEqual(s.fm.calls.puts.length, 0);
});

// ---------- Finding 2: only a provable release transition ----------
test('incrementRelease: an active release needs incrementRelease === true; unknown is blocked until the contract is confirmed', async () => {
    const run = async (flag, policy) => {
        const t = { __self__: '/api/v3/workspaces/1/transitions/10', name: 'Move', fromState: { title: 'Working' }, toState: { title: 'Released' } };
        if (flag !== undefined) t.incrementRelease = flag;
        const s = setup({ transitions: [t] }, policy ? { policies: { default: { sequence: ['0', 'A'], releaseTransition: '10', ...policy }, tenants: {} } } : undefined);
        s.fm.setItem('100', [{ label: null }]);
        const req = { wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' };
        const p = await s.svc.preview(req), r = await exec(s.svc, req);
        return { p, r, puts: s.fm.calls.puts.length };
    };
    const unknown = await run(undefined);
    assert.deepStrictEqual(unknown.p.blockers.map(b => b.code), ['TRANSITION_RELEASE_UNPROVEN']); assert.strictEqual(unknown.p.canExecute, false); assert.strictEqual(unknown.puts, 0);
    assert.strictEqual((await run(null)).p.blockers[0].code, 'TRANSITION_RELEASE_UNPROVEN');
    assert.strictEqual((await run('true')).p.blockers[0].code, 'TRANSITION_RELEASE_UNPROVEN');    // only the boolean counts
    assert.strictEqual((await run(false)).p.blockers[0].code, 'TRANSITION_DOES_NOT_RELEASE');
    const ok = await run(true);
    assert.strictEqual(ok.p.status, 'READY'); assert.strictEqual(ok.r.status, 'RELEASED');
    assert.deepStrictEqual([ok.p.ops.find(o => o.type === 'RELEASE').releaseProven, ok.puts], [true, 1]);
    // explicit, per-policy attestation for deployments whose API does not report the flag; a reported false still blocks
    const attested = await run(undefined, { allowUnflaggedReleaseTransition: true });
    assert.strictEqual(attested.r.status, 'RELEASED'); assert.strictEqual(attested.p.ops.find(o => o.type === 'RELEASE').releaseProven, false);
    assert.strictEqual((await run(false, { allowUnflaggedReleaseTransition: true })).p.blockers[0].code, 'TRANSITION_DOES_NOT_RELEASE');
});

// ---------- Finding 3: Vault re-read inside the lock ----------
test('vault state: re-read inside the item lock right before the FM write; a change or an outage stops the write', async () => {
    let calls = 0;
    const counted = (base) => ({ getItemState: async (id) => { calls++; return base.getItemState(id); } });
    const happy = make({}, counted);
    const r = await exec(happy.s.svc, REL({ masterId: 'M1' }));
    assert.strictEqual(r.status, 'RELEASED'); assert.strictEqual(calls, 3);               // preview, execute-read, in-lock re-read
    assert.strictEqual(happy.s.fm.calls.puts.length, 1);

    let n = 0;
    const changes = make({}, (base) => ({ getItemState: async (id) => { const v = await base.getItemState(id); return ++n === 3 ? { ...v, lifecycleState: 'Obsolete' } : v; } }));
    const c = await exec(changes.s.svc, REL({ masterId: 'M1' }));
    assert.strictEqual(c.code, 'STATE_CHANGED'); assert.match(c.message, /Vault state changed/); assert.strictEqual(changes.s.fm.calls.puts.length, 0);

    let m = 0;
    const outage = make({}, (base) => ({ getItemState: async (id) => { if (++m === 3) { const e = new Error('down'); e.code = 'VAULT_UNREADABLE'; throw e; } return base.getItemState(id); } }));
    const o = await exec(outage.s.svc, REL({ masterId: 'M1' }));
    assert.strictEqual(o.code, 'VAULT_EVIDENCE_REQUIRED'); assert.strictEqual(outage.s.fm.calls.puts.length, 0);
    assert.strictEqual(outage.s.shared.unverified.size, 0);                               // nothing was attempted, so nothing is unproven
    const manual = setup(); manual.fm.setItem('100', [{ label: null }]);                   // a manual release has no Vault state to re-read
    assert.strictEqual((await exec(manual.svc, { wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' })).status, 'RELEASED');
});

// ---------- Policy: requireVaultEvidenceForRelease ----------
test('policy requireVaultEvidenceForRelease: a manual FM release cannot bypass the Vault check', async () => {
    const manualReq = { wsId: '1', dmsId: '300', mode: 'RELEASE_TO_TARGET', targetRevision: '0' };
    const off = make({});                                                                  // default: manual allowed
    assert.strictEqual((await off.s.svc.preview(manualReq)).releaseKind, 'MANUAL_FM_RELEASE'); assert.strictEqual((await off.s.svc.preview(manualReq)).status, 'READY');

    const on = make({ requireVaultEvidenceForRelease: true });
    const p = await on.s.svc.preview(manualReq);
    assert.deepStrictEqual(p.blockers.map(b => b.code), ['VAULT_EVIDENCE_REQUIRED_BY_POLICY']); assert.strictEqual(p.canExecute, false); assert.strictEqual(p.previewToken, undefined);
    assert.strictEqual((await exec(on.s.svc, manualReq)).code, 'VAULT_EVIDENCE_REQUIRED_BY_POLICY'); assert.strictEqual(on.s.fm.calls.puts.length, 0);
    // also with a target revision of the "right" value and a forged-looking claim: only a server-verified Vault state counts
    assert.strictEqual((await on.s.svc.preview({ ...manualReq, source: { system: 'VAULT', vaultRevision: '1' } })).blockers[0].code, 'VAULT_EVIDENCE_REQUIRED_BY_POLICY');
    const viaVault = await exec(on.s.svc, REL({ masterId: 'M1' }));                       // the Vault-controlled path still works
    assert.strictEqual(viaVault.status, 'RELEASED');
    // scoping: the flag is per tenant/workspace
    const scoped = resolvePolicy({ default: POLICY, tenants: { t: { workspaces: { 7: { requireVaultEvidenceForRelease: true } } } } }, 't', 7);
    assert.strictEqual(scoped.requireVaultEvidenceForRelease, true);
    assert.strictEqual(resolvePolicy({ default: POLICY, tenants: { t: { workspaces: { 7: { requireVaultEvidenceForRelease: true } } } } }, 't', 8).requireVaultEvidenceForRelease, false);
});
