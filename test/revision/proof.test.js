// P0/P1 review findings: preview proof, batch safety, unverified writes, multi-instance, audit journal.
const { test } = require('node:test');
const assert = require('node:assert');
const { createFileStore, setup, asUser, REQ, exec, CONFIRM, createShared, createRevisionService, createAdapter } = require('./helpers');

test('proof: preview shows the concrete plan; execute needs previewToken AND planId; forged, foreign, expired and replayed proofs fail', async () => {
    const { svc, fm, config, journal } = setup();
    fm.setItem('100', [{ label: '0', id: '1000' }, { label: null, id: '1001' }]); fm.setItem('101', [{ label: null }]);
    const p = await svc.preview(REQ({ targetRevision: 'A' }));
    assert.strictEqual(p.status, 'READY'); assert.strictEqual(p.canExecute, true);
    assert.deepStrictEqual(p.existing.released, ['0']);                       // old revision
    const rel = p.ops.find(o => o.type === 'RELEASE');
    assert.deepStrictEqual([rel.label, rel.transitionId, rel.fromState, rel.toState], ['A', '10', 'Working', 'Released']);

    const base = REQ({ targetRevision: 'A', confirm: CONFIRM });
    const code = async (extra) => (await svc.execute({ ...base, ...extra })).code;
    assert.strictEqual(await code({}), 'PREVIEW_REQUIRED');
    assert.strictEqual(await code({ previewToken: p.previewToken }), 'PREVIEW_REQUIRED');   // planId is not optional
    assert.strictEqual(await code({ planId: p.planId }), 'PREVIEW_REQUIRED');
    assert.strictEqual(await code({ planId: p.planId, previewToken: p.previewToken + 'x' }), 'PREVIEW_INVALID');
    assert.strictEqual(await code({ planId: p.planId, previewToken: 'a.b' }), 'PREVIEW_INVALID');
    const forged = createShared({ secret: 'other' }).issue({ tenant: 't', actor: 'approver@example.com', mode: 'RELEASE_TO_TARGET', wsId: '1', dmsId: '100', rev: 'A', planId: p.planId }, 60000).token;
    assert.strictEqual(await code({ planId: p.planId, previewToken: forged }), 'PREVIEW_INVALID');
    // the proof of item 100 / revision A cannot release item 101 or run with another planId
    assert.strictEqual(await code({ dmsId: '101', targetRevision: '0', planId: p.planId, previewToken: p.previewToken }), 'PREVIEW_MISMATCH');
    assert.strictEqual(await code({ planId: '0123456789abcdef', previewToken: p.previewToken }), 'PREVIEW_MISMATCH');
    assert.strictEqual(fm.calls.puts.length, 0);

    const ok = await svc.execute({ ...base, planId: p.planId, previewToken: p.previewToken });
    assert.strictEqual(ok.status, 'RELEASED'); assert.strictEqual(fm.calls.puts.length, 1);
    fm.setItem('100', [{ label: '0', id: '1000' }, { label: null, id: '1001' }]);   // item is back in the previewed state
    assert.strictEqual(await code({ planId: p.planId, previewToken: p.previewToken }), 'PREVIEW_USED');
    assert.strictEqual(fm.calls.puts.length, 1);
    assert.ok(journal.list(50).some(e => e.result === 'PREVIEW_ISSUED' && e.actor === 'approver@example.com'));
});

test('proof: expires after the TTL', async () => {
    let t = 1000000;
    const s = setup(); s.fm.setItem('100', [{ label: null }]);
    const shared = createShared({ now: () => t, store: createFileStore(s.statePath) });
    const svc = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: s.fm }), config: s.config, journal: s.journal, tenant: 't', shared });
    const q = await svc.preview(REQ()); t += s.config.previewTtlMs || 600001; t += 1;
    assert.strictEqual((await svc.execute({ ...REQ(), confirm: CONFIRM, planId: q.planId, previewToken: q.previewToken })).code, 'PREVIEW_EXPIRED');
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('proof: bound to the user who previewed; users outside the approver list get no proof', async () => {
    const s = setup(); s.fm.setItem('100', [{ label: null }]);
    const p = await s.svc.preview(REQ());
    const other = asUser(s, 'other@example.com', Object.assign({}, s.config, { releaseApprovers: ['approver@example.com', 'other@example.com'] }));
    assert.strictEqual((await other.execute({ ...REQ(), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken })).code, 'PREVIEW_MISMATCH');
    const stranger = asUser(s, 'stranger@example.com');
    const pc = await stranger.preview(REQ());
    assert.strictEqual(pc.canExecute, false); assert.strictEqual(pc.notExecutableReason, 'NOT_AUTHORIZED'); assert.strictEqual(pc.previewToken, undefined);
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('batch: every item needs its own proof; changed or unpreviewed items are blocked, the rest is released', async () => {
    const { svc, fm } = setup();
    for (const id of ['201', '202', '203', '204']) fm.setItem(id, [{ label: null }]);
    const previews = {};
    for (const id of ['201', '202', '203']) previews[id] = await svc.preview(REQ({ dmsId: id }));   // 204 is never previewed
    fm.setItem('202', [{ label: null, id: '9999' }]);                                               // changed after its preview
    const out = {};
    for (const id of ['201', '202', '203', '204']) {
        const pv = previews[id];
        const r = await svc.execute(REQ({ dmsId: id, confirm: CONFIRM, planId: pv && pv.planId, previewToken: pv && pv.previewToken }));
        out[id] = r.code || r.status;
    }
    assert.deepStrictEqual(out, { 201: 'RELEASED', 202: 'STATE_CHANGED', 203: 'RELEASED', 204: 'PREVIEW_REQUIRED' });
    assert.deepStrictEqual(fm.calls.puts.map(x => /items\/(\d+)\//.exec(x.url)[1]).sort(), ['201', '203']);
    const replay = await svc.execute(REQ({ dmsId: '204', confirm: CONFIRM, planId: previews['201'].planId, previewToken: previews['201'].previewToken }));
    assert.strictEqual(replay.code, 'PREVIEW_MISMATCH');                                            // one proof is not a batch ticket
});

test('preview: WORKING_ONLY is no synchronization and never executable', async () => {
    const { svc, fm } = setup(); fm.setItem('100', [{ label: null }]);
    const p = await svc.preview(REQ({ mode: 'WORKING_ONLY' }));
    assert.strictEqual(p.canExecute, false); assert.match(p.notExecutableReason, /no synchronization/); assert.strictEqual(p.previewToken, undefined);
    assert.ok(p.ops.every(o => o.type !== 'RELEASE'));
    const r = await exec(svc, REQ({ mode: 'WORKING_ONLY' }));
    assert.notStrictEqual(r.status, 'RELEASED'); assert.strictEqual(fm.calls.puts.length, 0);
    const m = await svc.preview(REQ({ mode: 'MIRROR_RELEASE_AND_WORKING' }));                         // does not pretend to work
    assert.strictEqual(m.status, 'BLOCK'); assert.strictEqual(m.canExecute, false); assert.strictEqual(m.previewToken, undefined);
});

test('unverified: an unverified or ambiguous write is never retried blindly', async () => {
    for (const o of [{ ignoreLabel: true }, { failPut: 'network' }, { failPut: 500 }]) {
        const s = setup(o); s.fm.setItem('100', [{ label: null }]);
        const first = await exec(s.svc, REQ());
        assert.ok(['WRITE_UNVERIFIED', 'WRITE_FAILED'].includes(first.status), JSON.stringify(o));
        assert.strictEqual(s.fm.calls.puts.length, 1);
        assert.strictEqual((await exec(s.svc, REQ())).code, 'UNVERIFIED_PENDING');                    // fresh preview, no acknowledgement
        assert.strictEqual(s.fm.calls.puts.length, 1);

        const stale = await s.svc.preview(REQ());                                                     // proof issued BEFORE the incident...
        s.shared.unverified.set('1:100', { at: s.shared.now() + 60000, planId: 'x' });
        assert.strictEqual((await s.svc.execute(REQ({ confirm: CONFIRM, planId: stale.planId, previewToken: stale.previewToken, ackUnverified: true }))).code, 'UNVERIFIED_PENDING');
        assert.strictEqual(s.fm.calls.puts.length, 1);                                                // ...does not count, even with ack
        s.shared.unverified.set('1:100', { at: s.shared.now() - 1, planId: 'x' });
        const fresh = await s.svc.preview(REQ());
        await s.svc.execute(REQ({ confirm: CONFIRM, planId: fresh.planId, previewToken: fresh.previewToken, ackUnverified: true }));
        assert.strictEqual(s.fm.calls.puts.length, 2);                                                // fresh preview + explicit ack may retry
    }
    const client = setup({ failPut: 403 }); client.fm.setItem('100', [{ label: null }]);              // definitive 4xx: nothing written, no lock-out
    assert.strictEqual((await exec(client.svc, REQ())).status, 'WRITE_FAILED');
    assert.strictEqual(client.shared.unverified.size, 0);
});

test('multi-instance: release is refused while REVISION_INSTANCES > 1', async () => {
    const { svc, fm } = setup({}, { instances: 2 }); fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(svc, REQ())).code, 'MULTI_INSTANCE_UNSUPPORTED'); assert.strictEqual(fm.calls.puts.length, 0);
});

test('journal: auditors see all, approvers only their own entries, everybody else nothing; filters work', async () => {
    const s = setup({}, { releaseApprovers: ['approver@example.com', 'second@example.com'], auditReaders: ['auditor@example.com'] });
    s.fm.setItem('100', [{ label: null }]); s.fm.setItem('101', [{ label: null }]);
    assert.strictEqual((await exec(asUser(s, 'approver@example.com'), REQ({ dmsId: '100' }))).status, 'RELEASED');
    assert.strictEqual((await exec(asUser(s, 'second@example.com'), REQ({ dmsId: '101' }))).status, 'RELEASED');

    const own = await asUser(s, 'approver@example.com').readJournal({});
    assert.strictEqual(own.scope, 'OWN'); assert.ok(own.rows.length > 0 && own.rows.every(e => e.actor === 'approver@example.com'));
    assert.ok(!own.rows.some(e => e.target.dmsId === '101'));
    const all = await asUser(s, 'auditor@example.com').readJournal({});
    assert.strictEqual(all.scope, 'ALL'); assert.ok(all.rows.some(e => e.actor === 'second@example.com') && all.rows.some(e => e.actor === 'approver@example.com'));
    const f = await asUser(s, 'auditor@example.com').readJournal({ dmsId: '101', result: 'RELEASED' });
    assert.ok(f.rows.length === 1 && f.rows[0].target.dmsId === '101');
    for (const user of ['stranger@example.com', null]) assert.strictEqual((await asUser(s, user).readJournal({})).status, 'FORBIDDEN');
});
