#!/usr/bin/env node
// Read-only capture of the Fusion Manage API responses that the revision module depends on (docs/VAULT-FM-EVIDENCE.md).
// It performs GET requests only and refuses anything else. Nothing is created, updated or transitioned.
//
//   FM_TENANT=<tenant name> FM_TOKEN=<bearer token of a user with read access> \
//   node tools/revision-capture/fm-capture.js --ws 1 --item 100 [--raw captures/raw] [--fixture test/fixtures/live]
//
// Two strictly separated outputs:
//   RAW      (default captures/raw, git-ignored)  the full response with secrets and personal data removed. For LOCAL review only.
//                                                  It still contains the item's real content and must never be committed.
//   FIXTURE  (only with --fixture)                 SHAPE ONLY: structure, keys, technical ids, flags and revision labels survive; every other value
//                                                  is replaced by a type token. No customer content can be in it. A leak gate refuses to write a
//                                                  fixture that still contains an e-mail, a token, the tenant name or any non-technical text.
// The token comes from the environment only, is never written and never printed.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TENANT_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const ID_RE = /^\d{1,12}$/;
const SECRET_KEY = /token|authorization|password|secret|refresh|cookie|apikey|api_key/i;
const PERSON_KEY = /^(displayName|firstName|lastName|fullName|userName|userID|userId|email|emailAddress|createdBy|modifiedBy)$/;
const TECH_ID = /^[A-Z][A-Z0-9_]{1,60}$/;                         // field ids such as TITLE, PDM_MASTER_ID
const API_PATH = /^\/api\/[A-Za-z0-9_\/@.\-?=&]*$/;
const KEEP_STRING_KEYS = new Set(['version']);                    // revision labels
const ID_KEYS = new Set(['id', 'fieldId', '__self__', 'urn']);

const h = (s, salt) => crypto.createHash('sha256').update(salt + '|' + s).digest('hex').slice(0, 8);

// ---- RAW: removes secrets and personal data, keeps everything else (still real content!) ----
function anonymize(value, salt = 'capture', tenant = null, key = '') {
    if (Array.isArray(value)) return value.map(v => anonymize(v, salt, tenant, key));
    if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) {
            if (SECRET_KEY.test(k)) { out[k] = '<redacted>'; continue; }
            out[k] = anonymize(value[k], salt, tenant, k);
        }
        return out;
    }
    if (typeof value !== 'string') return value;
    if (SECRET_KEY.test(key)) return '<redacted>';
    if (/^[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/.test(value) || /^Bearer\s+\S+/i.test(value)) return '<redacted>';
    let s = value.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, m => 'user-' + h(m.toLowerCase(), salt) + '@example.invalid');
    if (tenant) s = s.split(tenant).join('tenant');
    if (PERSON_KEY.test(key) && !/@example\.invalid$/.test(s)) s = 'Person-' + h(s, salt);
    return s;
}

// ---- FIXTURE: shape only ----
function createShaper() {
    const seen = {};
    const small = (kind, id) => { const m = seen[kind] || (seen[kind] = new Map()); if (!m.has(id)) m.set(id, m.size + 1); return m.get(id); };
    // /api/v3/workspaces/12/items/345/versions -> /api/v3/workspaces/1/items/1001/versions (consistent, no real ids)
    const path_ = (p) => p.replace(/\/workspaces\/(\d+)/g, (_, id) => '/workspaces/' + small('ws', id))
        .replace(/\/items\/(\d+)/g, (_, id) => '/items/' + (1000 + small('item', id)))
        .replace(/\/transitions\/(\w+)/g, (_, id) => '/transitions/' + (10 + small('tr', id)))
        .replace(/rootId=\d+/g, (m) => 'rootId=' + (1000 + small('item', m.slice(7))));
    function shape(v, key = '') {
        if (Array.isArray(v)) return v.slice(0, 20).map(x => shape(x, key));
        if (v && typeof v === 'object') {
            const o = {};
            for (const k of Object.keys(v)) o[k] = SECRET_KEY.test(k) ? '<redacted>' : shape(v[k], k);
            return o;
        }
        if (v === null || typeof v === 'boolean') return v;                         // flags such as incrementRelease stay
        if (typeof v === 'number') return '<number>';
        if (typeof v !== 'string') return '<unknown>';
        if (KEEP_STRING_KEYS.has(key) && /^[A-Za-z0-9._-]{1,16}$/.test(v)) return v;
        if (API_PATH.test(v)) return path_(v);                                      // links and self references
        if (ID_KEYS.has(key) && TECH_ID.test(v.split('/').pop())) return v.split('/').pop();   // technical field id, no path
        return '<string>';
    }
    return shape;
}

// Throws when text still looks like content. Applied to every fixture before it is written.
function assertNoLeaks(text, { tenant = null, token = null } = {}) {
    const bad = [];
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) bad.push('an e-mail address');
    if (/Bearer\s+\S+/i.test(text) || /[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(text)) bad.push('a token');
    if (tenant && text.toLowerCase().includes(String(tenant).toLowerCase())) bad.push('the tenant name');
    if (token && text.includes(token)) bad.push('the access token');
    if (/autodeskplm360/i.test(text)) bad.push('a tenant host name');
    // every string value must be a placeholder, a normalized API path, a technical id or a revision label
    const strings = []; (function walk(x, k) { if (Array.isArray(x)) x.forEach(y => walk(y, k)); else if (x && typeof x === 'object') Object.keys(x).forEach(kk => walk(x[kk], kk)); else if (typeof x === 'string') strings.push([k, x]); })(safeParse(text), '');
    for (const [k, s] of strings) {
        const ok = /^<(string|number|redacted|unknown)>$/.test(s) || API_PATH.test(s) || TECH_ID.test(s) || (k === 'version' && /^[A-Za-z0-9._-]{1,16}$/.test(s)) || k === 'method' || k === 'capturedAt' || /^[A-Z]+$/.test(s);
        if (!ok) { bad.push('free text under "' + k + '"'); break; }
    }
    if (bad.length) throw new Error('FIXTURE_LEAK_GATE: refusing to write, it still contains ' + bad.join(', '));
}
function safeParse(t) { try { return JSON.parse(t); } catch (e) { return {}; } }

// The only requests this tool can make.
function assertReadOnly(method, url, tenantLink) {
    if (String(method).toUpperCase() !== 'GET') throw new Error('READ_ONLY: only GET is allowed, got ' + method);
    if (!String(url).startsWith(tenantLink + '/api/v3/')) throw new Error('READ_ONLY: URL outside ' + tenantLink + '/api/v3/');
}

function planRequests(ws, item) {
    const base = '/api/v3/workspaces/' + ws + '/items/' + item;
    return [
        { file: 'fm-user.json', path: '/api/v3/users/@me' },
        { file: 'fm-versions.json', path: base + '/versions' },
        { file: 'fm-permissions.json', path: base + '/users/@me/permissions' },
        { file: 'fm-transitions.json', path: '/api/v3/workspaces/' + ws + '/transitions', accept: 'application/vnd.autodesk.plm.transitions.bulk+json' },
    ];
}

async function main(argv, env, http) {
    const arg = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };
    const ws = arg('ws'), item = arg('item'), rawDir = arg('raw') || 'captures/raw', fixtureDir = arg('fixture');
    if (!ID_RE.test(String(ws)) || !ID_RE.test(String(item))) throw new Error('--ws and --item must be numeric');
    if (!TENANT_RE.test(env.FM_TENANT || '')) throw new Error('FM_TENANT must be the tenant name');
    if (!env.FM_TOKEN) throw new Error('FM_TOKEN is required (read-only use)');
    if (fixtureDir && path.resolve(fixtureDir) === path.resolve(rawDir)) throw new Error('--fixture must not be the raw directory');
    const tenantLink = 'https://' + env.FM_TENANT + '.autodeskplm360.net';
    // Set FM_CAPTURE_SALT to the same value for runs you want to compare (before/after a release or a resync); otherwise pseudonyms differ per run.
    const salt = env.FM_CAPTURE_SALT || crypto.randomBytes(8).toString('hex');
    const shape = createShaper();
    fs.mkdirSync(rawDir, { recursive: true });
    if (fixtureDir) fs.mkdirSync(fixtureDir, { recursive: true });
    const manifest = { capturedAt: new Date().toISOString(), ws: 'n', item: 'n', files: [], errors: [], rawDir: rawDir, fixtureDir: fixtureDir || null };

    async function get(file, p, accept) {
        const url = tenantLink + p;
        assertReadOnly('GET', url, tenantLink);
        try {
            const r = await http.get(url, { headers: { Authorization: 'Bearer ' + env.FM_TOKEN, Accept: accept || 'application/json', 'X-Tenant': env.FM_TENANT }, timeout: 30000 });
            const req = { method: 'GET', path: p.replace(env.FM_TENANT, 'tenant') };
            fs.writeFileSync(path.join(rawDir, file), JSON.stringify({ request: req, status: r.status, body: anonymize(r.data, salt, env.FM_TENANT) }, null, 2));
            if (fixtureDir) {
                const text = JSON.stringify({ request: { method: 'GET', path: shape(p) }, status: r.status, body: shape(r.data) }, null, 2);
                assertNoLeaks(text, { tenant: env.FM_TENANT, token: env.FM_TOKEN });
                fs.writeFileSync(path.join(fixtureDir, file), text);
            }
            manifest.files.push(file);
            return r.data;
        } catch (e) {
            if (/FIXTURE_LEAK_GATE/.test(e.message)) throw e;
            manifest.errors.push({ file, status: (e.response && e.response.status) || e.message });
            return null;
        }
    }

    let versions = null;
    for (const r of planRequests(ws, item)) { const d = await get(r.file, r.path, r.accept); if (r.file === 'fm-versions.json') versions = d; }
    const rows = ((versions && versions.versions) || []).filter(v => v.item && /^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(v.item.link));
    const pick = rows.filter(v => v.version == null).slice(0, 1).map(v => ['working', v]).concat(rows.filter(v => v.version != null).slice(0, 2).map(v => ['release-' + v.version, v]));
    for (const [name, v] of pick) {
        const id = v.item.link.split('/').pop();
        const safeName = String(name).replace(/[^A-Za-z0-9._-]/g, '_');
        await get('fm-item-' + safeName + '.json', v.item.link);
        await get('fm-bom-' + safeName + '.json', v.item.link + '/bom?depth=1&revisionBias=' + (v.version == null ? 'working' : 'release') + '&rootId=' + id, 'application/vnd.autodesk.plm.bom.bulk+json');
    }
    fs.writeFileSync(path.join(rawDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    return manifest;
}

module.exports = { anonymize, createShaper, assertNoLeaks, assertReadOnly, planRequests, main };

if (require.main === module) {
    main(process.argv.slice(2), process.env, require('axios')).then(m => console.log('captured ' + m.files.length + ' files, ' + m.errors.length + ' errors; raw (local only): ' + m.rawDir + (m.fixtureDir ? '; shape fixtures: ' + m.fixtureDir : '')))
        .catch(e => { console.error(e.message); process.exit(1); });
}
