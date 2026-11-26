// Werkzeug explain_problem (PLAN-freigabe.md B10, Abnahme 25–28): Fakten sammeln, Skriptauszug ohne Zugangsdaten, Meldungen deuten.
// FM über ctx.stub, nichts live.
const { test } = require('node:test');
const assert = require('node:assert');

const tools   = require('../../services/ai/agent/tools');
const explain = require('../../services/ai/agent/explain');

const FAKE_SECRET = 'Zq9xW2mT7vB4nK8pL1sR6yH3jF5dC0aE';   // darf nirgends im Ergebnis auftauchen
const SCRIPT = [
    "var clientSecret = '" + FAKE_SECRET + "';",
    "var auth = 'Basic ' + clientId;",
    "var other = { k : '" + FAKE_SECRET + "' };",
    "switch(customTransID) {",
    "    case 'START':",
    "        reset();",
    "        break;",
    "    case 'APPROVE':",
    "        performFinalApproval();",
    "        break;",
    "}",
    "function reset() { item.TITLE = ''; }",
    "function performFinalApproval() {",
    "    item.performWorkflowTransitionByCustomID('UPON_FINAL_APPROVAL', 'x');",
    "    send('" + FAKE_SECRET + "');",
    "    skipImplementation();",
    "}",
    "function skipImplementation() {",
    "    var token = getAccessToken();",
    "    if(item.IMPLEMENTATION_RESPONSIBLE !== null) return;",
    "    item.performWorkflowTransitionByCustomID('CLOSE', 'Skipped');",
    "}"
].join('\n');

const LINK = '/api/v3/workspaces/1033/items/5';

function fake({ workflow403 = false, title = 'LCO-1', withVersions = false, extraRequired = false } = {}) {
    return async (path) => {
        if(path === LINK) return {
            title, currentState : { link : '/api/v3/workspaces/1033/workflows/1/states/1165', title : 'Review' },
            lifecycle : { title : 'Unreleased' }, itemLocked : true, workingVersion : true,
            sections : [
                { link : LINK + '/views/1/sections/2325', title : 'Header', sectionLocked : true, fields : [
                    { __self__ : LINK + '/views/1/fields/TITLE', title : 'Title', value : '' } ] },
                { link : LINK + '/views/1/sections/2328', title : 'KPIs', sectionLocked : false, fields : [] }
            ] };
        if(path.endsWith('/fields')) return { fields : [
            { __self__ : '/api/v3/workspaces/1033/views/1/fields/TITLE', name : 'Title', visibility : 'ALWAYS', fieldValidators : [{ validatorName : 'required' }] } ].concat(extraRequired ? [
            { __self__ : '/api/v3/workspaces/1033/views/1/fields/HIDDEN_REQ', name : 'Verdeckt', visibility : 'ALWAYS', fieldValidators : [{ validatorName : 'required' }] } ] : []) };
        if(path.endsWith('/sections')) return [
            { __self__ : '/api/v3/workspaces/1033/sections/2325', name : 'Header' },
            { __self__ : '/api/v3/workspaces/1033/sections/2327', name : 'Required Implementation Activities' },
            { __self__ : '/api/v3/workspaces/1033/sections/2328', name : 'KPIs' } ];
        if(path.endsWith('/workflows/1/transitions')) return [
            { __self__ : '/api/v3/workspaces/1033/workflows/1/transitions/1780', name : 'Approve', comments : 'OPTIONAL' } ];
        if(path === '/api/rest/workflows/1033.json') {
            if(workflow403) { const e = new Error('403'); e.response = { status : 403 }; throw e; }
            return { workflow : {
                states : [{ stateID : 1165, shortName : 'Review' }, { stateID : 1167, shortName : 'Approved' }],
                transitions : [{ transitionID : 1780, customID : 'APPROVE', shortName : 'Approve', fromState : { stateID : 1165 }, toState : { stateID : 1165 },
                                 scriptConditionId : 0, scriptValidationId : 0, scriptActionId : 1047 }],
                scripts : [{ ID : 1047, uniqueName : 'Lean Change Orders WF Actions', code : SCRIPT }] } };
        }
        if(path === LINK + '/versions') {
            if(!withVersions) { const e = new Error('404'); e.response = { status : 404 }; throw e; }
            return { versions : [
                { item : { link : '/api/v3/workspaces/1033/items/6' }, status : 'WORKING', lifecycle : { title : 'Released' } },
                { item : { link : LINK }, status : 'LATEST', version : 'A', lifecycle : { title : 'Released' } } ] };
        }
        throw new Error('unerwarteter Pfad ' + path);
    };
}

test('Schema: explain_problem ist registriert und prüft seine Argumente', () => {
    assert.ok(tools.TOOLS.some(t => t.name === 'explain_problem'));
    tools.checkArgs('explain_problem', { link : LINK, transition : 'Approve', status : 409, message : 'x' });
    assert.throws(() => tools.checkArgs('explain_problem', { link : 'x' }), /Item-Link/);
    assert.throws(() => tools.checkArgs('explain_problem', { link : LINK, status : 99 }), /status/);
    assert.throws(() => tools.checkArgs('explain_problem', { link : LINK, message : 'a'.repeat(2001) }), /message/);
});

test('Approve-Fehler: Skriptauszug folgt der Aufrufkette, Feldwert und Meldung werden erkannt (Abnahme 25)', async () => {
    const r = await explain.explainProblem({ stub : fake() }, { link : LINK, transition : 'Approve', status : 409,
        message : 'There has been a problem running a custom action (Lean Change Orders WF Actions). Error reference: 1057 Current state: [REVIEW]. Expected: [APPROVED]' });
    const s = r.schritt;
    assert.strictEqual(s.name, 'Approve');
    assert.strictEqual(s.fuerDichAngeboten, true);
    assert.strictEqual(s.ausAktuellemZustand, true);
    const auszug = s.skripte[0].auszug;
    assert.match(auszug, /9: +performFinalApproval\(\);/);
    assert.match(auszug, /function skipImplementation/);
    assert.doesNotMatch(auszug, /function reset/, 'nur Funktionen des gefragten Schritts');
    assert.strictEqual(s.skripte[0].name, 'Lean Change Orders WF Actions');
    assert.deepStrictEqual(r.meldung.erkannt, { skript : 'Lean Change Orders WF Actions', fehlerreferenz : '1057', zustandIst : 'REVIEW', zustandErwartet : 'APPROVED' });
    assert.ok(r.hinweise.some(h => /zwei Übergänge/.test(h)));
    assert.ok(r.hinweise.some(h => /nicht abrufbar/.test(h)));
});

test('Sperren und Pflichtfelder: leeres Pflichtfeld mit Abschnitt, gesperrte und unsichtbare Abschnitte (Abnahme 26)', async () => {
    const r = await explain.explainProblem({ stub : fake() }, { link : LINK, status : 400, message : 'Could not find section 2327 in workspace 1,033' });
    assert.deepStrictEqual(r.pflichtfelderLeer, [{ feld : 'Title', id : 'TITLE', abschnitt : 'Header' }]);
    assert.deepStrictEqual(r.gesperrteAbschnitte, ['Header']);
    assert.deepStrictEqual(r.unsichtbareAbschnitte, ['Required Implementation Activities']);
    assert.strictEqual(r.meldung.erkannt.abschnitt, 'Required Implementation Activities');
    assert.strictEqual(r.gesperrt, true);
});

test('Keine Zugangsdaten im Ergebnis (Abnahme 27)', async () => {
    const r = await explain.explainProblem({ stub : fake() }, { link : LINK, transition : '/api/v3/workspaces/1033/workflows/1/transitions/1780' });
    const json = JSON.stringify(r);
    assert.ok(!json.includes(FAKE_SECRET), 'Geheimwert im Ergebnis');
    assert.ok(!/clientSecret|clientId/.test(json), 'Zeile mit Zugangsdaten-Muster nicht ausgeblendet');
    assert.match(json, /\[ausgeblendet\]/);
    // auch direkt am Maskierer: lange Schlüssel in sonst harmlosen Zeilen
    assert.ok(!explain._internal.mask("x = '" + FAKE_SECRET + "';").join('').includes(FAKE_SECRET));
});

test('Ohne Recht auf Skripte: Erklärung ohne Skript mit Hinweis (Abnahme 28)', async () => {
    const r = await explain.explainProblem({ stub : fake({ workflow403 : true }) }, { link : LINK, transition : 'Approve' });
    assert.ok(r.nichtLesbar.some(n => /keine Berechtigung/.test(n)));
    assert.strictEqual(r.schritt.skripte, undefined);
    assert.strictEqual(r.schritt.fuerDichAngeboten, true);
});

test('Maskierung (R6-005): Schreibweisen mit Leerzeichen, unquotierte Schlüssel; Konstanten und Funktionsnamen bleiben', () => {
    const m = (line) => explain._internal.mask(line).join('\n');
    for(const line of ['// client id: abc', 'var api key = 1', 'headers["x-api-key"] = k', 'const private key = 1', "auth = 'Basic QWxhZGRpbjpvcGVu'", 'refresh_token = t'])
        assert.strictEqual(m(line), '[ausgeblendet]', line);
    assert.ok(!m('url = base + ' + FAKE_SECRET).includes(FAKE_SECRET), 'unquotierter Schlüssel');
    assert.strictEqual(m("    case \"PERFORM_DIRECT_APPROVAL\":"), "    case \"PERFORM_DIRECT_APPROVAL\":");
    assert.strictEqual(m("item.performWorkflowTransitionByCustomID('CLOSE');"), "item.performWorkflowTransitionByCustomID('CLOSE');");
});

test('Maskierung (REV-005): reine Buchstabenwerte in Anführungszeichen, Meldungstext', async () => {
    const letters = 'QwErTyUiOpAsDfGhJkLzXcVbNmQwErTy';   // 32 Buchstaben, unauffällig benannt
    assert.ok(!explain._internal.mask("var cfg = '" + letters + "';").join('').includes(letters));
    assert.strictEqual(explain._internal.mask("x = 'IMPLEMENTATION_RESPONSIBLE';")[0], "x = 'IMPLEMENTATION_RESPONSIBLE';", 'Feld-ID bleibt');
    const r = await explain.explainProblem({ stub : fake() }, { link : LINK, status : 500, message : 'Fehler mit client_secret=' + FAKE_SECRET + ' und Wert "' + letters + '"' });
    assert.ok(!JSON.stringify(r).includes(FAKE_SECRET) && !JSON.stringify(r).includes(letters), 'Meldung wird maskiert');
});

test('Lebenszyklus-Freischaltung (REV-006): bei "no lifecycle transitions" je Übergang die freigeschalteten Workspaces', async () => {
    const base = fake();
    const stub = async (path, opt) => {
        if(path === LINK) { const i = await base(path, opt); i.lifecycle = { title : 'Released' }; return i; }
        if(path === '/api/v3/workspaces/1033/transitions') return { transitions : [
            { __self__ : '/api/v3/workflows/9/transitions/15', name : 'Revise', fromState : { title : 'Released' }, toState : { title : 'Released' },
              workspaces : [{ link : '/api/v3/workspaces/78', title : 'Quick Releases' }] },
            { __self__ : '/api/v3/workflows/9/transitions/14', name : 'Release', fromState : { title : 'Unreleased' }, toState : { title : 'Released' }, workspaces : [] } ] };
        return base(path, opt);
    };
    const r = await explain.explainProblem({ stub }, { link : LINK, status : 400, message : 'Item 5 cannot be added as no lifecycle transitions are available.' });
    assert.deepStrictEqual(r.lebenszyklusUebergaenge, [{ name : 'Revise', nach : 'Released', link : '/api/v3/workflows/9/transitions/15', freigeschaltetFuer : ['Quick Releases'] }]);
    const ohne = await explain.explainProblem({ stub }, { link : LINK });
    assert.strictEqual(ohne.lebenszyklusUebergaenge, undefined, 'ohne Lebenszyklus-Bezug kein zusätzlicher Aufruf');
});

test('Lange Konstante im case (eigener Befund): Auszug findet den Block', () => {
    const code = "switch(customTransID) {\n    case \"PERFORM_DIRECT_APPROVAL\":\n        doIt();\n        break;\n}\nfunction doIt() { item.X = 1; }";
    const r = explain._internal.excerpt(code, 'PERFORM_DIRECT_APPROVAL');
    assert.strictEqual(r.abschnittGefunden, true);
    assert.match(r.auszug, /function doIt/);
});

test('Lebenszyklus-Link (R6-001): Hinweis statt falscher Zuordnung', async () => {
    const r = await explain.explainProblem({ stub : fake() }, { link : LINK, transition : '/api/v3/workflows/9223372036854775807/transitions/15' });
    assert.match(r.schritt.hinweis, /Lebenszyklus-Übergang/);
    assert.strictEqual(r.schritt.skripte, undefined);
});

test('Versionen (R6-003) und nicht prüfbare Pflichtfelder (R6-004)', async () => {
    const r = await explain.explainProblem({ stub : fake({ withVersions : true, extraRequired : true }) }, { link : LINK });
    assert.deepStrictEqual(r.versionen.dieserLink, { status : 'LATEST', version : 'A', lebenszyklus : 'Released' });
    assert.strictEqual(r.versionen.arbeitsversion.link, '/api/v3/workspaces/1033/items/6');
    assert.deepStrictEqual(r.pflichtfelderNichtPruefbar, ['Verdeckt']);
    const ohne = await explain.explainProblem({ stub : fake() }, { link : LINK });
    assert.strictEqual(ohne.versionen, undefined, '404 = Workspace ohne Revisionen, kein Eintrag');
    assert.ok(!(ohne.nichtLesbar || []).includes('Versionen'));
});

test('Meldungen ohne Skript: 412, working version, lifecycle', () => {
    const t = (status, msg) => explain._internal.readMessage(status, msg, () => '').hinweise.join(' ');
    assert.match(t(412, ''), /geändert/);
    assert.match(t(400, 'Item 1 is not a working version'), /Arbeitsversion/);
    assert.match(t(400, 'cannot be added as no lifecycle transitions are available'), /Status-Editor/);
});
