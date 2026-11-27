// Optional supplementary sync for design references (purchased / reference parts) that the Autodesk Vault Connector does
// not see because they have no entry in the Vault Item BOM. Plan only: no Autodesk DLL is touched and nothing is written here.
//
// Identity (must be unambiguous): the same PDM_* triple the connector stamps on items it syncs
//   PDM_VAULT_NAME + PDM_SOURCE_TYPE + PDM_SOURCE_ID (+ PDM_MASTER_ID)
// so that an item created by this supplement is recognised, not duplicated, if the connector later covers the part.
// The concrete SOURCE_TYPE / SOURCE_ID values are NOT proven (connector code was only read statically) -> they come from
// `identity` config and must be verified against a connector-created item in the test tenant before any write.

const DEFAULT_STRUCTURES = ['Purchased', 'Reference'];

function identityKey(vaultName, sourceType, masterId) {
    return [vaultName, sourceType, masterId].map(v => String(v == null ? '' : v).trim()).join('|');
}

// vaultBomMasterIds: master ids present in the connector-synced Item BOM (what the connector will handle).
// designRefs: [{ masterId, partNumber, structure, parentMasterId }] from Vault file uses / design BOM (e.g. Inventor BOM structure).
// fmItems:    [{ dmsId, partNumber, pdm:{ PDM_VAULT_NAME, PDM_SOURCE_TYPE, PDM_MASTER_ID } }]
function planReferenceSupplement({ vaultName, sourceType, vaultBomMasterIds, designRefs, fmItems, structures = DEFAULT_STRUCTURES }) {
    if (!vaultName || !sourceType) throw new Error('IDENTITY_CONFIG_REQUIRED: vaultName and sourceType');
    const inBom = new Set((vaultBomMasterIds || []).map(String));
    const byIdentity = new Map(), byNumber = new Map();
    for (const it of fmItems || []) {
        const p = it.pdm || {};
        if (p.PDM_MASTER_ID) byIdentity.set(identityKey(p.PDM_VAULT_NAME, p.PDM_SOURCE_TYPE, p.PDM_MASTER_ID), it);
        if (it.partNumber) { const k = String(it.partNumber).trim().toLowerCase(); byNumber.set(k, (byNumber.get(k) || []).concat(it)); }
    }

    const seen = new Map(), rows = [], skipped = [];
    for (const r of designRefs || []) {
        if (inBom.has(String(r.masterId))) { skipped.push({ masterId: r.masterId, reason: 'COVERED_BY_CONNECTOR' }); continue; }
        if (!structures.includes(r.structure)) { skipped.push({ masterId: r.masterId, reason: 'STRUCTURE_EXCLUDED', structure: r.structure }); continue; }
        const key = identityKey(vaultName, sourceType, r.masterId);
        if (seen.has(key)) { seen.get(key).parents.add(String(r.parentMasterId)); continue; }   // same part referenced twice: one item, several links

        const row = { key, masterId: String(r.masterId), partNumber: r.partNumber, structure: r.structure, parents: new Set([String(r.parentMasterId)]) };
        const exact = byIdentity.get(key);
        const sameNumber = byNumber.get(String(r.partNumber || '').trim().toLowerCase()) || [];
        if (exact) Object.assign(row, { action: 'LINK_EXISTING', dmsId: exact.dmsId });
        else if (sameNumber.length) Object.assign(row, { action: 'REVIEW_DUPLICATE_CANDIDATE', candidates: sameNumber.map(i => i.dmsId), reason: 'Part number exists in FM without matching PDM identity; no automatic create' });
        else Object.assign(row, { action: 'CREATE' });
        seen.set(key, row); rows.push(row);
    }
    const items = rows.map(r => Object.assign({}, r, { parents: [...r.parents] }));
    return { items, skipped, counts: items.reduce((c, i) => (c[i.action] = (c[i.action] || 0) + 1, c), {}) };
}

module.exports = { planReferenceSupplement, identityKey, DEFAULT_STRUCTURES };
