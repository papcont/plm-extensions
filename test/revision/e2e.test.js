// Generic Vault -> Fusion Manage flow for a neutral test article, against mocks only.
//   Vault (mock) --[connector stand-in: primary sync of the working item]--> FM working item --[PLM_DEV: mapping, checks, release]--> FM release
// Nothing here talks to a real Vault, connector or tenant. Steps that depend on unproven FM behaviour are marked ASSUMED.
const { test } = require('node:test');
const assert = require('node:assert');
const { setup, exec, CONFIRM } = require('./helpers');
const { createVault, connectorSync, vaultAdapterFor } = require('./connectorStandIn');
const { planReferenceSupplement } = require('../../services/revision/referenceSync');
const { mapRevision } = require('../../services/revision/vaultMapping');
const { resolvePolicy } = require('../../services/revision/policy');

// Neutral policy: Vault numbers its revisions 1, 2, 3 ...; FM releases are 0, A, B (ordinal mapping).
const POLICY = { sequence: ['0', 'A', 'B'], releaseTransition: '10', revisionMapping: { type: 'ordinal', vaultSequence: ['1', '2', '3'] } };
// The server reads the Vault state itself (mock adapter); the client only names the item.
const ctx = (extraPolicy, vault) => setup({}, { policies: { default: Object.assign({}, POLICY, extraPolicy), tenants: {} } }, { vaultAdapter: vault ? vaultAdapterFor(vault) : null });
const REQ = (vault, over) => Object.assign({ wsId: '1', dmsId: '300', mode: 'RELEASE_TO_TARGET', vault }, over);   // note: no targetRevision, it comes from the mapping
const WORKING_ID = '3001';

test('mapping policy: identity, table and ordinal; unmapped and invalid labels are refused', () => {
    const p = (m) => resolvePolicy({ default: { sequence: ['0', 'A', 'B'], revisionMapping: m }, tenants: {} }, 't', 1);
    assert.deepStrictEqual(mapRevision(p(null), 'A'), { ok: true, fmLabel: 'A', rule: 'identity' });
    assert.strictEqual(mapRevision(p({ type: 'table', table: { '-': '0', X: 'A' } }), '-').fmLabel, '0');
    assert.strictEqual(mapRevision(p({ type: 'ordinal', vaultSequence: ['1', '2'] }), '2').fmLabel, 'A');
    for (const [m, v] of [[{ type: 'table', table: { '-': '0' } }, 'Q'], [{ type: 'ordinal', vaultSequence: ['1'] }, '2'], [null, 'bad label!']]) assert.strictEqual(mapRevision(p(m), v).code, 'UNMAPPED_VAULT_REVISION');
    assert.throws(() => p({ type: 'table', table: { '-': 'Z' } }), /not in the sequence/);              // FM label outside the sequence
    assert.throws(() => p({ type: 'ordinal', vaultSequence: ['1', '1'] }), /duplicate/);
    assert.throws(() => p({ type: 'magic' }), /type must be/);
});

test('e2e: Vault item -> connector sync -> mapped release -> idempotent repeat -> next revision', async () => {
    const vault = createVault('TestVault'); const s = ctx(undefined, vault);
    vault.create('M1', 'TEST-0001', '1');                                                                  // Vault: revision 1, work in progress
    s.fm.setItem('300', [{ label: null, id: WORKING_ID }]);
    connectorSync(s.fm, vault, 'M1', WORKING_ID);                                                          // connector (mock) creates the FM working item

    // 1. Vault has not released yet: nothing to release, no proof
    let p = await s.svc.preview(REQ(vault.view('M1')));
    assert.strictEqual(p.status, 'BLOCK'); assert.ok(p.blockers.some(b => b.code === 'VAULT_NOT_RELEASED')); assert.strictEqual(p.previewToken, undefined);

    // 2. Vault released, connector has NOT synced yet: the working item is stale -> blocked
    vault.release('M1');
    p = await s.svc.preview(REQ(vault.view('M1')));
    assert.ok(p.blockers.some(b => b.code === 'CONNECTOR_NOT_SYNCED')); assert.strictEqual(s.fm.calls.puts.length, 0);

    // 3. connector syncs -> ready; the FM label comes from the mapping policy (Vault 1 -> FM 0), not from the caller
    connectorSync(s.fm, vault, 'M1', WORKING_ID);
    p = await s.svc.preview(REQ(vault.view('M1')));
    assert.strictEqual(p.status, 'READY'); assert.strictEqual(p.targetRevision, '0');
    assert.deepStrictEqual(p.flow.mapping, { vaultRevision: '1', fmLabel: '0', rule: 'ordinal' });
    assert.strictEqual(p.flow.fmFields.masterId, 'M1'); assert.strictEqual(String(p.flow.fmFields.itemVersion), '2');
    const r = await s.svc.execute({ ...REQ(vault.view('M1')), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken });
    assert.strictEqual(r.status, 'RELEASED'); assert.deepStrictEqual(r.readback.released, ['0']);
    assert.ok(s.journal.list().find(e => e.result === 'RELEASED').contentFingerprint);                     // what was frozen is on record

    // 4. same Vault state again: nothing to do, no second write
    const again = await exec(s.svc, REQ(vault.view('M1')));
    assert.strictEqual(again.code, 'NOTHING_TO_WRITE'); assert.strictEqual(s.fm.calls.puts.length, 1);

    // 5. Vault revision 2 is released and synced. ASSUMED (unproven): FM offers a new working version on top of release 0.
    //    Without it the flow must not invent one: it blocks and writes nothing.
    vault.newRevision('M1', '2'); vault.release('M1');
    s.fm.setItem('300', [{ label: '0', id: '3000' }]);                                                      // only the release exists
    p = await s.svc.preview(REQ(vault.view('M1')));
    assert.ok(p.blockers.some(b => b.code === 'NO_WORKING_VERSION'));
    assert.strictEqual(p.canExecute, false);
    s.fm.setItem('300', [{ label: '0', id: '3000' }, { label: null, id: WORKING_ID }]);                     // ASSUMED: a new working version exists
    connectorSync(s.fm, vault, 'M1', WORKING_ID);
    assert.strictEqual(s.fm.calls.puts.length, 1);                                                          // still only the first release
    const r2 = await exec(s.svc, REQ(vault.view('M1')));
    assert.strictEqual(r2.status, 'RELEASED'); assert.deepStrictEqual(r2.readback.released.sort(), ['0', 'A']);   // Vault 2 -> FM A, release 0 untouched
    assert.strictEqual(s.fm.calls.puts.length, 2);
});

test('e2e: guard rails - unmapped revision, conflicting label, wrong or missing identity, edit after preview, tampered Vault data', async () => {
    const vault = createVault('TestVault'); const s = ctx(undefined, vault);
    vault.create('M1', 'TEST-0001', '1'); vault.release('M1');
    s.fm.setItem('300', [{ label: null, id: WORKING_ID }]); connectorSync(s.fm, vault, 'M1', WORKING_ID);
    const codes = async (v, over) => (await s.svc.preview(REQ(v, over))).blockers.map(b => b.code);

    assert.deepStrictEqual(await codes(vault.view('M1'), { targetRevision: 'A' }), ['MAPPING_MISMATCH']);   // caller claims another label
    assert.deepStrictEqual(await codes({ ...vault.view('M1'), revision: '2' }), ['CLIENT_VAULT_MISMATCH']);  // client claims a revision Vault does not have
    vault.create('M9', 'TEST-0009', '1'); vault.release('M9');                                              // another Vault item, FM working item belongs to M1
    assert.ok((await codes(vault.view('M9'))).includes('IDENTITY_MISMATCH'));
    const other = createVault('AnotherVault'); other.create('M1', 'TEST-0001', '1'); other.release('M1'); other.items.M1.itemVersion = vault.items.M1.itemVersion;
    const s2 = ctx(undefined, other); s2.fm.setItem('300', [{ label: null, id: WORKING_ID }]); s2.fm.content[WORKING_ID] = s.fm.content[WORKING_ID];
    assert.ok((await s2.svc.preview(REQ(other.view('M1')))).blockers.some(b => b.code === 'IDENTITY_MISMATCH'));   // FM item came from another Vault
    vault.newRevision('M1', '9'); vault.release('M1'); connectorSync(s.fm, vault, 'M1', WORKING_ID);          // Vault is at revision 9: no FM revision for it
    assert.deepStrictEqual(await codes(vault.view('M1')), ['UNMAPPED_VAULT_REVISION']);
    vault.items.M1.revision = '1'; vault.items.M1.history = ['1']; connectorSync(s.fm, vault, 'M1', WORKING_ID);
    s.fm.content[WORKING_ID] = { id: WORKING_ID, fields: [{ id: 'TITLE', value: 'made by hand' }] };        // item without connector identity
    assert.ok((await codes(vault.view('M1'))).includes('CONNECTOR_IDENTITY_MISSING'));
    connectorSync(s.fm, vault, 'M1', WORKING_ID);

    // the working item is edited after the preview -> no release of changed content
    const p = await s.svc.preview(REQ(vault.view('M1')));
    s.fm.touch(WORKING_ID);
    assert.strictEqual((await s.svc.execute({ ...REQ(vault.view('M1')), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken })).code, 'STATE_CHANGED');

    // the proof belongs to the Vault data it was checked with: dropping or changing it at execute time does not work
    connectorSync(s.fm, vault, 'M1', WORKING_ID);
    const q = await s.svc.preview(REQ(vault.view('M1')));
    for (const v of [undefined, { ...vault.view('M1'), itemVersion: 99 }]) {
        const r = await s.svc.execute({ ...REQ(v), confirm: CONFIRM, planId: q.planId, previewToken: q.previewToken });
        assert.ok(['INVALID_REVISION', 'PREVIEW_MISMATCH', 'STATE_CHANGED', 'CONNECTOR_NOT_SYNCED', 'CLIENT_VAULT_MISMATCH'].includes(r.code), r.code);
    }
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('e2e: history is reported, never fabricated; a missing older release blocks a newer one', async () => {
    const vault = createVault('TestVault'); const s = ctx(undefined, vault);
    vault.create('M1', 'TEST-0001', '1'); vault.newRevision('M1', '2'); vault.newRevision('M1', '3'); vault.release('M1');      // Vault already at revision 3
    s.fm.setItem('300', [{ label: null, id: WORKING_ID }]); connectorSync(s.fm, vault, 'M1', WORKING_ID);
    const p = await s.svc.preview(REQ(vault.view('M1')));
    assert.strictEqual(p.targetRevision, 'B');
    assert.deepStrictEqual(p.flow.history.rows.map(r => [r.vault, r.fm, r.status]), [['1', '0', 'MISSING_IN_FM'], ['2', 'A', 'MISSING_IN_FM'], ['3', 'B', 'MISSING_IN_FM']]);
    assert.ok(p.warnings.some(w => /cannot create historic FM revisions/.test(w)));
    assert.ok(p.blockers.some(b => b.code === 'FIRST_REVISION'));                                          // FM insists on 0 first: nothing is skipped silently
    assert.strictEqual(p.canExecute, false); assert.strictEqual(s.fm.calls.puts.length, 0);

    // with the earlier releases already present in FM the same Vault state is releasable and the report shows them as present
    s.fm.setItem('300', [{ label: '0', id: '3000' }, { label: 'A', id: '3002' }, { label: null, id: WORKING_ID }]);
    const q = await s.svc.preview(REQ(vault.view('M1')));
    assert.strictEqual(q.status, 'READY'); assert.deepStrictEqual(q.flow.history.rows.map(r => r.status), ['PRESENT', 'PRESENT', 'MISSING_IN_FM']);   // 3 -> B is the one being released
    assert.deepStrictEqual(q.flow.history.onlyInFm, []);
});

test('e2e: reference / purchased parts missing in the connector BOM are only planned, never written', async () => {
    const vault = createVault('TestVault'); const s = ctx(undefined, vault);
    vault.create('M1', 'TEST-0001', '1'); vault.items.M1.bom = [{ masterId: 'M2', quantity: 2 }]; vault.release('M1');
    s.fm.setItem('300', [{ label: null, id: WORKING_ID }]); connectorSync(s.fm, vault, 'M1', WORKING_ID);
    const plan = planReferenceSupplement({
        vaultName: 'TestVault', sourceType: 'ITEM',
        vaultBomMasterIds: ['M2'],
        designRefs: [{ masterId: 'M2', partNumber: 'TEST-0002', structure: 'Normal', parentMasterId: 'M1' },
                     { masterId: 'M3', partNumber: 'TEST-0003', structure: 'Purchased', parentMasterId: 'M1' }],
        fmItems: [],
    });
    assert.deepStrictEqual(plan.items.map(i => [i.masterId, i.action]), [['M3', 'CREATE']]);
    assert.strictEqual(s.fm.calls.puts.length, 0);                                                         // planning writes nothing
    const p = await s.svc.preview(REQ(vault.view('M1')));                                                  // the BOM edge the connector wrote is part of the frozen content
    assert.strictEqual(p.content.bomEdges, 1); assert.strictEqual(p.status, 'READY');
});
