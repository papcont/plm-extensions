// Welche Lean-Change-Order-Webhooks bei Autodesk registriert sind, mit vollständigem Fingerabdruck der Konfiguration
// (Tenant, Workspace, Workflow, sortierte Transition-IDs, Callback-URL), damit jede Abweichung neu registriert (PLAT-031).
// Dazu die ausstehenden Abmeldungen, die ohne Dienstkonto-Token nicht sofort möglich waren (PLAT-032).
// Ablage: data/<tenant>/erp/ (PLAT-021/024).

const dataStore = require('../lib/data-store');

// { fingerprint, callbackUrl, registrations : [{ transitionId, hookId }], updatedAt } oder null
function get() {
    const stored = dataStore.readJson('erp', 'webhook-registration.json', null, 'storage/erp/webhook-registration.json');
    return stored && Array.isArray(stored.registrations) ? stored : null;
}

function save(fingerprint, callbackUrl, registrations) {
    dataStore.writeJson('erp', 'webhook-registration.json', { fingerprint : fingerprint, callbackUrl : callbackUrl, registrations : registrations, updatedAt : new Date().toISOString() });
}

function clear() {
    dataStore.writeJson('erp', 'webhook-registration.json', null);
}

// ---------- ausstehende Abmeldungen ----------

function getCleanup() {
    return dataStore.readJson('erp', 'cleanup.json', [], null);
}

function addCleanup(hookIds, reason) {
    const pending = getCleanup();
    for(const hookId of hookIds) if(hookId && !pending.some(function(p) { return p.hookId === hookId; })) pending.push({ hookId : hookId, reason : reason, attempts : 0, since : new Date().toISOString() });
    dataStore.writeJson('erp', 'cleanup.json', pending);
}

function setCleanup(pending) {
    dataStore.writeJson('erp', 'cleanup.json', pending);
}

module.exports = { get, save, clear, getCleanup, addCleanup, setCleanup };
