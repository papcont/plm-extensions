// Customer-specific revision policy: an ordered sequence of release labels (e.g. 0 -> A -> B -> C) per tenant/workspace.
// Pure functions, no I/O. Labels are compared as exact strings; the *sequence* defines order, never alphabetic sort.

const { normalizeMapping, DEFAULT_FIELD_MAP } = require('./vaultMapping');

const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
const MODES = ['WORKING_ONLY', 'RELEASE_TO_TARGET', 'MIRROR_RELEASE_AND_WORKING'];

// includeBom: the working content fingerprint covers the item's BOM (depth bomDepth). Set false only for workspaces without a BOM.
const DEFAULTS = { sequence: ['0', 'A', 'B', 'C'], allowSkip: false, releaseTransition: null, includeBom: true, bomDepth: 1,
    revisionMapping: null, vaultReleasedStates: ['Released'], connector: { fieldMap: DEFAULT_FIELD_MAP, requireSourceIdentity: false },
    // Connector-managed workspaces: a release without a server-verified Vault state is refused (MANUAL_FM_RELEASE cannot bypass the Vault check).
    requireVaultEvidenceForRelease: false,
    // The selected transition must be PROVEN to release (incrementRelease === true). Only after the real API contract is confirmed may a deployment accept an unflagged one.
    allowUnflaggedReleaseTransition: false };

function normalizePolicy(raw) {
    const p = Object.assign({}, DEFAULTS, raw || {});
    if (!Array.isArray(p.sequence) || p.sequence.length === 0) throw new Error('POLICY_INVALID: sequence required');
    p.sequence = p.sequence.map(String);
    for (const l of p.sequence) if (!LABEL_RE.test(l)) throw new Error('POLICY_INVALID: bad label ' + JSON.stringify(l));
    if (new Set(p.sequence).size !== p.sequence.length) throw new Error('POLICY_INVALID: duplicate label');
    p.allowSkip = !!p.allowSkip;
    p.revisionMapping = normalizeMapping(p.revisionMapping, p.sequence);
    p.vaultReleasedStates = (Array.isArray(p.vaultReleasedStates) && p.vaultReleasedStates.length ? p.vaultReleasedStates : ['Released']).map(String);
    const rs = !!(p.connector && p.connector.requireSourceIdentity);
    p.connector = { fieldMap: Object.assign({}, DEFAULT_FIELD_MAP, (p.connector && p.connector.fieldMap) || {}), requireSourceIdentity: rs,
        requireIdentity: ['masterId', 'itemId', 'vaultName'].concat(rs ? ['sourceType', 'sourceId'] : []) };   // masterId, itemId, vaultName can never be dropped
    p.requireVaultEvidenceForRelease = !!p.requireVaultEvidenceForRelease;
    p.allowUnflaggedReleaseTransition = !!p.allowUnflaggedReleaseTransition;
    p.includeBom = p.includeBom !== false;
    p.bomDepth = Math.min(Math.max(parseInt(p.bomDepth, 10) || 1, 1), 5);
    return p;
}

// Most specific wins: tenants[tenant].workspaces[wsId] > tenants[tenant] > policies.default
function resolvePolicy(policies, tenant, wsId) {
    const t = policies && policies.tenants && policies.tenants[tenant];
    const w = t && t.workspaces && t.workspaces[String(wsId)];
    const base = (policies && policies.default) || DEFAULTS;
    const { workspaces, ...tenantOnly } = t || {};
    return normalizePolicy(Object.assign({}, base, tenantOnly, w || {}));
}

// Decide whether `target` may be released given the labels already released on the item.
// Returns { ok, code, message, noop }. Codes: INVALID_REVISION, UNKNOWN_EXISTING_REVISION, DOWNGRADE, SKIP, FIRST_REVISION.
function checkTarget(policy, existingLabels, target) {
    const seq = policy.sequence;
    const t = String(target == null ? '' : target);
    if (!LABEL_RE.test(t) || !seq.includes(t)) return { ok: false, code: 'INVALID_REVISION', message: 'Revision ' + JSON.stringify(t) + ' is not in the sequence ' + seq.join(' -> ') };
    const idx = [];
    for (const l of existingLabels) {
        const i = seq.indexOf(String(l));
        if (i < 0) return { ok: false, code: 'UNKNOWN_EXISTING_REVISION', message: 'Existing revision ' + JSON.stringify(l) + ' is not part of the policy sequence' };
        idx.push(i);
    }
    const ti = seq.indexOf(t);
    if (idx.includes(ti)) return { ok: true, noop: true, code: 'ALREADY_RELEASED', message: 'Revision ' + t + ' is already released' };
    if (idx.length === 0) {
        if (ti !== 0 && !policy.allowSkip) return { ok: false, code: 'FIRST_REVISION', message: 'First release must be ' + seq[0] };
        return { ok: true };
    }
    const highest = Math.max(...idx);
    if (ti < highest) return { ok: false, code: 'DOWNGRADE', message: 'Revision ' + t + ' is below the highest released revision ' + seq[highest] };
    if (ti > highest + 1 && !policy.allowSkip) return { ok: false, code: 'SKIP', message: 'Next revision after ' + seq[highest] + ' must be ' + seq[highest + 1] };
    return { ok: true };
}

module.exports = { LABEL_RE, MODES, DEFAULTS, normalizePolicy, resolvePolicy, checkTarget };
