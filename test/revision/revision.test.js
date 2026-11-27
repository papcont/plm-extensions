// Revision / lifecycle control: policy, planner, service (preview/execute), reference supplement.
// Test matrix numbers refer to the task statement. All against an in-memory mock, never a tenant.
const { test } = require('node:test');
const assert = require('node:assert');

const { resolvePolicy, checkTarget, normalizePolicy } = require('../../services/revision/policy');
const { releaseBody, createAdapter } = require('../../services/revision/lifecycleAdapter');
const { createRevisionService, CONFIRM } = require('../../services/revision/service');
const { createJournal } = require('../../services/revision/journal');
const { planReferenceSupplement } = require('../../services/revision/referenceSync');
const { createFakeFm } = require('./fakeFm');
const { createShared } = require('../../services/revision/shared');

const APPROVED = { confirm: CONFIRM, approvedBy: 'Test Approver' };

const { setup } = require('./helpers');   // durable file state per test, instance declared
// Normal path: a write always goes through a preview first (proof + planId), like the /data page does.
async function exec(svc, req, extra) { const p = await svc.preview(req); return svc.execute(Object.assign({ confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken }, req, extra)); }
const REQ = (over) => Object.assign({ wsId: '1', dmsId: '100', mode: 'RELEASE_TO_TARGET', targetRevision: '0' }, over);

// ---------- policy ----------
test('policy: sequence is explicit and ordered, resolved per tenant/workspace, never alphabetic', () => {
    const policies = { default: { sequence: ['0', 'A', 'B', 'C'] }, tenants: { acme: { sequence: ['01', '02'], workspaces: { 7: { sequence: ['P1', 'P2', 'P3'] } } } } };
    assert.deepStrictEqual(resolvePolicy(policies, 'x', 1).sequence, ['0', 'A', 'B', 'C']);
    assert.deepStrictEqual(resolvePolicy(policies, 'acme', 1).sequence, ['01', '02']);
    assert.deepStrictEqual(resolvePolicy(policies, 'acme', 7).sequence, ['P1', 'P2', 'P3']);
    assert.throws(() => normalizePolicy({ sequence: ['A', 'A'] }), /duplicate/);
    assert.throws(() => normalizePolicy({ sequence: ['<x>'] }), /bad label/);
    const p = normalizePolicy({});
    assert.ok(checkTarget(p, ['0'], 'A').ok);
    assert.strictEqual(checkTarget(p, ['A'], '0').code, 'DOWNGRADE');   // '0' < 'A' by sequence, not by char code
});

test('adapter: release body is XML-escaped and label is validated before any request', () => {
    assert.strictEqual(releaseBody('A'), '<dmsVersionItem><release>A</release></dmsVersionItem>');
    assert.throws(() => releaseBody('</release><x/>'), /INVALID_REVISION/);
    assert.throws(() => releaseBody('A&B'), /INVALID_REVISION/);
});

// ---------- matrix 1: new item -> working ----------
test('1: new item in WORKING_ONLY plans a delegated working sync and never a release', async () => {
    const { svc, fm } = setup();
    const p = await svc.preview(REQ({ mode: 'WORKING_ONLY', targetRevision: undefined }));
    assert.strictEqual(p.status, 'NOOP_OR_DELEGATED');
    assert.deepStrictEqual(p.ops.map(o => o.type + ':' + o.action), ['SYNC_WORKING:CREATE']);
    assert.ok(p.ops[0].delegated);
    assert.strictEqual(fm.calls.puts.length, 0);
});

// ---------- matrix 2: working -> revision 0 ----------
test('2: working -> release 0 writes once, reads back and journals source, target, status, revision, transition', async () => {
    const { svc, fm, journal } = setup();
    fm.setItem('100', [{ label: null }]);
    const src = { system: 'VAULT', vaultName: 'PDMC', vaultRevision: '3', itemNumber: 'P-1' };
    const r = await exec(svc, REQ({ source: src, ...APPROVED }));
    assert.strictEqual(r.status, 'RELEASED');
    assert.deepStrictEqual(r.readback.released, ['0']);
    assert.strictEqual(fm.calls.puts.length, 1);
    assert.match(fm.calls.puts[0].url, /\/api\/rest\/v1\/workspaces\/1\/items\/100\/lifecycles\/transitions\/10$/);
    assert.strictEqual(fm.calls.puts[0].body, '<dmsVersionItem><release>0</release></dmsVersionItem>');
    assert.strictEqual(fm.calls.puts[0].headers['Content-Type'], 'application/xml');
    const j = journal.list(1)[0];
    assert.deepStrictEqual([j.result, j.revision, j.transition, j.oldStatus, j.newStatus], ['RELEASED', '0', '10', 'Working', 'Released']);
    assert.strictEqual(j.source.vaultRevision, '3');            // Vault revision recorded as source ...
    assert.strictEqual(j.revision, '0');                         // ... and kept apart from the FM revision
    assert.ok(!JSON.stringify(j).includes('secret'));            // no auth material in the journal
});

// ---------- matrix 3: revision 0 -> new working ----------
test('3: released-only item: working sync is planned as unproven/delegated, release is blocked until a working version exists', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: '0' }]);
    const w = await svc.preview(REQ({ mode: 'WORKING_ONLY', targetRevision: undefined }));
    assert.ok(w.ops.some(o => o.type === 'PRESERVE_RELEASED' && o.labels[0] === '0'));
    const sync = w.ops.find(o => o.type === 'SYNC_WORKING');
    assert.ok(sync.unproven && sync.delegated && sync.action === 'NEW_VERSION_FROM_RELEASED');
    assert.ok(w.warnings.length === 1);
    const r = await svc.preview(REQ({ targetRevision: 'A' }));
    assert.strictEqual(r.blockers[0].code, 'NO_WORKING_VERSION');
});

// ---------- matrix 4: working -> A keeps 0 ----------
test('4: working -> release A keeps released revision 0 untouched', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: '0' }, { label: null }]);
    const r = await exec(svc, REQ({ targetRevision: 'A', ...APPROVED }));
    assert.strictEqual(r.status, 'RELEASED');
    assert.deepStrictEqual(r.readback.released.sort(), ['0', 'A']);
});

// ---------- matrix 5: re-sync without changes ----------
test('5: repeated release of the same revision is a NOOP without any write', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: '0' }, { label: 'A' }, { label: null }]);
    const r = await exec(svc, REQ({ targetRevision: 'A', ...APPROVED }));
    assert.strictEqual(r.status, 'NOOP');
    assert.strictEqual(fm.calls.puts.length, 0);
});

// ---------- matrix 6: invalid sequence ----------
test('6: invalid revision and skipped revision are BLOCK, nothing is written', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: '0' }, { label: null }]);
    for (const [target, code] of [['Z', 'INVALID_REVISION'], ['C', 'SKIP'], ['', 'INVALID_REVISION'], ['A</release>', 'INVALID_REVISION']]) {
        const r = await exec(svc, REQ({ targetRevision: target, ...APPROVED }));
        assert.strictEqual(r.status, 'BLOCK', target); assert.strictEqual(r.code, code, target);
    }
    fm.setItem('101', [{ label: null }]);
    const first = await exec(svc, REQ({ dmsId: '101', targetRevision: 'A', ...APPROVED }));
    assert.strictEqual(first.code, 'FIRST_REVISION');
    assert.strictEqual(fm.calls.puts.length, 0);
});

// ---------- matrix 7: no downgrade ----------
test('7: existing A -> 0 is a DOWNGRADE block and released revisions stay as they are', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: '0' }, { label: 'A' }, { label: null }]);
    const r = await exec(svc, REQ({ targetRevision: '0', ...APPROVED }));
    assert.strictEqual(r.status, 'NOOP');                         // 0 is already released
    fm.setItem('102', [{ label: 'A' }, { label: null }]);
    const d = await exec(svc, REQ({ dmsId: '102', targetRevision: '0', ...APPROVED }));
    assert.strictEqual(d.code, 'DOWNGRADE');
    assert.strictEqual(fm.calls.puts.length, 0);
});

// ---------- matrix 8: permissions ----------
test('8: missing or unreadable permissions are BLOCK', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: null }]);
    fm.setPermissions(['permission.shortname.view_items']);
    assert.strictEqual((await exec(svc, REQ({ ...APPROVED }))).code, 'PERMISSION_DENIED');
    fm.failPermissions = true;
    assert.strictEqual((await exec(svc, REQ({ ...APPROVED }))).code, 'PERMISSIONS_UNKNOWN');
    assert.strictEqual(fm.calls.puts.length, 0);
});

// ---------- gates ----------
test('gates: write disabled, missing approval, mirror unproven; preview never writes', async () => {
    const off = setup({}, { releaseWrites: false });
    off.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(off.svc, REQ({ ...APPROVED }))).status, 'WRITE_DISABLED');
    const on = setup();
    on.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(on.svc, REQ(), { confirm: undefined })).code, 'APPROVAL_REQUIRED');
    assert.strictEqual((await exec(on.svc, REQ({ confirm: 'yes', approvedBy: 'X Y' }))).code, 'APPROVAL_REQUIRED');
    assert.strictEqual((await exec(on.svc, REQ({ confirm: CONFIRM, approvedBy: '<script>' }))).code, 'APPROVAL_REQUIRED');
    assert.strictEqual((await on.svc.preview(REQ())).status, 'READY');
    assert.strictEqual((await on.svc.preview(REQ({ mode: 'MIRROR_RELEASE_AND_WORKING' }))).blockers[0].code, 'MIRROR_NOT_IMPLEMENTED');
    assert.strictEqual(on.fm.calls.puts.length + off.fm.calls.puts.length, 0);
});

test('state: a changed item invalidates the preview instead of silently releasing', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: null }]);
    const p = await svc.preview(REQ());
    fm.setItem('100', [{ label: null, id: '999' }]);               // other working version after the preview
    const r = await svc.execute(REQ({ confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken }));
    assert.strictEqual(r.code, 'STATE_CHANGED');
    assert.strictEqual(fm.calls.puts.length, 0);
});

test('concurrency: two parallel releases of the same item write exactly once', async () => {
    const { svc, fm } = setup({ putDelay: 15 });
    fm.setItem('100', [{ label: null }]);
    const rs = await Promise.all([exec(svc, REQ({ ...APPROVED })), exec(svc, REQ({ ...APPROVED }))]);
    assert.strictEqual(fm.calls.puts.length, 1);
    assert.deepStrictEqual(rs.map(r => r.status).sort(), ['BLOCK', 'RELEASED']);
});

test('readback: silent no-op or rewritten released revision is reported, never as success', async () => {
    const a = setup({ ignoreLabel: true });
    a.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(a.svc, REQ({ ...APPROVED }))).code, 'READBACK_MISMATCH');
    const b = setup({ breakReleased: true });
    b.fm.setItem('100', [{ label: '0' }, { label: null }]);
    const r = await exec(b.svc, REQ({ targetRevision: 'A', ...APPROVED }));
    assert.strictEqual(r.status, 'WRITE_UNVERIFIED');
    assert.strictEqual(b.journal.list(1)[0].result, 'WRITE_UNVERIFIED');
});

// ---------- matrix 10: batch ----------
test('10: partially failing batch yields one transparent result per item', async () => {
    const { svc, fm } = setup();
    fm.setItem('100', [{ label: null }]);                    // ok -> 0
    fm.setItem('101', [{ label: 'A' }, { label: null }]);    // downgrade -> BLOCK
    fm.setItem('102', [{ label: '0' }, { label: 'A' }, { label: null }]);   // already A -> NOOP
    const out = [];
    for (const id of ['100', '101', '102', '999']) {
        try { out.push([id, (await exec(svc, REQ({ dmsId: id, targetRevision: id === '102' ? 'A' : '0', ...APPROVED }))).status]); }
        catch (e) { out.push([id, 'ERROR']); }
    }
    assert.deepStrictEqual(out, [['100', 'RELEASED'], ['101', 'BLOCK'], ['102', 'NOOP'], ['999', 'NOOP']]);   // 999: item absent -> only the delegated working sync is planned, nothing released
});

// ---------- matrix 9: reference / purchased part without Vault item BOM entry ----------
test('9: reference/purchased parts missing in the Vault item BOM get an unambiguous supplement plan', () => {
    const plan = planReferenceSupplement({
        vaultName: 'PDMC', sourceType: 'FILE',
        vaultBomMasterIds: ['m1', 'm2'],
        designRefs: [
            { masterId: 'm2', partNumber: 'N-2', structure: 'Normal', parentMasterId: 'm0' },        // covered by connector
            { masterId: 'm3', partNumber: 'N-3', structure: 'Purchased', parentMasterId: 'm0' },     // missing -> CREATE
            { masterId: 'm3', partNumber: 'N-3', structure: 'Purchased', parentMasterId: 'm5' },     // same part, 2nd parent -> one item, two links
            { masterId: 'm4', partNumber: 'N-4', structure: 'Reference', parentMasterId: 'm0' },     // already in FM with identity -> LINK_EXISTING
            { masterId: 'm6', partNumber: 'N-6', structure: 'Reference', parentMasterId: 'm0' },     // number exists, identity differs -> REVIEW
            { masterId: 'm7', partNumber: 'N-7', structure: 'Phantom', parentMasterId: 'm0' },       // structure not included
        ],
        fmItems: [
            { dmsId: '900', partNumber: 'N-4', pdm: { PDM_VAULT_NAME: 'PDMC', PDM_SOURCE_TYPE: 'FILE', PDM_MASTER_ID: 'm4' } },
            { dmsId: '901', partNumber: 'N-6', pdm: {} },
        ],
    });
    const by = Object.fromEntries(plan.items.map(i => [i.masterId, i]));
    assert.strictEqual(by.m3.action, 'CREATE'); assert.deepStrictEqual(by.m3.parents.sort(), ['m0', 'm5']);
    assert.strictEqual(by.m4.action, 'LINK_EXISTING'); assert.strictEqual(by.m4.dmsId, '900');
    assert.strictEqual(by.m6.action, 'REVIEW_DUPLICATE_CANDIDATE'); assert.deepStrictEqual(by.m6.candidates, ['901']);
    assert.strictEqual(plan.items.length, 3);
    assert.deepStrictEqual(plan.skipped.map(s => s.reason).sort(), ['COVERED_BY_CONNECTOR', 'STRUCTURE_EXCLUDED']);
    assert.strictEqual(by.m3.key, 'PDMC|FILE|m3');
    assert.throws(() => planReferenceSupplement({ vaultBomMasterIds: [], designRefs: [], fmItems: [] }), /IDENTITY_CONFIG_REQUIRED/);
});

// ---------- authorization: the client can never grant itself the right to release ----------
test('authz: approvedBy is only a note; the FM session user must be on the server-side approver list', async () => {
    for (const user of ['stranger@example.com', null]) {
        const { fm, svc, journal } = setup({ user });
        fm.setItem('100', [{ label: null }]);
        const r = await exec(svc, REQ({ ...APPROVED, approvedBy: 'approver@example.com' }));   // claiming the approver's name changes nothing
        assert.strictEqual(r.status, 'FORBIDDEN'); assert.strictEqual(r.code, 'NOT_AUTHORIZED');
        assert.strictEqual(fm.calls.puts.length, 0);
        assert.strictEqual(journal.list()[0].actor, user); assert.strictEqual(journal.list()[0].claimedApprover, 'approver@example.com');
    }
    const empty = setup({}, { releaseApprovers: [] });   // fail closed when nobody is configured
    empty.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(empty.svc, REQ({ ...APPROVED }))).code, 'NOT_AUTHORIZED');
    const ok = setup();                                  // case-insensitive FM identity, no approvedBy note needed
    ok.fm.setItem('100', [{ label: null }]);
    const r = await exec(ok.svc, REQ({ confirm: CONFIRM }));
    assert.strictEqual(r.status, 'RELEASED'); assert.strictEqual(ok.journal.list()[0].actor, 'approver@example.com');
});

test('policy: without an explicit releaseTransition no proof is issued and execute refuses; other tenants do not apply', async () => {
    const noTr = setup({}, { policies: { default: { sequence: ['0', 'A'] }, tenants: {} } });
    noTr.fm.setItem('100', [{ label: null }]);
    const p = await noTr.svc.preview(REQ());
    assert.strictEqual(p.status, 'READY');                                                      // preview may still show the guess
    assert.strictEqual(p.canExecute, false); assert.strictEqual(p.notExecutableReason, 'POLICY_NOT_EXPLICIT'); assert.strictEqual(p.previewToken, undefined);
    assert.strictEqual((await exec(noTr.svc, REQ({ ...APPROVED }))).code, 'PREVIEW_REQUIRED');
    const other = setup({}, { policies: { default: { sequence: ['0', 'A'] }, tenants: { other: { releaseTransition: '10' } } } });
    other.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await other.svc.preview(REQ())).canExecute, false);
    assert.strictEqual(noTr.fm.calls.puts.length + other.fm.calls.puts.length, 0);
});
