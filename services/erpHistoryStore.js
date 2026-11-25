// JSON-file backed transfer history (storage/erp/transfer-history.json).
// Avoids a native DB dependency for what is a small, append-mostly log.

// Ablage: data/<tenant>/erp/transfer-history.json (nicht ausgeliefert, Plan PLAT-021/024)
const dataStore  = require('../lib/data-store');
const maxEntries = 500;

function readAll() {
    const records = dataStore.readJson('erp', 'transfer-history.json', [], 'storage/erp/transfer-history.json');
    return Array.isArray(records) ? records : [];
}

function writeAll(records) {
    dataStore.writeJson('erp', 'transfer-history.json', records.slice(0, maxEntries));
}

function logTransfer(entry) {

    const records = readAll();

    const record = {
        id             : Date.now(),
        wsId           : entry.wsId,
        dmsId          : entry.dmsId,
        itemTitle      : entry.itemTitle || null,
        dolibarrBomId  : entry.dolibarrBomId || null,
        status         : entry.status,
        errorMessage   : entry.errorMessage || null,
        overridden     : entry.overridden || false,
        trigger        : entry.trigger || 'manual', // manual | retry | batch | webhook
        log            : entry.log || [],
        transferredAt  : new Date().toISOString()
    };

    records.unshift(record);
    writeAll(records);

    return record;
}

function getHistory(limit) {
    return readAll().slice(0, limit || 50);
}

function getById(id) {
    return readAll().find(function(record) { return String(record.id) === String(id); }) || null;
}

function getByItem(wsId, dmsId) {
    return readAll().find(function(record) { return String(record.wsId) === String(wsId) && String(record.dmsId) === String(dmsId); }) || null;
}

module.exports = { logTransfer, getHistory, getById, getByItem };
