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
    assert.equal(replay.claim(body, raw), true);
    assert.equal(replay.claim(body, raw), false);
    assert.equal(replay.claim(JSON.parse(raw), Buffer.from(raw)), false, 'persistiert');
    const other = Object.assign({}, body, { resourceUrn : 'urn:adsk.plm:tenant.workspace.item:T.1033.6' });
    assert.equal(replay.claim(other, Buffer.from(JSON.stringify(other))), true);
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
    dataStore.setTenant(T1);
    regs.save('fp', 'https://cb', [{ transitionId : 1778, hookId : 'h1' }, { transitionId : 1787, hookId : 'h2' }]);
    const app = { locals : { tenant : 'T', erpServiceAccountEmail : 'svc@x.de', clientId : 'c', applications : { erp : { leanChangeOrderWebhook : { transitionIds : [1778], callbackUrl : 'https://cb' } } } } };
    const result = await manager.ensureWebhooksRegistered(app, false);
    assert.deepEqual(result, { done : false, pending : 2 });
    assert.equal(regs.get(), null);
    assert.deepEqual(regs.getCleanup().map(p => p.hookId).sort(), ['h1', 'h2']);
});
