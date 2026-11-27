// Vault <-> Fusion Manage revision handling, kept apart on purpose: a Vault revision is never an FM revision.
// Pure functions, no I/O. The Autodesk Vault Connector remains the primary synchronization (it creates/updates the FM working item);
// this module only (a) maps a Vault revision label to the FM release label by a configurable policy, (b) checks that the connector's
// result is what the release is about to freeze, and (c) reports how the Vault revision history relates to the FM releases.
//
// Policy block (per tenant/workspace, see policy.js):
//   revisionMapping : null | { type: 'identity' }
//                          | { type: 'table',   table: { '<vault label>': '<fm label>' } }
//                          | { type: 'ordinal', vaultSequence: ['1','2','3'] }   // i-th Vault label -> i-th FM label of policy.sequence
//   vaultReleasedStates : Vault lifecycle states that count as released (default ['Released'])
//   connector.fieldMap  : FM field ids written by the connector (defaults PDM_MASTER_ID, PDM_ITEM_VERSION, PDM_VAULT_NAME)
//
// UNPROVEN until read from a connector-created item in a test tenant: that the connector fills exactly these fields and in which
// response shape FM returns them (extractFieldValues is tolerant: it looks for {id|fieldId|__self__ tail, value}).

const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
// Vault revisions may also be "-" or empty-like markers; keep them as plain strings but bounded.
const VAULT_LABEL_RE = /^[A-Za-z0-9._-]{1,16}$/;

// PDM_ITEM_ID is documented as required in the connector's FM workspace (re-syncs match on it); PDM_MASTER_ID is checked by the connector itself.
// sourceType/sourceId (PDM_SOURCE_TYPE/PDM_SOURCE_ID) are documented and present in the connector, but their meaning is OPEN; they are only compared when
// the policy sets connector.requireSourceIdentity.
const DEFAULT_FIELD_MAP = { masterId: 'PDM_MASTER_ID', itemId: 'PDM_ITEM_ID', itemVersion: 'PDM_ITEM_VERSION', vaultName: 'PDM_VAULT_NAME', sourceType: 'PDM_SOURCE_TYPE', sourceId: 'PDM_SOURCE_ID',
    // observed live (UI) as connector-written fields: the Vault revision LABEL and the Vault lifecycle state NAME travel as plain FM fields
    revision: 'PDM_ITEM_REVISION', status: 'PDM_STATUS_NAME' };

// Validates the mapping part of a policy (called by normalizePolicy). Throws POLICY_INVALID.
function normalizeMapping(raw, sequence) {
    if (raw == null) return null;
    const bad = (m) => { throw new Error('POLICY_INVALID: revisionMapping ' + m); };
    if (raw.type === 'identity') return { type: 'identity' };
    if (raw.type === 'table') {
        const table = {};
        for (const [k, v] of Object.entries(raw.table || {})) {
            if (!VAULT_LABEL_RE.test(k)) bad('bad Vault label ' + JSON.stringify(k));
            if (!sequence.includes(String(v))) bad('FM label ' + JSON.stringify(v) + ' is not in the sequence');
            table[k] = String(v);
        }
        if (!Object.keys(table).length) bad('table is empty');
        return { type: 'table', table };
    }
    if (raw.type === 'ordinal') {
        const vs = (raw.vaultSequence || []).map(String);
        if (!vs.length || vs.length > sequence.length) bad('vaultSequence must have 1..' + sequence.length + ' labels');
        if (new Set(vs).size !== vs.length || vs.some(l => !VAULT_LABEL_RE.test(l))) bad('vaultSequence has duplicate or invalid labels');
        return { type: 'ordinal', vaultSequence: vs };
    }
    return bad('type must be identity, table or ordinal');
}

// The single normalization used for EVERY identity comparison (claims against Vault facts, Vault against FM fields):
//   vaultName  : case-insensitive (observed: FM 'Vault', Vault 'vault')
//   sourceType : product family before ':' (observed: 'Adsk.Vault:<build>')
//   all others : exact string
function normalizeIdentity(key, value) {
    const s = String(value);
    if (key === 'sourceType') return s.split(':')[0];
    if (key === 'vaultName') return s.toLowerCase();
    return s;
}

// Vault label -> FM label by policy. { ok, fmLabel, rule } | { ok:false, code, message }
function mapRevision(policy, vaultRevision) {
    const v = vaultRevision == null ? '' : String(vaultRevision);
    if (!VAULT_LABEL_RE.test(v)) return { ok: false, code: 'UNMAPPED_VAULT_REVISION', message: 'Vault revision ' + JSON.stringify(v) + ' is not a valid label' };
    const m = policy.revisionMapping;
    let fm = null, rule;
    if (!m || m.type === 'identity') { fm = LABEL_RE.test(v) ? v : null; rule = 'identity'; }
    else if (m.type === 'table') { fm = Object.prototype.hasOwnProperty.call(m.table, v) ? m.table[v] : null; rule = 'table'; }
    else if (m.type === 'ordinal') { const i = m.vaultSequence.indexOf(v); fm = i >= 0 ? policy.sequence[i] : null; rule = 'ordinal'; }
    if (fm == null) return { ok: false, code: 'UNMAPPED_VAULT_REVISION', message: 'Vault revision ' + JSON.stringify(v) + ' has no FM revision in the mapping policy (' + rule + ')' };
    return { ok: true, fmLabel: fm, rule };
}

// FM revision to release, derived from the Vault side. An explicit targetRevision must agree with the mapping.
function deriveTarget(policy, vault, targetRevision) {
    const blockers = [];
    const m = mapRevision(policy, vault.revision);
    if (!m.ok) { blockers.push({ code: m.code, message: m.message }); return { blockers, mapping: { vaultRevision: vault.revision == null ? null : String(vault.revision), fmLabel: null } }; }
    const mapping = { vaultRevision: String(vault.revision), fmLabel: m.fmLabel, rule: m.rule };
    if (targetRevision != null && String(targetRevision) !== m.fmLabel)
        blockers.push({ code: 'MAPPING_MISMATCH', message: 'targetRevision ' + JSON.stringify(String(targetRevision)) + ' does not match the mapping of Vault revision ' + vault.revision + ' (' + m.fmLabel + ')' });
    return { targetRevision: m.fmLabel, mapping, blockers };
}

// The release freezes the FM working item. Is it the item the connector created for THIS Vault item, at THIS Vault state?
// fmFields: { masterId, itemVersion, vaultName } read from the working item (undefined = field not found).
function checkConnectorSync(policy, vault, fmFields) {
    const blockers = [], b = (code, message) => blockers.push({ code, message });
    const fields = fmFields || {};
    const fieldMap = policy.connector.fieldMap;
    const states = policy.vaultReleasedStates || ['Released'];
    if (vault.lifecycleState == null) b('VAULT_STATE_UNKNOWN', 'The Vault lifecycle state is unknown');
    else if (!states.includes(String(vault.lifecycleState))) b('VAULT_NOT_RELEASED', 'The Vault item is in state ' + JSON.stringify(vault.lifecycleState) + ', not one of ' + states.join(', '));

    // Identity: every required characteristic must exist on BOTH sides and be equal. A missing value is never "fine".
    const empty = (x) => x == null || x === '';
    const missing = [];
    for (const k of policy.connector.requireIdentity) {
        if (empty(vault[k])) { missing.push('Vault ' + k); continue; }
        if (empty(fields[k])) { missing.push('FM ' + fieldMap[k]); continue; }
        if (normalizeIdentity(k, vault[k]) !== normalizeIdentity(k, fields[k])) b('IDENTITY_MISMATCH', 'FM ' + fieldMap[k] + ' is ' + JSON.stringify(String(fields[k])) + ' but Vault ' + k + ' is ' + JSON.stringify(String(vault[k])));
    }
    if (empty(vault.itemVersion)) missing.push('Vault itemVersion'); else if (empty(fields.itemVersion)) missing.push('FM ' + fieldMap.itemVersion);
    if (missing.length) b('CONNECTOR_IDENTITY_MISSING', 'The connector identity cannot be established, missing: ' + missing.join(', ') + ' (not created by the connector, or the field map is wrong)');

    // Extra sync evidence when the connector fields exist: the Vault revision label and the Vault state name must match what the connector wrote.
    if (!empty(fields.revision) && !empty(vault.revision) && String(fields.revision) !== String(vault.revision))
        b('CONNECTOR_NOT_SYNCED', 'FM ' + fieldMap.revision + ' is ' + JSON.stringify(String(fields.revision)) + ' but the Vault revision is ' + JSON.stringify(String(vault.revision)));
    if (!empty(fields.status) && !empty(vault.lifecycleState) && String(fields.status) !== String(vault.lifecycleState))
        b('CONNECTOR_NOT_SYNCED', 'FM ' + fieldMap.status + ' is ' + JSON.stringify(String(fields.status)) + ' but the Vault state is ' + JSON.stringify(String(vault.lifecycleState)));
    if (!empty(vault.itemVersion) && !empty(fields.itemVersion)) {
        const a = Number(fields.itemVersion), c = Number(vault.itemVersion);
        const same = Number.isFinite(a) && Number.isFinite(c) ? a === c : String(fields.itemVersion) === String(vault.itemVersion);
        if (!same) b('CONNECTOR_NOT_SYNCED', 'The FM working item is at Vault item version ' + fields.itemVersion + ', Vault is at ' + vault.itemVersion + '; wait for the connector');
    }
    return blockers;
}

// How the Vault revision history relates to the FM releases. Read-only report: this module cannot create historic FM revisions.
function compareHistory(policy, vaultHistory, fmReleased) {
    const rows = [], mapped = new Set();
    for (const v of vaultHistory || []) {
        const m = mapRevision(policy, v);
        if (!m.ok) { rows.push({ vault: String(v), fm: null, status: 'UNMAPPED' }); continue; }
        mapped.add(m.fmLabel);
        rows.push({ vault: String(v), fm: m.fmLabel, status: fmReleased.includes(m.fmLabel) ? 'PRESENT' : 'MISSING_IN_FM' });
    }
    return { rows, onlyInFm: fmReleased.filter(l => !mapped.has(l)), missingInFm: rows.filter(r => r.status === 'MISSING_IN_FM').map(r => r.fm) };
}

// Which of the values a client claimed differ from what the server read from Vault.
function compareClaims(claims, facts) {
    return ['masterId', 'vaultName', 'number', 'revision', 'lifecycleState', 'itemVersion', 'itemId', 'sourceType', 'sourceId']
        .filter(k => claims[k] != null && (facts[k] == null || normalizeIdentity(k, claims[k]) !== normalizeIdentity(k, facts[k])));
}

// Reads connector-written values out of an FM item JSON (shape tolerant, see header). ids: { masterId:'PDM_MASTER_ID', ... }
function extractFieldValues(item, ids) {
    const want = new Map(Object.entries(ids || {}).map(([logical, id]) => [id, logical]));
    const found = {};
    (function walk(o, depth) {
        if (!o || typeof o !== 'object' || depth > 8) return;
        if (Array.isArray(o)) { o.forEach(x => walk(x, depth + 1)); return; }
        const tail = (s) => (s == null ? null : String(s).split('/').pop());
        const id = [tail(o.id), tail(o.fieldId), tail(o.__self__), tail(o.urn)].find(t => t && want.has(t));
        if (id && 'value' in o) {
            const v = o.value;
            found[want.get(id)] = (v && typeof v === 'object') ? (v.title != null ? v.title : (v.displayValue != null ? v.displayValue : (v.link != null ? v.link : null))) : v;
        }
        for (const k of Object.keys(o)) walk(o[k], depth + 1);
    })(item, 0);
    return found;
}

module.exports = { normalizeIdentity, compareClaims, DEFAULT_FIELD_MAP, normalizeMapping, mapRevision, deriveTarget, checkConnectorSync, compareHistory, extractFieldValues, VAULT_LABEL_RE };
