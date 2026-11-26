// Team des Nutzers für Team-Vorlagen der Startseite (docs/platform/PLAN-mein-dashboard.md, Stufe 4).
// Quelle 1: People-Datensatz des Nutzers (USER_ACCOUNT = "Nachname, Vorname"), Feld TEAM (Verweis auf Teams);
// Teamleitung laut Feld TEAM_LEADER darf die Vorlage speichern. Quelle 2 (ohne People-Datensatz): erste Gruppe
// des Nutzers aus der Liste je Mandant. Admins ("Administration [SYSTEM]") dürfen immer speichern.
// Konfiguration: applications.home.teams = { workspaceId, accountField, teamField, leaderField, groups : [...] }

const tools = require('./ai/agent/tools');

const ADMIN_GROUP = 'Administration [SYSTEM]';
const TTL_MS = 30 * 60 * 1000;
const cache = new Map();   // userId -> { at, team }

async function resolveTeam(ctx, cfg) {
    const hit = cache.get(ctx.userId);
    if(hit && Date.now() - hit.at < TTL_MS) return hit.team;
    const team = await lookup(ctx, cfg || {});
    cache.set(ctx.userId, { at : Date.now(), team });
    return team;
}

async function lookup(ctx, cfg) {
    const me = await tools._fm(ctx, '/api/v3/users/@me');
    if(!me) return null;
    const groups = (me.groups || []).map(g => ({ id : String(g.link || '').split('/').pop(), name : g.shortName || '' }));
    const admin  = groups.some(g => g.name === ADMIN_GROUP);
    const label  = (me.lastName || '') + ', ' + (me.firstName || '');

    if(cfg.workspaceId && cfg.accountField && cfg.teamField && me.lastName) {
        try {
            const query = encodeURIComponent('ITEM_DETAILS:' + cfg.accountField + '="' + label.replace(/"/g, '') + '"') + '+AND+(workspaceId%3D' + Number(cfg.workspaceId) + ')';
            const found = tools.listOf(await tools._fm(ctx, '/api/v3/search-results?limit=2&offset=0&page=1&query=' + query) || {}, 'items');
            if(found.length === 1) {
                const fields = tools.itemFields(await tools._fm(ctx, found[0].__self__));
                const team   = fields[cfg.teamField] && fields[cfg.teamField].value;
                const dmsId  = team && team.link ? String(team.link).split('/').pop() : null;
                if(dmsId && /^\d+$/.test(dmsId)) {
                    const leader = cfg.leaderField && fields[cfg.leaderField] && fields[cfg.leaderField].value;
                    return { key : 'team-' + dmsId, name : tools.text(team.title), source : 'people', canEdit : admin || (!!leader && tools.text(leader.title) === label) };
                }
            }
        } catch(error) { /* People nicht lesbar: Gruppen */ }
    }
    for(const name of cfg.groups || []) {
        const g = groups.find(x => x.name === name);
        if(g && /^\d+$/.test(g.id)) return { key : 'group-' + g.id, name : g.name, source : 'group', canEdit : admin };
    }
    return admin ? { key : null, name : '', source : 'none', canEdit : false, admin : true } : null;
}

module.exports = { resolveTeam, ADMIN_GROUP, _cache : cache };
