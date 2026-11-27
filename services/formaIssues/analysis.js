// Forma-Issues (früher ACC): deterministische Bewertung je Issue und über alle Issues, Grundlage der Harmonia-Werkzeuge
// get_forma_issue_analysis und get_forma_issue_portfolio. Portiert aus ACC-Sync (src/ai/recommendation-service.js,
// portfolio-analysis-service.js) ohne Modellaufruf und ohne Prosa; erklären und empfehlen tut Harmonia (PLAN-integration Schritt 5).
// Korrigiert gegenüber dem Original: Fälligkeit nur einmal gezählt, geschlossene Issues nie überfällig, "Kritisch" erreichbar,
// Schlüsselwörter nur als ganze Wörter, kein Demo-Hotspot, keine umgeschriebenen Titel, Datenlücken nach Häufigkeit sortiert.

const DAY = 86400000;
const CRITICAL = /\b(kritisch\w*|critical|safety|sicherheit\w*|gefahr\w*|gefährd\w*|stillstand|blockiert\w*|blocker|blocking|eskal\w*|escalat\w*)\b/i;
const TO_CR    = /\b(design|konstruktion\w*|engineering|specification|spezifikation\w*|anforderung\w*|zeichnung\w*)\b/i;
const TO_CAPA  = /\b(supplier|lieferant\w*|process|prozess\w*|wiederholt\w*|recurring|serienfehler\w*)\b/i;
const TRUE     = /^(true|yes|ja|requested|required|x|1)$/i;

const has   = (v) => v != null && String(v).trim() !== '';
const flag  = (v) => has(v) && TRUE.test(String(v).trim());
const text  = (...v) => v.filter(has).join(' ');

function isClosed(issue) {
    return /\b(closed|completed?|resolved|cancel+ed|abgeschlossen|erledigt|geschlossen)\b/i.test(text(issue.wfState, issue.status));
}

// Workflow-Zustand des Problemberichts (FM, meist englisch) in eine Prozessstufe
function stageOf(issue) {
    const s = String(issue.wfState || '').toLowerCase();
    if(!s)                                          return 'Unklar';
    if(isClosed(issue))                             return 'Abschluss';
    if(/\b(create|draft|open|new|neu|erfass)/.test(s)) return 'Erfassung';
    if(/review|verif|prüf/.test(s))                 return 'Review';
    if(/analys/.test(s))                            return 'Technische Analyse';
    if(/capa|change|action|maßnahme|implement/.test(s)) return 'Maßnahme';
    return issue.wfState;
}

// Tage bis zur Fälligkeit: Zieltermin, sonst DAYS_REMAINING aus FM. null = kein Termin.
function daysLeft(issue, now) {
    if(has(issue.dueDate)) { const t = Date.parse(issue.dueDate); if(!isNaN(t)) return Math.floor((t - now) / DAY); }
    if(has(issue.daysRemaining) && !isNaN(Number(issue.daysRemaining))) return Number(issue.daysRemaining);
    return null;
}

function priorityOf(issue, now) {
    let score = 0;
    const signals = [];
    const closed = isClosed(issue);
    const days = daysLeft(issue, now);
    if(!closed && days !== null) {
        if(days < 0)       { score += 3; signals.push('überfällig seit ' + (-days) + ' Tagen'); }
        else if(days <= 3) { score += 2; signals.push('fällig in ' + days + ' Tagen'); }
        else if(days <= 7) { score += 1; signals.push('fällig in ' + days + ' Tagen'); }
    }
    if(/^\s*1\b|\bhigh\b|\bhoch\b/i.test(issue.priority || '')) { score += 2; signals.push('Priorität in FM: ' + issue.priority); }
    if(flag(issue.flag))                                         { score += 2; signals.push('markiert (FLAG)'); }
    const critical = CRITICAL.exec(text(issue.title, issue.description, issue.impact));
    if(critical)                                                 { score += 3; signals.push('Schlüsselwort „' + critical[0] + '“'); }
    if(/review|analys/i.test(issue.wfState || ''))               { score += 1; signals.push('in ' + issue.wfState); }
    const level = closed ? 'Niedrig' : (critical && score >= 6) ? 'Kritisch' : score >= 6 ? 'Hoch' : score >= 3 ? 'Mittel' : 'Niedrig';
    return { level, score, signals, daysLeft : days };
}

function followUpOf(issue) {
    if(flag(issue.crRequested) || has(issue.changeRequest)) return { type : 'Change Request', why : 'in FM angefordert bzw. verknüpft' };
    if(flag(issue.capaRequested) || has(issue.capa))       return { type : 'CAPA', why : 'in FM angefordert bzw. verknüpft' };
    const t = text(issue.title, issue.description, issue.rootCause);
    const cr = TO_CR.exec(t);   if(cr)   return { type : 'Change Request', why : 'Hinweis „' + cr[0] + '“' };
    const capa = TO_CAPA.exec(t); if(capa) return { type : 'CAPA', why : 'Hinweis „' + capa[0] + '“' };
    return { type : 'Review', why : 'kein Hinweis auf Konstruktion oder Prozess' };
}

const GAPS = {
    description : 'Beschreibung fehlt',
    priority    : 'Priorität fehlt',
    dueDate     : 'Zieltermin fehlt',
    assignee    : 'kein Zuständiger in Forma',
    rootCause   : 'Ursache fehlt',
    analysis    : 'Kommentar der technischen Analyse fehlt',
    verification: 'Problemverifikation fehlt'
};
function gapsOf(issue) {
    const out = [];
    if(!has(issue.description)) out.push('description');
    if(!has(issue.priority))    out.push('priority');
    if(!has(issue.dueDate) && !has(issue.daysRemaining)) out.push('dueDate');
    if(!has(issue.assignee))    out.push('assignee');
    const stage = stageOf(issue);
    if(!has(issue.rootCause) && !has(issue.rootCauseCode) && stage !== 'Erfassung') out.push('rootCause');
    if(stage === 'Technische Analyse' && !has(issue.technicalAnalysis)) out.push('analysis');
    if(stage === 'Review' && !has(issue.verification)) out.push('verification');
    return isClosed(issue) ? [] : out;
}

function analyzeIssue(issue, { now = Date.now() } = {}) {
    const p = priorityOf(issue, now);
    return {
        id : issue.id, link : issue.link, title : issue.title,
        formaStatus : issue.status || null, workflow : issue.wfState || null, closed : isClosed(issue),
        priority : p, stage : stageOf(issue), followUp : followUpOf(issue),
        missing : gapsOf(issue).map(k => GAPS[k])
    };
}

const RANK = { Kritisch : 3, Hoch : 2, Mittel : 1, Niedrig : 0 };
function countBy(list, key) {
    const m = new Map();
    for(const x of list) { const k = has(key(x)) ? String(key(x)) : 'unbekannt'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

// filter: { includeClosed, top }. Ergebnis kompakt für ein Werkzeug-Ergebnis (keine Prosa, Titel unverändert).
function analyzePortfolio(issues, { now = Date.now(), includeClosed = false, top = 5 } = {}) {
    const all = issues.map(i => ({ issue : i, a : analyzeIssue(i, { now }) }));
    const open = all.filter(x => includeClosed || !x.a.closed);
    const dist = { Kritisch : 0, Hoch : 0, Mittel : 0, Niedrig : 0 };
    for(const x of open) dist[x.a.priority.level]++;
    const gaps = {};
    for(const x of open) for(const k of gapsOf(x.issue)) gaps[k] = (gaps[k] || 0) + 1;
    const ranked = open.slice().sort((x, y) => RANK[y.a.priority.level] - RANK[x.a.priority.level] || y.a.priority.score - x.a.priority.score || String(x.a.title).localeCompare(String(y.a.title)));
    return {
        total : issues.length, considered : open.length, closed : all.filter(x => x.a.closed).length,
        distribution : dist,
        overdue : open.filter(x => x.a.priority.daysLeft !== null && x.a.priority.daysLeft < 0).length,
        stages : countBy(open, x => x.a.stage),
        followUps : countBy(open, x => x.a.followUp.type),
        gaps : Object.entries(gaps).map(([k, count]) => ({ gap : GAPS[k], count })).sort((a, b) => b.count - a.count),
        clusters : [['Ursachen-Code', x => x.issue.rootCauseCode], ['Zuständig', x => x.issue.assignee], ['Workflow', x => x.issue.wfState]]
            .flatMap(([kind, key]) => countBy(open, key).filter(c => c.count >= 2 && c.label !== 'unbekannt').map(c => ({ kind, label : c.label, count : c.count })))
            .sort((a, b) => b.count - a.count).slice(0, 5),
        top : ranked.slice(0, Math.max(0, Math.min(top, 20))).map(x => ({ id : x.a.id, link : x.a.link, title : x.a.title, level : x.a.priority.level, score : x.a.priority.score, why : x.a.priority.signals.slice(0, 3), stage : x.a.stage }))
    };
}

module.exports = { analyzeIssue, analyzePortfolio, isClosed, stageOf };
