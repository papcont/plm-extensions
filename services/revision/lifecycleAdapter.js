// Fusion Manage API adapter for revision/lifecycle work. All HTTP goes through an injected client (axios-compatible),
// so tests run against a mock. Endpoints are exactly the ones the existing routes/plm.js uses.
//   GET  /api/v3/workspaces/{ws}/items/{id}/versions
//   GET  /api/v3/workspaces/{ws}/transitions                (Accept: ...transitions.bulk+json; lifecycle transitions of the workspace)
//   GET  /api/v3/workspaces/{ws}/items/{id}/users/@me/permissions
//   PUT  /api/rest/v1/workspaces/{ws}/items/{id}/lifecycles/transitions/{transitionId}   body <dmsVersionItem><release>X</release></dmsVersionItem>

const { normalizeVersions } = require('./versions');
const { LABEL_RE } = require('./policy');
const crypto = require('crypto');
const { extractFieldValues } = require('./vaultMapping');

const NUM_RE = /^\d{1,12}$/;
const TRANSITION_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LINK_RE = /^\/api\/v3\/workspaces\/\d{1,12}\/items\/(\d{1,12})$/;

// Stable JSON (sorted keys) so equal content always hashes equally.
function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
}
function strip(v, ignore) {
    if (Array.isArray(v)) return v.map(x => strip(x, ignore));
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (!ignore.includes(k)) o[k] = strip(v[k], ignore); return o; }
    return v;
}
function tagged(e, code) { e.revisionCode = code; return e; }

function xmlEscape(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function releaseBody(label) {
    if (!LABEL_RE.test(String(label))) throw new Error('INVALID_REVISION');
    return '<dmsVersionItem><release>' + xmlEscape(label) + '</release></dmsVersionItem>';
}

// headers: function returning the auth headers of the current session (never logged).
function createAdapter({ tenantLink, headers, http, timeoutMs = 30000 }) {
    const h = (extra) => Object.assign({}, headers(), extra || {});
    const opt = (extra) => ({ headers: h(extra), timeout: timeoutMs });   // every call has a timeout: a hung FM must not hold a lock forever
    const base = (ws, id) => tenantLink + '/api/v3/workspaces/' + ws + '/items/' + id;
    return {
        async getVersions(wsId, dmsId) {
            try {
                const r = await http.get(base(wsId, dmsId) + '/versions', opt());
                return normalizeVersions(r.data);
            } catch (e) {
                if (e.response && e.response.status === 404) return null;   // item does not exist
                throw e;
            }
        },
        async getWorkspaceTransitions(wsId) {
            const r = await http.get(tenantLink + '/api/v3/workspaces/' + wsId + '/transitions', opt({ Accept: 'application/vnd.autodesk.plm.transitions.bulk+json' }));
            return r.data === '' || r.data == null ? [] : r.data;
        },
        async getPermissions(wsId, dmsId) {
            try {
                const r = await http.get(base(wsId, dmsId) + '/users/@me/permissions', opt());
                // FM liefert { permissions: [...] } (wie routes/plm.js /permissions liest); eine bloße Liste bleibt erlaubt.
                const list = Array.isArray(r.data) ? r.data : (r.data && Array.isArray(r.data.permissions) ? r.data.permissions : []);
                return list.map(p => p.name);
            } catch (e) { return null; }
        },
        // Fingerprint of what a release would freeze: the working version's item data (all fields) and, optionally, its BOM.
        // Endpoints as used by routes/plm.js: GET {link} and GET {link}/bom?depth=&revisionBias=working (Accept ...bom.bulk+json).
        // FM exposes no content version or ETag for the working data that is proven here, so the content itself is hashed;
        // lastModifiedOn/lastModifiedBy (read by contents/item.js) are reported for the operator but not trusted alone.
        // Throws an error with .revisionCode CONTENT_UNREADABLE / BOM_UNREADABLE.
        async getWorkingContent(workingLink, { includeBom = true, bomDepth = 1, ignoreKeys = [], fieldIds = null } = {}) {
            const m = LINK_RE.exec(String(workingLink));
            if (!m) throw tagged(new Error('INVALID_LINK'), 'CONTENT_UNREADABLE');
            let item;
            try { item = (await http.get(tenantLink + workingLink, opt())).data; } catch (e) { throw tagged(e, 'CONTENT_UNREADABLE'); }
            if (!item || typeof item !== 'object') throw tagged(new Error('EMPTY_ITEM'), 'CONTENT_UNREADABLE');
            let edges = null;
            if (includeBom) {
                try {
                    const r = await http.get(tenantLink + workingLink + '/bom?depth=' + bomDepth + '&revisionBias=working&rootId=' + m[1], opt({ Accept: 'application/vnd.autodesk.plm.bom.bulk+json' }));
                    edges = (r.data && Array.isArray(r.data.edges)) ? r.data.edges : [];
                } catch (e) { throw tagged(e, 'BOM_UNREADABLE'); }
            }
            const bom = edges ? edges.map(x => canon(strip(x, ignoreKeys))).sort() : null;
            const fingerprint = crypto.createHash('sha256').update(canon({ item: strip(item, ignoreKeys), bom })).digest('hex').slice(0, 16);
            return { fingerprint, lastModifiedOn: item.lastModifiedOn || null, lastModifiedBy: (item.lastModifiedBy && item.lastModifiedBy.displayName) || null, bomEdges: edges ? edges.length : null, fields: fieldIds ? extractFieldValues(item, fieldIds) : undefined };
        },
        // Identity FM reports for the session token. null if unknown (callers must then fail closed).
        async getCurrentUser() {
            try {
                const r = await http.get(tenantLink + '/api/v3/users/@me', opt());
                const email = r.data && (r.data.email || r.data.userName);
                return email ? { email: String(email).toLowerCase() } : null;
            } catch (e) { return null; }
        },
        async putRelease(wsId, dmsId, transitionId, label) {
            if (!NUM_RE.test(String(wsId)) || !NUM_RE.test(String(dmsId)) || !TRANSITION_RE.test(String(transitionId))) throw new Error('INVALID_ID');
            const url = tenantLink + '/api/rest/v1/workspaces/' + wsId + '/items/' + dmsId + '/lifecycles/transitions/' + transitionId;
            return http.put(url, releaseBody(label), opt({ 'Content-Type': 'application/xml' }));
        },
    };
}

module.exports = { createAdapter, releaseBody, xmlEscape };
