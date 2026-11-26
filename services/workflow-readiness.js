// Vorausschau auf Workflow-Schritte (docs/platform/PLAN-freigabe.md B11): was braucht ein Schritt, wo wird ein Skript scheitern?
// Nur lesend, mit den Rechten der Person. Feste Muster ohne KI; alles andere bleibt "nicht automatisch prüfbar".

const tools   = require('./ai/agent/tools');
const explain = require('./ai/agent/explain');

const CACHE_MS = 10 * 60 * 1000;
const NOT_CHECKED = 'Nicht automatisch prüfbar: ';
const defCache = new Map();   // "<wsId>|<userId>" -> { until, value }

// ---------- Bedingungen auswerten (nur feste Muster) ----------

const ATOM = /^(!)?\s*item\.([A-Z0-9_]{1,64})(\.length)?\s*(===|!==|==|!=|>=|<=|>|<)\s*(null|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*")$/;

// Klammern um den ganzen Ausdruck entfernen, wenn sie zusammengehören
function unwrap(s) {
    s = s.trim();
    while(s.startsWith('(') && s.endsWith(')')) {
        let depth = 0, whole = true;
        for(let i = 0; i < s.length; i++) {
            if(s[i] === '(') depth++; else if(s[i] === ')') depth--;
            if(depth === 0 && i < s.length - 1) { whole = false; break; }
        }
        if(!whole) break;
        s = s.slice(1, -1).trim();
    }
    return s;
}

// an Operator auf oberster Klammerebene trennen (außerhalb von Zeichenketten)
function splitTop(s, op) {
    const parts = []; let depth = 0, quote = null, last = 0;
    for(let i = 0; i < s.length; i++) {
        const c = s[i];
        if(quote) { if(c === quote) quote = null; continue; }
        if(c === '"' || c === "'") { quote = c; continue; }
        if(c === '(') depth++; else if(c === ')') depth--;
        else if(depth === 0 && s.startsWith(op, i)) { parts.push(s.slice(last, i)); last = i + op.length; i += op.length - 1; }
    }
    parts.push(s.slice(last));
    return parts.map(p => p.trim());
}

// Wert eines Felds so, wie FM-Skripte ihn sehen: leer = null, Mehrfachauswahl = Liste, Auswahl = Titel
function scriptValue(field) {
    if(!field) return undefined;                       // Feld nicht sichtbar: nicht prüfbar
    const v = field.value;
    if(Array.isArray(v)) return v.map(x => tools.text(x));
    if(v === null || v === undefined) return null;
    const t = typeof v === 'object' ? tools.text(v) : v;
    return t === '' ? null : t;
}

// true / false / null (= nicht auswertbar)
function evaluate(cond, fields) {
    const s = unwrap(cond);
    const ors = splitTop(s, '||');
    if(ors.length > 1) { const r = ors.map(p => evaluate(p, fields)); return r.includes(true) ? true : r.every(x => x === false) ? false : null; }
    const ands = splitTop(s, '&&');
    if(ands.length > 1) { const r = ands.map(p => evaluate(p, fields)); return r.includes(false) ? false : r.every(x => x === true) ? true : null; }
    const m = ATOM.exec(s);
    if(!m) return null;
    const [, not, id, len, op, raw] = m;
    let left = scriptValue(fields[id]);
    if(left === undefined) return null;
    if(len) left = left === null ? 0 : (Array.isArray(left) ? left.length : String(left).length);
    const right = raw === 'null' ? null : /^['"]/.test(raw) ? raw.slice(1, -1) : Number(raw);
    if(Array.isArray(left)) return null;               // Vergleich einer Liste ohne .length: nicht auswertbar
    // Zahl gegen Text: FM liefert Zahlenfelder teils als Text, das Skript sieht vielleicht eine Zahl. Nicht raten (REV-005)
    if(typeof right === 'number' && typeof left === 'string') return null;
    let r;
    switch(op) {
        case '===': case '==': r = left === right; break;
        case '!==': case '!=': r = left !== right; break;
        default:
            if(left === null || right === null) return null;
            const a = Number(left), b = Number(right);
            r = op === '>' ? a > b : op === '<' ? a < b : op === '>=' ? a >= b : a <= b;
    }
    return not ? !r : r;
}

const fieldsIn = (cond) => [...new Set([...String(cond).matchAll(/item\.([A-Z0-9_]{1,64})/g)].map(m => m[1]))];

// Bedingung in Worten: "item.ASSIGNEE !== null" -> "Assignee gesetzt", "item.APPROVERS.length === 0" -> "Approvers leer"
function humanize(cond, titles) {
    const name = (id) => titles[id] || id;
    return String(cond)
        .replace(/item\.([A-Z0-9_]+)\.length\s*===?\s*0\b/g, (m, id) => name(id) + ' leer')
        .replace(/item\.([A-Z0-9_]+)\.length\s*>\s*0\b/g, (m, id) => name(id) + ' gesetzt')
        .replace(/item\.([A-Z0-9_]+)\.length\s*(>=|<=|>|<|===|==)\s*(\d+)/g, (m, id, op, n) => 'Anzahl ' + name(id) + ' ' + op.replace('===', '=').replace('==', '=') + ' ' + n)
        .replace(/item\.([A-Z0-9_]+)\s*!==?\s*null/g, (m, id) => name(id) + ' gesetzt')
        .replace(/item\.([A-Z0-9_]+)\s*===?\s*null/g, (m, id) => name(id) + ' leer')
        .replace(/item\.([A-Z0-9_]+)/g, (m, id) => name(id))
        .replace(/\s*&&\s*/g, ' und ').replace(/\s*\|\|\s*/g, ' oder ');
}

// ---------- Skripte zerlegen ----------

// Validierung: im case-Block des Schritts je Zeile "if(<bedingung>) <liste>.push('<meldung>')"
function validationRules(code, customID) {
    const lines = explain.mask(code);
    const { first } = explain.callPath(lines, customID);
    if(first < 0) return [];
    const [a, b] = explain.caseBlock(lines, first);
    const out = [];
    for(let i = a; i <= b; i++) {
        const m = /if\s*\((.*)\)\s*\{?\s*\w+\.push\(\s*(['"`])(.*?)\2\s*\)/.exec(lines[i]);
        if(m) out.push({ bedingung : m[1], meldung : m[3], zeile : i + 1 });
    }
    return out;
}

// Bedingung: "if(<bedingung>) <var> = true" im case-Block
function conditionRules(code, customID) {
    const lines = explain.mask(code);
    const { first } = explain.callPath(lines, customID);
    if(first < 0) return [];
    const [a, b] = explain.caseBlock(lines, first);
    const out = [];
    for(let i = a; i <= b; i++) { const m = /if\s*\((.*)\)\s*\{?\s*\w+\s*=\s*true/.exec(lines[i]); if(m) out.push({ bedingung : m[1], zeile : i + 1 }); }
    return out;
}

// Risikomuster "zwei Übergänge in einem Lauf": mehr als ein performWorkflowTransitionByCustomID auf dem Aufrufpfad,
// ein späterer hängt an "if(item.F !== null) return;" in derselben Funktion -> scheitert, solange F leer ist
function transitionRisks(code, customID) {
    const lines = explain.mask(code);
    const { first, ranges } = explain.callPath(lines, customID);
    if(first < 0) return [];
    // Klammertiefe am Zeilenanfang relativ zum Rumpf des Bereichs (Funktion oder case-Block): 0 = oberste Ebene
    const depthIn = ([a, b]) => {
        const out = {}; let depth = 0, base = null;
        for(let i = a; i <= b; i++) {
            if(i > a && base === null) base = depth;
            out[i] = base === null ? 0 : depth - base;
            for(const ch of lines[i]) { if(ch === '{') depth++; else if(ch === '}') depth--; }
        }
        return out;
    };
    const calls = [];
    for(const range of ranges) {
        const depth = depthIn(range);
        for(let i = range[0]; i <= range[1]; i++) if(/performWorkflowTransition(ByCustomID)?\s*\(/.test(lines[i])) calls.push({ range, line : i, depth });
    }
    if(calls.length < 2) return [];
    // Nur Bedingungen direkt im Rumpf vor einem Übergang, der ebenfalls direkt im Rumpf steht, gelten als sicher (REV-007);
    // steckt eins davon in einem Zweig, ist der Ablauf nicht sicher ableitbar -> "unsicher"
    const risks = [];
    for(const call of calls) {
        for(let i = call.range[0]; i < call.line; i++) {
            const g = /if\s*\(\s*item\.([A-Z0-9_]{1,64})\s*!==?\s*null\s*\)\s*return\b/.exec(lines[i]);
            if(g) risks.push({ feld : g[1], zeile : i + 1, uebergangZeile : call.line + 1, unsicher : call.depth[i] !== 0 || call.depth[call.line] !== 0 });
        }
    }
    return risks;
}

// ---------- Daten ----------

async function workflowDefinition(ctx, wsId) {
    // nur je Person zwischenspeichern: ohne Nutzerkennung kein Cache (Rechte sind personenbezogen)
    const key = ctx.userId ? wsId + '|' + ctx.userId : null;
    const hit = key && defCache.get(key);
    if(hit && hit.until > Date.now()) return hit.value;
    let value;
    try { const r = await tools._fm(ctx, '/api/rest/workflows/' + wsId + '.json'); value = { ok : true, def : r.workflow || r }; }
    catch(e) { value = { ok : false, status : e.response?.status || null }; }
    if(key) defCache.set(key, { until : Date.now() + CACHE_MS, value });
    return value;
}

const scriptOf = (def, id) => (def.scripts || []).find(s => String(s.ID) === String(id) && typeof s.code === 'string');
const nameOf   = (s) => tools.text(s.uniqueName || s.displayName);

// Punkte eines Schritts gegen die aktuellen Feldwerte
function stepPoints(def, t, fields, titles) {
    const punkte = [];
    const val = scriptOf(def, t.scriptValidationId);
    if(val) for(const r of validationRules(val.code, t.customID)) {
        const result = evaluate(r.bedingung, fields);
        if(result === false) continue;
        // nicht auswertbar: ausdrücklich so kennzeichnen (REV-006), nie als bereit
        punkte.push({ art : 'validierung', status : result === true ? 'fehlt' : 'unbekannt', meldung : (result === true ? '' : NOT_CHECKED) + r.meldung,
                      felder : fieldsIn(r.bedingung).map(id => titles[id] || id), beleg : nameOf(val) + ', Zeile ' + r.zeile });
    }
    const act = scriptOf(def, t.scriptActionId);
    if(act) for(const r of transitionRisks(act.code, t.customID)) {
        const empty = scriptValue(fields[r.feld]);
        if(empty === undefined) { punkte.push({ art : 'risiko', status : 'unbekannt', meldung : NOT_CHECKED + 'Skript schaltet mehrfach; Feld ' + (titles[r.feld] || r.feld) + ' nicht sichtbar', felder : [titles[r.feld] || r.feld], beleg : nameOf(act) + ', Zeile ' + r.zeile }); continue; }
        if(empty !== null && !(Array.isArray(empty) && !empty.length)) continue;
        if(r.unsicher) { punkte.push({ art : 'risiko', status : 'unbekannt', meldung : NOT_CHECKED + 'Skript schaltet mehrfach und prüft „' + (titles[r.feld] || r.feld) + '“ in einem Zweig.', felder : [titles[r.feld] || r.feld], beleg : nameOf(act) + ', Zeilen ' + r.zeile + ' und ' + r.uebergangZeile }); continue; }
        punkte.push({ art : 'risiko', status : 'scheitert', meldung : 'Scheitert voraussichtlich, solange „' + (titles[r.feld] || r.feld) + '“ leer ist: das Skript führt zwei Übergänge in einem Lauf aus.',
                      felder : [titles[r.feld] || r.feld], beleg : nameOf(act) + ', Zeilen ' + r.zeile + ' und ' + r.uebergangZeile });
    }
    return punkte;
}

const RANK = { scheitert : 3, fehlt : 2, unbekannt : 1 };
const statusOf = (punkte) => punkte.reduce((s, p) => RANK[p.status] > (RANK[s] || 0) ? p.status : s, 'bereit');

// Vorausschau für ein Item: je angebotenem Schritt Status und Punkte; Schritte aus dem Zustand, die nicht angeboten werden, mit Bedingung
async function readiness(ctx, link, pre = {}) {

    const { wsId } = tools.parseLink(link);
    const [item, offeredRaw, defs, wf] = await Promise.all([
        pre.item || tools._fm(ctx, link),
        pre.offered || tools._fm(ctx, link + '/workflows/1/transitions').catch(() => null),
        tools._fm(ctx, '/api/v3/workspaces/' + wsId + '/fields').catch(() => null),
        workflowDefinition(ctx, wsId)
    ]);
    const fields  = tools.itemFields(item);
    const titles  = {};
    for(const d of tools.listOf(defs, 'fields')) titles[tools.fieldId(d)] = d.name || d.title;
    const offered = tools.listOf(offeredRaw, 'transitions', 'items').map(t => ({ id : Number(String(t.__self__ || '').split('/').pop()), name : tools.text(t.name || t.title), link : t.__self__, kommentar : t.comments || null }));

    const result = { item : tools.text(item.title), link, zustand : tools.text(item.currentState?.title) || null, schritte : [], hinweise : [] };
    if(!wf.ok) {
        result.hinweise.push(wf.status === 403 ? 'Skript-Hinweise nicht verfügbar: keine Berechtigung, die Workflow-Definition zu lesen.' : 'Skript-Hinweise nicht verfügbar: Workflow-Definition nicht lesbar.');
        result.schritte = offered.map(o => ({ schritt : o.name, link : o.link, kommentar : o.kommentar, status : 'unbekannt', punkte : [] }));
        return result;
    }
    const def     = wf.def;
    const stateId = String(item.currentState?.link || '').split('/').pop();
    for(const o of offered) {
        const t = (def.transitions || []).find(x => Number(x.transitionID ?? x.ID) === o.id);
        // ohne passende Definition nie "bereit" aus einem leeren Ergebnis ableiten (REV-004)
        const punkte = t ? stepPoints(def, t, fields, titles) : [{ art : 'definition', status : 'unbekannt', meldung : NOT_CHECKED + 'Schritt in der Workflow-Definition nicht gefunden.', felder : [] }];
        if(o.kommentar === 'REQUIRED') punkte.push({ art : 'kommentar', status : 'info', meldung : 'Kommentar ist Pflicht.', felder : [] });
        result.schritte.push({ schritt : o.name, link : o.link, kommentar : o.kommentar, status : statusOf(punkte), punkte });
    }
    // nicht angebotene Schritte aus dem aktuellen Zustand: woran es liegt (Bedingungsskript)
    for(const t of (def.transitions || []).filter(x => String(x.fromState?.stateID) === stateId && !offered.some(o => o.id === Number(x.transitionID ?? x.ID)))) {
        const cond = scriptOf(def, t.scriptConditionId);
        const rules = cond ? conditionRules(cond.code, t.customID) : [];
        if(!rules.length) continue;
        result.schritte.push({ schritt : tools.text(t.shortName), link : null, angeboten : false, status : 'nicht angeboten',
            punkte : rules.map(r => ({ art : 'bedingung', status : 'info', meldung : 'Wird angeboten, wenn: ' + humanize(r.bedingung, titles), felder : fieldsIn(r.bedingung).map(id => titles[id] || id), beleg : nameOf(cond) + ', Zeile ' + r.zeile })) });
    }
    return result;

}

// Für das Anlegen: Felder, die spätere Schritte prüfen (Validierung) oder deren Leere ein Skript scheitern lässt
async function workspaceHints(ctx, wsId) {
    const [defs, wf] = await Promise.all([tools._fm(ctx, '/api/v3/workspaces/' + wsId + '/fields').catch(() => null), workflowDefinition(ctx, wsId)]);
    if(!wf.ok) return { felder : [], hinweis : wf.status === 403 ? 'Skript-Hinweise nicht verfügbar: keine Berechtigung.' : 'Skript-Hinweise nicht verfügbar.' };
    const titles = {};
    for(const d of tools.listOf(defs, 'fields')) titles[tools.fieldId(d)] = d.name || d.title;
    const map = new Map();
    const add = (id, schritt, grund) => {
        if(!titles[id]) return;   // nur Felder des Workspaces
        const e = map.get(id) || { id, feld : titles[id], schritte : new Set(), gruende : new Set() };
        e.schritte.add(schritt); e.gruende.add(grund); map.set(id, e);
    };
    for(const t of wf.def.transitions || []) {
        const name = tools.text(t.shortName);
        const val  = scriptOf(wf.def, t.scriptValidationId);
        if(val) for(const r of validationRules(val.code, t.customID)) for(const id of fieldsIn(r.bedingung)) add(id, name, r.meldung);
        const act  = scriptOf(wf.def, t.scriptActionId);
        if(act) for(const r of transitionRisks(act.code, t.customID).filter(x => !x.unsicher)) add(r.feld, name, 'Ohne Wert scheitert „' + name + '“ (Skript schaltet zweimal).');
    }
    return { felder : [...map.values()].map(e => ({ id : e.id, feld : e.feld, schritte : [...e.schritte], gruende : [...e.gruende].slice(0, 3) })) };
}

module.exports = { readiness, workspaceHints, _internal : { humanize, evaluate, validationRules, conditionRules, transitionRisks, unwrap, splitTop, defCache } };
