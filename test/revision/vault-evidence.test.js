// Phase C: client data is never Vault evidence. Manual FM release and Vault-controlled release are separate, labelled kinds.
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, exec, CONFIRM } = require('./helpers');
const { createVault, connectorSync, vaultAdapterFor } = require('./connectorStandIn');
const { createVaultAdapter, createHttpFetchItem, normalizeVaultItem } = require('../../services/revision/vaultAdapter');

const POLICY = { sequence: ['0', 'A', 'B'], releaseTransition: '10', revisionMapping: { type: 'ordinal', vaultSequence: ['1', '2', '3'] } };
const make = (adapterFor) => {
    const vault = createVault('TestVault'); vault.create('M1', 'TEST-0001', '1'); vault.release('M1');
    const s = setup({}, { policies: { default: POLICY, tenants: {} } }, { vaultAdapter: adapterFor ? adapterFor(vault) : null });
    s.fm.setItem('300', [{ label: null, id: '3001' }]); connectorSync(s.fm, vault, 'M1', '3001');
    return { vault, s };
};
const REQ = (vault, over) => Object.assign({ wsId: '1', dmsId: '300', mode: 'RELEASE_TO_TARGET', vault }, over);

test('vault evidence: without a server-side Vault adapter, client-supplied Vault data cannot release anything', async () => {
    const { vault, s } = make(null);
    const claim = vault.view('M1');                                                       // perfectly consistent with reality - still only a claim
    const p = await s.svc.preview(REQ(claim));
    assert.strictEqual(p.releaseKind, 'VAULT_CONTROLLED'); assert.strictEqual(p.vaultEvidence, 'CLIENT_CLAIM');
    assert.deepStrictEqual(p.blockers.map(b => b.code), ['VAULT_EVIDENCE_REQUIRED']);
    assert.strictEqual(p.canExecute, false); assert.strictEqual(p.previewToken, undefined);
    assert.strictEqual((await exec(s.svc, REQ(claim))).code, 'VAULT_EVIDENCE_REQUIRED'); assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('vault evidence: a failing or lying Vault adapter blocks; client claims that differ from Vault are reported', async () => {
    const down = make(() => ({ getItemState: async () => { const e = new Error('503'); e.code = 'VAULT_UNREADABLE'; throw e; } }));
    const p = await down.s.svc.preview(REQ({ masterId: 'M1' }));
    assert.strictEqual(p.vaultEvidence, 'UNAVAILABLE'); assert.match(p.blockers[0].message, /VAULT_UNREADABLE/); assert.strictEqual(p.previewToken, undefined);

    const { vault, s } = make(vaultAdapterFor);
    for (const lie of [{ revision: '2' }, { lifecycleState: 'Released-ish' }, { itemVersion: 99 }, { number: 'OTHER' }]) {
        const q = await s.svc.preview(REQ({ ...vault.view('M1'), ...lie }));
        assert.deepStrictEqual(q.blockers.map(b => b.code), ['CLIENT_VAULT_MISMATCH'], JSON.stringify(lie));
    }
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('vault evidence: the client only names the item; the verified Vault values drive the release', async () => {
    const { vault, s } = make(vaultAdapterFor);
    const p = await s.svc.preview(REQ({ masterId: 'M1' }));                                // no claims at all
    assert.strictEqual(p.vaultEvidence, 'SERVER_VERIFIED'); assert.strictEqual(p.releaseKind, 'VAULT_CONTROLLED');
    assert.deepStrictEqual(p.vaultVerified, { masterId: 'M1', number: 'TEST-0001', revision: '1', lifecycleState: 'Released', itemVersion: 2 });
    assert.strictEqual(p.targetRevision, '0'); assert.strictEqual(p.vaultFeedback, 'NONE'); assert.strictEqual(p.status, 'READY');
    // Vault changes after the preview (server-side fact): the proof no longer matches
    vault.newRevision('M1', '2'); vault.release('M1'); connectorSync(s.fm, vault, 'M1', '3001');
    const r = await s.svc.execute({ ...REQ({ masterId: 'M1' }), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken });
    assert.notStrictEqual(r.status, 'RELEASED'); assert.ok(['STATE_CHANGED', 'PREVIEW_MISMATCH', 'FIRST_REVISION'].includes(r.code), r.code); assert.strictEqual(s.fm.calls.puts.length, 0);   // new Vault state: no stale release
});

test('release kinds: a manual FM release is labelled and carries no Vault claim at all', async () => {
    const { s } = make(null);
    const p = await s.svc.preview({ wsId: '1', dmsId: '300', mode: 'RELEASE_TO_TARGET', targetRevision: '0' });
    assert.strictEqual(p.releaseKind, 'MANUAL_FM_RELEASE'); assert.strictEqual(p.vaultEvidence, 'NONE'); assert.strictEqual(p.vaultFeedback, 'NONE');
    assert.strictEqual(p.status, 'READY'); assert.strictEqual(p.vaultVerified, undefined); assert.strictEqual(p.flow, undefined);
});

test('lifecycle transitions that do not increment the release are refused', async () => {
    const s = setup({ transitions: [{ __self__: '/api/v3/workspaces/1/transitions/10', name: 'Send for review', fromState: { title: 'Working' }, toState: { title: 'In review' }, incrementRelease: false }] });
    s.fm.setItem('100', [{ label: null }]);
    const p = await s.svc.preview({ wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' });
    assert.deepStrictEqual(p.blockers.map(b => b.code), ['TRANSITION_DOES_NOT_RELEASE']);
    const t = setup({ transitions: [{ __self__: '/api/v3/workspaces/1/transitions/10', name: 'Release', fromState: { title: 'Working' }, toState: { title: 'Released' }, incrementRelease: true }] }); t.fm.setItem('100', [{ label: null }]);
    const q = await t.svc.preview({ wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' });
    assert.strictEqual(q.status, 'READY'); assert.strictEqual(q.ops.find(o => o.type === 'RELEASE').incrementRelease, true);
});

test('vault adapter: strict canonical response, only valid ids, GET only, https template', async () => {
    const good = { masterId: 'M1', itemId: 'I1', vaultName: 'V', number: 'N', revision: '1', lifecycleState: 'Released', itemVersion: 3, history: ['1'] };
    const ad = (raw) => createVaultAdapter({ fetchItem: async () => raw });
    assert.deepStrictEqual((await ad(good).getItemState('M1')).history, ['1']);
    for (const bad of [null, {}, { ...good, revision: null }, { ...good, lifecycleState: { a: 1 } }, { ...good, history: new Array(200).fill('1') }]) await assert.rejects(ad(bad).getItemState('M1'), /VAULT_RESPONSE_INVALID|no usable|not usable|no item/);
    await assert.rejects(ad({ ...good, masterId: 'M2' }).getItemState('M1'), /another item/);                 // Vault answered for a different item
    for (const id of ['../x', 'a b', '', 'M1;drop']) await assert.rejects(ad(good).getItemState(id), /valid identifier/);
    assert.throws(() => normalizeVaultItem(undefined));

    const calls = [];
    const http = { get: async (url, cfg) => { calls.push([url, cfg]); return { data: good }; }, put: () => { throw new Error('PUT must be unreachable'); }, post: () => { throw new Error('POST must be unreachable'); } };
    const f = createHttpFetchItem({ urlTemplate: 'https://vault.example/items/{masterId}', headers: () => ({ Authorization: 'secret' }), http });
    assert.deepStrictEqual(await f('M1'), good); assert.strictEqual(calls[0][0], 'https://vault.example/items/M1'); assert.strictEqual(calls[0][1].timeout, 30000);
    for (const t of ['http://vault.example/{masterId}', 'https://vault.example/items', 123, null]) assert.throws(() => createHttpFetchItem({ urlTemplate: t, headers: () => ({}), http }), /VAULT_URL_TEMPLATE_INVALID/);
});
