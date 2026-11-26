// /shell/actions: gemeinsamer Anlage-Endpunkt für Shell „Starten …“ und Harmonia (docs/platform/PLAN-harmonia-agentic.md §5.4).
// Gemountet in app.js VOR dem globalen 50-MB-Parser, mit validatePLMSession und csrfProtection am Mount (HARM-007).

const express    = require('express');
const router     = express.Router();
const { validatePLMSession, ensureFreshToken } = require('./landing');
const agentState = require('../services/ai/agent/state');
const actions    = require('../services/ai/agent/actions');
const tools      = require('../services/ai/agent/tools');

const OP_LIMIT_MS = 180000;

// Feste Kopie der Autorisierung für einen Vorgang (HARM-019): kein Auffrischen während des Vorgangs
async function fixedContext(req, signal) {
    if(!(await ensureFreshToken(req))) return null;
    const h    = req.session.headers;
    const auth = { token : h.token, Authorization : h.Authorization, expires : h.expires };
    if(h['X-user-id']) auth['X-user-id'] = h['X-user-id'];
    return { req, signal, auth, sessionID : req.sessionID, fresh : async (force) => !force && (!auth.expires || auth.expires > Date.now() + 5000) };
}

async function userIdOf(ctx) {
    const me = await tools._fm(ctx, '/api/v3/users/@me');
    return (me && (me.__self__ || me.userId || me.email)) || null;
}

router.use(validatePLMSession);
router.use(express.json({ limit : '64kb' }));
router.use(function(err, req, res, next) {
    res.status(err.status || 400).json({ error : err.type === 'entity.too.large' ? 'Anfrage zu groß' : 'Ungültige Anfrage' });
});

// Jeder Aufruf läuft als registrierter Vorgang der Sitzung (Abbruch bei Anmeldung/Reset)
function handle(work) {
    return async function(req, res) {
        const sid = req.sessionID;
        const op  = agentState.startOp(sid);
        const gen = agentState.generation(sid);
        try {
            const ctx = await fixedContext(req, AbortSignal.any([op.controller.signal, AbortSignal.timeout(OP_LIMIT_MS)]));
            if(!ctx) return res.status(401).json({ error : 'Sitzung abgelaufen' });
            ctx.check   = () => agentState.generation(sid) === gen && !op.controller.signal.aborted;
            ctx.userId  = await userIdOf(ctx);
            if(!ctx.userId) return res.status(401).json({ error : 'Nutzer nicht ermittelbar' });
            ctx.binding = { userId : ctx.userId, generation : gen };
            const result = await work(req, ctx);
            res.json(result);
        } catch(error) {
            if(error instanceof actions.ActionError) return res.status(error.status).json(Object.assign({ error : error.message }, error.extra || {}));
            console.log('  /shell error: ' + (error.response?.status || error.code || error.message));
            res.status(502).json({ error : 'Fusion Manage nicht erreichbar' });
        } finally {
            op.finish();
        }
    };
}

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Produkte und Assets zu einem Item (für "Weiterarbeiten in …": Apps, die ein Produkt oder Asset als Kontext brauchen).
// Suche über den Titel im Feld ENGINEERING_BOM, danach exakter Abgleich des Links (Titel können doppelt vorkommen).
async function referencing(ctx, wsId, field, link, title) {
    if(!wsId) return [];
    const query = encodeURIComponent('workspaceId=' + wsId + ' AND ITEM_DETAILS:' + field + '="' + title + '"');
    // gleicher Titel kann mehrfach vorkommen: bis 50 Treffer per Link abgleichen (REV-002); mehr gilt als unvollständig
    const found = await tools._fm(ctx, '/api/v3/search-results?limit=50&offset=0&page=1&query=' + query).catch(() => null);
    const out = [];
    if(found && Number(found.totalCount) > 50) out.unvollstaendig = true;
    for(const hit of tools.listOf(found, 'items').slice(0, 50)) {
        const rec   = await tools._fm(ctx, hit.__self__).catch(() => null);
        const value = rec && tools.itemFields(rec)[field];
        if(value && value.value && value.value.link === link) out.push({ link : hit.__self__, title : tools.text(rec.title) });
    }
    return out;
}

router.get('/related', handle(async function(req, ctx) {
    const link = String(req.query.link || '');
    tools.parseLink(link);
    const ids   = (req.app.locals.common && req.app.locals.common.workspaceIds) || {};
    const field = ((req.app.locals.applications.abom || {}).assetFieldIDs || {}).ebom || 'ENGINEERING_BOM';
    if(!/^[A-Z0-9_]{1,64}$/.test(field)) return { assets : [], products : [] };
    const item  = await tools._fm(ctx, link);
    const title = tools.text(item.title).replace(/\s*\[REV:[^\]]*\]$/, '').replace(/["\\]/g, '');
    if(!title) return { assets : [], products : [] };
    const [assets, products] = await Promise.all([referencing(ctx, Number(ids.assets), field, link, title), referencing(ctx, Number(ids.products), field, link, title)]);
    return { assets, products, assetWs : Number(ids.assets) || null, productWs : Number(ids.products) || null, unvollstaendig : !!(assets.unvollstaendig || products.unvollstaendig) };
}));

// Vorausschau auf Workflow-Schritte (PLAN-freigabe.md B11): je angebotenem Schritt, was fehlt oder scheitern wird (nur lesend)
router.get('/readiness', handle(async function(req, ctx) {
    const link = String(req.query.link || '');
    tools.parseLink(link);
    return require('../services/workflow-readiness').readiness(ctx, link);
}));

// Für das Anlegen: Felder, die spätere Workflow-Schritte brauchen
router.get('/readiness/workspace', handle(async function(req, ctx) {
    const wsId = Number(req.query.wsId);
    if(!Number.isInteger(wsId) || wsId < 1 || wsId > 999999) return { felder : [] };
    return require('../services/workflow-readiness').workspaceHints(ctx, wsId);
}));

// Briefing der leeren Startseite: Aufgaben, Änderungen an beobachteten Items, zuletzt angesehen (nur lesend)
// Startseite aus Bausteinen (PLAN-mein-dashboard.md): eigenes Layout laden, speichern, zurücksetzen
const homeLayout = require('../services/home-layout');
const tenantLayout = (req) => ((req.app.locals.applications || {}).home || {}).layout;
// Stufe 4: Team des Nutzers (People, sonst Gruppen; services/home-team.js); jede Antwort nennt Team und ob er die Vorlage pflegen darf
const homeTeam = require('../services/home-team');
const teamCfg  = (req) => ((req.app.locals.applications || {}).home || {}).teams;
function layoutRoute(work) {
    return handle(async function(req, ctx) {
        const team = await homeTeam.resolveTeam(ctx, teamCfg(req)).catch(() => null);
        try { return Object.assign(work(req, ctx, team), { team : team && team.key ? { name : team.name, source : team.source, canEdit : team.canEdit } : null }); }
        catch(error) { if(error instanceof homeLayout.LayoutError) throw new actions.ActionError(400, error.message); throw error; }
    });
}
const blocksBody = (req) => { if(!isPlainObject(req.body) || Object.keys(req.body).some(k => k !== 'blocks')) throw new homeLayout.LayoutError('Ungültige Anfrage'); return req.body.blocks; };
const teamEditor = (team) => { if(!team || !team.key || !team.canEdit) throw new actions.ActionError(403, 'Team-Vorlagen pflegen nur Teamleitung und Admins.'); return team.key; };
router.get('/home-layout', layoutRoute((req, ctx, team) => homeLayout.load(ctx.userId, tenantLayout(req), team && team.key)));
router.post('/home-layout', layoutRoute((req, ctx) => homeLayout.save(ctx.userId, blocksBody(req))));
router.delete('/home-layout', layoutRoute((req, ctx, team) => homeLayout.reset(ctx.userId, tenantLayout(req), team && team.key)));
router.post('/home-layout/team', layoutRoute((req, ctx, team) => homeLayout.saveTeam(teamEditor(team), blocksBody(req), ctx.userId)));
router.delete('/home-layout/team', layoutRoute(function(req, ctx, team) { homeLayout.resetTeam(teamEditor(team)); return homeLayout.load(ctx.userId, tenantLayout(req), team.key); }));

router.get('/briefing', handle(async function(req, ctx) {
    const since = typeof req.query.since === 'string' ? req.query.since.slice(0, 40) : '';
    return require('../services/briefing').briefing(ctx, since);
}));

function checkBody(body, allowed) {
    if(!isPlainObject(body)) throw new actions.ActionError(400, 'Ungültige Anfrage');
    for(const key of Object.keys(body)) if(!allowed.includes(key)) throw new actions.ActionError(400, 'Unbekanntes Argument: ' + key);
    if(!actions.OPERATION_ID.test(String(body.operationId))) throw new actions.ActionError(400, 'operationId ungültig');
    if(body.fields !== undefined && (!isPlainObject(body.fields) || Object.keys(body.fields).length > 40)) throw new actions.ActionError(400, 'fields ungültig');
    if(body.fields) for(const [id, value] of Object.entries(body.fields)) {
        if(!/^[A-Z0-9_]{1,64}$/.test(id)) throw new actions.ActionError(400, 'Feld-ID ungültig');
        try { tools.checkTypedValue(value); } catch(e) { throw new actions.ActionError(400, id + ': ' + e.message); }
    }
}

// Gespeicherter Harmonia-Vorschlag: sitzungs-, nutzer- und generationsgebunden (HARM-003)
function proposalOf(req, ctx, kind) {
    const st = agentState.get(req.sessionID, false);
    const p  = st && st.proposals.get(String(req.body.proposalId));
    if(!p || p.kind !== kind || p.userId !== ctx.userId || p.generation !== ctx.binding.generation || st.userId !== ctx.userId) throw new actions.ActionError(404, 'Vorschlag unbekannt oder abgelaufen');
    if(p.status === 'discarded') throw new actions.ActionError(404, 'Vorschlag verworfen');
    if(p.operationId && p.operationId !== req.body.operationId) throw new actions.ActionError(409, 'Vorschlag wurde schon ausgeführt');
    if(!p.operationId && p.expires < Date.now()) throw new actions.ActionError(404, 'Vorschlag abgelaufen');
    p.operationId = req.body.operationId; p.status = 'started';   // synchron: parallele Anfragen mit anderer operationId bekommen 409
    return p;
}

router.post('/actions/create', handle(async function(req, ctx) {

    const body = req.body;

    if(body && body.proposalId !== undefined) {
        // Harmonia-Form: alles aus dem Vorschlag, nur Werte genannter Felder dürfen sich ändern
        checkBody(body, ['operationId', 'proposalId', 'fields']);
        const p = proposalOf(req, ctx, 'item');
        const fields = Object.assign({}, p.fields);
        for(const [id, value] of Object.entries(body.fields || {})) {
            if(!(id in p.fields)) throw new actions.ActionError(400, 'Feld nicht im Vorschlag: ' + id);
            fields[id] = value;
        }
        const intent = await actions.prepare(ctx, { action : actions.action(req.app, p.actionId), contextLinks : p.contextLinks, fields, files : p.files, images : p.images,
                                                    proposalId : p.id, sessionID : req.sessionID, binding : ctx.binding });
        return actions.begin(ctx, { operationId : body.operationId, intent, userId : ctx.userId });
    }

    // Shell-Form: ohne Dateien und Bilder (HARM-021); Ziel und Verknüpfung bestimmt der Server aus actionId
    checkBody(body, ['operationId', 'actionId', 'contextLink', 'fields']);
    const intent = await actions.prepare(ctx, { action : actions.action(req.app, body.actionId), contextLinks : [body.contextLink], fields : body.fields || {},
                                                files : [], images : [], sessionID : req.sessionID, binding : ctx.binding });
    return actions.begin(ctx, { operationId : body.operationId, intent, userId : ctx.userId });

}));

router.post('/actions/attach', handle(async function(req, ctx) {
    checkBody(req.body, ['operationId', 'proposalId']);
    const p = proposalOf(req, ctx, 'attachment');
    const intent = await actions.prepareAttach(ctx, { link : p.link, files : p.files, proposalId : p.id, sessionID : req.sessionID, binding : ctx.binding });
    return actions.begin(ctx, { operationId : req.body.operationId, intent, userId : ctx.userId });
}));

// Freigabe-Assistent (PLAN-freigabe.md B2–B6): Vorprüfung nur lesend, Freigabe nur auf Klick
const release = require('../services/release');
const linkList = (v, max) => Array.isArray(v) && v.length <= max && v.every(l => { try { tools.parseLink(l); return true; } catch(e) { return false; } });

router.post('/release/preflight', handle(async function(req, ctx) {
    const body = req.body;
    if(!isPlainObject(body) || Object.keys(body).some(k => !['links', 'includeChildren'].includes(k))) throw new actions.ActionError(400, 'Ungültige Anfrage');
    if(!linkList(body.links, 200) || (body.includeChildren !== undefined && typeof body.includeChildren !== 'boolean')) throw new actions.ActionError(400, 'Ein bis 200 Item-Links erwartet');
    return release.preflight(ctx, body);
}));

router.post('/actions/release', handle(async function(req, ctx) {
    const body = req.body;
    checkBody(body, ['operationId', 'preflightId', 'excluded', 'revisionOverrides', 'fields']);
    if(!release.PREFLIGHT_ID.test(String(body.preflightId))) throw new actions.ActionError(404, 'Vorprüfung unbekannt oder abgelaufen');
    if(body.excluded !== undefined && !linkList(body.excluded, 200)) throw new actions.ActionError(400, 'excluded ungültig');
    const ov = body.revisionOverrides;
    if(ov !== undefined && (!isPlainObject(ov) || Object.keys(ov).length > 200 || !linkList(Object.keys(ov), 200) || Object.values(ov).some(v => typeof v !== 'string' || v.length > 10))) throw new actions.ActionError(400, 'revisionOverrides ungültig');
    return release.begin(ctx, body);
}));

router.get('/release', handle(async function(req, ctx) {
    return { status : 'done', operations : release.listFor(ctx.userId) };
}));

router.get('/release/:id', handle(async function(req, ctx) {
    return release.status(ctx, req.params.id);
}));

// Nachholen (fehlende Schritte) bzw. Erneut prüfen (liest nur)
router.post('/release/:id/retry', handle(async function(req, ctx) { return release.resume(ctx, req.params.id, 'resume'); }));
router.post('/release/:id/recheck', handle(async function(req, ctx) { return release.resume(ctx, req.params.id, 'recheck'); }));

router.post('/actions/:operationId/retry', handle(async function(req, ctx) {
    return actions.resume(ctx, req.params.operationId, ctx.userId);
}));

router.get('/actions', handle(async function(req, ctx) {
    return { status : 'done', operations : actions.listFor(ctx.userId) };
}));

router.get('/actions/:operationId', handle(async function(req, ctx) {
    const op = actions.read(req.params.operationId);
    if(!op || op.userId !== ctx.userId) throw new actions.ActionError(404, 'Vorgang unbekannt');
    return actions.publicOp(op);
}));

// Erledigt/Verwerfen: Operation wird nicht mehr angeboten (der FM-Datensatz bleibt)
router.post('/actions/:operationId/dismiss', handle(async function(req, ctx) {
    const op = actions.read(req.params.operationId);
    if(!op || op.userId !== ctx.userId) throw new actions.ActionError(404, 'Vorgang unbekannt');
    if(actions._internal.running.has(op.id)) throw new actions.ActionError(409, 'Vorgang läuft noch');
    actions.remove(op.id);
    return { status : 'done' };
}));

module.exports = router;
module.exports.fixedContext = fixedContext;
module.exports.userIdOf     = userIdOf;
