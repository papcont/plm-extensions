// Vorausschau auf Workflow-Schritte (PLAN-freigabe.md B11, Abnahme 29–35). FM über ctx.stub, nichts live.
const { test } = require('node:test');
const assert = require('node:assert');

const readiness = require('../../services/workflow-readiness');
const { evaluate, validationRules, transitionRisks, humanize, defCache } = readiness._internal;

const SECRET = 'Zq9xW2mT7vB4nK8pL1sR6yH3jF5dC0aE';
const VALIDATION = [
    "var clientSecret = '" + SECRET + "';",
    "var msg = [];",
    "switch(customTransID) {",
    "    case \"SUBMIT_TO_APPROVERS_1\":",
    "        if(item.APPROVERS.length === 0) msg.push('At least one Approver must be defined');",
    "        if((item.APPROVERS.length > 1) && (item.APPROVAL_TYPE === null)) msg.push('Approval Type needed');",
    "        if(item.TITLE.indexOf('x') > 0) msg.push('Strange rule');",
    "        break;",
    "}",
    "returnValue(msg);"
].join('\n');
const ACTION = [
    "switch(customTransID) {",
    "    case 'APPROVE':",
    "        performFinalApproval();",
    "        break;",
    "}",
    "function performFinalApproval() {",
    "    item.performWorkflowTransitionByCustomID('UPON_FINAL_APPROVAL', 'x');",
    "    skipImplementation();",
    "}",
    "function skipImplementation() {",
    "    if(item.IMPLEMENTATION_RESPONSIBLE !== null) return;",
    "    item.performWorkflowTransitionByCustomID('CLOSE', 'Skipped');",
    "}"
].join('\n');
const CONDITION = "switch(customTransID) {\n    case 'RETURN_3':\n        if(item.ASSIGNEE !== null) access = true;\n        break;\n}";

const LINK = '/api/v3/workspaces/1033/items/7';
const field = (id, value) => ({ __self__ : LINK + '/views/1/fields/' + id, title : id, value });

function stub({ state = 1166, approvers = [], responsible = null, forbidden = false, offered } = {}) {
    return async (path) => {
        if(path === LINK) return { title : 'LCO-7', currentState : { link : '/api/v3/workspaces/1033/workflows/1/states/' + state, title : state === 1165 ? 'Review' : 'Creation' },
            sections : [{ link : LINK + '/views/1/sections/1', fields : [field('APPROVERS', approvers), field('APPROVAL_TYPE', null), field('TITLE', 'T'), field('IMPLEMENTATION_RESPONSIBLE', responsible), field('ASSIGNEE', null)] }] };
        if(path === LINK + '/workflows/1/transitions') return offered || (state === 1165
            ? [{ __self__ : '/api/v3/workspaces/1033/workflows/1/transitions/1780', name : 'Approve', comments : 'OPTIONAL' }]
            : [{ __self__ : '/api/v3/workspaces/1033/workflows/1/transitions/1777', name : 'Submit to Approvers', comments : 'OPTIONAL' }]);
        if(path === '/api/v3/workspaces/1033/fields') return { fields : ['APPROVERS', 'APPROVAL_TYPE', 'TITLE', 'IMPLEMENTATION_RESPONSIBLE', 'ASSIGNEE'].map(id => ({ __self__ : '/api/v3/workspaces/1033/views/1/fields/' + id, name : id === 'IMPLEMENTATION_RESPONSIBLE' ? 'Responsible' : id.charAt(0) + id.slice(1).toLowerCase() })) };
        if(path === '/api/rest/workflows/1033.json') {
            if(forbidden) { const e = new Error('403'); e.response = { status : 403 }; throw e; }
            return { workflow : {
                transitions : [
                    { transitionID : 1777, customID : 'SUBMIT_TO_APPROVERS_1', shortName : 'Submit to Approvers', fromState : { stateID : 1166 }, scriptValidationId : 1048, scriptActionId : 0, scriptConditionId : 0 },
                    { transitionID : 1780, customID : 'APPROVE', shortName : 'Approve', fromState : { stateID : 1165 }, scriptValidationId : 0, scriptActionId : 1047, scriptConditionId : 0 },
                    { transitionID : 1785, customID : 'RETURN_3', shortName : 'Return', fromState : { stateID : 1165 }, scriptValidationId : 0, scriptActionId : 0, scriptConditionId : 1049 }],
                scripts : [{ ID : 1048, uniqueName : 'Validations', code : VALIDATION }, { ID : 1047, uniqueName : 'Actions', code : ACTION }, { ID : 1049, uniqueName : 'Conditions', code : CONDITION }] } };
        }
        throw new Error('unerwarteter Pfad ' + path);
    };
}

test('feste Muster: leer, Anzahl, Verknüpfung; Unbekanntes bleibt unbekannt (Abnahme 34)', () => {
    const f = { APPROVERS : { value : [] }, APPROVAL_TYPE : { value : null }, TITLE : { value : 'T' }, ASSIGNEE : { value : { title : 'Poort' } } };
    assert.strictEqual(evaluate('item.APPROVERS.length === 0', f), true);
    assert.strictEqual(evaluate('(item.APPROVERS.length > 1) && (item.APPROVAL_TYPE === null)', f), false);
    assert.strictEqual(evaluate('item.ASSIGNEE !== null', f), true);
    assert.strictEqual(evaluate("item.TITLE === 'T'", f), true);
    assert.strictEqual(evaluate("item.TITLE.indexOf('x') > 0", f), null, 'Methodenaufruf: nicht auswertbar');
    assert.strictEqual(evaluate('item.HIDDEN === null', f), null, 'Feld nicht sichtbar: nicht auswertbar');
    assert.strictEqual(evaluate('item.APPROVERS.length === 0 || item.TITLE.indexOf(1)', f), true, 'oder mit einem wahren Teil');
    assert.strictEqual(humanize('item.ASSIGNEE !== null', { ASSIGNEE : 'Assignee' }), 'Assignee gesetzt');
});

test('Codex REV-005/006/007: strikter Vergleich, Kennzeichnung, Risiko nur auf oberster Ebene', () => {
    // Zahl gegen Text wird nicht geraten
    assert.strictEqual(evaluate('item.COUNT === 1', { COUNT : { value : '1' } }), null);
    assert.strictEqual(evaluate('item.COUNT === 1', { COUNT : { value : 1 } }), true);
    // Bedingung in einem Zweig: unsicher statt "scheitert"
    const nested = ["switch(customTransID) {", "    case 'APPROVE':", "        go();", "        break;", "}",
        "function go() {", "    item.performWorkflowTransitionByCustomID('A', 'x');", "    if(item.MODE === 'x') {", "        if(item.F !== null) return;", "    }",
        "    item.performWorkflowTransitionByCustomID('B', 'y');", "}"].join('\n');
    assert.deepStrictEqual(transitionRisks(nested, 'APPROVE').map(r => r.unsicher), [true]);
    assert.deepStrictEqual(transitionRisks(ACTION, 'APPROVE').map(r => r.unsicher), [false]);
});

test('nicht auswertbare Regel trägt die Kennzeichnung (REV-006)', async () => {
    defCache.clear();
    const r = await readiness.readiness({ stub : stub(), userId : 'u1' }, LINK);
    const p = r.schritte.find(x => x.schritt === 'Submit to Approvers').punkte.find(x => x.status === 'unbekannt');
    assert.match(p.meldung, /^Nicht automatisch prüfbar: Strange rule/);
});

test('Skripte zerlegen: Validierung, Risiko „zwei Übergänge in einem Lauf“', () => {
    const rules = validationRules(VALIDATION, 'SUBMIT_TO_APPROVERS_1');
    assert.deepStrictEqual(rules.map(r => r.meldung), ['At least one Approver must be defined', 'Approval Type needed', 'Strange rule']);
    assert.deepStrictEqual(transitionRisks(ACTION, 'APPROVE').map(r => r.feld), ['IMPLEMENTATION_RESPONSIBLE']);
    assert.deepStrictEqual(transitionRisks(ACTION, 'START'), []);
});

test('Creation ohne Approver: Submit to Approvers fehlt etwas, mit Beleg; mit Approver bereit (Abnahme 29)', async () => {
    defCache.clear();
    const r = await readiness.readiness({ stub : stub(), userId : 'u1' }, LINK);
    const s = r.schritte.find(x => x.schritt === 'Submit to Approvers');
    assert.strictEqual(s.status, 'fehlt');
    assert.ok(s.punkte.some(p => p.status === 'fehlt' && /At least one Approver/.test(p.meldung) && /Validations, Zeile 5/.test(p.beleg)));
    assert.ok(s.punkte.some(p => p.status === 'unbekannt' && /Strange rule/.test(p.meldung)), 'nicht auswertbar erscheint als Prüfen, nie als bereit');
    const ok = await readiness.readiness({ stub : stub({ approvers : [{ title : 'Poort' }] }), userId : 'u1' }, LINK);
    assert.ok(!ok.schritte.find(x => x.schritt === 'Submit to Approvers').punkte.some(p => p.status === 'fehlt'));
});

test('Review ohne Responsible: Approve scheitert; mit Responsible nicht; nicht angebotenes Return mit Bedingung (Abnahme 30)', async () => {
    defCache.clear();
    const r = await readiness.readiness({ stub : stub({ state : 1165 }), userId : 'u1' }, LINK);
    const a = r.schritte.find(x => x.schritt === 'Approve');
    assert.strictEqual(a.status, 'scheitert');
    assert.match(a.punkte[0].meldung, /Responsible/);
    assert.match(a.punkte[0].beleg, /Actions, Zeilen 11 und 12/);
    const ret = r.schritte.find(x => x.schritt === 'Return');
    assert.strictEqual(ret.status, 'nicht angeboten');
    assert.match(ret.punkte[0].meldung, /Assignee gesetzt/);
    defCache.clear();
    const ok = await readiness.readiness({ stub : stub({ state : 1165, responsible : { title : 'Poort' } }), userId : 'u1' }, LINK);
    assert.strictEqual(ok.schritte.find(x => x.schritt === 'Approve').status, 'bereit');
});

test('Anlegen: Felder für spätere Schritte (Abnahme 31)', async () => {
    defCache.clear();
    const h = await readiness.workspaceHints({ stub : stub(), userId : 'u1' }, 1033);
    const names = h.felder.map(f => f.feld);
    assert.ok(names.includes('Approvers') && names.includes('Responsible'));
    assert.deepStrictEqual(h.felder.find(f => f.feld === 'Responsible').schritte, ['Approve']);
});

test('ohne Recht auf die Workflow-Definition: Hinweis statt Fehler; kein Geheimnis im Ergebnis; kein Cache ohne Nutzer (Abnahme 33, 35)', async () => {
    defCache.clear();
    const r = await readiness.readiness({ stub : stub({ forbidden : true }), userId : 'u2' }, LINK);
    assert.match(r.hinweise[0], /keine Berechtigung/);
    assert.strictEqual(r.schritte[0].status, 'unbekannt');
    defCache.clear();
    const all = JSON.stringify(await readiness.readiness({ stub : stub(), userId : 'u1' }, LINK)) + JSON.stringify(await readiness.workspaceHints({ stub : stub(), userId : 'u1' }, 1033));
    assert.ok(!all.includes(SECRET) && !/clientSecret/.test(all));
    defCache.clear();
    await readiness.readiness({ stub : stub() }, LINK);
    assert.strictEqual(defCache.size, 0, 'ohne Nutzerkennung wird nichts zwischengespeichert');
});
