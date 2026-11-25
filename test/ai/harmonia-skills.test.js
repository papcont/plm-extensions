// Harmonia-Arbeitsbereich: Skills laden und prüfen, Freigabe nach Modul/Werkzeug, Wissen deterministisch (Plan Harmonia §4)
const { test } = require('node:test');
const assert = require('node:assert');

const skills    = require('../../services/ai/agent/skills');
const knowledge = require('../../services/ai/agent/knowledge');
const tools     = require('../../services/ai/agent/tools');

const TOOL_NAMES = tools.TOOLS.map(t => t.name);
const MODULES    = ['core', 'bom', 'change-quality', 'service', 'iot', 'supplier', 'product', 'integration', 'assistant', 'admin'];

test('alle Skills im Repo laden ohne Fehler und nennen nur bekannte Werkzeuge', () => {
    const r = skills.init({ tenant : 'contelosuxdemo', knownTools : TOOL_NAMES, knownModules : MODULES });
    assert.ok(r.skills >= 5, 'mindestens die 5 Skills aus Stufe 1+2');
    assert.ok(r.knowledge > 0 && r.knowledge <= 30020);
});

test('Freigabe: Skill erscheint nur mit gebuchtem Modul und allen Werkzeugen', () => {
    skills.init({ tenant : 'contelosuxdemo', knownTools : TOOL_NAMES, knownModules : MODULES });
    const all = skills.available(() => true, TOOL_NAMES).map(s => s.name);
    assert.ok(all.includes('prozess-anlegen'));
    const noChange = skills.available(m => m !== 'change-quality', TOOL_NAMES).map(s => s.name);
    assert.ok(!noChange.includes('prozess-anlegen'), 'ohne change-quality kein prozess-anlegen');
    const noItem = skills.available(() => true, TOOL_NAMES.filter(t => t !== 'propose_item')).map(s => s.name);
    assert.ok(!noItem.includes('prozess-anlegen'), 'ohne propose_item kein prozess-anlegen');
    assert.strictEqual(skills.loadSkill('prozess-anlegen', m => m !== 'change-quality', TOOL_NAMES), null);
    const full = skills.loadSkill('prozess-anlegen', () => true, TOOL_NAMES);
    assert.ok(full && full.anleitung.includes('## Vorgehen'));
});

test('System-Text enthält Prompt, Skill-Liste und Wissen, aber keine Skill-Volltexte', () => {
    skills.init({ tenant : 'contelosuxdemo', knownTools : TOOL_NAMES, knownModules : MODULES });
    const text = skills.systemText(() => true, TOOL_NAMES);
    assert.ok(text.includes('Verfügbare Skills'));
    assert.ok(text.includes('Wissen zu diesem Mandanten'));
    assert.ok(!text.includes('## Vorgehen'), 'Volltext nur über skill_laden');
});

test('Fehlerhafte Skills und Mandantennamen werden abgewiesen', () => {
    assert.throws(() => skills._parse('kein Kopf', 'x.md'), /Kopf/);
    assert.throws(() => skills.checkTenant('../etc'), /Ungültiger Mandantenname/);
    assert.throws(() => skills.checkTenant('abc', ['xyz']), /Unbekannter Mandant/);
    assert.throws(() => skills.inside('..', 'package.json'), /außerhalb/);
    assert.throws(() => skills.init({ tenant : 'contelosuxdemo', knownTools : ['get_item'], knownModules : MODULES }), /unbekannte Werkzeuge/);
});

test('Wissen: deterministisch, sortiert, ohne Zeitstempel, Tabellenzeichen entschärft', () => {
    const meta = { tenant : 't', roles : { items : 57, problemReports : 82 }, workspaces : {
        82 : { name : 'Problem | Reports', tabs : ['ITEM_DETAILS', 'LINKEDITEMS'], states : ['Review', 'Open'], required : [{ id : 'TITLE', title : 'Title' }] },
        57 : { name : 'Items', tabs : ['BOM_LIST'], states : null, required : [] } } };
    const a = knowledge.build(meta), b = knowledge.build(JSON.parse(JSON.stringify(meta)));
    assert.strictEqual(a, b);
    assert.ok(a.indexOf('| 57 |') < a.indexOf('| 82 |'), 'nach ID sortiert');
    assert.ok(a.includes('Problem   Reports') || a.includes('Problem Reports'), 'Pipe entschärft');
    assert.ok(a.includes('kein Workflow'));
    assert.ok(a.includes('TITLE „Title“'));
    assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(a));
    const q = knowledge.build({ tenant : 't', roles : {}, workspaces : { 57 : { name : 'Items', tabs : [], states : null, required : [],
        quality : [{ rule : 'mpnField', id : 'MANUFACTURER_PN', title : 'Manufacturer P/N' }, { rule : 'classField', id : 'CLASS_NAME', title : 'Class' }] } } });
    assert.ok(q.includes('## Felder der Datenqualitäts-Regeln'));
    assert.ok(q.indexOf('classField') < q.indexOf('mpnField'), 'sortiert');
});
