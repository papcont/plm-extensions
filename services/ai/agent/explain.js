// Werkzeug explain_problem (docs/platform/PLAN-freigabe.md B10): sammelt, warum ein Schritt scheitert oder etwas gesperrt ist.
// Nur lesend, mit dem Token der Person. Skriptquellen gehen nur maskiert und nur als Auszug an das Modell.

const tools = require('./tools');

const TRANSITION_LINK = /^\/api\/v3\/workspaces\/\d+\/workflows\/1\/transitions\/(\d+)$/;
const LIFECYCLE_LINK  = /^\/api\/v3\/workflows\/\d+\/transitions\/\d+$/;   // Lebenszyklus-Übergang (anderer ID-Raum als Workflow-Schritte)
// Zeilen, die nach Zugangsdaten aussehen, fallen ganz weg (auch Schreibweisen mit Leerzeichen, Binde- oder Unterstrich)
const SECRET_LINE     = /secret|client[\s_-]*id|pass[\s_-]*(word|wort)|pwd|token|authori[sz]ation|bearer|api[\s_-]*key|x-api|credential|private[\s_-]*key|signature|basic\s*['"`]|basic\s+[A-Za-z0-9+/=]{8,}/i;
const LONG_VALUE      = /[A-Za-z0-9+/=_.\-]{24,}/g;
const MAX_SCRIPT      = 5000;   // Zeichen je Skriptauszug
const MAX_LINES       = 160;

// Lange Zeichenfolge, die nach Schlüssel aussieht (quotiert oder nicht). Ausgenommen sind Bezeichner:
// KONSTANTEN_MIT_UNTERSTRICH (z. B. 'PERFORM_DIRECT_APPROVAL') und reine Buchstabenwörter (camelCase-Funktionen).
function looksLikeKey(s) {
    if(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(s)) return false;
    if(/^[A-Za-z]+$/.test(s)) return false;
    if(/^[a-z][A-Za-z]*(\.[a-z][A-Za-z]*)+$/.test(s)) return false;   // item.performWorkflowTransition o. ä.
    return /\d/.test(s) || /[+/=]/.test(s);
}

// Zeichenketten in Anführungszeichen ab 24 Zeichen ohne Leerzeichen gelten als möglicher Wert (FREIGABE-REV-005),
// auch wenn sie nur aus Buchstaben bestehen; frei bleiben nur KONSTANTEN_MIT_UNTERSTRICH (Schritt- und Feld-IDs).
const QUOTED_LONG = /(['"`])([^'"`\s]{24,})\1/g;
const CONSTANT_ID = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;

// Zeilen mit Zugangsdaten-Mustern und lange Schlüssel-ähnliche Zeichenketten entfernen
function maskLine(line) {
    if(SECRET_LINE.test(line)) return '[ausgeblendet]';
    return line.replace(QUOTED_LONG, (all, q, s) => CONSTANT_ID.test(s) ? all : q + '[ausgeblendet]' + q)
               .replace(LONG_VALUE, s => looksLikeKey(s) ? '[ausgeblendet]' : s);
}
function mask(code) {
    return String(code || '').split(/\r?\n/).map(maskLine);
}

// Rumpf einer Funktion bzw. eines case-Blocks ab Zeile start (Klammern zählen bzw. bis break)
function functionBody(lines, start) {
    let depth = 0, seen = false;
    for(let i = start; i < lines.length; i++) {
        for(const ch of lines[i]) { if(ch === '{') { depth++; seen = true; } else if(ch === '}') depth--; }
        if(seen && depth <= 0) return [start, i];
    }
    return [start, Math.min(lines.length - 1, start + 40)];
}
function caseBlock(lines, start) {
    for(let i = start; i < lines.length; i++) if(/\bbreak\s*;/.test(lines[i])) return [start, i];
    return [start, Math.min(lines.length - 1, start + 30)];
}

const NOT_CALLS = new Set(['if', 'for', 'while', 'switch', 'return', 'function', 'catch', 'typeof', 'new', 'Date', 'String', 'Number', 'Array', 'Object', 'JSON', 'Math']);

// Auszug: case-Block des Schritts (customID) und die daraus aufgerufenen Funktionen (zwei Ebenen), mit Zeilennummern
function excerpt(code, customID) {

    const lines = mask(code);
    const { first, ranges } = callPath(lines, customID);
    if(first < 0) ranges.push([0, Math.min(lines.length - 1, 60)]);

    ranges.sort((a, b) => a[0] - b[0]);
    const out = [];
    let count = 0;
    for(const [a, b] of ranges) {
        if(out.length) out.push('…');
        for(let i = a; i <= b && count < MAX_LINES; i++, count++) out.push((i + 1) + ': ' + lines[i]);
    }
    let text = out.join('\n');
    if(text.length > MAX_SCRIPT) text = text.slice(0, MAX_SCRIPT) + '\n[gekürzt]';
    return { auszug : text, abschnittGefunden : first >= 0 };

}

// case-Block des Schritts und die daraus aufgerufenen Funktionen (zwei Ebenen) als Zeilenbereiche; first = -1, wenn es keinen case gibt
function callPath(lines, customID) {

    const ranges = [];
    const caseRe = new RegExp('case\\s*[\'"]' + String(customID).replace(/[^A-Za-z0-9_]/g, '') + '[\'"]');
    const first  = lines.findIndex(l => caseRe.test(l));

    if(first >= 0) {
        ranges.push(caseBlock(lines, first));
        let names = [], done = new Set();
        const collect = ([a, b]) => { for(let i = a; i <= b; i++) for(const m of lines[i].matchAll(/(^|[^.\w])([A-Za-z_]\w*)\s*\(/g)) if(!NOT_CALLS.has(m[2])) names.push(m[2]); };
        collect(ranges[0]);
        for(let level = 0; level < 2; level++) {
            const next = [];
            for(const name of names) {
                if(done.has(name)) continue;
                done.add(name);
                const at = lines.findIndex(l => new RegExp('^\\s*function\\s+' + name + '\\s*\\(').test(l));
                if(at < 0) continue;
                const range = functionBody(lines, at);
                ranges.push(range);
                const before = names.length;
                collect(range);
                next.push(...names.splice(before));
            }
            names = next;
        }
    }
    return { first, ranges };

}

// Bekannte Formen von FM-Meldungen in Fakten übersetzen
function readMessage(status, message, sectionTitle) {
    const m = String(message || '');
    const out = {};
    const hinweise = [];
    let x;
    if((x = /custom action \(([^)]+)\)/i.exec(m)))             out.skript = x[1];
    if((x = /Error reference:\s*(\d+)/i.exec(m)))              { out.fehlerreferenz = x[1]; hinweise.push('Die Fehlerreferenz verweist auf das Server-Log von Autodesk und ist über die API nicht abrufbar.'); }
    if((x = /Current state:\s*\[([^\]]+)\]\.?\s*Expected:\s*\[([^\]]+)\]/i.exec(m))) {
        out.zustandIst = x[1]; out.zustandErwartet = x[2];
        hinweise.push('Ein Skript wollte einen Schritt ausführen, der Zustand ' + x[2] + ' voraussetzt, das Item stand aber noch in ' + x[1] + '. Typisch: zwei Übergänge im selben Skriptlauf.');
    }
    if((x = /Could not find section (\d+)/i.exec(m)))          { out.abschnitt = sectionTitle(x[1]) || x[1]; hinweise.push('FM hat den Abschnitt „' + out.abschnitt + '“ im Aufruf nicht gefunden: entweder ist er im aktuellen Zustand nicht sichtbar, oder der Aufruf nennt ihn mit dem Workspace-Link statt mit dem Link am Item. Ob er gesperrt ist, steht in gesperrteAbschnitte.'); }
    if(/not a working version/i.test(m))                       hinweise.push('Der Link zeigt auf eine freigegebene Revision. Bearbeiten oder eintragen lässt sich nur die Arbeitsversion.');
    if(/no lifecycle transitions are available/i.test(m))      hinweise.push('Für diesen Change-Workspace ist im Lebenszyklus kein Übergang aus dem Zustand des Items freigeschaltet (Status-Editor).');
    if(Number(status) === 412)                                 hinweise.push('Jemand hat den Datensatz geändert, seit er geladen wurde. Neu laden und erneut versuchen.');
    if(Number(status) === 403)                                 hinweise.push('Fusion Manage verweigert den Zugriff: fehlende Berechtigung für diesen Schritt oder Reiter.');
    return { erkannt : out, hinweise };
}

async function explainProblem(ctx, { link, transition, status, message }) {

    const { wsId } = tools.parseLink(link);
    const fm       = (path, opt) => tools._fm(ctx, path, opt);
    const soft     = (p) => p.then(v => ({ ok : true, v }), e => ({ ok : false, status : e.response?.status || null }));
    const nichtLesbar = [];

    const [item, defs, sections, offered, wf, versions] = await Promise.all([
        fm(link),
        soft(fm('/api/v3/workspaces/' + wsId + '/fields')),
        soft(fm('/api/v3/workspaces/' + wsId + '/sections', { accept : 'application/vnd.autodesk.plm.sections.bulk+json' })),
        soft(fm(link + '/workflows/1/transitions')),
        soft(fm('/api/rest/workflows/' + wsId + '.json')),
        soft(fm(link + '/versions'))
    ]);

    // Zustand, Sperre, Abschnitte
    const stateId   = String(item.currentState?.link || '').split('/').pop();
    const seen      = new Map((item.sections || []).map(s => [String(s.link || '').split('/').pop(), s]));
    const allSec    = sections.ok ? tools.listOf(sections.v, 'sections') : [];
    const secTitle  = (id) => { const s = allSec.find(x => String(x.__self__ || x.link || '').split('/').pop() === String(id)); return s ? tools.text(s.name || s.title) : (seen.get(String(id))?.title || ''); };
    if(!sections.ok) nichtLesbar.push('Abschnitte des Workspaces');

    const result = {
        item          : tools.text(item.title),
        link,
        zustand       : tools.text(item.currentState?.title) || null,
        lebenszyklus  : tools.text(item.lifecycle?.title) || null,
        version       : tools.text(item.version) || null,
        istArbeitsversion : item.workingVersion === undefined ? null : item.workingVersion === true,
        gesperrt      : item.itemLocked === true,
        gesperrteAbschnitte  : [...seen.values()].filter(s => s.sectionLocked).map(s => tools.text(s.title)),
        unsichtbareAbschnitte: allSec.filter(s => !seen.has(String(s.__self__ || s.link || '').split('/').pop())).map(s => tools.text(s.name || s.title))
    };

    // Versionen (revisionsgesteuerte Workspaces): welche Version ist die Arbeitsversion, ist dieser Link eine freigegebene Revision?
    const versionList = versions.ok ? tools.listOf(versions.v, 'versions') : [];
    if(versionList.length) {
        const list = versionList;
        const work = list.find(v => v.status === 'WORKING');
        const own  = list.find(v => v.item?.link === link);
        result.versionen = { dieserLink : own ? { status : own.status, version : own.version || 'w', lebenszyklus : tools.text(own.lifecycle?.title) } : null,
                             arbeitsversion : work ? { link : work.item?.link || null, lebenszyklus : tools.text(work.lifecycle?.title) } : null };
    } else if(!versions.ok && versions.status !== 404) nichtLesbar.push('Versionen');   // 404 oder leer: Workspace ohne Revisionen

    // Pflichtfelder: leer, oder in der Item-Antwort gar nicht enthalten (dann nicht prüfbar, nie stillschweigend "ok")
    if(defs.ok) {
        const values   = tools.itemFields(item);
        const required = tools.listOf(defs.v, 'fields').filter(d => d.visibility !== 'NEVER' && tools.isFieldRequired(d));
        result.pflichtfelderLeer = required.filter(d => values[tools.fieldId(d)] && isBlank(values[tools.fieldId(d)].value))
            .map(d => ({ feld : d.name || d.title, id : tools.fieldId(d), abschnitt : secTitle(values[tools.fieldId(d)].sectionId) }));
        const unknown = required.filter(d => !values[tools.fieldId(d)]).map(d => d.name || d.title || tools.fieldId(d));
        if(unknown.length) result.pflichtfelderNichtPruefbar = unknown;
    } else nichtLesbar.push('Felddefinitionen');

    // Schritte, die FM dir gerade anbietet
    if(offered.ok) result.angeboteneSchritte = tools.listOf(offered.v, 'transitions', 'items').map(t => ({ name : tools.text(t.name || t.title), kommentar : t.comments || null, link : t.__self__ }));
    else nichtLesbar.push('angebotene Schritte');

    // Gefragter Schritt aus der Workflow-Definition, mit Skripten
    if(transition) {
        const def   = wf.ok ? wf.v.workflow || wf.v : null;
        const byId  = TRANSITION_LINK.exec(transition);
        const name  = byId ? null : String(transition).trim().toLowerCase();
        const offeredMatch = (result.angeboteneSchritte || []).find(t => byId ? TRANSITION_LINK.exec(t.link || '')?.[1] === byId[1] : t.name.toLowerCase() === name);
        const schritt = { gefragt : transition, fuerDichAngeboten : !!offeredMatch, kommentar : offeredMatch?.kommentar || null };

        if(LIFECYCLE_LINK.test(transition)) {
            schritt.hinweis = 'Das ist ein Lebenszyklus-Übergang (Freigabe/Revision eines Items), kein Workflow-Schritt. Er wird über einen Change-Prozess ausgeführt; ob er für den Change-Workspace freigeschaltet ist, zeigt der Status-Editor.';
            delete schritt.fuerDichAngeboten;
        } else if(!def) {
            nichtLesbar.push(wf.status === 403 ? 'Workflow-Definition und Skripte (keine Berechtigung)' : 'Workflow-Definition und Skripte');
        } else {
            const all   = def.transitions || [];
            const cands = all.filter(t => byId ? String(t.transitionID ?? t.ID) === byId[1] : tools.text(t.shortName).toLowerCase() === name);
            const t     = cands.find(c => String(c.fromState?.stateID) === stateId) || cands[0];
            const stateName = (id) => tools.text((def.states || []).find(s => String(s.stateID) === String(id))?.shortName) || null;
            if(!t) schritt.hinweis = 'Schritt in der Workflow-Definition nicht gefunden';
            else {
                Object.assign(schritt, { name : tools.text(t.shortName), id : t.customID || null, von : stateName(t.fromState?.stateID), nach : stateName(t.toState?.stateID),
                                         ausAktuellemZustand : String(t.fromState?.stateID) === stateId });
                const scripts = def.scripts || [];
                schritt.skripte = [['Bedingung', t.scriptConditionId], ['Validierung', t.scriptValidationId], ['Aktion', t.scriptActionId]]
                    .filter(([, id]) => id && Number(id) > 0)
                    .map(([art, id]) => {
                        const s = scripts.find(x => String(x.ID) === String(id));
                        if(!s || typeof s.code !== 'string') return { art, id : Number(id), name : s ? tools.text(s.uniqueName || s.displayName) : null, auszug : null, hinweis : 'Quelle nicht lesbar' };
                        return Object.assign({ art, id : Number(id), name : tools.text(s.uniqueName || s.displayName) }, excerpt(s.code, t.customID));
                    });
                // Felder, die die Auszüge lesen, mit ihrem aktuellen Wert (Beleg für Bedingungen wie "=== null")
                const values = tools.itemFields(item);
                const ids    = new Set();
                for(const s of schritt.skripte) for(const m of String(s.auszug || '').matchAll(/\bitem\.([A-Z][A-Z0-9_]{1,63})\b/g)) ids.add(m[1]);
                const show = (v) => (Array.isArray(v) ? v.map(x => tools.text(x)).filter(Boolean).join(', ') : tools.text(v)).slice(0, 200) || '(leer)';
                schritt.felderImSkript = [...ids].filter(id => values[id]).map(id => ({ id, wert : show(values[id].value) }));
            }
        }
        result.schritt = schritt;
    }

    // Meldung geht wie Skripte nur maskiert an das Modell (FREIGABE-REV-005)
    const safeMessage = mask(String(message || '').slice(0, 2000)).join('\n');
    if(status || message) {
        const { erkannt, hinweise } = readMessage(status, safeMessage, secTitle);
        result.meldung = { status : status || null, text : safeMessage.slice(0, 1000), erkannt };
        result.hinweise = hinweise;
    }

    // Lebenszyklus-Freischaltung je Change-Workspace (FREIGABE-REV-006): nur bei Lebenszyklus-Bezug, Item muss revisionsgesteuert sein
    const lifecycleRelated = (transition && LIFECYCLE_LINK.test(transition)) || /lifecycle transitions|working version/i.test(safeMessage);
    if(lifecycleRelated && item.lifecycle) {
        const lt = await soft(fm('/api/v3/workspaces/' + wsId + '/transitions', { accept : 'application/vnd.autodesk.plm.transitions.bulk+json' }));
        if(lt.ok) {
            const from = tools.text(item.lifecycle.title);
            const name = (w) => tools.text(w.title) || String(w.link || w).split('/').pop();
            result.lebenszyklusUebergaenge = tools.listOf(lt.v, 'transitions')
                .filter(t => !t.obsolete && tools.text(t.fromState?.title) === from)
                .map(t => ({ name : tools.text(t.name), nach : tools.text(t.toState?.title), link : t.__self__, freigeschaltetFuer : (t.workspaces || []).map(name) }));
        } else nichtLesbar.push('Lebenszyklus-Übergänge' + (lt.status === 403 ? ' (keine Berechtigung)' : ''));
    }
    // Vorausschau (B11): alle angebotenen Schritte mit fehlenden Vorbedingungen und Skript-Risiken
    if(offered.ok && tools.listOf(offered.v, 'transitions', 'items').length) {
        try {
            const ready = await require('../../workflow-readiness').readiness(ctx, link, { item, offered : offered.v });
            result.vorausschau = ready.schritte.filter(s => s.punkte.length).map(s => ({ schritt : s.schritt, status : s.status, punkte : s.punkte.map(p => p.meldung + (p.beleg ? ' [' + p.beleg + ']' : '')) }));
        } catch(e) { nichtLesbar.push('Vorausschau'); }
    }
    if(nichtLesbar.length) result.nichtLesbar = nichtLesbar;

    // Größe begrenzen: zuerst Skriptauszüge kürzen
    for(const s of result.schritt?.skripte || []) if(JSON.stringify(result).length > 12000 && s.auszug) s.auszug = s.auszug.slice(0, 2500) + '\n[gekürzt]';
    return result;

}

function isBlank(value) {
    if(Array.isArray(value)) return value.length === 0;
    return tools.text(value) === '';
}

module.exports = { explainProblem, mask, callPath, caseBlock, _internal : { mask, excerpt, readMessage } };
