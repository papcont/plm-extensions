// /data "Release Revision": the page logic that turns a read-only preview into proofs and logs the concrete plan.
// Only the pure helper functions of public/javascripts/admin/data.js are loaded, with a tiny jQuery stand-in.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'javascripts', 'admin', 'data.js'), 'utf8').replace(/\r\n/g, '\n');
function fn(name) {
    const i = SRC.indexOf('function ' + name + '(');
    assert.ok(i >= 0, name);
    const j = SRC.indexOf('\nfunction ', i + 1);
    return SRC.slice(i, j < 0 ? undefined : j);
}

function page(inputs) {
    const log = [];
    const $ = (sel) => ({
        val: () => inputs[sel] || '',
        text(t) { this.t = t; return this; },
        html() { return String(this.t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
    });
    const ctx = vm.createContext({ $, Date, Object, Promise, JSON, String, Number, log, addLogEntry: (t, type) => log.push([type, t]), revisionProofs: {} });
    vm.runInContext(['escapeHtml', 'revisionKey', 'revisionPayload', 'revisionValidProofCount', 'logRevisionResult'].map(fn).join('\n'), ctx);
    return { ctx, log };
}

const preview = (over) => ({
    error: false, url: '/revision/preview', params: { link: '/api/v3/workspaces/1/items/100', descriptor: 'P-<b>100</b>' },
    data: Object.assign({ status: 'READY', mode: 'RELEASE_TO_TARGET', targetRevision: 'A', planId: '0123456789abcdef', blockers: [],
        existing: { released: ['0'], working: { lifecycle: 'Working' } }, canExecute: true, previewToken: 'tok', previewExpiresAt: new Date(Date.now() + 60000).toISOString(),
        ops: [{ type: 'PRESERVE_RELEASED', labels: ['0'] }, { type: 'RELEASE', label: 'A', transitionId: '10', transitionName: 'Release', fromState: 'Working', toState: 'Released' }] }, over),
});

test('ui: the preview lists item, released revisions, target revision and transition, and keeps the proof', () => {
    const { ctx, log } = page({ '#select-revision-mode': 'RELEASE_TO_TARGET', '#input-perform-lifecycle-transition': 'A' });
    ctx.logRevisionResult(preview());
    const text = log.map(l => l[1]).join('\n');
    assert.match(text, /PREVIEW P-&lt;b&gt;100&lt;\/b&gt; \[READY\]/);          // descriptor is escaped
    assert.match(text, /released revisions \[0\]/); assert.match(text, /release A with transition "Release" \(#10: Working > Released\)/);
    const key = ctx.revisionKey('/api/v3/workspaces/1/items/100', 'RELEASE_TO_TARGET', 'A');
    assert.strictEqual(ctx.revisionProofs[key].previewToken, 'tok');
    assert.strictEqual(ctx.revisionValidProofCount('RELEASE_TO_TARGET', 'A'), 1);
    assert.strictEqual(ctx.revisionValidProofCount('RELEASE_TO_TARGET', 'B'), 0);       // other target revision: not previewed
    assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.revisionPayload({ link: 'l', descriptor: 'd' }))), { link: 'l', descriptor: 'd', mode: 'RELEASE_TO_TARGET', targetRevision: 'A' });
});

test('ui: an unverified earlier release is shown in the preview line', () => {
    const { ctx, log } = page({});
    ctx.logRevisionResult(preview({ unverified: { reason: 'READBACK_FAILED', since: 'x' } }));
    assert.match(log.map(l => l[1]).join('\n'), /UNVERIFIED earlier release: READBACK_FAILED/);
});

test('ui: items skipped for a missing preview are counted as failed, not successful', () => {
    assert.ok(/record\.revisionSkipped = true/.test(SRC));
    const comp = fn('genCompletionRequests');
    assert.ok(comp.includes('if(record.revisionSkipped)') && comp.includes('success = false;') && comp.indexOf('revisionSkipped') < comp.indexOf('for(let response of responses)'));
});

test('ui: no proof for blocked plans; an expired proof does not count; WORKING_ONLY says it does not synchronize', () => {
    const { ctx, log } = page({});
    ctx.logRevisionResult(preview({ status: 'BLOCK', canExecute: false, previewToken: undefined, notExecutableReason: 'PLAN_BLOCK', blockers: [{ code: 'DOWNGRADE' }] }));
    assert.strictEqual(ctx.revisionValidProofCount('RELEASE_TO_TARGET', 'A'), 0);
    assert.match(log.map(l => l[1]).join('\n'), /blocked: DOWNGRADE/);

    ctx.logRevisionResult(preview({ previewExpiresAt: new Date(Date.now() - 1000).toISOString() }));
    assert.strictEqual(ctx.revisionValidProofCount('RELEASE_TO_TARGET', 'A'), 0);

    const w = preview({ mode: 'WORKING_ONLY', status: 'NOOP_OR_DELEGATED', previewToken: undefined, canExecute: false, ops: [] });
    ctx.logRevisionResult(w);
    assert.match(log[log.length - 1][1], /NO synchronization and NO write/);
    assert.deepStrictEqual(Object.keys(ctx.revisionProofs).filter(k => k.includes('WORKING_ONLY')), []);
});

test('ui: Test Run Only only ever calls the preview endpoint; execute is sent only with a stored proof', () => {
    // static guard on the page source: the test-run branch must reference /revision/preview and never /revision/execute
    const gen = fn('genRequests');
    const testRunBranch = gen.slice(gen.indexOf('if((options.testRun) || stopped) {'), gen.indexOf('} else {', gen.indexOf('if((options.testRun) || stopped) {')));
    assert.ok(testRunBranch.includes("'/revision/preview'")); assert.ok(!testRunBranch.includes('/revision/execute'));
    const execBranch = gen.slice(gen.indexOf("run.actionId === 'perform-lifecycle-transition') {", gen.indexOf('} else {')));
    assert.ok(execBranch.includes('proof.previewToken') && execBranch.includes('proof.planId') && execBranch.includes('delete revisionProofs'));
    assert.ok(!SRC.includes('select-revision-preview'), 'the direct "Preview only = No" switch is gone');
});
