// Serverseitige Prüfung auf Systemadministrator (Gruppe "Administration [SYSTEM]" in Fusion Manage).
// Ergebnis 10 Minuten in der Session, damit nicht jeder Aufruf FM fragt; bei Anmeldung wird es gelöscht (resetSessionUser).
const axios = require('axios');

const ADMIN_GROUP = 'Administration [SYSTEM]';
const TTL_MS      = 10 * 60 * 1000;

async function isSystemAdmin(req) {
    const session = req.session;
    if(!session || !session.headers || !session.headers.Authorization) return false;
    const now = Date.now();
    if(session.systemAdmin && session.systemAdmin.until > now) return session.systemAdmin.value;
    const response = await axios.get(req.app.locals.tenantLink + '/api/v3/users/@me', { headers : session.headers, timeout : 15000 });
    const value = ((response.data && response.data.groups) || []).some(function(group) { return group && group.shortName === ADMIN_GROUP; });
    session.systemAdmin = { value, until : now + TTL_MS };
    return value;
}

function requireSystemAdmin(req, res, next) {
    isSystemAdmin(req).then(function(ok) {
        if(ok) return next();
        res.status(403).json({ error : true, message : 'Administratorrechte erforderlich' });
    }, function() {
        res.status(403).json({ error : true, message : 'Administratorrechte konnten nicht geprüft werden' });
    });
}

// Bei jeder neuen Anmeldung, in dieser Reihenfolge (docs/platform/PLAN-harmonia-agentic.md HARM-012, HARM-019):
// laufende Harmonia-Vorgänge der alten Sitzung abbrechen und abwarten, Zustand und Dateien löschen, Sitzung erneuern.
// Erst danach speichert der Aufrufer die neuen Tokens.
async function startNewLogin(req) {
    const oldId = req.sessionID;
    const state = require('../services/ai/agent/state');
    state.clear(oldId);                                        // Generation erhöhen: laufende Vorgänge schreiben nichts mehr
    if(!(await state.abortAll(oldId, 30000))) await state.pending(oldId);   // Vorgänge haben Zeitgrenzen (FM 20 s, Claude 90 s, Vorgang 180 s)
    await require('../services/ai/agent/files').deleteSession(oldId);
    await new Promise(function(resolve, reject) { req.session.regenerate(function(error) { if(error) reject(error); else resolve(); }); });
}

module.exports = { isSystemAdmin, requireSystemAdmin, startNewLogin, ADMIN_GROUP };
