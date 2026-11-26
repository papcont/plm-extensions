// APplus-Importe je Mandant (PLAN-integration Schritt 2, PLAT-INT-003/012): zwei Mandanten sehen sich nicht,
// die alte globale Datei wird nicht automatisch einem Mandanten zugeordnet, Neustart (leerer Zwischenspeicher) liest richtig.
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const crypto = require('node:crypto');

const dataStore = require('../../lib/data-store');
const store     = require('../../routes/applus')._store;

const T1 = 'test-applus-' + crypto.randomBytes(4).toString('hex'), T2 = T1 + 'b';
test.after(() => { for (const t of [T1, T2]) fs.rmSync(path.join(dataStore.ROOT, t), { recursive : true, force : true }); store.reset(); });

test('zwei Mandanten: Importe getrennt, auch nach Neustart', () => {
    dataStore.setTenant(T1); store.reset();
    store.save({ '9000100' : { file : 'a.xls', rows : [] } });
    dataStore.setTenant(T2);
    assert.deepEqual(Object.keys(store.load().boms), [], 'Mandant 2 sieht Mandant 1 nicht');
    store.save({ '9000200' : { file : 'b.xls', rows : [] } });
    store.reset();   // wie ein Neustart
    dataStore.setTenant(T1);
    assert.deepEqual(Object.keys(store.load().boms), ['9000100']);
    dataStore.setTenant(T2);
    assert.deepEqual(Object.keys(store.load().boms), ['9000200']);
});

test('alte globale Datei wird nicht verschoben und keinem Mandanten zugeordnet', () => {
    const legacy = path.resolve('storage/applus/boms.json');
    const existed = fs.existsSync(legacy);
    if(!existed) { fs.mkdirSync(path.dirname(legacy), { recursive : true }); fs.writeFileSync(legacy, JSON.stringify({ 'ALT' : { rows : [] } })); }
    try {
        const T3 = T1 + 'c'; dataStore.setTenant(T3); store.reset();
        assert.deepEqual(Object.keys(store.load().boms), [], 'neuer Mandant bekommt die Altdatei nicht');
        assert.ok(fs.existsSync(legacy), 'Altdatei bleibt liegen');
        fs.rmSync(path.join(dataStore.ROOT, T3), { recursive : true, force : true });
    } finally { if(!existed) fs.rmSync(legacy, { force : true }); }
});
