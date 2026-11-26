// Prüfskript für den PLM-Assistenten (claude/PLAN-home-agent.md §12). Aufruf: node test/agent-tools.check.js
// Eingaben: echte FM-Antworten aus contelosvies (test/fixtures, gezogen am 25.11.2026), Varianten daraus abgeleitet.
// FM-Aufrufe laufen über ctx.stub, es wird nichts live gelesen oder geschrieben.

const assert = require('node:assert/strict');
const fs     = require('fs');
const path   = require('path');

const tools  = require('../../services/ai/agent/tools');
const state  = require('../../services/ai/agent/state');
const home   = require('./fixtures/home-config');
const { trimRounds, isValid } = require('../../routes/agent')._internal;

const ITEM   = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'item-57-18764.json'), 'utf8'));
const FIELDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fields-57.json'), 'utf8'));
const LINK   = '/api/v3/workspaces/57/items/18764';

const clone = (x) => JSON.parse(JSON.stringify(x));

function setField(item, id, value) {
    for(let s of item.sections) for(let f of s.fields) if(String(f.__self__).endsWith('/' + id)) { f.value = value; return item; }
    throw new Error('Feld fehlt im Fixture: ' + id);
}

// FM-Stub: liefert je Pfad eine Antwort, zählt PATCH-Aufrufe
function makeCtx({ item = ITEM, fields = FIELDS, flat = [], attachments = [], changes = [], suppliers = [], etag = null, onPatch } = {}) {
    const calls = { patch : [] };
    const ctx = {
        cfg : home,
        fresh : async () => true,
        calls,
        stub : async (p, opt) => {
            if(opt.method === 'patch') { calls.patch.push({ path : p, data : opt.data, headers : opt.headers }); if(onPatch) return onPatch(); return {}; }
            if(p === LINK || /^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(p)) return opt.full ? { data : clone(item), headers : etag ? { etag } : {} } : clone(item);
            if(p.endsWith('/views/8/suppliers')) { if(suppliers === null) throw new Error('500'); return suppliers; }
            if(/\/fields$/.test(p)) return clone(fields);
            if(p.includes('/bom-items')) return { flatItems : flat };
            if(p.includes('/attachments')) return { attachments };
            if(p.endsWith('/views/2')) return changes;
            throw new Error('Stub kennt Pfad nicht: ' + p);
        }
    };
    return ctx;
}

const rule = (r, id) => r.results.find(x => x.id === id);
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('ok  ' + name); }

(async function() {

    // ---------- Eingabeprüfung ----------

    await check('Link-Regex: gültig, ungültig, fremder Host', () => {
        assert.deepEqual(tools.parseLink(LINK), { wsId : 57, dmsId : 18764 });
        assert.throws(() => tools.parseLink('https://evil.example/api/v3/workspaces/57/items/1'), tools.ToolError);
        assert.throws(() => tools.parseLink('/api/v3/workspaces/57/items/1/../../users'), tools.ToolError);
        assert.throws(() => tools.parseLink('//evil.example/api/v3/workspaces/57/items/1'), tools.ToolError);
    });

    await check('Werkzeug-Schemas: unbekanntes Argument, wsId, fieldId, Grenzen', () => {
        assert.throws(() => tools.checkArgs('get_item', { link : LINK, tenant : 'other' }), /Unbekanntes Argument/);
        assert.throws(() => tools.checkArgs('search_items', { query : 'x', wsId : '57' }), /wsId/);
        assert.throws(() => tools.checkArgs('search_items', { query : 'x', wsId : 0 }), /wsId/);
        assert.throws(() => tools.checkArgs('search_items', { query : 'x', wsId : 1.5 }), /wsId/);
        assert.throws(() => tools.checkArgs('search_items', { query : 'x'.repeat(201) }), /query/);
        assert.throws(() => tools.checkArgs('get_bom', { link : LINK, depth : 4 }), /depth/);
        assert.throws(() => tools.checkArgs('propose_change', { link : LINK, fields : [{ fieldId : '../X', value : 'a' }] }), /fieldId/);
        assert.throws(() => tools.checkArgs('propose_change', { link : LINK, fields : [{ fieldId : 'A', value : 'a', extra : 1 }] }), /unbekanntes Argument/);
        assert.throws(() => tools.checkArgs('propose_change', { link : LINK, fields : Array(11).fill({ fieldId : 'A', value : 'a' }) }), /1–10/);
        tools.checkArgs('search_items', { query : 'HEX NUT', wsId : 57 });
    });

    await check('Ergebnisgröße wird gekürzt und markiert', () => {
        const big = tools.cap({ items : Array.from({ length : 400 }, (_, i) => ({ title : 'x'.repeat(100), i })) }, 200, 'items');
        assert.equal(big.truncated, true);
        assert.ok(JSON.stringify(big).length <= 12000);
    });

    // ---------- Datenqualität auf echtem Item ----------

    await check('Echtes Item 01-0290 (Unreleased): Regeln laufen, R5 nicht anwendbar', async () => {
        const r = await tools.runTool(makeCtx({ flat : [{ item : { title : 'A' } }], attachments : [{ name : '01-0290.iam.dwf' }] }), 'check_data_quality', { link : LINK });
        assert.equal(r.lifecycle, 'Unreleased');
        assert.equal(rule(r, 'R1').status, 'ok');                      // Items 57 hat keine Pflichtfelder
        assert.equal(rule(r, 'R2').status, 'ok');                      // dwf vorhanden
        assert.equal(rule(r, 'R5').status, 'ok');
        assert.match(rule(r, 'R5').evidence, /nicht anwendbar/);
        assert.equal(rule(r, 'R7').status, 'ok');                      // DESCRIPTION = MAIN ASSEMBLY
        assert.deepEqual(r.results.map(x => x.id), ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8']);
    });

    await check('R1 Pflichtfeld wie item.js: required und dropDownSelection', async () => {
        const fields = clone(FIELDS);
        for(let f of fields.fields) {
            const id = f.urn.split('.').pop();
            if(id === 'BENENNUNG_EN') f.fieldValidators = [{ validatorName : 'required' }];
            if(id === 'MATERIAL')     f.fieldValidators = [{ validatorName : 'dropDownSelection' }];
        }
        const r = await tools.runTool(makeCtx({ fields }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R1').status, 'finding');
        assert.match(rule(r, 'R1').field, /BENENNUNG_EN/);
        assert.match(rule(r, 'R1').field, /MATERIAL/);
        assert.equal(tools.isFieldRequired({ validations : [{ validatorName : 'required' }] }), true);
        assert.equal(tools.isFieldRequired({ fieldValidators : [{ validatorName : 'maxlength' }] }), false);
    });

    await check('R2 Baugruppe ohne Viewable', async () => {
        const r = await tools.runTool(makeCtx({ flat : [{ item : { title : 'A' } }], attachments : [{ name : 'notes.txt' }] }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R2').status, 'finding');
    });

    await check('R3 Kaufteil: Feld leer und kein Sourcing -> Befund; Sourcing vorhanden -> ok; Sourcing nicht lesbar -> incomplete', async () => {
        const item = setField(setField(setField(clone(ITEM), 'MAKE_OR_BUY', { title : 'Buy' }), 'VENDOR', null), 'MANUFACTURER_PN', 'MPN-1');
        let r = await tools.runTool(makeCtx({ item }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R3').status, 'finding');
        assert.match(rule(r, 'R3').field, /VENDOR/);
        r = await tools.runTool(makeCtx({ item, suppliers : [{ supplier : { title : 'Acme' } }] }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R3').status, 'ok');
        r = await tools.runTool(makeCtx({ item, suppliers : null }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R3').status, 'incomplete');
    });

    await check('R2 Viewable auch über Dateityp ohne Endung', async () => {
        const r = await tools.runTool(makeCtx({ flat : [{ item : { title : 'A' } }], attachments : [{ name : 'Zeichnung', type : { extension : '.pdf' } }] }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R2').status, 'ok');
    });

    await check('R5 freigegeben mit offener Position, und über maxBomItems -> incomplete', async () => {
        const item = clone(ITEM); item.lifecycle.title = 'Production';
        const flat = [{ item : { title : 'P1', lifecycle : { title : 'Production' } } }, { item : { title : 'P2', lifecycle : { title : 'Unreleased' } } }];
        let r = await tools.runTool(makeCtx({ item, flat, attachments : [{ name : 'a.dwf' }] }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R5').status, 'finding');
        assert.match(rule(r, 'R5').evidence, /P2/);
        const many = Array.from({ length : home.quality.maxBomItems + 5 }, () => ({ item : { title : 'X', lifecycle : { title : 'Production' } } }));
        r = await tools.runTool(makeCtx({ item, flat : many, attachments : [{ name : 'a.dwf' }] }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R5').status, 'incomplete');
    });

    await check('R7 Beschreibung = Nummer', async () => {
        const item = setField(clone(ITEM), 'DESCRIPTION', '01-0290');
        const r = await tools.runTool(makeCtx({ item }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R7').status, 'finding');
    });

    await check('R6 mit echter /views/2-Struktur: offen und ohne Bewegung -> Befund', async () => {
        // Struktur wie FM für Item 57/14668 liefert (CR-000001, 25.11.2026), gekürzt
        const changes = [
            { item : { link : '/api/v3/workspaces/83/items/8892', title : 'CR-000001 - Correct layer shifting during print', currentState : 'Review & Impact Analysis' },
              'workflow-state' : { title : 'Review & Impact Analysis' }, 'last-workflow-history' : { created : '2023-09-27T06:19:13.965-04:00' } },
            { item : { link : '/api/v3/workspaces/84/items/1', title : 'CO-000009 - erledigt', currentState : 'Completed' },
              'workflow-state' : { title : 'Completed' }, 'last-workflow-history' : { created : '2023-01-01T00:00:00Z' } }
        ];
        const r = await tools.runTool(makeCtx({ changes }), 'check_data_quality', { link : LINK });
        assert.equal(rule(r, 'R6').status, 'finding');
        assert.match(rule(r, 'R6').evidence, /CR-000001/);
        assert.doesNotMatch(rule(r, 'R6').evidence, /CO-000009/);
        const recent = [{ ...changes[0], 'last-workflow-history' : { created : new Date().toISOString() } }];
        assert.equal(rule(await tools.runTool(makeCtx({ changes : recent }), 'check_data_quality', { link : LINK }), 'R6').status, 'ok');
    });

    await check('Workspace ohne Konfiguration -> skipped, nie geraten', async () => {
        const r = await tools.runTool(makeCtx(), 'check_data_quality', { link : '/api/v3/workspaces/95/items/1' });
        for(let id of ['R2', 'R3', 'R4', 'R5', 'R7']) assert.equal(rule(r, id).status, 'skipped');
    });

    // ---------- Vorschlag + Anwenden ----------

    await check('Freigabeliste: Status-/CREATE_ONLY-/nicht gelistete Felder abgelehnt', async () => {
        await assert.rejects(tools.runTool(makeCtx(), 'propose_change', { link : LINK, fields : [{ fieldId : 'NUMBER', value : 'X' }] }), /nicht freigegeben/);
        const allowedCfg = clone(home); allowedCfg.agent.editableFields[57].push('BENENNUNG_EN');
        const ctx = makeCtx(); ctx.cfg = allowedCfg;
        await assert.rejects(tools.runTool(ctx, 'propose_change', { link : LINK, fields : [{ fieldId : 'BENENNUNG_EN', value : 'X' }] }), /nicht editierbar/);
        await assert.rejects(tools.runTool(makeCtx(), 'propose_change', { link : '/api/v3/workspaces/95/items/1', fields : [{ fieldId : 'DESCRIPTION', value : 'X' }] }), /keine Vorschläge/);
        const locked = clone(ITEM); locked.sections.find(s => String(s.link).endsWith('/1269')).sectionLocked = true;
        await assert.rejects(tools.runTool(makeCtx({ item : locked }), 'propose_change', { link : LINK, fields : [{ fieldId : 'DESCRIPTION', value : 'X' }] }), /nicht editierbar/);
        const formula = clone(FIELDS); formula.fields.find(f => f.urn.endsWith('.DESCRIPTION')).formulaField = true;
        await assert.rejects(tools.runTool(makeCtx({ fields : formula }), 'propose_change', { link : LINK, fields : [{ fieldId : 'DESCRIPTION', value : 'X' }] }), /nicht editierbar/);
    });

    await check('Vorschlag liefert Vorher-Wert aus FM, schreibt nicht', async () => {
        const ctx = makeCtx();
        const p = await tools.runTool(ctx, 'propose_change', { link : LINK, fields : [{ fieldId : 'DESCRIPTION', value : 'Hauptbaugruppe Filterturm' }] });
        assert.equal(p.fields[0].before, 'MAIN ASSEMBLY');
        assert.equal(ctx.calls.patch.length, 0);
    });

    await check('Anwenden: gleicher Vorher-Wert -> ein PATCH; abweichend -> conflict ohne PATCH', async () => {
        const proposal = { link : LINK, fields : [{ fieldId : 'DESCRIPTION', before : 'MAIN ASSEMBLY', after : 'Neu' }] };
        let ctx = makeCtx();
        assert.deepEqual(await tools.applyProposal(ctx, proposal), { status : 'applied', conditional : false });
        assert.equal(ctx.calls.patch.length, 1);
        const section = ctx.calls.patch[0].data.sections[0];
        assert.equal(section.link, LINK + '/views/1/sections/1269');
        assert.deepEqual(section.fields[0], { __self__ : LINK + '/views/1/fields/DESCRIPTION', title : 'Beschreibung DE', value : 'Neu' });
        ctx = makeCtx({ item : setField(clone(ITEM), 'DESCRIPTION', 'von jemand anderem geändert') });
        assert.deepEqual(await tools.applyProposal(ctx, proposal), { status : 'conflict', field : 'DESCRIPTION' });
        assert.equal(ctx.calls.patch.length, 0);
        ctx = makeCtx({ item : setField(clone(ITEM), 'DESCRIPTION', 'MAIN ASSEMBLY ') });          // nur Leerzeichen geändert
        assert.equal((await tools.applyProposal(ctx, proposal)).status, 'conflict');
        assert.equal(ctx.calls.patch.length, 0);
    });

    await check('Anwenden: ETag geht als If-Match mit, 412 -> conflict', async () => {
        const proposal = { link : LINK, fields : [{ fieldId : 'DESCRIPTION', before : 'MAIN ASSEMBLY', after : 'Neu' }] };
        let ctx = makeCtx({ etag : 'W/"42"' });
        assert.deepEqual(await tools.applyProposal(ctx, proposal), { status : 'applied', conditional : true });
        assert.equal(ctx.calls.patch[0].headers['If-Match'], 'W/"42"');
        ctx = makeCtx({ etag : 'W/"42"', onPatch : () => { const e = new Error('412'); e.response = { status : 412 }; throw e; } });
        assert.equal((await tools.applyProposal(ctx, proposal)).status, 'conflict');
    });

    await check('Nach Fehler: FM-Stand bestimmt applied / pending / conflict', async () => {
        const proposal = { link : LINK, fields : [{ fieldId : 'DESCRIPTION', before : 'MAIN ASSEMBLY', after : 'Neu' }] };
        assert.equal(await tools.probeProposal(makeCtx(), proposal), 'pending');
        assert.equal(await tools.probeProposal(makeCtx({ item : setField(clone(ITEM), 'DESCRIPTION', 'Neu') }), proposal), 'applied');
        assert.equal(await tools.probeProposal(makeCtx({ item : setField(clone(ITEM), 'DESCRIPTION', 'Drittes') }), proposal), 'conflict');
    });

    // ---------- Agent-Zustand ----------

    await check('Zustand: Login löscht und erhöht Generation', () => {
        const st = state.get('s-login', true);
        st.history.push([{ role : 'user', content : 'x' }]);
        const g = state.generation('s-login');
        state.clear('s-login');
        assert.equal(state.get('s-login', false), null);
        assert.equal(state.generation('s-login'), g + 1);
        state._generations.get('s-login').at = 0;                       // alt und ohne Zustand -> wird entfernt
        state.sweep();
        assert.equal(state._generations.has('s-login'), false);
    });

    await check('Zustand: Verdrängung schont busy/applying, alle aktiv -> null', () => {
        state._states.clear();
        for(let i = 0; i < state.MAX_STATES; i++) { const s = state.get('s' + i, true); s.busy = true; s.lastUsed = i; }
        assert.equal(state.get('neu', true), null);
        const idle = state._states.get('s5'); idle.busy = false;
        assert.ok(state.get('neu', true));
        assert.equal(state._states.has('s5'), false);
        assert.equal(state._states.has('s0'), true);                    // älter, aber busy
        state._states.clear();
    });

    await check('Globale Grenzen: gleichzeitig und pro Tag', () => {
        assert.equal(state.acquireSlot(2, 1000), 'ok');
        assert.equal(state.acquireSlot(2, 1000), 'ok');
        assert.equal(state.acquireSlot(2, 1000), 'busy');
        state.releaseSlot(); state.releaseSlot();
        let r; let n = 0;
        while((r = state.acquireSlot(5, 3 + 2)) === 'ok') { state.releaseSlot(); n++; if(n > 10) break; }
        assert.equal(r, 'daily');
    });

    await check('Vorschläge: höchstens 20, abgelaufene werden entfernt', () => {
        const st = state.get('s-prop', true);
        for(let i = 0; i < 25; i++) state.addProposal(st, { id : 'p' + i, link : LINK, fields : [] });
        assert.equal(st.proposals.size, 20);
        for(let p of st.proposals.values()) p.expires = 0;
        state.sweep();
        assert.equal(st.proposals.size, 0);
    });

    // ---------- Verlauf ----------

    await check('Verlauf: isValid erkennt fehlendes tool_result', () => {
        const use = { role : 'assistant', content : [{ type : 'tool_use', id : 't1', name : 'get_item', input : {} }] };
        assert.equal(isValid([{ role : 'user', content : 'a' }, use]), false);
        assert.equal(isValid([{ role : 'user', content : 'a' }, use, { role : 'user', content : [{ type : 'tool_result', tool_use_id : 't1', content : '{}' }] }]), true);
    });

    await check('Verlauf: Kürzung nur um ganze Runden, danach ohne Denk-Blöcke', () => {
        const round = (i) => [{ role : 'user', content : [{ type : 'text', text : 'q' + i }] },
                              { role : 'assistant', content : [{ type : 'thinking', thinking : '', signature : 's' }, { type : 'text', text : 'a' + i }] }];
        let rounds = Array.from({ length : 10 }, (_, i) => round(i));
        rounds = trimRounds(rounds);
        assert.equal(rounds.length, 10);
        assert.ok(rounds[9][1].content.some(b => b.type === 'thinking'));  // nichts gekürzt -> Denk-Blöcke bleiben
        rounds = trimRounds(rounds.concat([round(10)]));
        assert.equal(rounds.length, 10);
        assert.equal(rounds[0][0].content[0].text, 'q1');
        assert.ok(rounds.every(r => r.every(m => !m.content.some(b => b.type === 'thinking'))));
    });

    await check('Reiter fehlt im Workspace: Hinweis statt FM-Aufruf (Suppliers ohne Betroffene Items)', async function() {
        const calls = [];
        const ctx = { stub : async (path) => { calls.push(path); return path.endsWith('/tabs') ? [{ workspaceTabName : 'ITEM_DETAILS' }, { workspaceTabName : 'WORKFLOW_ACTIONS' }] : { affectedItems : [] }; } };
        tools._tabCache.clear();
        const result = await tools.runTool(ctx, 'get_affected_items', { link : '/api/v3/workspaces/14/items/34012' });
        assert.ok(/keinen Reiter "Betroffene Items"/.test(result.hinweis));
        assert.deepEqual(calls, ['/api/v3/workspaces/14/tabs'], 'kein Aufruf von /views/11');
        tools._tabCache.clear();
    });

    console.log('\n' + passed + ' Prüfungen bestanden');
    process.exit(0);

})().catch(function(error) { console.error('FEHLER', error); process.exit(1); });
