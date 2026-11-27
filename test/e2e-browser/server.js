// Browser E2E harness for the /data "Release Revision" action. LOCALHOST ONLY, no real tenant, no credentials.
// Real: views/admin/data.pug, routes/landing.js, routes/revision.js + services/revision/*.
// Mocked: Fusion Manage (test/revision/fakeFm.js) and the /plm/* + /services/* endpoints the /data page needs on load.
// Run: node test/e2e-browser/server.js   (PORT=3999 to pin the port; default = free port)

const express = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const root = path.join(__dirname, '..', '..');

const config = require(path.join(root, 'services/revision/config'));
const { createShared } = require(path.join(root, 'services/revision/shared'));
const { createFileStore } = require(path.join(root, 'services/revision/stateStore'));
const { createFakeFm } = require('../revision/fakeFm');
const settings = require(path.join(root, 'settings.js'));

Object.assign(config, {
    releaseWrites: true, releaseApprovers: ['approver@example.com'], auditReaders: ['approver@example.com'], instances: 1,
    policies: { default: { sequence: ['0', 'A', 'B'], releaseTransition: '10' }, tenants: {} },
});

// ---- FM mock -------------------------------------------------------------------------------------------------------
// dmsId -> working item id (content edits via touch(workingId)).  401/402 releasable, 403 edited between preview and
// execute, 404 readback fails once after the PUT, 405 already released '0'.
const WORKING = { 401: '4011', 402: '4021', 403: '4031', 404: '4041', 405: '4051' };
let readback404 = true;   // armed: the next versions GET for 404 after its PUT fails once
let inState = false;
const fm = createFakeFm({
    failGet: (url, calls) => {
        if (readback404 && !inState && /\/items\/404\/versions$/.test(url) && calls.puts.some(p => /\/items\/(404|4041)\//.test(p.url))) { readback404 = false; return true; }
        return false;
    },
});
function buildItems() {
    for (const k of Object.keys(fm.content)) delete fm.content[k];
    fm.calls.puts.length = 0;
    readback404 = true;
    for (const id of [401, 402, 403, 404]) fm.setItem(String(id), [{ label: null, id: WORKING[id] }]);
    fm.setItem('405', [{ label: '0', id: '4050' }, { label: null, id: WORKING[405] }]);
}
buildItems();

const router = require(path.join(root, 'routes/revision.js'));
router._setHttp(fm);
function newShared() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rev-e2e-'));
    router._setShared(createShared({ store: createFileStore(path.join(dir, 'state.jsonl')) }));
}
newShared();

// ---- app -----------------------------------------------------------------------------------------------------------
const app = express();
app.locals.clientId = 'mockclientid'; app.locals.redirectUri = 'http://localhost/callback';
app.locals.tenant = 't'; app.locals.tenantLink = 'https://t.example';
app.locals.defaultTheme = 'dark'; app.locals.debugMode = false; app.locals.fusionConnected = false;
app.locals.vaultGatewayLink = ''; app.locals.vaultName = '';
app.locals.common = settings.common; app.locals.applications = settings.applications; app.locals.menu = settings.menu;
app.locals.server = settings.server; app.locals.chrome = settings.chrome; app.locals.colors = settings.colors;
app.set('views', path.join(root, 'views'));
app.set('view engine', 'pug');

const session = { headers: { token: 'x', Authorization: 'Bearer x', expires: Date.now() + 1e9 }, cache: [] };
app.use((req, res, next) => { req.session = session; next(); });
app.use(express.static(path.join(root, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// test controls
app.get('/__test/state', (req, res) => {
    const items = {};
    inState = true;   // reading through fm.get must not consume the armed readback failure
    Promise.all([401, 402, 403, 404, 405].map(id => fm.get('/api/v3/workspaces/1/items/' + id + '/versions').then(r => { items[id] = r.data.versions.filter(v => v.version != null).map(v => v.version); }, () => { items[id] = 'ERR'; })))
        .then(() => { inState = false; res.json({ puts: fm.calls.puts.length, items }); });
});
app.post('/__test/touch', (req, res) => { fm.touch(String(req.query.id)); res.json({ touched: req.query.id }); });
app.post('/__test/reset', (req, res) => { buildItems(); newShared(); res.json({ reset: true }); });

// canned /plm and /services (envelope as routes/plm.js sendResponse)
const WS = '/api/v3/workspaces/1';
const ok = (req, data) => ({ params: Object.keys(req.body || {}).length ? req.body : req.query, url: req.url, data, status: '', error: false, message: '' });
const canned = {
    '/plm/groups-assigned': [{ shortName: 'Administration [SYSTEM]', __self__: '/api/v3/groups/1' }],
    '/plm/me': { displayName: 'Approver', email: 'approver@example.com', fullName: 'Test Approver', userId: 'u1', userNumber: '1', groups: [{ shortName: 'Administration [SYSTEM]' }] },
    '/plm/workspaces': { items: [{ title: 'Test Parts', link: WS }] },
    '/plm/users': { items: [{ displayName: 'Approver', userId: 'u1', loginName: 'approver@example.com' }] },
    '/plm/groups': { items: [{ shortName: 'Group A', __self__: '/api/v3/groups/2' }] },
    '/plm/workspace': { type: '/api/v3/workspaces/types/6', title: 'Test Parts' },
    '/plm/permissions': [{ name: 'permission.shortname.edit_items' }, { name: 'permission.shortname.view_bom' }],
    '/plm/sections': [], '/plm/fields': [],
    '/plm/workspace-scripts': { scripts: [] }, '/plm/workspace-workflow-states': { states: [] },
    '/plm/tableaus': [], '/plm/workspace-workflow-transitions': [],
    '/plm/workspace-lifecycle-transitions': [{ __self__: WS + '/transitions/10', name: 'Release', fromState: { title: 'Working' }, toState: { title: 'Released' } }],
};
for (const [p, d] of Object.entries(canned)) app.all(p, (req, res) => res.json(ok(req, d)));
app.get('/services/storage/folders', (req, res) => res.json({ folders: [] }));

const SEARCH_IDS = [401, 402, 403, 404, 405];
app.post('/plm/search', (req, res) => {
    const page = parseInt(req.body.page || req.body.pageNo || 1, 10);
    const all = SEARCH_IDS.map(id => ({ dmsId: id, fields: { entry: [{ fieldData: { value: 'TEST-' + String(id - 400).padStart(4, '0') } }] } }));
    const items = page > 1 ? [] : (parseInt(req.body.pageSize, 10) === 1 ? all.slice(0, 1) : all);
    res.json(ok(req, { totalResultCount: SEARCH_IDS.length, items }));
});

app.use('/revision', router);
app.use('/', require(path.join(root, 'routes/landing.js')));

const port = parseInt(process.env.PORT, 10) || 0;
const server = app.listen(port, '127.0.0.1', () => console.log('E2E harness: http://127.0.0.1:' + server.address().port + '/data'));
