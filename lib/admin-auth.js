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

// Bei jeder neuen Anmeldung: alles verwerfen, was an den vorigen Nutzer der Session gebunden war
function resetSessionUser(req) {
    if(!req.session) return;
    delete req.session.systemAdmin;
    delete req.session.admin;
    try { require('../services/ai/agent/state').clear(req.sessionID); } catch(e) {}
}

module.exports = { isSystemAdmin, requireSystemAdmin, resetSessionUser, ADMIN_GROUP };
