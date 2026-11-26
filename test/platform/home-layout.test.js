const test      = require('node:test');
const assert    = require('node:assert');
const fs        = require('fs');
const path      = require('path');
const dataStore = require('../../lib/data-store');
const layout    = require('../../services/home-layout');

test('Startseiten-Layout: Prüfung, Ladereihenfolge eigenes → Mandant → Standard, Zurücksetzen', function(t) {
    const before = dataStore.getTenant();
    dataStore.setTenant('test-home-layout');
    t.after(function() { fs.rmSync(path.join(dataStore.ROOT, 'test-home-layout'), { recursive : true, force : true }); dataStore.setTenant(before); });

    assert.throws(() => layout.validate([{ id : 'evil' }]), /Unbekannter Baustein/);
    assert.throws(() => layout.validate([{ id : 'urgent' }, { id : 'urgent' }]), /doppelt/);
    assert.throws(() => layout.validate([{ id : 'facts', size : 'M' }]), /Größe/);
    assert.throws(() => layout.validate('x'), /Ungültiges/);
    assert.deepStrictEqual(layout.validate([{ id : 'apps' }]), [{ id : 'apps', size : 'L' }], 'Vorgabegröße');

    assert.strictEqual(layout.load('anna').source, 'standard');
    assert.deepStrictEqual(layout.load('anna', [{ id : 'apps', size : 'L' }]), { blocks : [{ id : 'apps', size : 'L' }], source : 'tenant' });
    assert.strictEqual(layout.load('anna', [{ id : 'kaputt' }]).source, 'standard', 'fehlerhafter Mandanten-Standard fällt zurück');

    layout.save('anna', [{ id : 'recent', size : 'M' }, { id : 'urgent', size : 'M' }]);
    assert.deepStrictEqual(layout.load('anna', [{ id : 'apps' }]).blocks.map(b => b.id), ['recent', 'urgent']);
    assert.strictEqual(layout.load('ben').source, 'standard', 'anderer Nutzer unberührt');

    assert.strictEqual(layout.reset('anna', [{ id : 'apps' }]).source, 'tenant');
});
