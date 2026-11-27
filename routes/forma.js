// Forma-Issues (früher ACC): Forma-Angaben zu einem Problembericht, nur lesend, mit den Rechten des angemeldeten Nutzers.
// Hinter Modul change-quality und Session-Prüfung (app.js).
const express = require('express');
const axios   = require('axios');
const router  = express.Router();
const forma   = require('../services/formaIssues/forma');
const source  = require('../services/formaIssues/source');
const auth    = require('../lib/forma-auth');

// Anmeldung bei Forma mit der eigenen Forma-App (FORMA_CLIENT_ID), im Popup aus Forma-Issues
router.get('/login', function(req, res) {
    if(!auth.enabled()) return res.status(503).send('Forma-Anmeldung ist nicht eingerichtet (FORMA_CLIENT_ID, FORMA_CLIENT_SECRET).');
    res.redirect(auth.authorizeUrl(req, '/forma-issues'));
});

const LINK = /^\/api\/v3\/workspaces\/(\d{1,12})\/items\/\d{1,12}$/;

router.get('/issue', async function(req, res) {
    const link = String(req.query.link || '');
    const ws   = Number(((req.app.locals.common || {}).workspaceIds || {}).problemReports);
    const m    = LINK.exec(link);
    if(!m || Number(m[1]) !== ws) return res.status(400).json({ error : 'Kein Problembericht' });
    try {
        const fm = (path) => axios.get(req.app.locals.tenantLink + path, { headers : req.session.headers, timeout : 20000 }).then(r => r.data);
        const issue = await source.getOne(fm, link);
        if(!issue.id) return res.json({ linked : false });
        const token = await auth.authorization(req);   // Forma-Anmeldung, nicht die von Fusion Manage
        if(!token) return res.status(428).json({ login : true, enabled : auth.enabled(), error : auth.enabled() ? 'Nicht bei Forma angemeldet' : 'Forma-Anmeldung nicht eingerichtet' });
        const cfg = (req.app.locals.applications || {}).formaIssues || {};
        res.json({ linked : true, issueId : issue.id, projectId : issue.project, forma : await forma.getIssue(token, issue.project, issue.id, cfg.region) });
    } catch(e) {
        const status = e.response && e.response.status;
        res.status(502).json({ access : !(status === 401 || status === 403), error : status === 401 || status === 403 ? 'Kein Zugriff auf Forma (App im Forma-Konto eingetragen? Mitglied im Projekt?)' : 'Forma nicht erreichbar' + (status ? ' (' + status + ')' : '') });
    }
});

module.exports = router;
