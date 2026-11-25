// Erzeugt harmonia/wissen/<mandant>.generated.md aus den FM-Metadaten (nur lesend, 2-legged wie fm-mcp).
// Aufruf: node tools/harmonia-wissen.js <mandant> [--settings <datei in settings/>]
// Zugang: Datei aus FM_TENANTS (wie fm-mcp), sonst tools/fm-mcp/tenants.json. Geheimnisse werden nie ausgegeben.
// Nur Workspaces mit Rolle in common.workspaceIds (settings.js + settings/custom.js + settings/<mandant>.js).

const fs        = require('fs');
const path      = require('path');
const skills    = require('../services/ai/agent/skills');
const knowledge = require('../services/ai/agent/knowledge');

async function main() {

    const args   = process.argv.slice(2);
    const tenant = skills.checkTenant(args[0]);                         // Muster; Pfade bleiben in harmonia/ (HARM-018)
    const config = process.env.FM_TENANTS || path.join(__dirname, 'fm-mcp', 'tenants.json');
    const all    = JSON.parse(fs.readFileSync(config, 'utf8'));
    if(!all[tenant] && !all['*']) throw new Error('Unbekannter Mandant in ' + path.basename(config) + ': ' + tenant);
    const cred   = Object.assign({}, all['*'], { tenant }, all[tenant]);

    // Rollen aus den Settings
    const settingsName = args[1] === '--settings' ? args[2] : tenant + '.js';
    if(!/^[a-z0-9-]+\.js$/.test(settingsName)) throw new Error('Settings-Datei ungültig');
    const roles = Object.assign({}, require('../settings.js').common.workspaceIds, (require('../settings/custom.js').common || {}).workspaceIds);
    const own = path.join(__dirname, '..', 'settings', settingsName);
    if(fs.existsSync(own)) Object.assign(roles, ((require(own).common || {}).workspaceIds) || {});

    // Felder der Datenqualitäts-Regeln (applications.home.quality.workspaces, Schlüssel Rolle oder ID, Einträge *Field)
    const qualityOf = (file) => ((((require(file).applications || {}).home || {}).quality || {}).workspaces) || {};
    const qualityCfg = {};
    for(const source of [qualityOf('../settings.js'), fs.existsSync(own) ? qualityOf(own) : {}]) for(const [key, value] of Object.entries(source)) {
        const wsId = /^\d+$/.test(key) ? Number(key) : Number(roles[key]);
        if(wsId) qualityCfg[wsId] = Object.assign({}, qualityCfg[wsId], value);
    }

    const token = await getToken(cred);
    const base  = 'https://' + cred.tenant + '.autodeskplm360.net';
    const get   = async (p) => {
        const headers = { Accept : 'application/json', Authorization : 'Bearer ' + token, 'X-Tenant' : cred.tenant };
        if(cred.userId) headers['x-user-id'] = cred.userId;   // wie fm-mcp
        const res = await fetch(base + p, { headers });
        if(res.status === 404 || res.status === 204) return null;
        if(!res.ok) throw new Error(p + ' -> ' + res.status);
        return res.json();
    };

    const workspaces = {};
    for(const id of [...new Set(Object.values(roles).map(Number).filter(Boolean))].sort((a, b) => a - b)) {
        const ws = await get('/api/v3/workspaces/' + id);
        if(!ws) continue;
        const tabs   = ((await get('/api/v3/workspaces/' + id + '/tabs')) || []).map(t => t.workspaceTabName);
        const states = tabs.includes('WORKFLOW_ACTIONS') ? (((await get('/api/v3/workspaces/' + id + '/workflows/1/states')) || {}).states || []).map(s => s.name) : null;
        const fields = (((await get('/api/v3/workspaces/' + id + '/fields')) || {}).fields || []);
        const required = fields.filter(f => (f.fieldValidators || []).some(v => v.validatorName === 'required'))
            .map(f => ({ id : String(f.__self__ || '').split('/').pop(), title : f.title }));
        const title = (fid) => ((fields.find(f => String(f.__self__ || '').split('/').pop() === fid) || {}).name) || '(fehlt im Workspace)';
        const quality = Object.entries(qualityCfg[id] || {}).filter(([k, v]) => /Field$/.test(k) && typeof v === 'string' && v).map(([k, v]) => ({ rule : k, id : v, title : title(v) }));
        workspaces[id] = { name : ws.name || ws.title, tabs, states, required, quality };
    }

    const roleMap = {};
    for(const [role, id] of Object.entries(roles)) if(workspaces[Number(id)]) roleMap[role] = Number(id);
    const text = knowledge.build({ tenant, roles : roleMap, workspaces });
    const out  = skills.inside('wissen', tenant + '.generated.md');
    fs.mkdirSync(path.dirname(out), { recursive : true });
    fs.writeFileSync(out, text);
    console.log('geschrieben: harmonia/wissen/' + tenant + '.generated.md (' + Object.keys(workspaces).length + ' Workspaces, ' + text.length + ' Zeichen)');

}

async function getToken(c) {
    const res = await fetch('https://developer.api.autodesk.com/authentication/v2/token', {
        method  : 'POST',
        headers : { accept : 'application/json', authorization : 'Basic ' + Buffer.from(c.clientId + ':' + c.clientSecret).toString('base64'), 'content-type' : 'application/x-www-form-urlencoded' },
        body    : new URLSearchParams({ grant_type : 'client_credentials', scope : c.scope || 'data:read' })
    });
    if(!res.ok) throw new Error('Anmeldung fehlgeschlagen: ' + res.status);
    return (await res.json()).access_token;
}

main().catch(function(error) { console.error('FEHLER ' + error.message); process.exit(1); });
