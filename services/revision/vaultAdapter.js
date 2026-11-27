// Read-only access to the REAL Vault state, used on the server so that a Vault-controlled release never relies on what a client claims.
//
// STATUS: the interface and the response contract below are implemented and tested against mocks. The concrete Vault endpoint, its
// authentication and its response shape are OPEN (no authenticated Vault was reachable during analysis, docs/VAULT-FM-EVIDENCE.md).
// Static analysis of the connector shows a Vault REST client with the resources `item-versions` (by item master ids), `lifecycle-states` and
// `lifecycle-definitions`. The base path `AutodeskDM/Services/api/vault/v2` is confirmed (connector settings file, and the server answers `vaults` there);
// `vaults/{id}/items` answers 401 without credentials. The auth scheme and the per-item resource shapes are not confirmed. Therefore nothing is guessed here:
//   * the deployment supplies `urlTemplate` (with {masterId}) and credentials (REVISION_VAULT_URL_TEMPLATE, REVISION_VAULT_AUTH),
//   * a `normalize` function maps the confirmed raw response to the canonical item state below (default: the response already has that shape).
// Only GET requests can be made: the adapter is handed an object that has `get` and nothing else.
//
// Canonical Vault item state (all strings except itemVersion and history):
//   { masterId, itemId, vaultName, number, revision, lifecycleState, itemVersion, history: [revision labels, oldest first], sourceType?, sourceId? }

const FIELDS = ['masterId', 'itemId', 'vaultName', 'number', 'revision', 'lifecycleState', 'itemVersion'];
const OPTIONAL = ['sourceType', 'sourceId'];   // PDM_SOURCE_TYPE / PDM_SOURCE_ID: meaning OPEN, compared only when the policy asks for it
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

class VaultReadError extends Error { constructor(code, message) { super(message || code); this.code = code; } }

function normalizeVaultItem(raw) {
    if (!raw || typeof raw !== 'object') throw new VaultReadError('VAULT_RESPONSE_INVALID', 'Vault returned no item');
    for (const f of FIELDS) {
        const v = raw[f];
        if (v == null || typeof v === 'object' || String(v).length === 0 || String(v).length > 100) throw new VaultReadError('VAULT_RESPONSE_INVALID', 'Vault item has no usable ' + f);
    }
    const history = Array.isArray(raw.history) ? raw.history.map(String) : [];
    if (history.length > 100 || history.some(h => h.length > 16)) throw new VaultReadError('VAULT_RESPONSE_INVALID', 'Vault item history is not usable');
    const extra = {};
    for (const f of OPTIONAL) if (raw[f] != null) { if (typeof raw[f] === 'object' || String(raw[f]).length > 100) throw new VaultReadError('VAULT_RESPONSE_INVALID', 'Vault item has no usable ' + f); extra[f] = String(raw[f]); }
    return { ...extra, masterId: String(raw.masterId), itemId: String(raw.itemId), vaultName: String(raw.vaultName), number: String(raw.number), revision: String(raw.revision),
        lifecycleState: String(raw.lifecycleState), itemVersion: raw.itemVersion, history };
}

// fetchItem(masterId) -> raw Vault response. normalize(raw) -> canonical state.
function createVaultAdapter({ fetchItem, normalize = normalizeVaultItem }) {
    return {
        async getItemState(masterId) {
            if (!SAFE_ID.test(String(masterId))) throw new VaultReadError('VAULT_BAD_REQUEST', 'masterId is not a valid identifier');
            let raw;
            try { raw = await fetchItem(String(masterId)); }
            catch (e) { throw new VaultReadError('VAULT_UNREADABLE', 'Vault request failed: ' + ((e.response && e.response.status) || e.message)); }
            const item = normalize(raw);
            if (String(item.masterId) !== String(masterId)) throw new VaultReadError('VAULT_RESPONSE_INVALID', 'Vault answered for another item');
            return item;
        },
    };
}

// Generic GET-only fetcher. urlTemplate must contain {masterId}; headers() supplies the server-side credentials (never logged).
function createHttpFetchItem({ urlTemplate, headers, http, timeoutMs = 30000 }) {
    if (typeof urlTemplate !== 'string' || !urlTemplate.includes('{masterId}') || !/^https:\/\//.test(urlTemplate)) throw new Error('VAULT_URL_TEMPLATE_INVALID');
    const get = http.get.bind(http);   // nothing but GET is ever reachable from here
    return async (masterId) => (await get(urlTemplate.replace('{masterId}', encodeURIComponent(masterId)), { headers: headers(), timeout: timeoutMs })).data;
}

module.exports = { createVaultAdapter, createHttpFetchItem, normalizeVaultItem, VaultReadError };
