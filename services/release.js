// Freigabe-Assistent (docs/platform/PLAN-freigabe.md B2–B6, Stufe S1): Umfang, Vorprüfung, Weg/Übergang/Revision und
// Release-Operation über eine Lean Change Order. Liest und schreibt nur mit dem Token der angemeldeten Person (ctx wie routes/shell.js).
// API-Fakten: docs/platform/S0-ERGEBNIS-freigabe.md.
// ponytail: ein Node-Prozess je Mandant (server.lock), Vorprüfungen und Operationen als Dateien unter data/<tenant>/.

const fs        = require('fs');
const path      = require('path');
const crypto    = require('crypto');
const dataStore = require('../lib/data-store');
const tools     = require('./ai/agent/tools');
const actions   = require('./ai/agent/actions');

const { ActionError } = actions;
const { listOf, text, parseLink, itemFields, fieldId, isFieldRequired } = tools;
const { canonical, workspaceMeta, checkValue, sectionsPayload, fmMessage } = actions._internal;
const fm = tools._fm;

const PREFLIGHT_ID = /^[a-f0-9]{32}$/;
const PREFLIGHT_MS = 30 * 60 * 1000;
const MAX_PER_USER = 10;
const MAX_TENANT   = 500;
const CHAIN_MS     = 120000;
const CLOSED       = /closed|complete|completed|abgeschlossen|released|freigegeben|cancel|rejected|abgelehnt/i;
const PARALLEL     = 12;

const DEFAULTS = {
    workspace      : 'leanChangeOrders',
    revisionScheme : 'letters',
    maxItems       : 200,
    openStates     : ['Unreleased', 'Pre-Release'],
    changeStates   : ['Released', 'Production'],
    transitions    : { 'Unreleased' : 14, 'Pre-Release' : 3, 'Released' : 15, 'Production' : 4 },
    targets        : { 'Unreleased' : 'Released', 'Pre-Release' : 'Production', 'Released' : 'Released', 'Production' : 'Production' },
    direct         : 1778,          // Perform Direct Approval (Creation -> Approved)
    inputs         : ['TITLE', 'DESCRIPTION'],
};

const running = new Map();   // preflightId -> Promise (Start, Nachholen, Erneut prüfen teilen sich den Lauf)


// ---------- Konfiguration ----------

function config(app) {
    const rel = app.locals.applications && app.locals.applications.home && app.locals.applications.home.release;
    if(!rel) return null;
    const c   = Object.assign({}, DEFAULTS, rel, { transitions : Object.assign({}, DEFAULTS.transitions, rel.transitions || {}), targets : Object.assign({}, DEFAULTS.targets, rel.targets || {}) });
    const ids = (app.locals.common && app.locals.common.workspaceIds) || {};
    c.lcoWsId   = Number(ids[c.workspace]) || null;
    c.itemsWsId = Number(ids.items) || null;
    const erp   = (app.locals.applications.erp && app.locals.applications.erp.leanChangeOrderWebhook) || {};
    c.erpTransitions = (erp.transitionIds || []).map(Number);
    return c.lcoWsId && c.itemsWsId ? c : null;
}
function need(ctx) { const c = config(ctx.req.app); if(!c) throw new ActionError(404, 'Freigabe ist für diesen Mandanten nicht eingerichtet'); return c; }


// ---------- Revision (B4, Schema letters: w -> A, A -> B, Z -> AA) ----------

const LETTERS = /^[A-Z]{1,3}$/;
function nextLetters(rev) {
    if(!rev) return 'A';
    if(!LETTERS.test(rev)) return null;
    const chars = rev.split('');
    for(let i = chars.length - 1; i >= 0; i--) {
        if(chars[i] !== 'Z') { chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1); return chars.join(''); }
        chars[i] = 'A';
    }
    return 'A' + chars.join('');
}
function cmpLetters(a, b) { return a.length !== b.length ? a.length - b.length : (a < b ? -1 : a > b ? 1 : 0); }

// Letzte Revision im Schema; numerische Stände (FM vergibt sie bei Pre-Release selbst, S1 live 26.11.2026) zählen nicht
function lastLetters(history) { return history.filter(v => LETTERS.test(v)).sort(cmpLetters).pop() || null; }

// Überschreibung zulässig: Schema, nach der letzten Revision im Schema, nicht in der Historie (FREIGABE-R3-009)
function overrideError(item, rev) {
    if(typeof rev !== 'string' || !LETTERS.test(rev)) return 'Revision muss aus 1–3 Großbuchstaben bestehen';
    if(!item.historyComplete) return 'Revisionshistorie nicht vollständig lesbar, nur der Vorschlag ist erlaubt';
    const last = lastLetters(item.history);
    if(last && cmpLetters(rev, last) <= 0) return 'Revision muss nach ' + last + ' liegen';
    if(item.history.includes(rev)) return 'Revision ' + rev + ' gab es schon';
    return null;
}


// ---------- Hilfen ----------

async function pool(list, n, fn) {
    const out = new Array(list.length);
    let next = 0;
    await Promise.all(Array.from({ length : Math.min(n, list.length) }, async () => {
        while(next < list.length) { const i = next++; out[i] = await fn(list[i], i); }
    }));
    return out;
}
const sha = (v) => crypto.createHash('sha256').update(canonical(v)).digest('hex');
const linkOf = (l) => String(l || '').replace(/^https?:\/\/[^/]+/, '');
const isItemLink = (l) => /^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(l);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Lebenszyklus-Übergänge des Item-Workspace mit Freischaltung je Change-Workspace (S0 Befund 8)
async function lifecycle(ctx, c) {
    const data = await fm(ctx, '/api/v3/workspaces/' + c.itemsWsId + '/transitions', { accept : 'application/vnd.autodesk.plm.transitions.bulk+json' });
    const byId = {};
    for(const t of listOf(data, 'transitions')) byId[Number(t.id)] = t;
    return byId;
}

function plannedTransition(c, byId, state) {
    const id = c.transitions[state];
    if(!id) return { error : 'Kein Freigabeweg aus Zustand ' + (state || 'unbekannt') };
    const t = byId[id];
    if(!t || text(t.fromState && t.fromState.title) !== state) return { error : 'Übergang ' + id + ' aus ' + state + ' fehlt im Lebenszyklus' };
    const allowed = (t.workspaces || []).some(w => Number(String((w && (w.link || w.__self__)) || w).split('/').pop()) === c.lcoWsId);
    if(!allowed) return { error : 'Übergang „' + text(t.name) + '“ ist für Lean Change Orders nicht freigeschaltet' };
    if(text(t.toState && t.toState.title) !== c.targets[state]) return { error : 'Übergang „' + text(t.name) + '“ führt nicht nach ' + c.targets[state] };   // REL-MED-005 (Inspektion 2)
    return { link : t.__self__, title : text(t.name), target : text(t.toState && t.toState.title) };
}

// Item mit ETag, Versionen (Arbeitsversion, Revisionshistorie) und offenen Change-Prozessen lesen
async function readItem(ctx, link, ownLco) {
    const [res, versions, procs] = await Promise.all([
        fm(ctx, link, { full : true }),
        fm(ctx, link + '/versions'),
        fm(ctx, link + '/views/2').catch(e => (e.response && e.response.status === 403) ? null : Promise.reject(e))   // nicht lesbar -> gesperrt (REL-HIGH-003)
    ]);
    const item = res.data || {};
    const list = listOf(versions, 'versions');
    const work = list.find(v => v.status === 'WORKING' || v.status === 'UNRELEASED');
    const latest = list.find(v => v.status === 'LATEST');
    const open = listOf(procs, 'items', 'linkedItems').map(p => ({ link : (p.item && p.item.link) || p.__self__, title : text(p.item && p.item.title), state : text((p['workflow-state'] && p['workflow-state'].title) || (p.item && p.item.currentState)) }))
        .filter(p => p.link !== ownLco && !CLOSED.test(p.state));
    return {
        item, etag : (res.headers && (res.headers.etag || res.headers.ETag)) || null,
        state   : text(item.lifecycle && item.lifecycle.title),
        working : work ? linkOf(work.item && work.item.link) : null,
        from    : latest ? String(latest.version || '') || null : null,
        history : list.map(v => String(v.version || '')).filter(Boolean),
        historyComplete : Array.isArray(versions && versions.versions),
        open, openUnknown : procs === null,
        children : item.nestedBom && Number.isInteger(Number(item.nestedBom.count)) ? Number(item.nestedBom.count) : -1   // -1 = unbekannt, gilt als unvollständig (Inspektion 2)
    };
}

const fingerprint = (r) => ({ state : r.state, from : r.from, working : r.working, history : [...r.history].sort(), open : r.open.map(p => p.link).sort(), openUnknown : r.openUnknown });


// ---------- Umfang und Vorprüfung (B2, B3) ----------

// Rechnet Umfang, Kanten, Befunde und Vorschläge; schreibt nichts
async function compute(ctx, c, start, includeChildren) {

    const byId = await lifecycle(ctx, c);
    const defs = listOf(await fm(ctx, '/api/v3/workspaces/' + c.itemsWsId + '/fields'), 'fields').filter(d => d.visibility !== 'NEVER' && isFieldRequired(d));

    const reads = new Map();         // link -> readItem
    const read  = async (link) => { if(!reads.has(link)) reads.set(link, readItem(ctx, link)); return reads.get(link); };

    // Startauswahl auf Arbeitsversionen auflösen (ein Link auf eine freigegebene Revision zeigt sonst nicht auf das, was geändert wird)
    const startWork = [];
    for(const r of await pool(start, PARALLEL, read)) {
        const w = r.working;
        if(!w || !isItemLink(w)) throw new ActionError(400, 'Keine Arbeitsversion für ' + text(r.item.title));
        if(!startWork.includes(w)) startWork.push(w);
    }
    await pool(startWork, PARALLEL, read);

    // Stückliste je Startitem mit Positionen vollständig (alle Ebenen, Arbeitsstand), Kanten per Link
    const edges = [], seenEdge = new Set(), complete = new Map(), kidsOf = new Map();
    const boms = await pool(startWork, PARALLEL, async (link) => (await read(link)).children !== 0
        ? fm(ctx, link + '/bom?depth=20&revisionBias=working&rootId=' + parseLink(link).dmsId, { accept : 'application/vnd.autodesk.plm.bom.bulk+json' }) : null);
    for(const data of boms) {
        const byUrn = {};
        for(const n of listOf(data, 'nodes')) if(n.item) byUrn[n.item.urn] = linkOf(n.item.link);
        for(const e of listOf(data, 'edges')) {
            const p = byUrn[e.parent], ch = byUrn[e.child];
            if(!p || !ch) continue;
            const key = p + '>' + ch;
            if(!seenEdge.has(key)) { seenEdge.add(key); edges.push([p, ch]); if(!kidsOf.has(p)) kidsOf.set(p, []); kidsOf.get(p).push(ch); }
        }
    }
    const childrenOf = (p) => kidsOf.get(p) || [];

    // Breitensuche je Ebene: unfreigegebene Kinder aufgenommener Items mitnehmen (Mehrfachverwendung zählt einmal)
    const scope = [...startWork];
    const inScope = new Set(scope), isStart = new Set(startWork);
    let level = [...startWork];
    while(level.length && scope.length <= c.maxItems) {
        const kids = [...new Set(level.flatMap(childrenOf))];
        const rs = await pool(kids, PARALLEL, read);
        level = [];
        kids.forEach((k, j) => { if(includeChildren && c.openStates.includes(rs[j].state) && !inScope.has(k)) { inScope.add(k); scope.push(k); level.push(k); } });
    }
    if(scope.length > c.maxItems) throw new ActionError(400, 'Mehr als ' + c.maxItems + ' Items im Umfang, bitte kleinere Auswahl', { count : scope.length });

    const items = await pool(scope, PARALLEL, async (link) => {
        const r = await read(link);
        const findings = [];
        const block = (t) => findings.push({ level : 'block', text : t });
        const hint  = (t) => findings.push({ level : 'hint', text : t });

        // Vollständigkeit der Stückliste: Kanten müssen der von FM gezählten Kinderzahl entsprechen
        const kids = new Set(childrenOf(link)).size;
        if(kids !== r.children) block('Stückliste nicht vollständig lesbar (' + kids + ' von ' + (r.children < 0 ? '?' : r.children) + ' Positionen)');
        complete.set(link, kids === r.children);

        const planned = plannedTransition(c, byId, r.state);
        if(planned.error) block(planned.error);
        if(!c.openStates.includes(r.state) && !c.changeStates.includes(r.state)) block('Zustand ' + (r.state || 'unbekannt') + ' wird nicht freigegeben');
        if(parseLink(link).wsId !== c.itemsWsId) block('Item aus einem anderen Workspace, bitte in Fusion Manage freigeben');
        if(r.working !== link) block('Nicht die Arbeitsversion');

        let proposal = null;
        if(c.revisionScheme === 'letters') {
            proposal = nextLetters(lastLetters(r.history));
        }
        if(!r.historyComplete) hint('Revisionshistorie nicht lesbar, nur der Vorschlag ist erlaubt');

        for(const p of r.open) block('Offener Change-Prozess: ' + p.title + ' (' + p.state + ')');
        if(r.openUnknown) block('Change-Prozesse nicht lesbar, nicht vollständig geprüft');

        // R1 Pflichtfelder: fehlt ein Feld in der Antwort, gilt das Item als nicht vollständig geprüft (FREIGABE-012)
        const fields = itemFields(r.item);
        for(const d of defs) {
            const id = fieldId(d), f = fields[id];
            if(!f) block('Pflichtfeld ' + (d.name || id) + ' nicht lesbar, nicht vollständig geprüft');
            else if(text(f.value) === '' && !(f.value && typeof f.value === 'object' && f.value.link)) block('Pflichtfeld ' + (d.name || id) + ' leer');
        }

        // R2 Viewable bei Baugruppen: nur Hinweis
        if(r.children > 0) {
            const att = await tools._getAttachments(ctx, { link }).catch(() => null);
            if(!att) hint('Dateien nicht lesbar (Viewable nicht geprüft)');
            else if(!att.hasViewable) hint('Baugruppe ohne Viewable');
        }

        return { link, title : text(r.item.title).replace(/\s*\[REV:[^\]]*\]$/, ''), start : isStart.has(link), state : r.state, etag : r.etag,
                 transition : planned.error ? null : { link : planned.link, title : planned.title }, target : planned.target || null,
                 from : r.from, proposal, history : r.history, historyComplete : r.historyComplete, fingerprint : fingerprint(r), findings };
    });

    // Kinder außerhalb des Umfangs (für R5 und Anzeige; schon gelesen)
    const outside = {};
    for(const [p, ch] of edges) if(inScope.has(p) && !inScope.has(ch)) {
        const r = await read(ch);
        outside[ch] = { title : text(r.item.title).replace(/\s*\[REV:[^\]]*\]$/, ''), state : r.state };
    }

    const scopeEdges = edges.filter(e => inScope.has(e[0])).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
    const core = { start : [...start].sort(), includeChildren, items : items.map(i => ({ link : i.link, etag : i.etag, fp : i.fingerprint, t : i.transition, p : i.proposal, f : i.findings })), edges : scopeEdges,
                   outside : Object.keys(outside).sort().map(l => [l, outside[l].state]) };   // Zustand der Kinder außerhalb zählt für R5 (Inspektion 2)
    return { items, edges : scopeEdges, outside, hash : sha(core), complete : [...complete.values()].every(Boolean) };
}

// Endgültige Auswahl: Umfang ohne Abwahlen, gesperrte Items und ihre Eltern fallen mit Grund heraus (B2, FREIGABE-R3-004)
function decide(c, pf, excluded) {
    const ex = new Set(excluded || []);
    const byLink = Object.fromEntries(pf.items.map(i => [i.link, i]));
    const blocked = new Map();
    for(const i of pf.items) if(!ex.has(i.link)) { const b = i.findings.find(f => f.level === 'block'); if(b) blocked.set(i.link, b.text); }
    let changed = true;
    while(changed) {
        changed = false;
        for(const [p, ch] of pf.edges) {
            if(ex.has(p) || blocked.has(p) || !byLink[p]) continue;
            const child = byLink[ch] || pf.outside[ch] || {};
            if(!c.openStates.includes(child.state)) continue;
            const why = !byLink[ch] ? 'nicht in der Freigabe' : ex.has(ch) ? 'abgewählt' : blocked.has(ch) ? 'gesperrt' : null;
            if(why) { blocked.set(p, 'Unfreigegebenes Kind ' + (child.title || ch) + ' ' + why); changed = true; }
        }
    }
    const final = pf.items.filter(i => !ex.has(i.link) && !blocked.has(i.link));
    const way   = final.some(i => c.changeStates.includes(i.state)) ? 'change' : 'initial';
    return { final, blocked : Object.fromEntries(blocked), way };
}

// Änderungen bleiben gesperrt, bis Freigeber-Zuordnung (B5a) und „Submit to Approvers“ gebaut sind; kein Konfigurationsschalter (Inspektion 2)
function wayBlocked(c, way) {
    return way === 'change' ? 'Änderungen über den Assistenten erst nach Einrichtung der Freigeber-Zuordnung; bitte in Fusion Manage freigeben' : null;
}


// ---------- Ablage der Vorprüfungen (B3, FREIGABE-R4-003) ----------

function pfDir() { const d = path.join(dataStore.ROOT, dataStore.getTenant(), 'release-preflight'); fs.mkdirSync(d, { recursive : true }); return d; }

function pfRead(id, ctx) {
    if(!PREFLIGHT_ID.test(String(id))) return null;
    let pf; try { pf = JSON.parse(fs.readFileSync(path.join(pfDir(), id + '.json'), 'utf8')); } catch(e) { return null; }
    if(pf.userId !== ctx.userId || pf.sessionID !== ctx.sessionID || pf.generation !== ctx.binding.generation || pf.expires < Date.now()) return null;
    return pf;
}

function pfCleanup() {
    let names = [];
    try { names = fs.readdirSync(pfDir()); } catch(e) { return; }
    const all = [];
    for(const n of names) {
        const full = path.join(pfDir(), n);
        try { const pf = JSON.parse(fs.readFileSync(full, 'utf8')); if(pf.expires < Date.now()) fs.unlinkSync(full); else all.push({ full, pf }); } catch(e) { try { fs.unlinkSync(full); } catch(x) {} }
    }
    return all;
}

function pfWrite(pf) {
    const all = pfCleanup() || [];
    const mine = all.filter(a => a.pf.userId === pf.userId).sort((a, b) => a.pf.created - b.pf.created);
    while(mine.length >= MAX_PER_USER) { try { fs.unlinkSync(mine.shift().full); } catch(e) {} }
    if(all.length >= MAX_TENANT) throw new ActionError(503, 'Zu viele offene Vorprüfungen, bitte später erneut');
    const file = path.join(pfDir(), pf.id + '.json');
    fs.writeFileSync(file + '.tmp', JSON.stringify(pf));
    fs.renameSync(file + '.tmp', file);
}

let cleanupTimer = null;
function startCleanup() { pfCleanup(); if(!cleanupTimer) { cleanupTimer = setInterval(pfCleanup, 10 * 60 * 1000); cleanupTimer.unref(); } }

// Felder der LCO, die die Person ausfüllt: konfigurierte Eingaben und Pflichtfelder ohne Standardwert (B5)
function inputFields(c, meta) {
    const settable = (d) => !(d.formulaField || d.derived || d.editability === 'NEVER' || ['Auto Number', 'Image'].includes(d.type && d.type.title));
    const ids = new Set(c.inputs.filter(id => meta.byId[id]));
    for(const [id, d] of Object.entries(meta.byId)) if(isFieldRequired(d) && settable(d) && (d.defaultValue === undefined || d.defaultValue === null || d.defaultValue === '')) ids.add(id);
    return [...ids].map(id => ({ id, title : meta.byId[id].name || id, type : (meta.byId[id].type && meta.byId[id].type.title) || '', required : isFieldRequired(meta.byId[id]) && id !== 'TITLE' }));
}

async function preflight(ctx, input) {
    const c = need(ctx);
    const start = [...new Set(Array.isArray(input.links) ? input.links : [])];
    if(start.length < 1 || start.length > c.maxItems) throw new ActionError(400, 'Ein bis ' + c.maxItems + ' Items auswählen');
    for(const l of start) { let p; try { p = parseLink(l); } catch(e) { throw new ActionError(400, 'Ungültiger Item-Link'); } if(p.wsId !== c.itemsWsId) throw new ActionError(400, 'Nur Items aus dem Item-Workspace'); }
    const includeChildren = input.includeChildren !== false;

    const t0 = Date.now();
    const result = await compute(ctx, c, start, includeChildren);
    const meta   = await workspaceMeta(ctx, c.lcoWsId);
    const pf = Object.assign({ id : crypto.randomBytes(16).toString('hex'), userId : ctx.userId, sessionID : ctx.sessionID, generation : ctx.binding.generation,
                               created : Date.now(), expires : Date.now() + PREFLIGHT_MS, start, includeChildren, ms : Date.now() - t0 }, result);
    pf.fields = inputFields(c, meta);
    pfWrite(pf);
    return publicPf(c, pf);
}

function publicPf(c, pf) {
    const d = decide(c, pf, []);
    return { preflightId : pf.id, expires : pf.expires, includeChildren : pf.includeChildren, complete : pf.complete, ms : pf.ms,
             items : pf.items.map(i => ({ link : i.link, title : i.title, start : i.start, state : i.state, transition : i.transition && i.transition.title, target : i.target,
                                          from : i.from, proposal : i.proposal, historyComplete : i.historyComplete, findings : i.findings })),
             edges : pf.edges, outside : pf.outside, blocked : d.blocked, way : d.way, wayBlocked : wayBlocked(c, d.way), fields : pf.fields,
             openStates : c.openStates, changeStates : c.changeStates, changeLocked : wayBlocked(c, 'change'),
             defaultTitle : defaultTitle(pf, d.final) };
}

function defaultTitle(pf, final) {
    const first = pf.items.find(i => i.start) || pf.items[0];
    const n = final.length;
    return 'Freigabe ' + (first ? first.title : '') + (n > 1 ? ' + ' + (n - 1) + ' weitere' : '');
}


// ---------- Operationsdatei: eine je Vorprüfung, atomar per link (B6, FREIGABE-REV-004) ----------

function opFile(pfId) { return path.join(actions._internal.dir(), 'release-' + pfId + '.json'); }

function opRead(pfId) {
    if(!PREFLIGHT_ID.test(String(pfId))) return null;
    const file = opFile(pfId);
    if(!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch(e) { return { unreadable : true, pfId }; }
}

function opWrite(op) {
    op.updated = Date.now();
    const tmp = opFile(op.pfId) + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(op, null, 2));
    fs.renameSync(tmp, opFile(op.pfId));
}

// true = neu reserviert; false = gab es schon. Ziel existiert nur vollständig (Temp + fsync + link).
function opReserve(op) {
    const tmp = opFile(op.pfId) + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    const fd = fs.openSync(tmp, 'wx');
    try { fs.writeSync(fd, JSON.stringify(op, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.linkSync(tmp, opFile(op.pfId)); return true; }
    catch(e) { if(e.code === 'EEXIST') return false; throw e; }
    finally { try { fs.unlinkSync(tmp); } catch(e) {} }
}

function publicOp(op) {
    if(op.unreadable) return { preflightId : op.pfId, status : 'needs-review', message : 'Vorgangsdatei nicht lesbar, bitte in Fusion Manage prüfen', items : [] };
    return { preflightId : op.pfId, operationId : op.operationId, status : op.status, message : op.message || null, lco : op.lco || null, lcoTitle : op.lcoTitle || null,
             way : op.intent.way, title : op.intent.fields.TITLE, created : op.created,
             items : op.intent.items.map(i => { const st = op.items[i.link];
                 return { link : i.link, title : i.title, revision : i.revision, target : i.target, linked : st.linked, transition : st.transition, revisionSet : st.revision, released : st.released || 'pending' }; }) };
}

function listFor(userId) {
    let names = [];
    try { names = fs.readdirSync(actions._internal.dir()).filter(n => /^release-[a-f0-9]{32}\.json$/.test(n)); } catch(e) { return []; }
    return names.map(n => opRead(n.slice(8, -5))).filter(op => op && !op.unreadable && op.userId === userId && op.status !== 'approved').sort((a, b) => b.created - a.created).map(publicOp);
}


// ---------- Start (B6): zwei Prüfungen, Reservierung ----------

async function begin(ctx, body) {
    const c  = need(ctx);
    const pf = pfRead(body.preflightId, ctx);
    if(!pf) throw new ActionError(404, 'Vorprüfung unbekannt oder abgelaufen');

    // Entscheidungen der Person: nur Abwahlen aus dem Umfang, Überschreibungen der endgültigen Auswahl, LCO-Felder
    const excluded = [...new Set(body.excluded || [])].sort();
    const scope = new Set(pf.items.map(i => i.link));
    for(const l of excluded) if(!scope.has(l)) throw new ActionError(400, 'Abwahl nicht im geprüften Umfang: ' + l);
    const d = decide(c, pf, excluded);
    const finalSet = new Set(d.final.map(i => i.link));
    const overrides = body.revisionOverrides || {};
    for(const [l, rev] of Object.entries(overrides)) {
        const item = pf.items.find(i => i.link === l);
        if(!item || !finalSet.has(l)) throw new ActionError(400, 'Überschreibung für ein Item außerhalb der Auswahl');
        if(rev === item.proposal) continue;
        const err = overrideError(item, rev);
        if(err) throw new ActionError(400, item.title + ': ' + err);
    }
    if(!pf.complete) throw new ActionError(400, 'Stückliste nicht vollständig bestätigt, es wird nicht geschrieben');   // REL-HIGH-001
    if(!d.final.length) throw new ActionError(400, 'Kein freigabefähiges Item übrig, es wird keine Lean Change Order angelegt', { blocked : d.blocked });
    const wb = wayBlocked(c, d.way);
    if(wb) throw new ActionError(400, wb);
    if(!c.erpTransitions.includes(c.direct)) throw new ActionError(400, 'Übergang ' + c.direct + ' steht nicht in der ERP-Übergabe (leanChangeOrderWebhook.transitionIds)');

    // LCO-Felder: Definitionen unmittelbar vorher neu lesen und alle Werte prüfen (FREIGABE-R5-002)
    const meta = await workspaceMeta(ctx, c.lcoWsId);
    const allowedIds = new Set(inputFields(c, meta).map(f => f.id));
    const fields = {};
    for(const [id, value] of Object.entries(body.fields || {})) {
        if(!allowedIds.has(id)) throw new ActionError(400, 'Feld nicht freigegeben: ' + id);
        if(value === '') continue;
        fields[id] = await checkValue(ctx, id, meta.byId[id], value);
    }
    if(!meta.byId.TITLE) throw new ActionError(400, 'Feld TITLE fehlt in der Lean Change Order');
    fields.TITLE = String(fields.TITLE || defaultTitle(pf, d.final)).slice(0, 70) + ' [R-' + pf.id.slice(0, 8) + ']';   // deterministischer Marker für die Wiederaufnahme
    fields.TITLE = await checkValue(ctx, 'TITLE', meta.byId.TITLE, fields.TITLE);
    const missing = inputFields(c, meta).filter(f => f.required && (fields[f.id] === undefined || fields[f.id] === ''));
    if(missing.length) throw new ActionError(400, 'Pflichtfelder fehlen', { missing : missing.map(f => ({ fieldId : f.id, title : f.title })) });
    for(const id of Object.keys(fields)) if(!meta.sectionOf[id]) throw new ActionError(400, 'Feld liegt in keinem Abschnitt: ' + id);

    const decisions = { excluded, overrides : Object.fromEntries(Object.entries(overrides).sort()), fields : body.fields || {} };
    const hash = sha({ pf : pf.hash, decisions, userId : ctx.userId });

    const existing = opRead(pf.id);
    if(existing) return sameIntent(existing, hash, ctx);

    // FM-Stand unverändert: ungekürzten Umfang neu rechnen und mit der Vorprüfung vergleichen (FREIGABE-R4-001)
    const now = await compute(ctx, c, pf.start, pf.includeChildren);
    if(now.hash !== pf.hash || !now.complete) throw new ActionError(409, 'Fusion Manage hat sich seit der Vorprüfung geändert, bitte neu prüfen', { reload : true });

    // Snapshot: alles, was Nachholen braucht (FREIGABE-R5-005)
    const intent = {
        kind : 'release', way : d.way, lcoWsId : c.lcoWsId, direct : '/api/v3/workspaces/' + c.lcoWsId + '/workflows/1/transitions/' + c.direct, directId : c.direct,
        fields, toWsId : c.lcoWsId, sections : Object.fromEntries(Object.keys(fields).map(id => [id, meta.sectionOf[id]])),
        types : Object.fromEntries(Object.keys(fields).map(id => [id, meta.byId[id].type.link])), derived : [],
        items : d.final.map(i => ({ link : i.link, title : i.title, state : i.state, transition : i.transition, target : i.target, from : i.from,
                                     revision : overrides[i.link] || i.proposal, fingerprint : i.fingerprint, etag : i.etag }))
    };
    const op = { pfId : pf.id, operationId : body.operationId, hash, userId : ctx.userId, intent, status : 'reserved', steps : {}, created : Date.now(),
                 items : Object.fromEntries(intent.items.map(i => [i.link, { linked : 'pending', transition : 'pending', revision : 'pending' }])) };
    if(!opReserve(op)) return sameIntent(opRead(pf.id), hash, ctx);
    return run(ctx, op, 'start');
}

function sameIntent(op, hash, ctx) {
    if(!op || op.unreadable) return publicOp(op || { unreadable : true });
    if(op.userId !== ctx.userId) throw new ActionError(404, 'Vorgang unbekannt');
    if(op.hash !== hash) throw new ActionError(409, 'Für diese Vorprüfung läuft schon eine Freigabe mit anderer Auswahl, bitte neu prüfen', { reload : true });
    return running.get(op.pfId) || Promise.resolve(publicOp(op));
}

function run(ctx, op, mode) {
    if(running.has(op.pfId)) return running.get(op.pfId);
    const p = execute(ctx, op, mode).finally(() => running.delete(op.pfId));
    running.set(op.pfId, p);
    return p;
}

// „Nachholen“ (mode 'resume') bzw. „Erneut prüfen“ (mode 'recheck', schreibt nie)
async function resume(ctx, pfId, mode) {
    const op = opRead(pfId);
    if(!op) throw new ActionError(404, 'Vorgang unbekannt');
    if(op.unreadable) return Promise.resolve(publicOp(op));
    if(op.userId !== ctx.userId) throw new ActionError(404, 'Vorgang unbekannt');
    if(op.status === 'approved') return Promise.resolve(publicOp(op));
    if(op.status === 'needs-review' && mode !== 'recheck') throw new ActionError(409, 'Bitte zuerst „Erneut prüfen“');
    return run(ctx, op, mode);
}

function status(ctx, pfId) {
    const op = opRead(pfId);
    if(!op || (!op.unreadable && op.userId !== ctx.userId)) throw new ActionError(404, 'Vorgang unbekannt');
    return publicOp(op);
}


// ---------- Ablauf (B6 Schritte 1–6) ----------

async function execute(ctx, op, mode) {

    const i = op.intent;
    const recheck = mode === 'recheck';
    const check = () => { if(ctx.check && !ctx.check()) throw new ActionError(409, 'Anmeldung hat gewechselt'); };
    const stop  = (status, msg) => { op.status = status; op.message = msg; opWrite(op); return publicOp(op); };
    const all   = (key) => i.items.every(it => op.items[it.link][key] === 'confirmed');
    op.message = null;

    try {

        // 1. LCO anlegen; bei unklarer Antwort Suche, nie automatisch neu anlegen
        if(!op.lco) {
            if(op.steps.create === 'started') {
                const found = await recoverLco(ctx, op);
                if(!found.link) return stop('needs-review', found.why);
                op.lco = found.link; op.steps.create = 'done'; op.status = 'created'; opWrite(op);
            } else if(recheck) {
                return stop('reserved', 'Noch nichts in Fusion Manage geschrieben');
            } else {
                check();
                if(mode !== 'start') { await verifyFingerprints(ctx, op, true); if(op.status === 'needs-review') return publicOp(op); }
                op.steps.create = 'started'; op.steps.createdAt = Date.now(); op.status = 'creating'; opWrite(op);
                let res;
                try {
                    res = await fm(ctx, '/api/v3/workspaces/' + i.lcoWsId + '/items', { method : 'post', full : true, data : { sections : sectionsPayload(i) } });
                } catch(error) {
                    if(error.response && error.response.status >= 400 && error.response.status < 500 && error.response.status !== 408) {
                        op.steps.create = 'failed'; return stop('failed', 'Anlegen abgelehnt: ' + fmMessage(error));
                    }
                    const found = await recoverLco(ctx, op).catch(() => ({ why : 'Anlage nicht bestätigt, bitte später „Erneut prüfen“' }));
                    if(!found.link) return stop('needs-review', found.why);
                    res = { headers : { location : found.link } };
                }
                const link = linkOf(res.headers && res.headers.location);
                if(!isItemLink(link)) return stop('needs-review', 'Fusion Manage hat keinen Datensatz-Link geliefert');
                op.lco = link; op.steps.create = 'done'; op.status = 'created'; opWrite(op);
            }
        }
        if(!op.lcoTitle) { const l = await fm(ctx, op.lco).catch(() => null); if(l) { op.lcoTitle = text(l.title); opWrite(op); } }

        // Ab hier: Stand der Liste lesen; exakte Menge (FREIGABE-R3-002)
        let list = await affected(ctx, op.lco);
        const expected = new Set(i.items.map(it => it.link));
        const foreign = list.filter(a => !expected.has(a.link));
        if(foreign.length || new Set(list.map(a => a.link)).size !== list.length) return stop('needs-review', 'Fremde oder doppelte Einträge in der Lean Change Order: ' + foreign.map(a => a.title).join(', '));

        // Schritt 6 nur nachlesen, wenn der Übergang schon gesendet ist
        if(op.steps.transition === 'sent' || ['transition-pending', 'approved'].includes(op.status)) return await confirmApproved(ctx, op, recheck);

        // Teilzustände aus der Liste ableiten (auch nach Neustart)
        for(const it of i.items) {
            const a = list.find(x => x.link === it.link), s = op.items[it.link];
            s.linked = a ? 'confirmed' : (s.linked === 'confirmed' ? 'unclear' : s.linked);
            if(a) {
                s.transition = a.transition === it.transition.link ? 'confirmed' : (s.transition === 'confirmed' ? 'unclear' : s.transition);
                s.revision = a.toRelease === it.revision ? 'confirmed' : (s.revision === 'confirmed' ? 'unclear' : s.revision);
            }
        }
        if(Object.values(op.items).some(s => Object.values(s).includes('unclear'))) return stop('needs-review', 'Eintrag in der Lean Change Order weicht vom erwarteten Stand ab');
        if(recheck) { op.status = !all('linked') ? 'created' : !all('transition') ? 'items-linked' : !all('revision') ? 'transitions-set' : 'revisions-set'; opWrite(op); return publicOp(op); }

        // 2. Items eintragen (vorher Fingerabdruck je Item neu lesen)
        const toAdd = i.items.filter(it => op.items[it.link].linked !== 'confirmed');
        if(toAdd.length) {
            await verifyFingerprints(ctx, op, true, toAdd);
            if(op.status === 'needs-review') return publicOp(op);
            check();
            const res = await fm(ctx, op.lco + '/affected-items', { method : 'post', data : toAdd.map(it => it.link), accept : 'application/vnd.autodesk.plm.affected.items.bulk+json' });
            const failed = listOf(res).filter(e => e && e.result === 'FAILED');
            list = await affected(ctx, op.lco);
            if(list.some(a => !expected.has(a.link)) || new Set(list.map(a => a.link)).size !== list.length) return stop('needs-review', 'Fremde oder doppelte Einträge nach dem Eintragen');
            for(const it of toAdd) op.items[it.link].linked = list.some(a => a.link === it.link) ? 'confirmed' : 'failed';
            if(!all('linked')) return stop('failed', 'Eintragen abgelehnt: ' + (failed.map(f => text(f.errorMessage)).join('; ') || 'nicht alle Items eingetragen'));
        }
        if(op.status === 'created' || op.status === 'reserved' || op.status === 'failed') { op.status = 'items-linked'; opWrite(op); }

        // 3./4. Übergang und Revision: zuerst gesammelt (PATCH), beim Nachholen je Item mit If-Match
        const open = i.items.filter(it => op.items[it.link].transition !== 'confirmed' || op.items[it.link].revision !== 'confirmed');
        if(open.length) {
            check();
            const bySelf = Object.fromEntries(list.map(a => [a.link, a.self]));
            let rejected = [];
            if(!op.steps.patched) {
                op.steps.patched = true; opWrite(op);
                const res = await fm(ctx, op.lco + '/views/11/affected-items', { method : 'patch', accept : 'application/json',
                    data : open.map(it => ({ __self__ : bySelf[it.link], linkedFields : [], targetTransition : { link : it.transition.link }, toRelease : it.revision })) });
                rejected = listOf(res && res.failedItems).map(f => text(f.errorMessage || f.message || f));
            } else {
                for(const it of open) {
                    const cur = await fm(ctx, bySelf[it.link], { full : true });
                    const etag = cur.headers && (cur.headers.etag || cur.headers.ETag);
                    try {
                        await fm(ctx, bySelf[it.link], { method : 'put', headers : etag ? { 'If-Match' : etag } : {},
                            data : { linkedFields : [], targetTransition : { link : it.transition.link }, toRelease : it.revision } });
                    } catch(error) {
                        if(error.response && error.response.status === 412) { op.items[it.link].transition = 'unclear'; return stop('needs-review', it.title + ' wurde inzwischen geändert (412)'); }
                        if(!error.response) throw error;
                        rejected.push(it.title + ': ' + fmMessage(error));
                    }
                }
            }
            list = await affected(ctx, op.lco);
            for(const it of open) {
                const a = list.find(x => x.link === it.link) || {};
                op.items[it.link].transition = a.transition === it.transition.link ? 'confirmed' : 'failed';
                op.items[it.link].revision   = a.toRelease === it.revision ? 'confirmed' : 'failed';
            }
            if(all('transition')) op.status = 'transitions-set';
            if(!all('transition') || !all('revision')) return stop('failed', 'Übergang/Revision nicht für alle Items gesetzt' + (rejected.length ? ': ' + rejected.join('; ') : '') + ' – bitte nachholen');
        }
        op.status = 'revisions-set'; opWrite(op);

        // 5. Endprüfung unmittelbar vor dem Weiterschalten (FREIGABE-R3-001)
        const lco = await fm(ctx, op.lco);
        if(text(lco.currentState && lco.currentState.title) !== 'Creation') return stop('needs-review', 'Lean Change Order steht nicht mehr in Creation');
        list = await affected(ctx, op.lco);
        if(list.length !== expected.size || list.some(a => { const it = i.items.find(x => x.link === a.link); return !it || a.transition !== it.transition.link || a.toRelease !== it.revision; }))
            return stop('needs-review', 'Betroffene Items haben sich vor dem Weiterschalten geändert');
        await verifyFingerprints(ctx, op, false);
        if(op.status === 'needs-review') return publicOp(op);
        const offered = listOf(await fm(ctx, op.lco + '/workflows/1/transitions'), 'transitions', 'items').map(t => linkOf(t.__self__ || t.link));
        if(!offered.includes(i.direct)) return stop('failed', 'Freigabe wird für dich nicht angeboten (Berechtigung oder Zustand)');

        check();
        op.steps.transition = 'sent'; op.steps.sentAt = Date.now(); op.status = 'transition-pending'; opWrite(op);
        let res;
        try {
            res = await fm(ctx, op.lco + '/workflows/1/transitions', { method : 'post', full : true, headers : { 'content-location' : i.direct }, data : { comment : 'Freigabe über die Startseite' } });
        } catch(error) {
            if(error.response && error.response.status >= 400 && error.response.status < 500) {
                op.steps.transition = 'rejected'; return stop('failed', 'Fusion Manage hat die Freigabe abgelehnt: ' + fmMessage(error));
            }
            return stop('transition-pending', 'Freigabe gesendet, Ergebnis offen – bitte „Aktualisieren“');
        }
        const chain = linkOf(res.headers && res.headers.location);
        if(/^\/api\/v3\/task-chains\/[\w-]+$/.test(chain)) { op.steps.chain = chain; opWrite(op); }
        return await confirmApproved(ctx, op, false);

    } catch(error) {

        if(error instanceof ActionError && error.status === 409) return stop('failed', error.message);
        if(op.status === 'transition-pending') return stop('transition-pending', 'Ergebnis offen (' + (error.code || error.message || 'Fehler') + ') – bitte „Aktualisieren“');
        if(op.status === 'creating') return stop('needs-review', 'Anlage nicht bestätigt (' + (error.code || error.message || 'Fehler') + '), bitte „Erneut prüfen“');
        return stop(error.response ? 'failed' : 'needs-review', (error.response ? 'Fusion Manage: ' + fmMessage(error) : 'Schritt nicht bestätigt (' + (error.code || error.message || 'Fehler') + ')') + ' – bitte nachholen');

    }

}

// Fingerabdruck jedes (noch offenen) Items neu lesen; withEtag nur vor dem Anlegen (danach ändert die LCO-Zuordnung das ETag)
async function verifyFingerprints(ctx, op, withEtag, subset) {
    const list = subset || op.intent.items;
    const reads = await pool(list, PARALLEL, it => readItem(ctx, it.link, op.lco));
    const bad = [];
    list.forEach((it, j) => {
        const now = reads[j];
        if(canonical(fingerprint(now)) !== canonical(it.fingerprint) || (withEtag && it.etag && now.etag !== it.etag)) { bad.push(it.title); op.items[it.link].linked = op.items[it.link].linked === 'confirmed' ? 'confirmed' : 'unclear'; }
    });
    if(bad.length) { op.status = 'needs-review'; op.message = 'Seit der Vorprüfung geändert: ' + bad.join(', '); opWrite(op); }
}

async function affected(ctx, lco) {
    const data = await fm(ctx, lco + '/views/11');
    const list = listOf(data, 'affectedItems', 'items');
    if(data && data.totalCount > list.length) throw new ActionError(409, 'Betroffene Items nicht vollständig lesbar');
    return list.map(a => ({ self : a.__self__, link : linkOf(a.item && a.item.link), title : text(a.item && a.item.title), transition : linkOf(a.targetTransition && a.targetTransition.link), toRelease : a.toRelease || '' }));
}

// Schritt 6: Task-Chain bis 204, dann LCO-Historie und /versions je Item
async function confirmApproved(ctx, op, readOnly) {
    const i = op.intent;
    if(op.steps.chain && !op.steps.chainDone) {
        const until = Date.now() + (readOnly ? 0 : CHAIN_MS);
        do {
            const r = await fm(ctx, op.steps.chain, { full : true });   // nur 204 ist das belegte Ende (S0 Befund 10), 404 gilt als unklar
            if(r.status === 204) { op.steps.chainDone = true; break; }
            if(Date.now() >= until) break;
            await sleep(1500);
        } while(true);
        opWrite(op);
        if(!op.steps.chainDone) { op.status = 'transition-pending'; op.message = 'Freigabe läuft noch in Fusion Manage – bitte „Aktualisieren“'; opWrite(op); return publicOp(op); }
    }
    const history = listOf(await fm(ctx, op.lco + '/workflows/1/history'), 'history', 'items');
    const approvedHere = history.some(h => linkOf(h.workflowTransition && h.workflowTransition.link) === i.direct && Date.parse(h.created) >= (op.steps.sentAt || 0) - 120000);
    const lco = await fm(ctx, op.lco);
    const state = text(lco.currentState && lco.currentState.title);
    const versions = await pool(i.items, PARALLEL, it => fm(ctx, it.link + '/versions'));
    const missing = [];
    i.items.forEach((it, j) => {
        const ok = listOf(versions[j], 'versions').some(v => String(v.version || '') === it.revision && v.status !== 'WORKING' && text(v.lifecycle && v.lifecycle.title) === it.target);
        op.items[it.link].released = ok ? 'confirmed' : 'pending';
        if(!ok) missing.push(it.title);
    });
    if(approvedHere && ['Approved', 'Closed'].includes(state) && !missing.length) { op.status = 'approved'; op.message = null; }
    else if(approvedHere && (op.steps.chainDone || !op.steps.chain)) { op.status = 'needs-review'; op.message = 'Freigabe gebucht, aber nicht bestätigt: ' + (missing.length ? missing.join(', ') : 'LCO-Zustand ' + state); }
    else if(op.steps.transition === 'rejected') { op.status = 'failed'; }
    else { op.status = 'transition-pending'; op.message = 'Noch nicht bestätigt (LCO ' + state + ') – bitte „Aktualisieren“'; }
    opWrite(op);
    return publicOp(op);
}

// Nach verlorener Anlage-Antwort: genau ein Treffer mit Marker, eigenem Ersteller, Zeitfenster und passendem Inhalt (FREIGABE-R2-006)
async function recoverLco(ctx, op) {
    const i = op.intent;
    const marker = 'R-' + op.pfId.slice(0, 8);
    const data = await fm(ctx, '/api/v3/search-results?limit=10&offset=0&page=1&query=itemDescriptor%3D' + encodeURIComponent('*' + marker + '*') + '+AND+(workspaceId%3D' + i.lcoWsId + ')');
    const me = String(op.userId).split('/').pop();
    const hits = [];
    for(const hit of listOf(data, 'items').slice(0, 10)) {
        const link = linkOf(hit.__self__);
        const audit = await fm(ctx, link + '/audit');
        if(!audit || !audit.createdBy || audit.createdBy.userId !== me || Date.parse(audit.createdOn) < (op.steps.createdAt || op.created) - 60000) continue;
        hits.push(link);
    }
    if(hits.length === 0) return { why : 'Keine Lean Change Order zu diesem Vorgang gefunden; bitte in Fusion Manage prüfen, dann neu prüfen' };
    if(hits.length > 1) return { why : 'Mehrere mögliche Lean Change Orders gefunden, bitte in Fusion Manage prüfen' };
    const lco = await fm(ctx, hits[0]);
    const f = itemFields(lco);
    const norm = (v) => Array.isArray(v) ? v.map(norm).sort() : (v && typeof v === 'object' && v.link) ? linkOf(v.link) : text(v);   // REL-MED-006
    const same = Object.entries(i.fields).every(([id, v]) => canonical(norm(f[id] && f[id].value)) === canonical(norm(v)));
    if(!same || text(lco.currentState && lco.currentState.title) !== 'Creation') return { why : 'Gefundene Lean Change Order passt nicht zur Absicht, bitte prüfen' };
    const list = await affected(ctx, hits[0]);
    const expected = new Set(i.items.map(it => it.link));
    if(list.some(a => !expected.has(a.link))) return { why : 'Gefundene Lean Change Order enthält fremde Items, bitte prüfen' };
    return { link : hits[0] };
}


// ---------- Ein Prozess je Mandant (FREIGABE-REV-003) ----------

function serverLock() {
    const file = path.join(dataStore.ROOT, dataStore.getTenant(), 'server.lock');
    fs.mkdirSync(path.dirname(file), { recursive : true });
    const mine = JSON.stringify({ pid : process.pid, started : Date.now(), instance : crypto.randomBytes(8).toString('hex') });
    try { fs.writeFileSync(file, mine, { flag : 'wx' }); }
    catch(e) {
        if(e.code !== 'EEXIST') throw e;
        let other = {}; try { other = JSON.parse(fs.readFileSync(file, 'utf8')); } catch(x) {}
        let alive = false;
        try { if(other.pid && other.pid !== process.pid) { process.kill(other.pid, 0); alive = true; } } catch(x) { alive = x.code === 'EPERM'; }
        if(alive) throw new Error('Ein anderer Server-Prozess (PID ' + other.pid + ') nutzt ' + path.dirname(file) + '; Freigaben brauchen genau einen Prozess je Mandant');
        // Übernahme exklusiv: nur wer die Übernahme-Datei anlegt, ersetzt das Lock; danach Besitz prüfen (REL-HIGH-005)
        const take = file + '.takeover';
        try { if(Date.now() - fs.statSync(take).mtimeMs > 30000) fs.unlinkSync(take); } catch(x) {}
        try { fs.writeFileSync(take, mine, { flag : 'wx' }); } catch(x) { throw new Error('Ein anderer Server-Prozess übernimmt gerade ' + file); }
        try {
            let cur = {}; try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch(x) {}
            if(cur.pid !== other.pid) throw new Error('server.lock wurde gleichzeitig übernommen');
            const tmp = file + '.' + process.pid + '.tmp';
            fs.writeFileSync(tmp, mine); fs.renameSync(tmp, file);
        } finally { try { fs.unlinkSync(take); } catch(x) {} }
        if(fs.readFileSync(file, 'utf8') !== mine) throw new Error('server.lock wurde gleichzeitig übernommen');
        console.log(' Release: server.lock von beendetem Prozess ' + other.pid + ' übernommen');
    }
    process.on('exit', () => { try { if(JSON.parse(fs.readFileSync(file, 'utf8')).pid === process.pid) fs.unlinkSync(file); } catch(e) {} });
}

module.exports = { config, preflight, begin, resume, status, listFor, startCleanup, serverLock, PREFLIGHT_ID,
                   _internal : { nextLetters, cmpLetters, lastLetters, overrideError, decide, compute, running, pfRead, opRead, opFile } };
