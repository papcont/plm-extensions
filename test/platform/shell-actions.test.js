// Gemeinsamer Anlage-Endpunkt (Plan Harmonia §5.4): Idempotenz, keine FM-Schreibaufrufe bei ungültiger Eingabe,
// Wiederaufnahme nach verlorener Antwort, Verknüpfungsstrategie, Anhang-Marker, Parser-Grenze 64 kB.
const { test, after } = require('node:test');
const assert  = require('node:assert');
const fs      = require('fs');
const path    = require('path');
const http    = require('node:http');
const express = require('express');

const dataStore = require('../../lib/data-store');
dataStore.setTenant('test-shell-actions');
const actions = require('../../services/ai/agent/actions');
const files   = require('../../services/ai/agent/files');

after(() => fs.rmSync(path.join(dataStore.ROOT, 'test-shell-actions'), { recursive : true, force : true }));

const uuid = () => require('crypto').randomUUID();
const ITEM = '/api/v3/workspaces/57/items/100', ITEM2 = '/api/v3/workspaces/57/items/101';
const ACTION = { id : 'pr-item', title : 'Problem Report zu diesem Item', toWsId : 82, fromWsIds : [57], linkField : 'AFFECTED_ITEM', many : 'LINKEDITEMS', imageFields : ['IMAGE_1'] };

const DEFS = { fields : [
    { __self__ : '/api/v3/workspaces/82/views/1/fields/TITLE', name : 'Title', type : { title : 'Single Line Text', link : '/api/v3/field-types/4' }, editability : 'ALWAYS', fieldLength : 100, fieldValidators : [{ validatorName : 'required' }] },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/DESCRIPTION', name : 'Description', type : { title : 'Paragraph', link : '/api/v3/field-types/8' }, editability : 'ALWAYS' },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/PRIORITY', name : 'Priority', type : { title : 'Radio Button', link : '/api/v3/field-types/10' }, editability : 'ALWAYS', picklist : '/api/v3/lookups/PRIO' },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/AFFECTED_ITEM', name : 'Affected Item', type : { title : 'Single Selection', link : '/api/v3/field-types/20' }, editability : 'ALWAYS', picklist : '/api/v3/lookups/WS', picklistFieldDefinition : '/api/v3/workspaces/57/views/1/fields/DESCRIPTOR' },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/NUMBER', name : 'Number', type : { title : 'Auto Number', link : '/api/v3/field-types/11' }, editability : 'NEVER' },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/IMAGE_1', name : 'Image 1', type : { title : 'Image', link : '/api/v3/field-types/15' }, editability : 'ALWAYS' },
    { __self__ : '/api/v3/workspaces/82/views/1/fields/ITEM_IMAGE', name : 'Item Image', type : { title : 'Image', link : '/api/v3/field-types/15' }, editability : 'NEVER', derived : true,
      derivedFieldSource : { __self__ : '/api/v3/workspaces/82/views/1/fields/AFFECTED_ITEM' } }
] };
const SECTIONS = [
    { __self__ : '/api/v3/workspaces/82/sections/373', fields : ['TITLE', 'NUMBER', 'AFFECTED_ITEM', 'PRIORITY', 'DESCRIPTION'].map(id => ({ link : '/api/v3/workspaces/82/views/1/fields/' + id, type : 'FIELD' })) },
    { __self__ : '/api/v3/workspaces/82/sections/375', fields : [{ link : '/api/v3/workspaces/82/sections/375/matrices/1', type : 'MATRIX' }],
      matrices : [{ fields : [[{ link : '/api/v3/workspaces/82/views/1/fields/IMAGE_1' }]] }] }
];

// Simuliertes FM: zählt Schreibaufrufe, Verhalten je Test einstellbar
function fakeFM(opts = {}) {
    const calls = [];
    let created = 0;
    const affected = new Set(opts.affected || []);
    const stub = async (p, o = {}) => {
        const method = o.method || 'get';
        calls.push({ method, path : p, data : o.data });
        if(method === 'get') {
            if(p === '/api/v3/workspaces/82/fields') return DEFS;
            if(p === '/api/v3/workspaces/82/sections') return SECTIONS;
            if(p === '/api/v3/workspaces/82/tabs') return (opts.tabs || ['ITEM_DETAILS', 'LINKEDITEMS']).map(n => ({ workspaceTabName : n }));
            if(p.startsWith('/api/v3/lookups/PRIO')) return { totalCount : 2, items : [{ link : '/api/v3/lookups/PRIO/options/1' }, { link : '/api/v3/lookups/PRIO/options/2' }] };
            if(/^\/api\/v3\/workspaces\/57\/items\/\d+$/.test(p)) { if(opts.unreadable === p) { const e = new Error('403'); e.response = { status : 403 }; throw e; } return { title : 'Teil ' + p }; }
            if(p.startsWith('/api/v3/workspaces/82/views/1/pivots/AFFECTED_ITEM?pivotItemId=')) return { sections : [{ link : '/api/v3/workspaces/82/sections/375',
                fields : [{ __self__ : '/api/v3/workspaces/82/views/1/fields/ITEM_IMAGE', value : { link : '/api/v2/workspaces/57/items/' + p.split('=').pop() + '/field-values/IMAGE/image/1' } }] }] };
            if(p.startsWith('/api/v3/search-results')) return { items : (opts.searchHits || []).map(l => ({ __self__ : l })) };
            if(p.endsWith('/audit')) return { createdBy : { userId : 'U1' }, createdOn : new Date().toISOString() };
            if(p.endsWith('/views/11')) return { affectedItems : [...affected].map(l => ({ item : { link : l } })) };
            if(p.includes('/attachments')) return { attachments : opts.attachments || [] };
            if(/^\/api\/v3\/workspaces\/82\/items\/\d+$/.test(p)) return { sections : [] };
            return {};
        }
        if(method === 'post' && p === '/api/v3/workspaces/82/items') {
            created++;
            if(opts.lostResponse && created === 1) { const e = new Error('timeout'); e.code = 'ECONNABORTED'; throw e; }
            if(opts.slow) await new Promise(r => setTimeout(r, 30));
            return { data : '', headers : { location : 'https://x.autodeskplm360.net/api/v3/workspaces/82/items/' + (900 + created) } };
        }
        if(method === 'post' && p.endsWith('/affected-items')) { for(const l of o.data) affected.add(l); return []; }
        if(method === 'post' && p.endsWith('/attachments')) return { id : 77, url : 'http://127.0.0.1:1/never', extraHeaders : {} };
        return {};
    };
    const ctx = { stub, req : { app : { locals : { tenant : 't', tenantLink : 'https://t' } } }, auth : { Authorization : 'Bearer x' }, fresh : async () => true,
                  sessionID : 'S1', binding : { userId : '/api/v3/users/U1', generation : 1 }, check : () => true };
    return { ctx, calls, writes : () => calls.filter(c => c.method !== 'get'), creates : () => created };
}

const input = (fm, extra = {}) => Object.assign({ action : ACTION, contextLinks : [ITEM], fields : { TITLE : 'Riss am Flansch', PRIORITY : { link : '/api/v3/lookups/PRIO/options/1' } },
    files : [], images : [], sessionID : fm.ctx.sessionID, binding : fm.ctx.binding }, extra);

test('Anlegen: Payload mit Abschnitten, Verknüpfungsfeld vom Server, Status done', async () => {
    const fm = fakeFM();
    const intent = await actions.prepare(fm.ctx, input(fm));
    assert.deepStrictEqual(intent.fields.AFFECTED_ITEM, { link : ITEM });
    const op = await actions.begin(fm.ctx, { operationId : uuid(), intent, userId : '/api/v3/users/U1' });
    assert.strictEqual(op.status, 'done', JSON.stringify(op));
    assert.strictEqual(op.link, '/api/v3/workspaces/82/items/901');
    const post = fm.calls.find(c => c.method === 'post' && c.path === '/api/v3/workspaces/82/items');
    assert.strictEqual(post.data.sections.length, 2);
    assert.strictEqual(post.data.sections[0].link, '/api/v3/workspaces/82/sections/373');
    assert.ok(post.data.sections[0].fields.some(f => f.__self__.endsWith('/AFFECTED_ITEM') && f.value.link === ITEM));
    const derived = post.data.sections.find(x => x.link.endsWith('/375'));
    assert.ok(derived && derived.fields[0].__self__.endsWith('/ITEM_IMAGE') && derived.fields[0].value.link.includes('/items/100/'), 'abgeleitetes Feld aus dem Quell-Item mitgeschickt');
    const add = fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/affected-items'));
    assert.deepStrictEqual(add.map(c => c.data), [[ITEM]], 'auch das erste Item steht unter Betroffene Items');
});

test('Parallele Anfragen mit derselben operationId legen genau einmal an; andere Absicht -> 409', async () => {
    const fm = fakeFM({ slow : true });
    const intent = await actions.prepare(fm.ctx, input(fm));
    const id = uuid();
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => actions.begin(fm.ctx, { operationId : id, intent, userId : '/api/v3/users/U1' })));
    assert.strictEqual(fm.creates(), 1);
    assert.strictEqual(a.link, b.link); assert.strictEqual(b.link, c.link);
    const other = await actions.prepare(fm.ctx, input(fm, { fields : { TITLE : 'anders' } }));
    assert.throws(() => actions.begin(fm.ctx, { operationId : id, intent : other, userId : '/api/v3/users/U1' }), e => e.status === 409);
    assert.throws(() => actions.begin(fm.ctx, { operationId : id, intent, userId : '/api/v3/users/OTHER' }), e => e.status === 404);
    assert.strictEqual(fm.creates(), 1);
});

test('Ungültige Eingaben: kein einziger FM-Schreibaufruf', async () => {
    const cases = [
        [{ fields : { TITLE : 'x', UNKNOWN : 'y' } }, /Feld unbekannt/],
        [{ fields : { TITLE : 'x', NUMBER : 'PR-1' } }, /Fusion Manage gesetzt/],
        [{ fields : { TITLE : 'x', ITEM_IMAGE : 'a' } }, /Fusion Manage gesetzt/],
        [{ fields : { TITLE : 'x', IMAGE_1 : 'a' } }, /Bildfelder/],
        [{ fields : { TITLE : 'x', PRIORITY : { link : '/api/v3/lookups/PRIO/options/9' } } }, /Auswahlliste/],
        [{ fields : { TITLE : 'x', PRIORITY : { link : '/api/v3/lookups/OTHER/options/1' } } }, /Auswahlliste/],
        [{ fields : { TITLE : 'x'.repeat(101) } }, /höchstens 100/],
        [{ fields : { DESCRIPTION : 'ohne Titel' } }, /Pflichtfelder/],
        [{ fields : { TITLE : 'x', AFFECTED_ITEM : { link : ITEM2 } } }, /erste Kontext-Item/],
        [{ contextLinks : ['/api/v3/workspaces/82/items/5'] }, /passt nicht/],
        [{ contextLinks : [ITEM, ITEM2] , tabs : ['ITEM_DETAILS'] }, /nur ein Item/],
        [{ images : [{ fieldId : 'IMAGE_1', fileId : 'a'.repeat(32) }] }, /nicht mehr verfügbar/]
    ];
    for(const [extra, re] of cases) {
        const fm = fakeFM({ tabs : extra.tabs });
        delete extra.tabs;
        await assert.rejects(actions.prepare(fm.ctx, input(fm, extra)), e => re.test(e.message), re.toString());
        assert.strictEqual(fm.writes().length, 0, re.toString());
    }
    const fm = fakeFM({ unreadable : ITEM });
    await assert.rejects(actions.prepare(fm.ctx, input(fm)), /nicht lesbar/);
});

test('Mehrere Items: erstes ins Feld, alle über LINKEDITEMS; nur fehlende werden ergänzt', async () => {
    const fm = fakeFM({ affected : [ITEM] });
    const intent = await actions.prepare(fm.ctx, input(fm, { contextLinks : [ITEM, ITEM2] }));
    const op = await actions.begin(fm.ctx, { operationId : uuid(), intent, userId : '/api/v3/users/U1' });
    assert.strictEqual(op.status, 'done');
    const add = fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/affected-items'));
    assert.strictEqual(add.length, 1);
    assert.deepStrictEqual(add[0].data, [ITEM2]);
});

test('Verlorene Antwort beim Anlegen: Suche findet genau einen Datensatz -> übernehmen statt doppelt anlegen', async () => {
    const fm = fakeFM({ lostResponse : true, searchHits : ['/api/v3/workspaces/82/items/555'] });
    const intent = await actions.prepare(fm.ctx, input(fm));
    const op = await actions.begin(fm.ctx, { operationId : uuid(), intent, userId : '/api/v3/users/U1' });
    assert.strictEqual(op.link, '/api/v3/workspaces/82/items/555');
    assert.strictEqual(fm.creates(), 1, 'kein zweites Anlegen');
});

test('Verlorene Antwort ohne Treffer: needs-review, Nachholen legt nie automatisch neu an (HARM-029)', async () => {
    const fm = fakeFM({ lostResponse : true, searchHits : [] });
    const intent = await actions.prepare(fm.ctx, input(fm));
    const id = uuid();
    const op = await actions.begin(fm.ctx, { operationId : id, intent, userId : '/api/v3/users/U1' });
    assert.strictEqual(op.status, 'needs-review');
    const file = path.join(dataStore.ROOT, 'test-shell-actions', 'operations', id + '.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')); saved.steps.createdAt -= 24 * 60 * 60 * 1000; fs.writeFileSync(file, JSON.stringify(saved));
    const again = await actions.resume(fm.ctx, id, '/api/v3/users/U1');
    assert.strictEqual(again.status, 'needs-review', 'auch nach langer Zeit kein zweites Anlegen');
    assert.strictEqual(fm.creates(), 1);
    assert.throws(() => actions.resume(fm.ctx, id, '/api/v3/users/OTHER'), e => e.status === 404);
});

test('Pflicht-Bildfeld ist mit Bildzuordnung erfüllt; leere Werte gelten als nicht gesetzt', async () => {
    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const meta = await files.save('S1', { userId : '/api/v3/users/U1', generation : 1 }, { name : 'foto.png', data : PNG });
    const img = DEFS.fields.find(f => f.__self__.endsWith('/IMAGE_1'));
    img.fieldValidators = [{ validatorName : 'required' }];
    try {
        const fm = fakeFM();
        await assert.rejects(actions.prepare(fm.ctx, input(fm)), e => /Pflichtfelder/.test(e.message) && e.extra.missing.some(m => m.fieldId === 'IMAGE_1'));
        const intent = await actions.prepare(fm.ctx, input(fm, { images : [{ fieldId : 'IMAGE_1', fileId : meta.fileId }], fields : { TITLE : 'x', DESCRIPTION : '' } }));
        assert.deepStrictEqual(intent.images, [{ fieldId : 'IMAGE_1', fileId : meta.fileId }]);
        assert.ok(!('DESCRIPTION' in intent.fields), 'leerer Wert wird nicht geschickt');
        assert.strictEqual(intent.pickLists.PRIORITY, undefined, 'nur Felder im Vorschlag');
        const withPrio = await actions.prepare(fm.ctx, input(fm, { images : [{ fieldId : 'IMAGE_1', fileId : meta.fileId }] }));
        assert.strictEqual(withPrio.pickLists.PRIORITY, '/api/v3/lookups/PRIO');
        assert.strictEqual(withPrio.pickLists.AFFECTED_ITEM, undefined, 'Item-Auswahl hat keine Optionsliste');
    } finally { delete img.fieldValidators; files.remove('S1', meta.fileId); }
});

test('Anhang: vorhandener Marker in FM -> nicht erneut hochladen', async () => {
    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const meta = await files.save('S1', { userId : '/api/v3/users/U1', generation : 1 }, { name : 'foto.png', data : PNG });
    const id = uuid();
    const marker = actions._internal.marker(id, meta.fileId);
    const fm = fakeFM({ attachments : [{ id : 42, name : marker + '-foto.png', size : PNG.length }] });
    const intent = await actions.prepareAttach(fm.ctx, { link : ITEM, files : [meta.fileId], sessionID : 'S1', binding : fm.ctx.binding });
    const op = await actions.begin(fm.ctx, { operationId : id, intent, userId : '/api/v3/users/U1' });
    assert.strictEqual(op.status, 'done', JSON.stringify(op));
    assert.strictEqual(fm.writes().length, 0, 'nichts geschrieben');
    files.remove('S1', meta.fileId);
});

test('Absichts-Hash ist unabhängig von der Schlüsselreihenfolge', () => {
    const { intentHash } = actions._internal;
    assert.strictEqual(intentHash({ a : 1, b : { c : 2, d : 3 } }, 'u'), intentHash({ b : { d : 3, c : 2 }, a : 1 }, 'u'));
    assert.notStrictEqual(intentHash({ a : 1 }, 'u'), intentHash({ a : 1 }, 'v'));
});

test('Route /shell: Parser-Grenze 64 kB (413) vor jedem FM-Aufruf', async () => {
    const app = express();
    app.locals.tenant = 't'; app.locals.tenantLink = 'https://127.0.0.1:1';
    app.use((req, res, next) => { req.session = { headers : { token : 't', Authorization : 'Bearer t' }, save : (cb) => cb && cb() }; req.sessionID = 'S9'; next(); });
    app.use('/shell', require('../../routes/shell'));
    const server = http.createServer(app).listen(0);
    const port = server.address().port;
    const post = (body) => fetch('http://127.0.0.1:' + port + '/shell/actions/create', { method : 'POST', headers : { 'Content-Type' : 'application/json' }, body });
    try {
        const big = await post(JSON.stringify({ operationId : uuid(), actionId : 'pr-item', contextLink : ITEM, fields : { TITLE : 'x'.repeat(100 * 1024) } }));
        assert.strictEqual(big.status, 413);
    } finally { server.close(); }
});

test('Nachkommastellen nach Feldpräzision; Pflichtfelder, die FM selbst setzt, gelten nicht als fehlend', async () => {
    const { checkValue } = actions._internal;
    const money = { type : { title : 'Money' }, editability : 'ALWAYS' };
    assert.strictEqual(await checkValue(null, 'COST', money, 12.5), 12.5);
    await assert.rejects(checkValue(null, 'COST', money, 1.2345), /Nachkommastellen/);
    await assert.rejects(checkValue(null, 'W', { type : { title : 'Float' }, fieldPrecision : 1, editability : 'ALWAYS' }, 0.25), /höchstens 1/);
    const num = DEFS.fields.find(f => f.__self__.endsWith('/NUMBER'));
    num.fieldValidators = [{ validatorName : 'required' }];
    try {
        const fm = fakeFM();
        const intent = await actions.prepare(fm.ctx, input(fm));
        assert.ok(!('NUMBER' in intent.fields));
    } finally { delete num.fieldValidators; }
});
