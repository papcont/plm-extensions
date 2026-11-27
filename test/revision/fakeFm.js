// In-memory Fusion Manage stand-in for the revision tests (axios-compatible get/put). No network.
// Models only what the revision code reads/writes: versions, workspace lifecycle transitions, permissions, the release PUT.
// It is a MOCK of the API shape used by routes/plm.js and contents/item.js, not evidence of real tenant behaviour.

const TRANSITIONS = [
    { __self__: '/api/v3/workspaces/1/transitions/10', name: 'Release', fromState: { title: 'Working' }, toState: { title: 'Released' }, incrementRelease: true },   // MOCK: the real /transitions contract is OPEN
];

function createFakeFm(opts = {}) {
    const items = {};            // dmsId -> [version rows in API shape]
    const calls = { puts: [], gets: 0 };
    const perms = opts.permissions || ['permission.shortname.edit_items'];
    const transitions = opts.transitions || TRANSITIONS;
    let putDelay = opts.putDelay || 0;

    function row(dmsId, label, lifecycle) {
        return { item: { link: '/api/v3/workspaces/1/items/' + dmsId, title: 'Part ' + dmsId }, version: label, status: label == null ? 'Working' : 'Released',
            lifecycle: { title: lifecycle }, effectivity: { startDate: null } };
    }
    const content = {};          // item id -> item JSON returned by GET /items/{id} (fields, lastModifiedOn, ...)
    const boms = {};             // item id -> BOM edges returned by GET /items/{id}/bom
    const fake = {
        calls, content, boms,
        // Simulates an edit of the working item (changes the content, not the version/lifecycle data).
        touch(id) { const cur = fake.itemJson(id); content[id] = Object.assign({}, cur, { fields: cur.fields.filter(f => f.id !== 'TITLE').concat([{ id: 'TITLE', value: 'edited ' + Math.random() }]), lastModifiedOn: new Date().toISOString() }); },
        itemJson(id) { return content[id] || { id: String(id), fields: [{ id: 'TITLE', value: 'Part ' + id }], lastModifiedOn: '2026-01-01T00:00:00Z' }; },
        setItem(dmsId, spec) {   // spec: [{label|null}]
            items[dmsId] = spec.map((v, i) => row(v.id || (dmsId + '-' + i), v.label == null ? null : v.label, v.label == null ? 'Working' : 'Released'));
            items[dmsId].forEach((r, i) => { r.item.link = '/api/v3/workspaces/1/items/' + (spec[i].id || dmsId + '' + i); });
        },
        setPermissions(p) { perms.length = 0; perms.push(...p); },
        failPermissions: !!opts.failPermissions,
        async get(url) {
            calls.gets++;
            let m;
            if (opts.failGet && opts.failGet(url, calls)) { const e = new Error('GET failed'); if (opts.failGetStatus) e.response = { status: opts.failGetStatus }; throw e; }
            if ((m = /\/items\/(\d+)\/bom\?/.exec(url))) {
                if (opts.bomStatus) { const e = new Error('bom'); e.response = { status: opts.bomStatus }; throw e; }
                return { data: { edges: boms[m[1]] || [] } };
            }
            if ((m = /\/items\/(\d+)$/.exec(url))) return { data: fake.itemJson(m[1]) };
            if ((m = /\/items\/(\d+)\/versions$/.exec(url))) {
                if (!items[m[1]]) { const e = new Error('404'); e.response = { status: 404 }; throw e; }
                return { data: { versions: items[m[1]] } };
            }
            if (/\/workspaces\/\d+\/transitions$/.test(url)) return { data: transitions };
            if (/\/api\/v3\/users\/@me$/.test(url)) return { data: { email: opts.user === undefined ? 'Approver@Example.com' : opts.user } };
            if (/\/users\/@me\/permissions$/.test(url)) {
                if (fake.failPermissions) { const e = new Error('403'); e.response = { status: 403 }; throw e; }
                return { data: { permissions: perms.map(name => ({ name })) } };   // Form der echten FM-Antwort (live geprüft 27.11.2026)
            }
            throw new Error('unmocked GET ' + url);
        },
        async put(url, body, cfg) {
            const m = /\/items\/(\d+)\/lifecycles\/transitions\/([\w-]+)$/.exec(url);
            if (!m) throw new Error('unmocked PUT ' + url);
            calls.puts.push({ url, body, headers: cfg.headers });
            if (opts.failPut) { const e = new Error('put failed'); if (opts.failPut !== 'network') e.response = { status: opts.failPut }; throw e; }
            if (putDelay) await new Promise(r => setTimeout(r, putDelay));
            const rows = items[m[1]];
            const w = rows.find(r => r.version == null);
            const label = /<release>(.*)<\/release>/.exec(body)[1].replace(/&amp;/g, '&');
            if (opts.breakReleased) { rows.filter(r => r.version != null).forEach(r => { r.version = 'X'; }); }   // simulates an API that rewrites old revisions
            if (opts.ignoreLabel) return { status: 200 };                                                       // simulates a silent no-op
            w.version = label; w.status = 'Released'; w.lifecycle = { title: 'Released' };
            return { status: 200 };
        },
    };
    return fake;
}

module.exports = { createFakeFm, TRANSITIONS };
