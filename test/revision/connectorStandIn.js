// MOCK of the Autodesk Vault Connector's result, for the end-to-end tests only. It is NOT the connector and proves nothing about it.
//
// ASSUMED (unproven until read from a connector-created item in a test tenant): the connector creates/updates the FM working item and
// writes the Vault identity into fields (PDM_MASTER_ID, PDM_VAULT_NAME, PDM_ITEM_VERSION). The item JSON shape below is a stand-in.
// What the real connector does after FM releases an item (does a new working version appear?) is NOT modelled here on purpose.

const { createFakeFm } = require('./fakeFm');

// A neutral Vault: items keyed by master id.
function createVault(name) {
    const items = {};
    return {
        name, items,
        create(masterId, number, revision, state = 'Work in Progress') { items[masterId] = { masterId, itemId: 'I-' + masterId, sourceType: 'ITEM', sourceId: 'S-' + masterId, number, revision, lifecycleState: state, itemVersion: 1, history: [revision], bom: [] }; return items[masterId]; },
        release(masterId) { const i = items[masterId]; i.lifecycleState = 'Released'; i.itemVersion++; return i; },
        newRevision(masterId, revision) { const i = items[masterId]; i.revision = revision; i.lifecycleState = 'Work in Progress'; i.itemVersion++; i.history.push(revision); return i; },
        // the object a caller hands to /revision (what Vault says about the item)
        view(masterId) { const i = items[masterId]; return { masterId: i.masterId, itemId: i.itemId, sourceType: i.sourceType, sourceId: i.sourceId, vaultName: name, number: i.number, revision: i.revision, lifecycleState: i.lifecycleState, itemVersion: i.itemVersion, history: i.history.slice() }; },
    };
}

// The authenticated, read-only Vault adapter as the server would use it - MOCK. Answers from the mock Vault, like the real one must from Vault.
function vaultAdapterFor(vault) {
    return { async getItemState(masterId) {
        if (!vault.items[masterId]) { const e = new Error('not found'); e.code = 'VAULT_UNREADABLE'; throw e; }
        return vault.view(masterId);
    } };
}

// "Connector run": writes the Vault state into the FM WORKING item (fields + BOM). workingId = the id behind the working version's link.
function connectorSync(fm, vault, masterId, workingId) {
    const i = vault.items[masterId];
    fm.content[workingId] = {
        id: String(workingId), lastModifiedOn: new Date().toISOString(),
        fields: [
            { id: 'NUMBER', value: i.number }, { id: 'TITLE', value: 'Test article ' + i.number },
            { id: 'PDM_MASTER_ID', value: i.masterId }, { id: 'PDM_ITEM_ID', value: i.itemId }, { id: 'PDM_SOURCE_TYPE', value: i.sourceType }, { id: 'PDM_SOURCE_ID', value: i.sourceId }, { id: 'PDM_VAULT_NAME', value: vault.name }, { id: 'PDM_ITEM_VERSION', value: i.itemVersion },
        ],
    };
    fm.boms[workingId] = i.bom.map(b => ({ edgeId: b.masterId, child: '/api/v3/workspaces/2/items/' + b.masterId, quantity: b.quantity }));
}

module.exports = { vaultAdapterFor, createVault, connectorSync, createFakeFm };
