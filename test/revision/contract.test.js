// Contract tests: (1) what the code assumes about the connector against the documented/static evidence,
// (2) the read-only capture tool, (3) any REAL anonymized FM responses in test/fixtures/live (none are committed yet: skipped, not faked).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_FIELD_MAP, extractFieldValues } = require('../../services/revision/vaultMapping');
const { normalizeVersions } = require('../../services/revision/versions');
const { resolvePolicy } = require('../../services/revision/policy');
const capture = require('../../tools/revision-capture/fm-capture');

const EVIDENCE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'evidence', 'connector-evidence.json'), 'utf8'));
const LIVE_DIR = path.join(__dirname, '..', 'fixtures', 'live');

test('contract: the identity fields the code reads are documented as required and exist in the connector', () => {
    const fm = resolvePolicy({ default: { sequence: ['0', 'A'] }, tenants: {} }, 't', 1).connector.fieldMap;
    assert.deepStrictEqual(fm, DEFAULT_FIELD_MAP);
    const observed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'evidence', 'live-ui-observation.json'), 'utf8'));
    for (const id of Object.values(fm)) assert.ok(EVIDENCE.docRequiredFmFields.includes(id) || observed.fmFieldsObserved.includes(id), id + ' must be a documented or live-observed connector field');
    // PDM_MASTER_ID, PDM_ITEM_VERSION, PDM_VAULT_NAME are also strings inside the connector; PDM_ITEM_ID is documented only (re-sync key)
    for (const id of [fm.masterId, fm.itemVersion, fm.vaultName]) assert.ok(EVIDENCE.binaryFieldNames.includes(id), id + ' not found in connector binaries');
    for (const id of [fm.revision, fm.status]) assert.ok(observed.fmFieldsObserved.includes(id) && !EVIDENCE.binaryFieldNames.includes(id), id + ' is live-observed only');
    assert.ok(!EVIDENCE.binaryFieldNames.includes(fm.itemId));
    assert.strictEqual(EVIDENCE.provenance.live, false);
});

test('contract: connector-written fields are found in the item JSON shapes the repo already consumes', () => {
    // shapes used by contents/item.js (sections[].fields[] with __self__ and value) and by this module's mock (fields[] with id): CODE-DERIVED, not live
    const viaSections = { sections: [{ fields: [{ __self__: '/api/v3/workspaces/1/views/1/fields/PDM_MASTER_ID', value: 'M1' }, { __self__: '/api/v3/workspaces/1/views/1/fields/PDM_ITEM_VERSION', value: 4 }] }] };
    const viaPlain = { fields: [{ id: 'PDM_MASTER_ID', value: 'M1' }, { id: 'PDM_ITEM_VERSION', value: { title: '4' } }] };
    for (const item of [viaSections, viaPlain]) {
        const f = extractFieldValues(item, DEFAULT_FIELD_MAP);
        assert.strictEqual(f.masterId, 'M1'); assert.ok(String(f.itemVersion) === '4');
    }
});

test('capture tool: RAW output strips secrets and personal data, and only GET is possible', () => {
    const raw = { token: 'abc', Authorization: 'Bearer xyz', createdBy: { displayName: 'Erika Mustermann', email: 'erika@firma.de', userID: 'erika' }, title: 'Part for firma tenant', link: '/api/v3/workspaces/1/items/5',
        nested: [{ refreshToken: 'r', note: 'mail erika@firma.de' }], jwt: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbb.cccccccccccccc' };
    const a = capture.anonymize(raw, 'salt', 'firma');
    const s = JSON.stringify(a);
    for (const leak of ['abc', 'xyz', 'Erika', 'Mustermann', 'firma.de', 'erika', 'aaaaaaaaaaaaaaaa']) assert.ok(!s.includes(leak), 'leaked ' + leak);
    assert.strictEqual(a.link, raw.link); assert.strictEqual(a.title, 'Part for tenant tenant');            // RAW keeps real content on purpose: never commit it
    assert.deepStrictEqual(capture.anonymize(raw, 'salt', 'firma'), a);
    const link = 'https://t.autodeskplm360.net';
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.throws(() => capture.assertReadOnly(m, link + '/api/v3/x', link), /READ_ONLY/);
    assert.throws(() => capture.assertReadOnly('GET', 'https://evil.example/api/v3/x', link), /READ_ONLY/);
    assert.throws(() => capture.assertReadOnly('GET', link + '/api/rest/v1/x', link), /READ_ONLY/);
    capture.assertReadOnly('GET', link + '/api/v3/workspaces/1/items/2/versions', link);
    assert.ok(capture.planRequests('1', '2').every(r => r.path.startsWith('/api/v3/')));
});

test('capture tool: FIXTURE output is shape only - structure, technical ids, flags and revision labels survive, content does not', () => {
    const item = { __self__: '/api/v3/workspaces/42/items/7777', title: 'Secret Pump Assembly', description: 'customer drawing 4711', createdBy: { displayName: 'Erika Mustermann', email: 'erika@firma.de' },
        lastModifiedOn: '2026-01-02T03:04:05Z', fields: [{ __self__: '/api/v3/workspaces/42/views/1/fields/PDM_MASTER_ID', value: 'MASTER-9981' }, { id: 'TITLE', value: 'Pump 4711' }, { id: 'Customer Order', value: 'ORDER 55' }, { id: 'WEIGHT', value: 12.5 }],
        versions: [{ version: null, item: { link: '/api/v3/workspaces/42/items/7777' } }, { version: 'A', item: { link: '/api/v3/workspaces/42/items/7770' } }], transition: { incrementRelease: true, name: 'Freigabe Kunde X', toState: { title: 'Serienfreigabe' } } };
    const shape = capture.createShaper();
    const out = shape(item), text = JSON.stringify(out);
    for (const leak of ['Secret Pump', '4711', 'Mustermann', 'firma', 'MASTER-9981', 'ORDER 55', 'Freigabe Kunde', 'Serienfreigabe', '12.5', '2026-01-02', '7777', '7770', '/42/']) assert.ok(!text.includes(leak), 'leaked ' + leak);
    assert.strictEqual(out.fields[0].__self__, '/api/v3/workspaces/1/views/1/fields/PDM_MASTER_ID'); assert.strictEqual(out.fields[0].value, '<string>'); assert.strictEqual(out.fields[3].value, '<number>');
    assert.strictEqual(out.fields[2].id, '<string>');                                                         // free-text field names are content, not technical ids
    assert.deepStrictEqual(out.versions.map(v => v.version), [null, 'A']); assert.strictEqual(out.transition.incrementRelease, true);
    assert.strictEqual(out.versions[0].item.link, out.__self__);                                              // ids are consistent after normalization
    assert.ok(/^\/api\/v3\/workspaces\/1\/items\/100\d$/.test(out.__self__));
    assert.doesNotThrow(() => capture.assertNoLeaks(JSON.stringify({ request: { method: 'GET', path: '/api/v3/workspaces/1/items/1001' }, status: 200, body: out }), { tenant: 'firma' }));
});

test('capture tool: the leak gate refuses anything that still looks like content', () => {
    const gate = (body, o) => capture.assertNoLeaks(JSON.stringify({ status: 200, body }), o);
    for (const bad of [{ title: 'Customer Pump' }, { mail: 'a@b.de' }, { x: 'Bearer abcdef' }, { h: 'https://acme.autodeskplm360.net/api' }, { note: 'acme' }]) assert.throws(() => gate(bad, { tenant: 'acme' }), /FIXTURE_LEAK_GATE/, JSON.stringify(bad));
    assert.throws(() => gate({ k: '<string>', t: 'SECRET-TOKEN-1' }, { token: 'SECRET-TOKEN-1' }), /FIXTURE_LEAK_GATE/);
    gate({ title: '<string>', n: '<number>', version: '0', link: '/api/v3/workspaces/1/items/1001', id: 'PDM_ITEM_ID', ok: true, none: null }, { tenant: 'acme' });
});

test('capture tool: end to end against a stub - raw and fixture outputs are separate, the fixture holds no content, the token is nowhere', async () => {
    const os = require('node:os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-')), raw = path.join(dir, 'raw'), fix = path.join(dir, 'fixture');
    const seen = [];
    const http = { get: async (url) => {
        seen.push(url);
        if (/\/versions$/.test(url)) return { status: 200, data: { versions: [{ item: { link: '/api/v3/workspaces/1/items/11' }, version: null }, { item: { link: '/api/v3/workspaces/1/items/10' }, version: '0' }] } };
        if (/\/users\/@me$/.test(url)) return { status: 200, data: { email: 'a@b.de', displayName: 'A B' } };
        if (/\/items\/1[01]$/.test(url)) return { status: 200, data: { title: 'Acme Gearbox 7', fields: [{ id: 'PDM_MASTER_ID', value: 'M-1' }] } };
        return { status: 200, data: { ok: true } };
    } };
    const m = await capture.main(['--ws', '1', '--item', '100', '--raw', raw, '--fixture', fix], { FM_TENANT: 'acme', FM_TOKEN: 'SECRET-TOKEN' }, http);
    assert.deepStrictEqual(m.errors, []);
    assert.ok(seen.every(u => u.startsWith('https://acme.autodeskplm360.net/api/v3/')));
    const read = (d) => fs.readdirSync(d).map(f => fs.readFileSync(path.join(d, f), 'utf8')).join('\n');
    assert.ok(!read(raw).includes('SECRET-TOKEN') && !read(raw).includes('a@b.de') && !read(raw).includes('acme'));
    assert.ok(read(raw).includes('Gearbox'));                                                                  // the raw capture is real content: local only
    const fixtures = read(fix);
    for (const leak of ['SECRET-TOKEN', 'a@b.de', 'acme', 'Acme', 'Gearbox', 'M-1', 'A B']) assert.ok(!fixtures.includes(leak), 'fixture leaked ' + leak);
    assert.ok(fixtures.includes('PDM_MASTER_ID') && fixtures.includes('"version": "0"'));
    assert.deepStrictEqual(fs.readdirSync(fix).filter(f => f === 'manifest.json'), []);                         // manifest stays with the raw files
    await assert.rejects(capture.main(['--ws', '1', '--item', '1', '--raw', raw, '--fixture', raw], { FM_TENANT: 'acme', FM_TOKEN: 't' }, http), /must not be the raw directory/);
    await assert.rejects(capture.main(['--ws', 'x', '--item', '1'], { FM_TENANT: 'acme', FM_TOKEN: 't' }, http), /numeric/);
    await assert.rejects(capture.main(['--ws', '1', '--item', '1'], { FM_TENANT: 'Bad Name', FM_TOKEN: 't' }, http), /tenant/);
});

test('repository hygiene: raw captures are git-ignored; committed live fixtures are shape only', () => {
    const root = path.join(__dirname, '..', '..');
    const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    assert.ok(/^\/captures\/$/m.test(ignore) && /^\/test\/fixtures\/live-raw\/$/m.test(ignore), '.gitignore must exclude the raw capture directories');
    for (const f of fs.existsSync(LIVE_DIR) ? fs.readdirSync(LIVE_DIR).filter(x => x.endsWith('.json')) : []) {
        assert.doesNotThrow(() => capture.assertNoLeaks(fs.readFileSync(path.join(LIVE_DIR, f), 'utf8')), f + ' is not shape-only');
    }
});

// ---- real captures, when somebody has run tools/revision-capture/fm-capture.js and committed the reviewed output ----
const liveFiles = fs.existsSync(LIVE_DIR) ? fs.readdirSync(LIVE_DIR).filter(f => f.endsWith('.json') && f !== 'manifest.json') : [];
const live = (f) => JSON.parse(fs.readFileSync(path.join(LIVE_DIR, f), 'utf8'));
const opts = liveFiles.length ? {} : { skip: 'no real FM captures committed yet (test/fixtures/live); run tools/revision-capture/fm-capture.js against a test tenant' };

test('live contract: GET /versions has a working version or releases with item links', opts, () => {
    const body = live('fm-versions.json').body;
    const n = normalizeVersions(body);
    assert.ok(n.all.length > 0 && n.all.every(v => /^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(v.link)));
    assert.ok(n.workingCount <= 1);
});
test('live contract: workspace transitions expose __self__ and fromState.title', opts, () => {
    const body = live('fm-transitions.json').body;
    assert.ok(Array.isArray(body) && body.length > 0);
    for (const t of body) { assert.ok(t.__self__ && t.fromState && t.fromState.title); }
});
test('live contract: permissions are {name} entries and the user has an email', opts, () => {
    const b = live('fm-permissions.json').body, p = Array.isArray(b) ? b : b.permissions, u = live('fm-user.json').body;
    assert.ok(Array.isArray(p) && p.every(x => typeof x.name === 'string')); assert.ok(u.email || u.userName);
});
test('live contract: connector identity fields are present in the working item', opts, () => {
    const f = extractFieldValues(live('fm-item-working.json').body, DEFAULT_FIELD_MAP);
    for (const k of ['masterId', 'itemVersion', 'vaultName']) assert.ok(f[k] != null, k + ' missing: fieldMap or connector assumption is wrong');
});
test('live contract: BOM responses have edges', opts, () => {
    for (const f of liveFiles.filter(x => x.startsWith('fm-bom-'))) assert.ok(Array.isArray(live(f).body.edges), f);
});
