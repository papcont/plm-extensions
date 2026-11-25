// Refresh-Token des Dienstkontos für unbeaufsichtigte Arbeit (Lean-Change-Order-Webhook, siehe erpWebhookManager.js).
// Gespeichert wird nur der Token des konfigurierten Dienstkontos (erpServiceAccountEmail), nie der anderer Nutzer
// (Plan PLAT-023). Ablage: data/<tenant>/erp/service-tokens.json (nicht ausgeliefert, PLAT-021).

const dataStore = require('../lib/data-store');

const LEGACY = 'storage/erp/service-tokens.json';

function same(a, b) {
    return typeof a === 'string' && typeof b === 'string' && a.length > 0 && a.toLowerCase() === b.toLowerCase();
}

function readAll() {
    return dataStore.readJson('erp', 'service-tokens.json', {}, LEGACY);
}

// Speichert nur, wenn email dem Dienstkonto entspricht; alle anderen Einträge werden dabei verworfen
function saveRefreshToken(email, refreshToken, serviceAccountEmail) {
    if(!same(email, serviceAccountEmail) || !refreshToken) return false;
    dataStore.writeJson('erp', 'service-tokens.json', { [serviceAccountEmail.toLowerCase()] : { refreshToken : refreshToken, updatedAt : new Date().toISOString() } });
    return true;
}

function getRefreshToken(email) {
    const all = readAll();
    const key = Object.keys(all).find(function(k) { return same(k, email); });
    return key ? all[key].refreshToken : null;
}

// Beim Start: fremde Einträge aus der alten Datei entfernen
function prune(serviceAccountEmail) {
    const all  = readAll();
    const keep = Object.keys(all).filter(function(k) { return same(k, serviceAccountEmail); });
    if(keep.length === Object.keys(all).length) return 0;
    const next = {};
    for(const k of keep) next[k.toLowerCase()] = all[k];
    dataStore.writeJson('erp', 'service-tokens.json', next);
    return Object.keys(all).length - keep.length;
}

module.exports = { saveRefreshToken, getRefreshToken, prune };
