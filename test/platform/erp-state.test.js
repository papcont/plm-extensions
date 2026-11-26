// Phase 0 Schritt 7b: ERP-Zustand je Tenant, Dienstkonto-Token, Wiederholungssperre, Webhook-Abgleich (Kriterien 3e, 3f, 3g)
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const crypto = require('node:crypto');

const dataStore = require('../../lib/data-store');
const tokens    = require('../../services/erpServiceAccountStore');
const regs      = require('../../services/erpWebhookRegistrationStore');
const replay    = require('../../services/erpWebhookReplay');
const manager   = require('../../services/erpWebhookManager');

const T1 = 'test-' + crypto.randomBytes(4).toString('hex'), T2 = T1 + 'b';
test.after(() => { for (const t of [T1, T2]) fs.rmSync(path.join(dataStore.ROOT, t), { recursive : true, force : true }); });

test('Zustand je Tenant getrennt, Schreiben atomar', () => {
    dataStore.setTenant(T1); dataStore.writeJson('erp', 'x.json', { a : 1 });
    dataStore.setTenant(T2); dataStore.writeJson('erp', 'x.json', { a : 2 });
    assert.deepEqual(dataStore.readJson('erp', 'x.json', null), { a : 2 });
    dataStore.setTenant(T1);
    assert.deepEqual(dataStore.readJson('erp', 'x.json', null), { a : 1 });
    assert.ok(dataStore.filePath('erp', 'x.json').includes(path.join('data', T1, 'erp')));
    assert.equal(fs.readdirSync(path.dirname(dataStore.filePath('erp', 'x.json'))).filter(f => f.endsWith('.tmp')).length, 0);
    dataStore.setTenant('../evil'); assert.equal(dataStore.getTenant(), T1, 'ungültiger Tenant-Name wird ignoriert');
});

test('Alte Datei wird einmalig übernommen', () => {
    dataStore.setTenant(T1);
    const legacy = path.join(dataStore.ROOT, T1, 'legacy.json');
    fs.writeFileSync(legacy, JSON.stringify({ old : true }));
    assert.deepEqual(dataStore.readJson('erp', 'migrated.json', null, legacy), { old : true });
    assert.equal(fs.existsSync(legacy), false);
});

test('Refresh-Token nur für das Dienstkonto, fremde werden entfernt', () => {
    dataStore.setTenant(T2);
    assert.equal(tokens.saveRefreshToken('user@x.de', 'tok-user', 'svc@x.de'), false);
    assert.equal(tokens.getRefreshToken('user@x.de'), null);
    assert.equal(tokens.saveRefreshToken('SVC@x.de', 'tok-svc', 'svc@x.de'), true);
    assert.equal(tokens.getRefreshToken('svc@x.de'), 'tok-svc');
    dataStore.writeJson('erp', 'service-tokens.json', { 'svc@x.de' : { refreshToken : 'a' }, 'other@x.de' : { refreshToken : 'b' } });
    assert.equal(tokens.prune('svc@x.de'), 1);
    assert.equal(tokens.getRefreshToken('other@x.de'), null);
    assert.equal(tokens.getRefreshToken('svc@x.de'), 'a');
});

test('Wiederholungssperre: gleiche Nachricht nur einmal, auch über Neuladen der Datei', () => {
    dataStore.setTenant(T1);
    const body = { resourceUrn : 'urn:adsk.plm:tenant.workspace.item:T.1033.5', hook : { scope : { 'workflow.transition' : 'urn:x.1778' } }, payload : { timestamp : new Date().toISOString() } };
    const raw  = Buffer.from(JSON.stringify(body));
    assert.equal(replay.claim(body, raw), 'new');
    assert.equal(replay.claim(body, raw), 'busy', 'gleichzeitige Zustellung während der Verarbeitung');
    replay.finish(body, raw, false);
    assert.equal(replay.claim(body, raw), 'new', 'nach Fehler darf erneut zugestellt werden');
    replay.finish(body, raw, true);
    assert.equal(replay.claim(body, raw), 'duplicate');
    assert.equal(replay.claim(JSON.parse(raw), Buffer.from(raw)), 'duplicate', 'persistiert');
    const other = Object.assign({}, body, { resourceUrn : 'urn:adsk.plm:tenant.workspace.item:T.1033.6' });
    assert.equal(replay.claim(other, Buffer.from(JSON.stringify(other))), 'new');
    // abgebrochene Verarbeitung (Frist abgelaufen) -> erneut zulassen und beim Start melden
    const seen = dataStore.readJson('erp', 'processed.json', {}, null);
    for(const k of Object.keys(seen)) if(seen[k].state === 'processing') seen[k].at -= replay.LEASE_MS + 1;
    dataStore.writeJson('erp', 'processed.json', seen);
    assert.deepEqual(replay.abandoned(), [other.resourceUrn]);
    assert.equal(replay.claim(other, Buffer.from(JSON.stringify(other))), 'new');
    assert.equal(replay.tooOld({ payload : { timestamp : '2020-01-01T00:00:00Z' } }), true);
    assert.equal(replay.tooOld({ payload : {} }), false);
});

test('Fingerabdruck erkennt andere Transition-IDs gleicher Anzahl', () => {
    const app = { locals : { tenant : 'T' } };
    const a = manager.fingerprint(app, { workspaceId : 1033, workflowId : 1, transitionIds : [1778, 1787], callbackUrl : 'https://cb' });
    const b = manager.fingerprint(app, { workspaceId : 1033, workflowId : 1, transitionIds : [1787, 1778], callbackUrl : 'https://cb' });
    const c = manager.fingerprint(app, { workspaceId : 1033, workflowId : 1, transitionIds : [1778, 1789], callbackUrl : 'https://cb' });
    assert.equal(a, b); assert.notEqual(a, c);
});

test('Abgeschaltet ohne Dienstkonto-Token: Abmeldung bleibt ausstehend, Registrierung gelöscht', async () => {
    process.env.ERP_WEBHOOK_AUTOREGISTER = 'true';   // altes Verhalten nur mit ausdrücklichem Schalter
    dataStore.setTenant(T1);
    regs.save('fp', 'https://cb', [{ transitionId : 1778, hookId : 'h1' }, { transitionId : 1787, hookId : 'h2' }]);
    const app = { locals : { tenant : 'T', erpServiceAccountEmail : 'svc@x.de', clientId : 'c', applications : { erp : { leanChangeOrderWebhook : { transitionIds : [1778], callbackUrl : 'https://cb' } } } } };
    const result = await manager.ensureWebhooksRegistered(app, false);
    assert.deepEqual(result, { done : false, pending : 2 });
    assert.equal(regs.get(), null);
    assert.deepEqual(regs.getCleanup().map(p => p.hookId).sort(), ['h1', 'h2']);
    delete process.env.ERP_WEBHOOK_AUTOREGISTER;
});

// Schritt 0 PLAN-integration (PLAT-INT-008/013): ohne Schalter keine Anfrage an Autodesk und kein geänderter Zustand
test('Schalter aus: Start-Abgleich fasst weder Autodesk noch gespeicherte Registrierung an', async () => {
    delete process.env.ERP_WEBHOOK_AUTOREGISTER;
    dataStore.setTenant(T1);
    regs.clear(); regs.setCleanup([]);
    regs.save('fp', 'https://cb', [{ transitionId : 1778, hookId : 'h1' }]);
    const calls = [], orig = { get : manager._http.get, post : manager._http.post, delete : manager._http.delete };
    for(const m of ['get', 'post', 'delete']) manager._http[m] = async (...a) => { calls.push(m); throw new Error('darf nicht aufgerufen werden'); };
    try {
        const app = { locals : { tenant : 'T', erpServiceAccountEmail : 'svc@x.de', clientId : 'c', applications : { erp : { leanChangeOrderWebhook : { transitionIds : [1778], callbackUrl : 'https://cb' } } } } };
        assert.deepEqual(await manager.ensureWebhooksRegistered(app, false), { skipped : true });
        assert.deepEqual(await manager.ensureWebhooksRegistered(app, true), { skipped : true });
        assert.deepEqual(calls, []);
        assert.deepEqual(regs.get().registrations.map(r => r.hookId), ['h1'], 'Registrierung unverändert');
        assert.deepEqual(regs.getCleanup(), [], 'nichts zum Löschen vorgemerkt');
    } finally { Object.assign(manager._http, orig); }
});

test('Schalter aus: Aufräumen (z. B. nach Dienstkonto-Login) sendet kein DELETE; nur ausdrückliche Admin-Aktion räumt auf', async () => {
    delete process.env.ERP_WEBHOOK_AUTOREGISTER;
    dataStore.setTenant(T1);
    regs.setCleanup([]);
    regs.addCleanup(['h9'], 'test');
    const app = { locals : { tenant : 'T', erpServiceAccountEmail : 'svc@x.de', clientId : 'c' } };
    const result = await manager.runCleanup(app);
    assert.equal(result.skipped, true);
    assert.deepEqual(regs.getCleanup().map(p => p.hookId), ['h9'], 'Vormerkung bleibt');
    const forced = await manager.runCleanup(app, { force : true });   // ohne Dienstkonto-Token bleibt es ausstehend, aber der Versuch läuft
    assert.equal(forced.skipped, undefined);
    assert.equal(forced.pending, 1);
    regs.setCleanup([]);
});

test('Dienstkonto-Token: gleichzeitige Transfers tauschen das Refresh-Token nur einmal (PLAT-REV-016)', async () => {
    const manager = require('../../services/erpWebhookManager');
    const tokens  = require('../../services/erpServiceAccountStore');
    const saved = [], origGet = tokens.getRefreshToken, origSave = tokens.saveRefreshToken, origPost = manager._http.post;
    let calls = 0;
    tokens.getRefreshToken  = () => 'r0';
    tokens.saveRefreshToken = (e, t) => { saved.push(t); return true; };
    manager._http.post = async () => { calls++; await new Promise(r => setTimeout(r, 20)); return { data : { access_token : 'a' + calls, refresh_token : 'r' + calls, expires_in : 3600 } }; };
    try {
        manager._resetServiceToken();
        const req = { app : { locals : { erpServiceAccountEmail : 'svc@x.de', clientId : 'c', tenant : 't' } } };
        const headers = await Promise.all([1, 2, 3, 4].map(() => manager.getServiceHeaders(req)));
        assert.equal(calls, 1, 'ein Austausch');
        assert.deepEqual(saved, ['r1'], 'nur das neue Token gespeichert');
        assert.equal(new Set(headers.map(h => h.Authorization)).size, 1);
        await manager.getServiceHeaders(req);
        assert.equal(calls, 1, 'gültiges Access-Token wird wiederverwendet');
    } finally {
        tokens.getRefreshToken = origGet; tokens.saveRefreshToken = origSave; manager._http.post = origPost; manager._resetServiceToken();
    }
});

test('Webhook-Warteschlange: ohne Zeitstempel kein Transferschlüssel, Fehlschläge werden begrenzt wiederholt (REV-PLAT-006/007)', () => {
    dataStore.setTenant(T1);
    dataStore.writeJson('erp', 'processed.json', {});
    const a = { resourceUrn : 'urn:adsk.plm:tenant.workspace.item:T.1033.7', hook : { scope : { 'workflow.transition' : 'urn:x.1778' } } };
    const b = Object.assign({}, a, { id : 'evt-2' });
    assert.equal(replay.claim(a, Buffer.from(JSON.stringify(a))), 'new');
    assert.equal(replay.claim(b, Buffer.from(JSON.stringify(b))), 'new', 'zweite Ausführung ohne Zeitstempel wird nicht unterdrückt');

    const raw = Buffer.from(JSON.stringify(a));
    replay.finish(a, raw, false);
    assert.deepEqual(replay.dueRetries(), [], 'erst nach Wartezeit fällig');
    const age = (ms) => { const s = dataStore.readJson('erp', 'processed.json', {}, null); for(const k of Object.keys(s)) s[k].at -= ms; dataStore.writeJson('erp', 'processed.json', s); };
    for(let i = 0; i < replay.RETRY_MS.length; i++) {
        age(replay.RETRY_MS[i] + 1);
        const due = replay.dueRetries().filter(e => e.body.resourceUrn === a.resourceUrn && !e.body.id);
        assert.equal(due.length, 1, 'Versuch ' + (i + 2) + ' fällig');
        assert.equal(due[0].rawBody.toString(), raw.toString(), 'Rohtext gespeichert');
        assert.equal(replay.claim(due[0].body, due[0].rawBody), 'new');
        replay.finish(due[0].body, due[0].rawBody, false);
    }
    age(24 * 60 * 60 * 1000);
    assert.equal(replay.dueRetries().filter(e => !e.body.id).length, 0, 'nach allen Versuchen nicht mehr fällig');
    assert.deepEqual(replay.exhausted(), [a.resourceUrn]);
});
