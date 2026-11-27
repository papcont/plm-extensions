// Revision / lifecycle control configuration. Env-overridable (same convention as services/sourcing/config.js).
// Safe defaults: every write gate OFF. A release needs the gate ON *and* an explicit per-request approval.

function bool(v, def) {
    if (v == null) return def;
    return String(v).toLowerCase() === 'true';
}

const config = {
    // Gate for the lifecycle PUT (release). INDEPENDENT from every other gate. Default OFF.
    releaseWrites : bool(process.env.REVISION_RELEASE_WRITES, false),
    // Second, independent gate (PLAN-integration Schritt 4, PLAT-INT-009): release only for exactly this FM tenant AND this Vault.
    // null = closed. releaseWrites alone is never enough. Checked at preview and execute against the deployment's tenant/vault.
    releaseGate   : (process.env.REVISION_RELEASE_GATE_TENANT && process.env.REVISION_RELEASE_GATE_VAULT)
        ? { tenant: process.env.REVISION_RELEASE_GATE_TENANT, vaultName: process.env.REVISION_RELEASE_GATE_VAULT } : null,
    // The Vault this deployment is paired with (environment.vaultName / VAULT_NAME); the gate must name the same one.
    deploymentVault : process.env.VAULT_NAME || null,
    // Permission shortnames (permission.shortname.<id>) the session user needs on the item to release.
    requiredPermissions : ['edit_items'],
    // FM e-mail addresses allowed to execute a release. Empty = nobody (fail closed). Matched against the identity FM
    // reports for the session token (/users/@me), never against anything the client sends.
    releaseApprovers : String(process.env.REVISION_RELEASE_APPROVERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    // FM e-mail addresses allowed to read the whole audit journal (approvers see only their own entries).
    auditReaders  : String(process.env.REVISION_AUDIT_READERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    // Declared number of server instances. NO default: release needs an explicit 1 (REVISION_INSTANCES=1) because locks, proofs and the
    // unverified list are process-local (see shared.js). The declaration is cross-checked at runtime (instance lock on the state file, cluster workers).
    instances     : parseInt(process.env.REVISION_INSTANCES, 10) || null,
    // Durable state (write-ahead intent, unverified items, used proofs). REQUIRED for any release; a JSONL file that is fsynced on every change.
    statePath     : process.env.REVISION_STATE_PATH || null,
    lockTtlMs     : parseInt(process.env.REVISION_LOCK_TTL_MS, 10) || 120000,        // renewed while a release runs
    lockMaxHoldMs : parseInt(process.env.REVISION_LOCK_MAX_HOLD_MS, 10) || 300000,   // renewal stops here, so a hung release cannot hold a lock forever
    httpTimeoutMs : parseInt(process.env.REVISION_HTTP_TIMEOUT_MS, 10) || 30000,     // every FM call; a timeout after the PUT makes the write unverified
    // Read-only Vault access for Vault-controlled releases. NOT configured by default (endpoint/auth unconfirmed); without it only manual FM releases work.
    vault         : { urlTemplate: process.env.REVISION_VAULT_URL_TEMPLATE || null, authHeader: process.env.REVISION_VAULT_AUTH || null },
    // Keys dropped from the item JSON before the working-content fingerprint is computed (volatile server fields), see adapter.getWorkingContent.
    contentIgnoreKeys : [],
    previewTtlMs  : parseInt(process.env.REVISION_PREVIEW_TTL_MS, 10) || 600000,
    journalPath   : process.env.REVISION_JOURNAL_PATH || null,   // optional JSONL file; null = in-memory ring only
    // Tenant/workspace revision policies, see policy.js. `default` applies when nothing more specific matches.
    policies      : { default: { sequence: ['0', 'A', 'B', 'C'] }, tenants: {} },
};

// Merge the optional `exports.revision` block of environment.js; process.env wins where set.
config.applyDeployment = function(env) {
    const r = (env && env.revision) || {};
    if (process.env.REVISION_RELEASE_WRITES == null && r.releaseWrites !== undefined) config.releaseWrites = !!r.releaseWrites;
    if (!process.env.REVISION_RELEASE_GATE_TENANT && r.releaseGate && r.releaseGate.tenant && r.releaseGate.vaultName)
        config.releaseGate = { tenant: String(r.releaseGate.tenant), vaultName: String(r.releaseGate.vaultName) };
    if (!process.env.VAULT_NAME && env && env.vaultName) config.deploymentVault = String(env.vaultName);
    if (Array.isArray(r.requiredPermissions)) config.requiredPermissions = r.requiredPermissions.map(String);
    if (!process.env.REVISION_RELEASE_APPROVERS && Array.isArray(r.releaseApprovers)) config.releaseApprovers = r.releaseApprovers.map(s => String(s).trim().toLowerCase()).filter(Boolean);
    if (!process.env.REVISION_AUDIT_READERS && Array.isArray(r.auditReaders)) config.auditReaders = r.auditReaders.map(s => String(s).trim().toLowerCase()).filter(Boolean);
    if (process.env.REVISION_INSTANCES == null && r.instances !== undefined) config.instances = parseInt(r.instances, 10) || null;
    if (!process.env.REVISION_STATE_PATH && r.statePath) config.statePath = String(r.statePath);
    if (Array.isArray(r.contentIgnoreKeys)) config.contentIgnoreKeys = r.contentIgnoreKeys.map(String);
    if (r.policies) config.policies = Object.assign({ default: config.policies.default, tenants: {} }, r.policies);
    return config;
};

module.exports = config;
