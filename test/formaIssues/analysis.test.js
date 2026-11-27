// Forma-Issues: deterministische Bewertung (services/formaIssues/analysis.js) und Zuordnung der FM-Felder (source.js).
// Prüft auch die gegenüber ACC-Sync behobenen Fehler (PLAN-integration Schritt 5).
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeIssue, analyzePortfolio } = require('../../services/formaIssues/analysis');
const { fromRow, fromItem, listLinked } = require('../../services/formaIssues/source');

const NOW = Date.parse('2026-11-27T12:00:00Z');
const base = { id : 'a1', link : '/api/v3/workspaces/82/items/1', title : 'PR-1 - Test', description : 'x', priority : '2 / Medium', assignee : 'Max', dueDate : '2026-12-31', wfState : 'Create' };

test('überfällig zählt einmal, auch wenn DAYS_REMAINING zusätzlich gesetzt ist', () => {
    const a = analyzeIssue({ ...base, dueDate : '2026-11-20', daysRemaining : '-7' }, { now : NOW });
    assert.equal(a.priority.score, 3);
    assert.equal(a.priority.level, 'Mittel');
});

test('Kritisch ist erreichbar: Schlüsselwort plus hohe Punktzahl', () => {
    const a = analyzeIssue({ ...base, dueDate : '2026-11-20', description : 'Sicherheitsrisiko an der Rampe', priority : '1 / High' }, { now : NOW });
    assert.equal(a.priority.level, 'Kritisch');
});

test('Schlüsselwörter nur als ganze Wörter: "versichert" ist kein Sicherheitsthema', () => {
    const a = analyzeIssue({ ...base, description : 'Lieferung ist versichert' }, { now : NOW });
    assert.equal(a.priority.signals.some(s => /Schlüsselwort/.test(s)), false);
});

test('geschlossene Issues sind nie überfällig und haben keine Lücken', () => {
    const a = analyzeIssue({ ...base, dueDate : '2026-01-01', wfState : 'Closed', description : null }, { now : NOW });
    assert.equal(a.closed, true);
    assert.equal(a.priority.level, 'Niedrig');
    assert.deepEqual(a.missing, []);
});

test('Folgeprozess: angeforderter CR vor Schlüsselwörtern, sonst CAPA bei Lieferant, sonst Review', () => {
    assert.equal(analyzeIssue({ ...base, crRequested : 'Yes', description : 'Lieferant' }, { now : NOW }).followUp.type, 'Change Request');
    assert.equal(analyzeIssue({ ...base, description : 'Lieferant liefert falsch' }, { now : NOW }).followUp.type, 'CAPA');
    assert.equal(analyzeIssue(base, { now : NOW }).followUp.type, 'Review');
});

test('Lücken je Stufe: Ursache erst nach der Erfassung, Analyse-Kommentar nur in der Analyse', () => {
    assert.deepEqual(analyzeIssue({ ...base, description : null }, { now : NOW }).missing, ['Beschreibung fehlt']);
    const m = analyzeIssue({ ...base, wfState : 'Technical Analysis' }, { now : NOW }).missing;
    assert.ok(m.includes('Ursache fehlt') && m.includes('Kommentar der technischen Analyse fehlt'));
});

test('Portfolio: geschlossene ausgeblendet, Lücken nach Häufigkeit, Titel unverändert, Top nach Stufe', () => {
    const issues = [
        { ...base, id : '1', title : 'Lieferung blockiert', dueDate : '2026-11-01', priority : '1 / High' },
        { ...base, id : '2', title : 'B', assignee : null, rootCauseCode : 'Montage' },
        { ...base, id : '3', title : 'C', assignee : null, rootCauseCode : 'Montage' },
        { ...base, id : '4', title : 'D', wfState : 'Closed' }
    ];
    const p = analyzePortfolio(issues, { now : NOW });
    assert.equal(p.total, 4); assert.equal(p.considered, 3); assert.equal(p.closed, 1);
    assert.equal(p.overdue, 1);
    assert.deepEqual(p.gaps[0], { gap : 'kein Zuständiger in Forma', count : 2 });
    assert.equal(p.top[0].title, 'Lieferung blockiert');
    assert.equal(p.top[0].level, 'Kritisch');
    assert.ok(p.clusters.some(c => c.kind === 'Ursachen-Code' && c.label === 'Montage' && c.count === 2));
});

test('FM-Suchzeile und Item werden gleich zugeordnet', () => {
    const row = { dmsId : 7, fields : { entry : [
        { key : 'ACC_ISSUE_ID', fieldData : { value : 'abc' } }, { key : 'PRIORITY', fieldData : { value : '2 / Medium', label : '2 / Medium' } },
        { key : 'WF_CURRENT_STATE', fieldData : { value : 'Create' } }, { key : 'DESCRIPTOR', fieldData : { value : 'PR-7 - X' } } ] } };
    const item = { title : 'PR-7 - X', currentState : { title : 'Create' }, sections : [{ fields : [
        { __self__ : '/api/v3/workspaces/82/views/1/fields/ACC_ISSUE_ID', value : 'abc' },
        { __self__ : '/api/v3/workspaces/82/views/1/fields/PRIORITY', value : { title : '2 / Medium' } } ] }] };
    const a = fromRow(row, 82), b = fromItem(item, '/api/v3/workspaces/82/items/7');
    for(const k of ['id', 'priority', 'wfState', 'title', 'link']) assert.equal(a[k], b[k], k);
});

test('Liste fragt nur verknüpfte Problemberichte ab (Filter ACC_ISSUE_ID nicht leer), per POST', async () => {
    let call;
    const issues = await listLinked(async (path, opt) => { call = { path, opt }; return { row : [] }; }, 82);
    assert.deepEqual(issues, []);
    assert.equal(call.path, '/api/rest/v1/workspaces/82/items/search');
    assert.equal(call.opt.method, 'post');
    assert.deepEqual(call.opt.data.filter, [{ fieldID : 'ACC_ISSUE_ID', fieldTypeID : 0, filterType : { filterID : 21 }, filterValue : '' }]);
    assert.equal(call.opt.data.sort.length, 1);   // ohne Sortierung antwortet FM mit 400 "sortFieldsList is not specified"
});

test('Forma-Angaben füllen nur, was in FM fehlt; Status kommt aus Forma', () => {
    const { merge, summarize } = require('../../services/formaIssues/forma');
    const live = summarize({ displayId : 65, description : 'aus Forma', dueDate : '2026-12-01', status : 'pending', assignedTo : 'U1', rootCauseTitle : 'Montage' });
    const m = merge({ ...base, description : null, dueDate : '2026-12-31', status : 'open', assignee : null }, live);
    assert.equal(m.description, 'aus Forma');
    assert.equal(m.dueDate, '2026-12-31');
    assert.equal(m.status, 'pending');
    assert.equal(m.assignee, 'in Forma zugewiesen');
    assert.equal(m.rootCause, 'Montage');
    assert.equal(merge(base, null), base);
});
