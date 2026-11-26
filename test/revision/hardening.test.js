// Review round 3: unverified writes (readback failures, crash), durable state, working-content consistency,
// lock renewal, deployment checks, MIRROR can never execute.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const H = require('./helpers');
const { setup, restart, exec, REQ, CONFIRM, createShared, createFileStore, createAdapter, createRevisionService, createJournal } = H;

const retryIsBlocked = async (s) => {
    const puts = s.fm.calls.puts.length;
    const again = await exec(s.svc, REQ());
    assert.strictEqual(again.code, 'UNVERIFIED_PENDING'); assert.strictEqual(s.fm.calls.puts.length, puts);   // never a second PUT
};

// ---------- P0: successful PUT, unusable readback ----------
const readbackFails = (status) => { let done = false; return { failGet: (u, c) => { if (!done && /\/versions$/.test(u) && c.puts.length === 1) { done = true; return true; } return false; }, failGetStatus: status }; };
for (const [name, status] of [['timeout', undefined], ['HTTP 500', 500]]) {
    test('unverified: PUT succeeded, readback ' + name + ' -> WRITE_UNVERIFIED, item blocked, no blind retry', async () => {
        const s = setup(readbackFails(status)); s.fm.setItem('100', [{ label: null }]);
        const r = await exec(s.svc, REQ());
        assert.strictEqual(r.status, 'WRITE_UNVERIFIED'); assert.strictEqual(r.code, 'READBACK_FAILED');
        assert.strictEqual(s.fm.calls.puts.length, 1);
        assert.strictEqual(s.shared.unverified.get('1:100').reason, 'READBACK_FAILED');
        assert.ok(s.journal.list().some(e => e.result === 'WRITE_UNVERIFIED' && e.code === 'READBACK_FAILED'));
        assert.strictEqual(restart(s).unverified.get('1:100').reason, 'READBACK_FAILED');        // survives a restart
        // The release did happen. A later look proves it (target present, old revisions unchanged): confirmed without a second PUT.
        const again = await exec(s.svc, REQ());
        assert.strictEqual(again.code, 'EARLIER_RELEASE_VERIFIED'); assert.strictEqual(s.fm.calls.puts.length, 1);
        assert.strictEqual(s.shared.unverified.size, 0); assert.strictEqual(restart(s).unverified.size, 0);
    });
}

test('unverified: a rewritten released revision (RELEASED_REVISION_CHANGED) is never auto-cleared', async () => {
    const s = setup({ breakReleased: true }); s.fm.setItem('100', [{ label: '0', id: '1000' }, { label: null, id: '1001' }]);
    const r = await exec(s.svc, REQ({ targetRevision: 'A' }));
    assert.strictEqual(r.code, 'RELEASED_REVISION_CHANGED');
    const again = await exec(s.svc, REQ({ targetRevision: 'A' }));
    assert.notStrictEqual(again.code, 'EARLIER_RELEASE_VERIFIED'); assert.ok(s.shared.unverified.has('1:100')); assert.strictEqual(s.fm.calls.puts.length, 1);
});

test('unverified: the preview of a blocked item says so', async () => {
    const s = setup({ failPut: 'network' }); s.fm.setItem('100', [{ label: null }]);
    await exec(s.svc, REQ());
    const p = await s.svc.preview(REQ());
    assert.strictEqual(p.unverified.reason, 'PUT_AMBIGUOUS'); assert.ok(p.warnings.some(w => /unverified/.test(w)));
});

test('unverified: ambiguous PUT failure (network / 5xx) blocks, a definitive 4xx does not', async () => {
    for (const failPut of ['network', 502]) {
        const s = setup({ failPut }); s.fm.setItem('100', [{ label: null }]);
        assert.strictEqual((await exec(s.svc, REQ())).code, 'PUT_AMBIGUOUS'); await retryIsBlocked(s);
    }
    const s = setup({ failPut: 403 }); s.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(s.svc, REQ())).status, 'WRITE_FAILED');
    assert.strictEqual(s.shared.unverified.size, 0); assert.strictEqual(restart(s).unverified.size, 0);   // resolved as NOT_WRITTEN
});

test('crash: process killed between PUT and readback -> the item is blocked after the restart', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-crash-')), statePath = path.join(dir, 'state.jsonl');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'crashChild.js'), statePath], { encoding: 'utf8', timeout: 30000 });
    assert.ok(r.status !== 0 && !r.stdout.includes('SURVIVED'), 'child must have been killed: ' + r.status + ' ' + r.stdout + r.stderr);
    const lines = fs.readFileSync(statePath, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.deepStrictEqual(lines.map(l => l.t), ['CONSUMED', 'INTENT']);                          // intent was on disk before the PUT, nothing resolved it
    const shared = createShared({ store: createFileStore(statePath) });                           // restart (also takes over the dead process' instance lock)
    assert.strictEqual(shared.unverified.get('1:100').reason, 'INTERRUPTED');
    return (async () => {
        const fm = H.createFakeFm(); fm.setItem('100', [{ label: null }]);
        const svc = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: fm }), config: H.BASE_CONFIG(), journal: createJournal(), tenant: 't', shared });
        assert.strictEqual((await exec(svc, REQ())).code, 'UNVERIFIED_PENDING'); assert.strictEqual(fm.calls.puts.length, 0);
    })();
});

test('persistence: acknowledged retry with a fresh preview resolves the block durably; used proofs survive a restart with a fixed secret', async () => {
    const s = setup({ failPut: 'network' }); s.fm.setItem('100', [{ label: null }]);
    await exec(s.svc, REQ());
    await new Promise(r => setTimeout(r, 5));
    const re = restart(s);
    const fm2 = H.createFakeFm(); fm2.setItem('100', [{ label: null }]);
    const svc2 = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: fm2 }), config: s.config, journal: s.journal, tenant: 't', shared: re });
    const p = await svc2.preview(REQ());
    assert.strictEqual((await svc2.execute({ ...REQ(), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken })).code, 'UNVERIFIED_PENDING');
    const ack = await svc2.execute({ ...REQ(), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken, ackUnverified: true });
    assert.strictEqual(ack.status, 'RELEASED'); assert.strictEqual(restart(s).unverified.size, 0);

    // used proof, same secret, restart: PREVIEW_USED (not a second release)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-secret-')), sp = path.join(dir, 's.jsonl');
    const fm = H.createFakeFm(); fm.setItem('100', [{ label: null }]);
    const mk = () => createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: fm }), config: H.BASE_CONFIG(), journal: createJournal(), tenant: 't', shared: createShared({ secret: 'fixed-secret-value', store: createFileStore(sp) }) });
    const a = mk(); const pa = await a.preview(REQ());
    assert.strictEqual((await a.execute({ ...REQ(), confirm: CONFIRM, planId: pa.planId, previewToken: pa.previewToken })).status, 'RELEASED');
    fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await mk().execute({ ...REQ(), confirm: CONFIRM, planId: pa.planId, previewToken: pa.previewToken })).code, 'PREVIEW_USED');
    assert.strictEqual(fm.calls.puts.length, 1);
});

test('state store: durable store is mandatory, corrupt state and failing writes fail closed, no PUT', async () => {
    const s = setup(); s.fm.setItem('100', [{ label: null }]);
    const mem = createShared();                                                                  // memory store: previews only
    const svcMem = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: s.fm }), config: s.config, journal: s.journal, tenant: 't', shared: mem });
    const pm = await svcMem.preview(REQ());
    assert.strictEqual(pm.canExecute, false); assert.strictEqual(pm.notExecutableReason, 'STATE_STORE_REQUIRED');
    assert.strictEqual((await exec(svcMem, REQ())).code, 'STATE_STORE_REQUIRED');

    fs.appendFileSync(s.statePath, '{this is not json\n');                                       // corrupt line
    const bad = restart(s);
    const svcBad = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: s.fm }), config: s.config, journal: s.journal, tenant: 't', shared: bad });
    assert.strictEqual((await exec(svcBad, REQ())).code, 'STATE_STORE_FAILED');

    const t = setup(); t.fm.setItem('100', [{ label: null }]);
    const store = createFileStore(t.statePath); const failing = Object.assign({}, store, { append() { throw new Error('disk full'); } });
    const svcDisk = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: t.fm }), config: t.config, journal: t.journal, tenant: 't', shared: createShared({ store: failing }) });
    assert.strictEqual((await exec(svcDisk, REQ())).code, 'STATE_STORE_FAILED');                 // cannot persist the intent -> no PUT
    assert.strictEqual(t.fm.calls.puts.length, 0);
});

// ---------- P1: deployment ----------
test('deployment: the instance count must be declared and is cross-checked; a default is no proof', async () => {
    const none = setup({}, { instances: null }); none.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await none.svc.preview(REQ())).notExecutableReason, 'INSTANCES_NOT_DECLARED');
    assert.strictEqual((await exec(none.svc, REQ())).code, 'INSTANCES_NOT_DECLARED');
    const many = setup({}, { instances: 2 }); many.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(many.svc, REQ())).code, 'MULTI_INSTANCE_UNSUPPORTED');

    const old = process.env.NODE_APP_INSTANCE;                                                    // PM2 cluster worker
    process.env.NODE_APP_INSTANCE = '1';
    try { const c = setup(); c.fm.setItem('100', [{ label: null }]); assert.strictEqual((await exec(c.svc, REQ())).code, 'MULTI_PROCESS_DETECTED'); assert.strictEqual(c.fm.calls.puts.length, 0); }
    finally { if (old === undefined) delete process.env.NODE_APP_INSTANCE; else process.env.NODE_APP_INSTANCE = old; }

    // second process / host on the same state file
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-inst-')), sp = path.join(dir, 's.jsonl');
    fs.writeFileSync(sp + '.instance', JSON.stringify({ pid: 1, host: 'some-other-host', startedAt: 'x' }));
    const held = createShared({ store: createFileStore(sp) });
    assert.strictEqual(held.check().code, 'STATE_STORE_FAILED'); assert.match(held.check().message, /Another process or host/);
    fs.unlinkSync(sp + '.instance');
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;                                   // a pid that is gone, same host
    fs.writeFileSync(sp + '.instance', JSON.stringify({ pid: dead, host: os.hostname(), startedAt: 'x' }));
    assert.strictEqual(createShared({ store: createFileStore(sp) }).check().ok, true);            // stale lock is taken over
});

// ---------- P1: locking ----------
test('lock: a running release keeps its lock beyond the TTL; a lost lock makes the write unverified', async () => {
    const s = setup({ putDelay: 400 }, { lockTtlMs: 90 }); s.fm.setItem('100', [{ label: null }]);
    const p1 = await s.svc.preview(REQ()), p2 = await s.svc.preview(REQ());
    const first = s.svc.execute({ ...REQ(), confirm: CONFIRM, planId: p1.planId, previewToken: p1.previewToken });
    await new Promise(r => setTimeout(r, 250));                                                   // > 2x TTL while the PUT is still running
    const second = await s.svc.execute({ ...REQ(), confirm: CONFIRM, planId: p2.planId, previewToken: p2.previewToken });
    assert.strictEqual(second.code, 'CONCURRENT_UPDATE');
    assert.strictEqual((await first).status, 'RELEASED'); assert.strictEqual(s.fm.calls.puts.length, 1);

    const t = setup({ putDelay: 400 }, { lockTtlMs: 90, lockMaxHoldMs: 40 }); t.fm.setItem('100', [{ label: null }]);   // renewal capped: lock expires mid-release
    const r = await exec(t.svc, REQ());
    assert.strictEqual(r.status, 'WRITE_UNVERIFIED'); assert.strictEqual(r.code, 'LOCK_LOST');
    assert.ok(t.shared.unverified.has('1:100')); assert.strictEqual(t.fm.calls.puts.length, 1);
});

// ---------- P0: working-content consistency ----------
test('content: an edit of the working item after the preview blocks the release and shows up in a new preview', async () => {
    const s = setup(); s.fm.setItem('100', [{ label: null }]);
    const p = await s.svc.preview(REQ());
    assert.ok(p.content.fingerprint && p.content.lastModifiedOn);
    s.fm.touch('1000');                                                                          // somebody edits a field
    const r = await s.svc.execute({ ...REQ(), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken });
    assert.strictEqual(r.code, 'STATE_CHANGED'); assert.strictEqual(s.fm.calls.puts.length, 0);
    const p2 = await s.svc.preview(REQ());
    assert.notStrictEqual(p2.content.fingerprint, p.content.fingerprint); assert.notStrictEqual(p2.planId, p.planId);   // visible in the new preview
    assert.strictEqual((await s.svc.execute({ ...REQ(), confirm: CONFIRM, planId: p2.planId, previewToken: p2.previewToken })).status, 'RELEASED');
});

test('content: BOM changes count; an edit between the last check and the write is caught inside the lock', async () => {
    const s = setup(); s.fm.setItem('100', [{ label: null }]); s.fm.boms['1000'] = [{ edgeId: '1', child: '/api/v3/workspaces/2/items/5', quantity: 2 }];
    const p = await s.svc.preview(REQ()); assert.strictEqual(p.content.bomEdges, 1);
    s.fm.boms['1000'] = [{ edgeId: '1', child: '/api/v3/workspaces/2/items/5', quantity: 3 }];     // quantity edit
    assert.strictEqual((await s.svc.execute({ ...REQ(), confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken })).code, 'STATE_CHANGED');

    let n = 0; const t = setup(); t.fm.setItem('100', [{ label: null }]);
    const hooked = createAdapter({ tenantLink: 'x', headers: () => ({}), http: Object.assign(Object.create(t.fm), { get: (u) => { if (/\/items\/1000$/.test(u) && ++n === 3) t.fm.touch('1000'); return t.fm.get(u); } }) });
    const svc = createRevisionService({ adapter: hooked, config: t.config, journal: t.journal, tenant: 't', shared: t.shared });
    const r = await exec(svc, REQ());                                                             // reads: preview #1, execute #2, in-lock #3 (edited)
    assert.strictEqual(r.code, 'STATE_CHANGED'); assert.strictEqual(t.fm.calls.puts.length, 0);
});

test('content: unreadable content or BOM blocks (fail closed); policy.includeBom=false is the explicit opt-out', async () => {
    const a = setup({ failGet: (u) => /\/items\/1000$/.test(u) }); a.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await a.svc.preview(REQ())).blockers[0].code, 'CONTENT_UNREADABLE');
    assert.notStrictEqual((await exec(a.svc, REQ())).status, 'RELEASED'); assert.strictEqual(a.fm.calls.puts.length, 0);
    const b = setup({ bomStatus: 404 }); b.fm.setItem('100', [{ label: null }]);
    const pb = await b.svc.preview(REQ()); assert.strictEqual(pb.blockers[0].code, 'BOM_UNREADABLE'); assert.strictEqual(pb.canExecute, false);
    const c = setup({ bomStatus: 404 }, { policies: { default: { sequence: ['0', 'A'], releaseTransition: '10', includeBom: false }, tenants: {} } }); c.fm.setItem('100', [{ label: null }]);
    assert.strictEqual((await exec(c.svc, REQ())).status, 'RELEASED');
});

// ---------- MIRROR ----------
test('mirror: no configuration flag can make MIRROR_RELEASE_AND_WORKING executable', async () => {
    const s = setup({}, { mirrorProven: true }); s.fm.setItem('100', [{ label: null }]);        // a stale or hostile flag
    const p = await s.svc.preview(REQ({ mode: 'MIRROR_RELEASE_AND_WORKING' }));
    assert.strictEqual(p.status, 'BLOCK'); assert.strictEqual(p.blockers[0].code, 'MIRROR_NOT_IMPLEMENTED'); assert.strictEqual(p.canExecute, false); assert.strictEqual(p.previewToken, undefined);
    const r = await exec(s.svc, REQ({ mode: 'MIRROR_RELEASE_AND_WORKING' }));
    assert.strictEqual(r.code, 'MIRROR_NOT_IMPLEMENTED'); assert.strictEqual(s.fm.calls.puts.length, 0);
    // even a valid RELEASE proof cannot be replayed as MIRROR
    const ok = await s.svc.preview(REQ());
    const replay = await s.svc.execute({ ...REQ({ mode: 'MIRROR_RELEASE_AND_WORKING' }), confirm: CONFIRM, planId: ok.planId, previewToken: ok.previewToken });
    assert.notStrictEqual(replay.status, 'RELEASED'); assert.strictEqual(s.fm.calls.puts.length, 0);
});
