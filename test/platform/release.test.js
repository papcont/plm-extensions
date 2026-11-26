// Freigabe-Assistent S1 (docs/platform/PLAN-freigabe.md B2–B6) mit simuliertem Fusion Manage.
// Nummern in den Testnamen = Abnahmekriterien aus PLAN-freigabe.md §8.
const { test, after, beforeEach } = require('node:test');
const assert  = require('node:assert');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');

const dataStore = require('../../lib/data-store');
dataStore.setTenant('test-release');
const release = require('../../services/release');
const { nextLetters, overrideError, running, opFile } = release._internal;

after(() => fs.rmSync(path.join(dataStore.ROOT, 'test-release'), { recursive : true, force : true }));
beforeEach(() => { fs.rmSync(path.join(dataStore.ROOT, 'test-release'), { recursive : true, force : true }); running.clear(); });

const L = (n) => '/api/v3/workspaces/57/items/' + n;
const LCO_WS = 1033, DIRECT = '/api/v3/workspaces/1033/workflows/1/transitions/1778';
const TR = (id) => '/api/v3/workflows/9223372036854775807/transitions/' + id;
const LIFECYCLE = [
    { id : 1,  name : 'To Pre-Release',        from : 'Unreleased',  to : 'Pre-Release', ws : [1033] },
    { id : 3,  name : 'Release to Production', from : 'Pre-Release', to : 'Production',  ws : [1033] },
    { id : 4,  name : 'Production Revision',   from : 'Production',  to : 'Production',  ws : [84] },
    { id : 14, name : 'Release',               from : 'Unreleased',  to : 'Released',    ws : [1033] },
    { id : 15, name : 'Revise',                from : 'Released',    to : 'Released',    ws : [1033] }
];

// Simuliertes FM: Items mit Zustand, Revisionen, Kindern; LCOs mit betroffenen Items, Workflow und Task-Chain
function fakeFM(opts = {}) {
    const items = {};
    const add = (n, o = {}) => { items[L(n)] = Object.assign({ title : 'P' + n, state : 'Unreleased', from : null, history : [], revState : {}, kids : [], open : [], etag : 'e' + n, fields : {} }, o); };
    const lcos = {};
    const calls = [];
    let lcoNo = 0, chainNo = 0;
    const fail = (status, message) => { const e = new Error(message || String(status)); e.response = { status, data : { message } }; return e; };
    const itemData = (l) => { const it = items[l]; return { title : it.title, lifecycle : { title : it.state }, nestedBom : { count : it.kids.length },
        sections : [{ link : '/api/v3/workspaces/57/sections/1', fields : Object.entries(it.fields).map(([id, value]) => ({ __self__ : '/api/v3/workspaces/57/views/1/fields/' + id, value })) }] }; };
    const affectedList = (lco) => ({ affectedItems : lco.affected.map(a => ({ __self__ : a.self, item : { link : a.link, title : items[a.link] ? items[a.link].title : a.link },
        targetTransition : a.transition ? { link : a.transition } : undefined, toRelease : a.toRelease || '' })) });

    const stub = async (p, o = {}) => {
        const method = o.method || 'get';
        calls.push({ method, path : p, data : o.data, headers : o.headers });
        if(opts.hook) { const r = await opts.hook(method, p, o, { items, lcos }); if(r !== undefined) return r; }
        const lcoKey = Object.keys(lcos).find(k => p === k || p.startsWith(k + '/'));
        if(method === 'get') {
            if(p === '/api/v3/workspaces/57/transitions') return LIFECYCLE.map(t => ({ id : t.id, name : t.name, fromState : { title : t.from }, toState : { title : t.to }, workspaces : t.ws.map(w => ({ link : '/api/v3/workspaces/' + w })), __self__ : TR(t.id) }));
            if(p === '/api/v3/workspaces/57/fields') return { fields : opts.requiredItemField ? [{ __self__ : '/api/v3/workspaces/57/views/1/fields/MATERIAL', name : 'Material', fieldValidators : [{ validatorName : 'required' }] }] : [] };
            if(p === '/api/v3/workspaces/1033/fields') return { fields : [
                { __self__ : '/api/v3/workspaces/1033/views/1/fields/TITLE', name : 'Title', type : { title : 'Single Line Text', link : '/api/v3/field-types/4' }, editability : 'ALWAYS', fieldValidators : [{ validatorName : 'required' }] },
                { __self__ : '/api/v3/workspaces/1033/views/1/fields/DESCRIPTION', name : 'Description', type : { title : 'Paragraph', link : '/api/v3/field-types/8' }, editability : 'ALWAYS' },
                ...(opts.requiredLcoField ? [{ __self__ : '/api/v3/workspaces/1033/views/1/fields/PURPOSE', name : 'Purpose', type : { title : 'Paragraph', link : '/api/v3/field-types/8' }, editability : 'ALWAYS', fieldValidators : [{ validatorName : 'required' }] }] : [])
            ] };
            if(p === '/api/v3/workspaces/1033/sections') return [{ __self__ : '/api/v3/workspaces/1033/sections/9', fields : ['TITLE', 'DESCRIPTION', 'PURPOSE'].map(id => ({ link : '/api/v3/workspaces/1033/views/1/fields/' + id, type : 'FIELD' })) }];
            if(p === '/api/v3/workspaces/1033/tabs') return [{ workspaceTabName : 'LINKEDITEMS' }];
            if(p.startsWith('/api/v3/search-results')) return { items : Object.keys(lcos).filter(k => lcos[k].title.includes(decodeURIComponent(p).match(/\*([^*]+)\*/)[1])).map(k => ({ __self__ : k })) };
            if(p.startsWith('/api/v3/task-chains/')) return o.full ? { status : opts.chainNeverDone ? 200 : 204, data : '', headers : {} } : '';
            if(lcoKey) {
                const lco = lcos[lcoKey], rest = p.slice(lcoKey.length);
                if(rest === '') return { title : lco.title, currentState : { title : lco.state }, sections : [{ fields : Object.entries(lco.fields).map(([id, value]) => ({ __self__ : '/x/' + id, value })) }] };
                if(rest === '/audit') return { createdBy : { userId : lco.creator }, createdOn : new Date(lco.created).toISOString() };
                if(rest === '/views/11') return affectedList(lco);
                if(rest.startsWith('/views/11/affected-items/')) { const a = lco.affected.find(x => x.self === p); return o.full ? { data : {}, headers : { etag : a.etag }, status : 200 } : {}; }
                if(rest === '/workflows/1/transitions') return lco.state === 'Creation' ? [{ __self__ : DIRECT }] : [];
                if(rest === '/workflows/1/history') return { history : lco.history };
            }
            const m = /^(\/api\/v3\/workspaces\/57\/items\/\d+)(.*)$/.exec(p);
            if(m && items[m[1]]) {
                const l = m[1], it = items[l], rest = m[2];
                if(rest === '') return o.full ? { data : itemData(l), headers : { etag : it.etag }, status : 200 } : itemData(l);
                if(rest === '/versions') return { versions : [{ status : it.state === 'Unreleased' ? 'UNRELEASED' : 'WORKING', item : { link : l }, lifecycle : { title : it.state } },
                    ...it.history.map(v => ({ version : v, status : v === it.from ? 'LATEST' : 'SUPERSEDED', item : { link : l + '0' }, lifecycle : { title : it.revState[v] } }))] };
                if(rest === '/views/2') return it.open.length ? it.open.map(x => ({ item : { link : x.link, title : x.title }, 'workflow-state' : { title : x.state } })) : '';
                if(rest.startsWith('/bom?')) {
                    const nodes = [], edges = [], seen = new Set();
                    const walk = (x, d) => { if(!seen.has(x)) { seen.add(x); nodes.push({ item : { link : x, urn : 'urn:' + x } }); } for(const k of items[x].kids) { edges.push({ parent : 'urn:' + x, child : 'urn:' + k, depth : d }); walk(k, d + 1); } };
                    walk(l, 1);
                    return { nodes, edges };
                }
                if(rest.startsWith('/attachments')) return { attachments : [] };
            }
            throw fail(404, 'nicht simuliert: ' + p);
        }
        if(method === 'post' && p === '/api/v3/workspaces/1033/items') {
            const link = '/api/v3/workspaces/1033/items/' + (900 + (++lcoNo));
            const fields = {};
            for(const s of o.data.sections) for(const f of s.fields) fields[f.__self__.split('/').pop()] = f.value;
            lcos[link] = { title : 'LCO-' + lcoNo + ' - ' + fields.TITLE, fields, state : 'Creation', affected : [], history : [], creator : 'U1', created : Date.now() };
            if(opts.lostCreate) throw Object.assign(new Error('timeout'), { code : 'ECONNABORTED' });
            return { data : '', headers : { location : 'https://t' + link }, status : 201 };
        }
        if(lcoKey) {
            const lco = lcos[lcoKey], rest = p.slice(lcoKey.length);
            if(method === 'post' && rest === '/affected-items') return o.data.map(l => {
                if((opts.rejectLink || []).includes(l)) return { result : 'FAILED', errorMessage : 'cannot be added' };
                if(!lco.affected.some(a => a.link === l)) lco.affected.push({ link : l, self : lcoKey + '/views/11/affected-items/' + l.split('/').pop(), etag : 'a1' });
                return { result : 'SUCCESS' };
            });
            if(method === 'patch' && rest === '/views/11/affected-items') {
                const failed = [];
                for(const e of o.data) {
                    const a = lco.affected.find(x => x.self === e.__self__);
                    if((opts.patchFail || []).includes(a.link) && !lco.patchedOnce) { failed.push({ errorMessage : 'Fehler bei ' + a.link }); continue; }
                    a.transition = e.targetTransition.link; a.toRelease = e.toRelease; a.etag = 'a2';
                }
                lco.patchedOnce = true;
                return { totalItemCount : o.data.length, failedItemCount : failed.length, failedItems : failed };
            }
            if(method === 'put' && rest.startsWith('/views/11/affected-items/')) {
                const a = lco.affected.find(x => x.self === p);
                if(o.headers && o.headers['If-Match'] && o.headers['If-Match'] !== a.etag) throw fail(412, 'Precondition Failed');
                a.transition = o.data.targetTransition.link; a.toRelease = o.data.toRelease; a.etag = 'a3';
                return '';
            }
            if(method === 'post' && rest === '/workflows/1/transitions') {
                if(opts.rejectDirect) throw fail(409, 'Validierung abgelehnt');
                lco.history.push({ workflowTransition : { link : DIRECT }, created : new Date().toISOString() });
                lco.state = opts.lcoEndState || 'Closed';
                for(const a of lco.affected) {
                    const it = items[a.link], t = LIFECYCLE.find(x => TR(x.id) === a.transition);
                    it.state = t.to; it.from = a.toRelease; it.history.push(a.toRelease); it.revState[a.toRelease] = t.to; it.etag += 'r';
                }
                return { data : '', headers : { location : '/api/v3/task-chains/' + (++chainNo) }, status : 202 };
            }
        }
        throw fail(404, 'nicht simuliert: ' + method + ' ' + p);
    };

    const app = { locals : { tenant : 't', tenantLink : 'https://t', common : { workspaceIds : { items : 57, leanChangeOrders : LCO_WS } },
        applications : { home : { release : Object.assign({ workspace : 'leanChangeOrders' }, opts.release) }, erp : { leanChangeOrderWebhook : { transitionIds : opts.erp || [1778, 1787, 1789] } } } } };
    const ctx = (over = {}) => Object.assign({ stub, req : { app }, auth : {}, fresh : async () => true, sessionID : 'S1', userId : '/api/v3/users/U1', binding : { userId : '/api/v3/users/U1', generation : 1 }, check : () => true }, over);
    return { add, items, lcos, calls, ctx, writes : () => calls.filter(c => c.method !== 'get'), creates : () => calls.filter(c => c.method === 'post' && c.path === '/api/v3/workspaces/1033/items').length };
}

const uuid = () => crypto.randomUUID();

// Testbaugruppe: 3 Startteile, Teil 1 hat 2 unfreigegebene Kinder
function assembly(opts) {
    const fm = fakeFM(opts);
    fm.add(1, { kids : [L(11), L(12)] }); fm.add(2); fm.add(3); fm.add(11); fm.add(12);
    return fm;
}

test('Revisionsschema Buchstaben: w -> A, A -> B, Z -> AA, AZ -> BA', () => {
    assert.strictEqual(nextLetters(null), 'A');
    assert.strictEqual(nextLetters('A'), 'B');
    assert.strictEqual(nextLetters('Z'), 'AA');
    assert.strictEqual(nextLetters('AZ'), 'BA');
    assert.strictEqual(nextLetters('3'), null);
});

test('1/15: Erstfreigabe 3 Teile + 2 Kinder: ein LCO, 5 Items Release w->A, „Freigegeben“ erst nach Nachlesen', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2), L(3)] });
    assert.strictEqual(pf.items.length, 5);
    assert.ok(pf.items.every(i => i.transition === 'Release' && i.from === null && i.proposal === 'A' && i.target === 'Released'));
    assert.strictEqual(pf.way, 'initial');
    assert.deepStrictEqual(pf.blocked, {});
    assert.strictEqual(fm.writes().length, 0, 'Vorprüfung schreibt nicht');

    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, fields : { DESCRIPTION : 'Test' } });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.strictEqual(fm.creates(), 1);
    const lco = Object.values(fm.lcos)[0];
    assert.strictEqual(lco.affected.length, 5);
    assert.ok(lco.affected.every(a => a.transition === TR(14) && a.toRelease === 'A'));
    assert.ok(lco.fields.TITLE.includes('[R-' + pf.preflightId.slice(0, 8) + ']'));
    assert.ok(Object.values(fm.items).every(i => i.state === 'Released' && i.from === 'A'));
    assert.ok(op.items.every(i => i.linked === 'confirmed' && i.transition === 'confirmed' && i.revisionSet === 'confirmed' && i.released === 'confirmed' && i.revision === 'A'));
    // genau ein Übergang, Endprüfung vorher gelesen
    assert.strictEqual(fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')).length, 1);
});

test('15: Task-Chain nicht fertig -> transition-pending, kein zweiter Übergang beim Aktualisieren', async () => {
    const fm = assembly({ chainNeverDone : true, lcoEndState : 'Approved' });
    const orig = release._internal;
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    // Wartezeit abkürzen: Task-Chain antwortet nie mit 204, nach 120 s Abbruch ist zu lang -> Uhr vorstellen
    const now = Date.now; let shift = 0; Date.now = () => now() + shift;
    const realSetTimeout = global.setTimeout;
    global.setTimeout = (fn, ms) => { shift += ms; return realSetTimeout(fn, 0); };
    try {
        const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
        assert.strictEqual(op.status, 'transition-pending');
        const again = await release.resume(fm.ctx(), pf.preflightId, 'resume');
        assert.strictEqual(again.status, 'transition-pending');
    } finally { Date.now = now; global.setTimeout = realSetTimeout; }
    assert.strictEqual(fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')).length, 1);
    assert.ok(orig);
});

test('3/23: gemischte Auswahl (ein Item freigegeben) ist eine Änderung und bleibt ohne Freigeber-Zuordnung gesperrt', async () => {
    const fm = fakeFM();
    fm.add(1); fm.add(2, { state : 'Released', from : 'A', history : ['A'], revState : { A : 'Released' } });
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2)] });
    assert.strictEqual(pf.way, 'change');
    assert.match(pf.wayBlocked, /Freigeber-Zuordnung/);
    assert.strictEqual(pf.items.find(i => i.link === L(2)).transition, 'Revise');
    assert.strictEqual(pf.items.find(i => i.link === L(2)).proposal, 'B');
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, fields : { DESCRIPTION : 'x' } }), /Freigeber-Zuordnung/);
    assert.strictEqual(fm.writes().length, 0);
});

test('3a: Pre-Release neben Unreleased: ein LCO, Ziel Released bzw. Production je Item bestätigt', async () => {
    const fm = fakeFM();
    fm.add(1); fm.add(2, { state : 'Pre-Release', from : '1', history : ['1'], revState : { 1 : 'Pre-Release' } });   // FM vergibt Pre-Release numerisch
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2)] });
    assert.deepStrictEqual(pf.items.map(i => [i.from, i.proposal]), [[null, 'A'], ['1', 'A']]);
    assert.deepStrictEqual(pf.items.map(i => [i.transition, i.target]), [['Release', 'Released'], ['Release to Production', 'Production']]);
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.strictEqual(fm.creates(), 1);
    assert.deepStrictEqual(op.items.map(i => [i.target, i.released]), [['Released', 'confirmed'], ['Production', 'confirmed']]);
    assert.strictEqual(fm.items[L(2)].state, 'Production');
});

test('4: Pflichtfeld leer bzw. nicht lesbar sperrt Item und Eltern; fehlender Übergang sperrt', async () => {
    const fm = fakeFM({ requiredItemField : true });
    fm.add(1, { kids : [L(11)], fields : { MATERIAL : 'Stahl' } });
    fm.add(11, { fields : { MATERIAL : '' } });
    fm.add(2);                                                       // MATERIAL fehlt in der Antwort
    fm.add(3, { state : 'Production', from : '2', history : ['2'], revState : { 2 : 'Production' }, fields : { MATERIAL : 'x' } });   // Übergang 4 nicht für 1033
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2), L(3)] });
    const f = (l) => pf.items.find(i => i.link === l).findings.filter(x => x.level === 'block').map(x => x.text).join(' | ');
    assert.match(f(L(11)), /Pflichtfeld Material leer/);
    assert.match(f(L(2)), /nicht lesbar, nicht vollständig geprüft/);
    assert.match(f(L(3)), /nicht freigeschaltet/);
    assert.match(pf.blocked[L(1)], /Kind P11 gesperrt/);
});

test('4/18: unfreigegebenes Kind außerhalb der Auswahl bzw. abgewählt sperrt die Eltern', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(1)], includeChildren : false });
    assert.strictEqual(pf.items.length, 1);
    assert.match(pf.blocked[L(1)], /nicht in der Freigabe/);
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), /Kein freigabefähiges Item/);

    const pf2 = await release.preflight(fm.ctx(), { links : [L(1)] });
    const d = release._internal.decide(release.config(fm.ctx().req.app), release._internal.pfRead(pf2.preflightId, fm.ctx()), [L(12)]);
    assert.match(d.blocked[L(1)], /P12 abgewählt/);
    assert.strictEqual(fm.writes().length, 0);
});

test('4: offener Change-Prozess sperrt das Item', async () => {
    const fm = fakeFM();
    fm.add(1, { open : [{ link : '/api/v3/workspaces/1033/items/5', title : 'LCO-5', state : 'Creation' }] });
    fm.add(2, { open : [{ link : '/api/v3/workspaces/1033/items/6', title : 'LCO-6', state : 'Closed' }] });
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2)] });
    assert.match(pf.blocked[L(1)], /Offener Change-Prozess: LCO-5/);
    assert.ok(!pf.blocked[L(2)]);
});

test('5: Zustand ändert sich zwischen Vorprüfung und Endprüfung -> needs-review, kein Weiterschalten', async () => {
    const fm = assembly({ hook : (method, p, o, s) => {
        if(method === 'patch') { s.items[L(2)].state = 'Pre-Release'; }   // jemand schaltet ein Item in FM weiter
    } });
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'needs-review');
    assert.match(op.message, /Seit der Vorprüfung geändert: P2/);
    assert.ok(!fm.calls.some(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')));
});

test('16: zusätzliches Item im LCO während des Ablaufs -> needs-review, kein Weiterschalten', async () => {
    const fm = assembly({ hook : (method, p, o, s) => {
        if(method === 'patch') { const lco = Object.values(s.lcos)[0]; lco.affected.push({ link : L(99), self : 'x/99' }); }
    } });
    fm.add(99);
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'needs-review');
    assert.ok(!fm.calls.some(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')));
});

test('6: Teilfehler im Bulk-PATCH -> failed, Nachholen schreibt nur das fehlende Item per PUT mit If-Match', async () => {
    const fm = assembly({ patchFail : [L(3)] });
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'failed');
    assert.ok(!fm.calls.some(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')), 'nicht weitergeschaltet');
    const before = fm.writes().length;
    const again = await release.resume(fm.ctx(), pf.preflightId, 'resume');
    assert.strictEqual(again.status, 'approved', again.message);
    const puts = fm.writes().slice(before).filter(c => c.method === 'put');
    assert.strictEqual(puts.length, 1);
    assert.ok(puts[0].path.endsWith('/3') && puts[0].headers['If-Match'] === 'a1');
    assert.strictEqual(fm.writes().slice(before).filter(c => c.method === 'post' && c.path.endsWith('/affected-items')).length, 0, 'keine erneute Eintragung');
});

test('6: Eintragen teilweise abgelehnt -> failed, Nachholen trägt nur fehlende Items ein', async () => {
    let reject = [L(3)];
    const fm = assembly({ hook : (method, p, o, s) => {
        if(method === 'post' && p.endsWith('/affected-items')) { const lco = Object.values(s.lcos)[0]; return o.data.map(l => {
            if(reject.includes(l)) return { result : 'FAILED', errorMessage : 'locked' };
            lco.affected.push({ link : l, self : Object.keys(s.lcos)[0] + '/views/11/affected-items/' + l.split('/').pop(), etag : 'a1' }); return { result : 'SUCCESS' }; }); }
    } });
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'failed');
    assert.match(op.message, /locked/);
    reject = [];
    const again = await release.resume(fm.ctx(), pf.preflightId, 'resume');
    assert.strictEqual(again.status, 'approved', again.message);
    const posts = fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/affected-items'));
    assert.deepStrictEqual(posts[1].data, [L(3)]);
});

test('7/22: Doppelklick und zweiter Tab mit gleicher Auswahl -> ein LCO; andere Auswahl -> 409', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    const [a, b] = await Promise.all([
        release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }),
        release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId })
    ]);
    assert.strictEqual(a.status, 'approved'); assert.strictEqual(b.status, 'approved');
    assert.strictEqual(fm.creates(), 1);
    assert.strictEqual(Object.values(fm.lcos)[0].affected.length, 2);
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, excluded : [L(3)] }), e => e.status === 409);
});

test('7/24: verlorene Anlage-Antwort -> Suche übernimmt genau den eigenen LCO; Neustart und Nachholen nach Ablauf der Vorprüfung', async () => {
    const fm = assembly({ lostCreate : true });
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.strictEqual(fm.creates(), 1);

    // Neustart mitten im Ablauf: Vorgangsdatei auf „creating“ zurücksetzen, Vorprüfung löschen, Prozesszustand leeren
    const fm2 = assembly();
    const pf2 = await release.preflight(fm2.ctx(), { links : [L(3)] });
    const hook = fm2.ctx().stub;
    let crashed = false;
    const ctxCrash = fm2.ctx({ stub : async (p, o = {}) => { if(!crashed && (o.method === 'post') && p.endsWith('/affected-items')) { crashed = true; throw Object.assign(new Error('socket hang up'), { code : 'ECONNRESET' }); } return hook(p, o); } });
    const first = await release.begin(ctxCrash, { operationId : uuid(), preflightId : pf2.preflightId });
    assert.strictEqual(first.status, 'needs-review');
    fs.rmSync(path.join(dataStore.ROOT, 'test-release', 'release-preflight'), { recursive : true, force : true });
    running.clear();
    const checked = await release.resume(fm2.ctx(), pf2.preflightId, 'recheck');
    assert.notStrictEqual(checked.status, 'needs-review', checked.message);
    const done = await release.resume(fm2.ctx(), pf2.preflightId, 'resume');
    assert.strictEqual(done.status, 'approved', done.message);
    assert.strictEqual(fm2.creates(), 1);
    assert.strictEqual(Object.values(fm2.lcos)[0].affected.length, 1);
});

test('7/14: verlorene Antwort ohne eigenen Treffer bzw. fremder LCO mit Marker -> needs-review, nie neu anlegen', async () => {
    const fm = assembly({ lostCreate : true, hook : (method, p, o, s) => {
        if(method === 'get' && p.endsWith('/audit')) return { createdBy : { userId : 'FREMD' }, createdOn : new Date().toISOString() };
    } });
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'needs-review');
    const again = await release.resume(fm.ctx(), pf.preflightId, 'recheck');
    assert.strictEqual(again.status, 'needs-review');
    await assert.rejects(release.resume(fm.ctx(), pf.preflightId, 'resume'), /Erneut prüfen/);
    assert.strictEqual(fm.creates(), 1);
});

test('8: Stückliste mit 200 eindeutigen Items geht, 201 wird vor jedem Schreibzugriff abgelehnt, Mehrfachverwendung zählt einmal', async () => {
    const build = (n) => {
        const fm = fakeFM();
        const kids = [];
        for(let k = 1; k < n; k++) { fm.add(1000 + k); kids.push(L(1000 + k)); }
        fm.add(1, { kids : [...kids, kids[0], kids[1]] });            // zwei Teile doppelt verbaut
        fm.add(2, { kids : [kids[0]] }); fm.add(3);
        return fm;
    };
    const ok = build(200);
    const pf = await release.preflight(ok.ctx(), { links : [L(1)] });
    assert.strictEqual(pf.items.length, 200);
    const tooMany = build(201);
    await assert.rejects(release.preflight(tooMany.ctx(), { links : [L(1)] }), e => e.status === 400 && /Mehr als 200/.test(e.message));
    assert.strictEqual(tooMany.writes().length, 0);
});

test('12: 25 einzelne Teile werden angenommen; alles abgewählt legt keinen LCO an', async () => {
    const fm = fakeFM();
    const links = [];
    for(let k = 1; k <= 25; k++) { fm.add(k); links.push(L(k)); }
    const pf = await release.preflight(fm.ctx(), { links });
    assert.strictEqual(pf.items.length, 25);
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, excluded : links }), /Kein freigabefähiges Item/);
    assert.strictEqual(fm.writes().length, 0);
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.strictEqual(Object.values(fm.lcos)[0].affected.length, 25);
});

test('13: Revisions-Überschreibung: nach A ist B erlaubt, A und frühere nicht', () => {
    const item = { from : 'B', history : ['A', 'B'], historyComplete : true };
    assert.strictEqual(overrideError(item, 'C'), null);
    assert.match(overrideError(item, 'B'), /nach B/);
    assert.match(overrideError(item, 'A'), /nach B/);
    assert.match(overrideError({ from : 'A', history : ['A', 'C'], historyComplete : true }, 'C'), /nach C/);
    assert.match(overrideError({ from : null, history : [], historyComplete : false }, 'B'), /nur der Vorschlag/);
    assert.strictEqual(overrideError({ from : '1', history : ['1'], historyComplete : true }, 'A'), null, 'numerischer Pre-Release-Stand zählt nicht');
    assert.strictEqual(release._internal.lastLetters(['1', 'A', 'B', '2']), 'B');
    assert.match(overrideError(item, 'b'), /Großbuchstaben/);
});

test('13: Überschreibung wird übertragen, unzulässige vor dem Anlegen abgelehnt', async () => {
    const fm = fakeFM();
    fm.add(1); fm.add(2);
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2)] });
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, revisionOverrides : { [L(1)] : '1' } }), /Großbuchstaben/);
    assert.strictEqual(fm.writes().length, 0);
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, revisionOverrides : { [L(1)] : 'C' } });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.strictEqual(fm.items[L(1)].from, 'C');
    assert.strictEqual(fm.items[L(2)].from, 'A');
});

test('17: Stückliste ändert sich zwischen Vorprüfung und Klick -> 409 mit reload, nichts geschrieben', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(1)] });
    fm.add(13); fm.items[L(1)].kids.push(L(13));
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 409 && e.extra && e.extra.reload);
    assert.strictEqual(fm.writes().length, 0);
});

test('20: Abwahl nach der Vorprüfung wird angenommen, Abwahl außerhalb des Umfangs abgelehnt', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, excluded : [L(99)] }), /nicht im geprüften Umfang/);
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, excluded : [L(3)] });
    assert.strictEqual(op.status, 'approved', op.message);
    assert.deepStrictEqual(Object.values(fm.lcos)[0].affected.map(a => a.link), [L(2)]);
});

test('21: manipulierte, fremde oder abgelaufene preflightId -> 404 ohne Dateizugriff außerhalb', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    for(const id of ['../../operations/x', '..%2F..%2Fx', 'A'.repeat(32), pf.preflightId + 'x'])
        await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : id }), e => e.status === 404);
    await assert.rejects(release.begin(fm.ctx({ sessionID : 'S2' }), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 404);
    await assert.rejects(release.begin(fm.ctx({ userId : '/api/v3/users/U2', binding : { userId : '/api/v3/users/U2', generation : 1 } }), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 404);
    await assert.rejects(release.begin(fm.ctx({ binding : { userId : '/api/v3/users/U1', generation : 2 } }), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 404);
    const file = path.join(dataStore.ROOT, 'test-release', 'release-preflight', pf.preflightId + '.json');
    const stored = JSON.parse(fs.readFileSync(file, 'utf8')); stored.expires = Date.now() - 1; fs.writeFileSync(file, JSON.stringify(stored));
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 404);
    assert.strictEqual(fm.writes().length, 0);
});

test('21: höchstens 10 gültige Vorprüfungen je Nutzer, älteste wird ersetzt', async () => {
    const fm = assembly();
    const ids = [];
    for(let k = 0; k < 11; k++) ids.push((await release.preflight(fm.ctx(), { links : [L(2)] })).preflightId);
    assert.strictEqual(release._internal.pfRead(ids[0], fm.ctx()), null);
    assert.ok(release._internal.pfRead(ids[10], fm.ctx()));
    assert.strictEqual(fs.readdirSync(path.join(dataStore.ROOT, 'test-release', 'release-preflight')).length, 10);
});

test('23: Pflichtfeld der LCO fehlt -> Ablehnung vor dem Anlegen; ERP-Übergang nicht konfiguriert -> Ablehnung', async () => {
    const fm = assembly({ requiredLcoField : true });
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    assert.ok(pf.fields.some(f => f.id === 'PURPOSE' && f.required));
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 400 && e.extra.missing[0].fieldId === 'PURPOSE');
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, fields : { APPROVERS : [{ link : '/api/v3/lookups/X/options/1' }] } }), /nicht freigegeben: APPROVERS/);
    assert.strictEqual(fm.writes().length, 0);
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId, fields : { PURPOSE : 'Serie' } });
    assert.strictEqual(op.status, 'approved', op.message);

    const noErp = assembly({ erp : [1787] });
    const pf2 = await release.preflight(noErp.ctx(), { links : [L(2)] });
    await assert.rejects(release.begin(noErp.ctx(), { operationId : uuid(), preflightId : pf2.preflightId }), /ERP-Übergabe/);
    assert.strictEqual(noErp.writes().length, 0);
});

test('Übergang von FM abgelehnt -> failed, LCO bleibt in Creation', async () => {
    const fm = assembly({ rejectDirect : true });
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'failed');
    assert.match(op.message, /Validierung abgelehnt/);
    assert.strictEqual(Object.values(fm.lcos)[0].state, 'Creation');
});

test('Vorgangsdatei: nur vollständig per link angelegt, unlesbar -> needs-review statt Neuanlage', async () => {
    const fm = assembly();
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    fs.mkdirSync(path.dirname(opFile(pf.preflightId)), { recursive : true });
    fs.writeFileSync(opFile(pf.preflightId), '{kaputt');
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.strictEqual(op.status, 'needs-review');
    assert.strictEqual(fm.creates(), 0);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(opFile(pf.preflightId))).filter(n => n.endsWith('.tmp')), []);
});

test('server.lock: zweiter lebender Prozess wird abgewiesen, Lock eines beendeten übernommen', () => {
    const file = path.join(dataStore.ROOT, 'test-release', 'server.lock');
    fs.mkdirSync(path.dirname(file), { recursive : true });
    const { spawnSync } = require('child_process');
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)']).stdout.toString().trim();
    fs.writeFileSync(file, JSON.stringify({ pid : Number(dead) }));
    release.serverLock();
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
    fs.writeFileSync(file, JSON.stringify({ pid : process.ppid }));   // lebt
    assert.throws(() => release.serverLock(), /anderer Server-Prozess/);
    fs.unlinkSync(file);
});

test('Inspektion REL-HIGH-001: unvollständige Stückliste -> keine Freigabe, auch wenn andere Items frei wären', async () => {
    const fm = assembly({ hook : (method, p) => { if(method === 'get' && p === L(1)) return undefined; } });
    fm.items[L(1)].kids = [L(11)];                    // FM zählt 2 Kinder (nestedBom), die Stückliste liefert nur 1
    const orig = fm.ctx().stub;
    const ctx = fm.ctx({ stub : async (p, o = {}) => { const r = await orig(p, o); if(p === L(1) && o.full) r.data.nestedBom.count = 2; return r; } });
    const pf = await release.preflight(ctx, { links : [L(1), L(2)] });
    assert.strictEqual(pf.complete, false);
    await assert.rejects(release.begin(ctx, { operationId : uuid(), preflightId : pf.preflightId, excluded : [L(1), L(11)] }), /nicht vollständig bestätigt/);
    assert.strictEqual(fm.writes().length, 0);
});

test('Inspektion REL-HIGH-003: Change-Prozesse nicht lesbar (403) sperrt das Item', async () => {
    const fm = assembly({ hook : (method, p) => { if(method === 'get' && p === L(2) + '/views/2') { const e = new Error('403'); e.response = { status : 403 }; throw e; } } });
    const pf = await release.preflight(fm.ctx(), { links : [L(2), L(3)] });
    assert.match(pf.blocked[L(2)], /Change-Prozesse nicht lesbar/);
    assert.ok(!pf.blocked[L(3)]);
});

test('Inspektion REL-MED-008: Task-Chain 404 gilt nicht als Ende', async () => {
    const fm = assembly({ lcoEndState : 'Approved', hook : (method, p, o) => { if(method === 'get' && p.startsWith('/api/v3/task-chains/')) { const e = new Error('404'); e.response = { status : 404 }; throw e; } } });
    const pf = await release.preflight(fm.ctx(), { links : [L(2)] });
    const op = await release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId });
    assert.notStrictEqual(op.status, 'approved');
    assert.strictEqual(fm.calls.filter(c => c.method === 'post' && c.path.endsWith('/workflows/1/transitions')).length, 1);
});

test('Inspektion REL-HIGH-005: laufende Übernahme eines anderen Prozesses -> Abbruch', () => {
    const file = path.join(dataStore.ROOT, 'test-release', 'server.lock');
    fs.mkdirSync(path.dirname(file), { recursive : true });
    const { spawnSync } = require('child_process');
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)']).stdout.toString().trim();
    fs.writeFileSync(file, JSON.stringify({ pid : Number(dead) }));
    fs.writeFileSync(file + '.takeover', 'x');
    assert.throws(() => release.serverLock(), /übernimmt gerade/);
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pid, Number(dead));
    fs.unlinkSync(file + '.takeover'); fs.unlinkSync(file);
});

test('Inspektion 2: fehlende Stücklisten-Angabe gilt als unvollständig', async () => {
    const fm = assembly();
    const orig = fm.ctx().stub;
    const ctx = fm.ctx({ stub : async (p, o = {}) => { const r = await orig(p, o); if(p === L(2) && o.full) delete r.data.nestedBom; return r; } });
    const pf = await release.preflight(ctx, { links : [L(2)] });
    assert.strictEqual(pf.complete, false);
    assert.match(pf.blocked[L(2)], /nicht vollständig lesbar/);
});

test('Inspektion 2: Kind außerhalb der Auswahl wird nach der Vorprüfung unfreigegeben -> 409', async () => {
    const fm = fakeFM();
    fm.add(1, { kids : [L(11)] }); fm.add(11, { state : 'Released', from : 'A', history : ['A'], revState : { A : 'Released' } });
    const pf = await release.preflight(fm.ctx(), { links : [L(1)], includeChildren : false });
    assert.deepStrictEqual(pf.blocked, {});
    fm.items[L(11)].state = 'Unreleased';
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), e => e.status === 409);
    assert.strictEqual(fm.writes().length, 0);
});

test('Inspektion 2: Änderung bleibt gesperrt, auch mit Konfigurationsschalter; falscher Zielzustand sperrt', async () => {
    const fm = fakeFM({ release : { approverMapping : true, targets : { 'Unreleased' : 'Production' } } });
    fm.add(1); fm.add(2, { state : 'Released', from : 'A', history : ['A'], revState : { A : 'Released' } });
    const pf = await release.preflight(fm.ctx(), { links : [L(1), L(2)] });
    assert.match(pf.wayBlocked, /Freigeber-Zuordnung/);
    assert.match(pf.blocked[L(1)], /führt nicht nach Production/);
    await assert.rejects(release.begin(fm.ctx(), { operationId : uuid(), preflightId : pf.preflightId }), /Freigeber-Zuordnung/);
    assert.strictEqual(fm.writes().length, 0);
});

test('B9: contelosuxdemo bietet keine Change Requests/Orders mehr an, Freigeben ist vorhanden (nur mit lokaler Mandantendatei)', { skip : !fs.existsSync(path.join(__dirname, '../../settings/contelosuxdemo.js')) }, () => {
    const s = require('../../settings/contelosuxdemo.js');
    const ids = s.common.workspaceIds;
    const actions = s.common.startActions;
    assert.ok(!actions.some(a => ['changeRequests', 'changeOrders'].includes(a.to) || ids[a.to] === ids.changeRequests || ids[a.to] === ids.changeOrders));
    const rel = actions.find(a => a.id === 'lco-release');
    assert.ok(rel && rel.kind === 'release' && ids[rel.to] === 1033);
    assert.ok(s.applications.home.release && s.applications.erp.leanChangeOrderWebhook.transitionIds.includes(s.applications.home.release.direct));
    // generischer Anlage-Endpunkt nimmt die Freigabe nicht an
    const actionsSvc = require('../../services/ai/agent/actions');
    const app = { locals : { common : s.common, platform : null } };
    assert.strictEqual(actionsSvc.action(app, 'lco-release'), null);
});
