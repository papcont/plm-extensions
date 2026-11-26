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

test('Startseiten-Layout Stufe 3: Ansicht, Bericht, Notiz mehrfach, nur mit gültigen Einstellungen', function() {
    const ok = layout.validate([
        { id : 'view', uid : 'view-abc123', cfg : { wsId : 82, viewId : 1764, title : 'Offene PR', extra : 'weg' } },
        { id : 'view', uid : 'view-def456', size : 'L', cfg : { wsId : 84, viewId : 1 } },
        { id : 'report', uid : 'report-xyz789', cfg : { reportId : 71 } },
        { id : 'note', uid : 'note-aaa111', cfg : { text : 'Freitag: Freigaben prüfen' } }
    ]);
    assert.strictEqual(ok.length, 4);
    assert.deepStrictEqual(ok[0].cfg, { wsId : 82, viewId : 1764, title : 'Offene PR' }, 'unbekannte Einstellungen fallen weg');
    assert.throws(() => layout.validate([{ id : 'view', cfg : { wsId : 82, viewId : 1 } }]), /Kennung/);
    assert.throws(() => layout.validate([{ id : 'view', uid : 'view-abc123', cfg : { wsId : '82', viewId : 1 } }]), /Einstellungen/);
    assert.throws(() => layout.validate([{ id : 'note', uid : 'note-aaa111', cfg : { text : 'x'.repeat(1001) } }]), /Einstellungen/);
    assert.throws(() => layout.validate([{ id : 'note', uid : 'note-aaa111', cfg : { text : 'a' } }, { id : 'note', uid : 'note-aaa111', cfg : { text : 'b' } }]), /doppelt/);
    assert.throws(() => layout.validate([{ id : 'report', uid : 'view-abc123', cfg : { reportId : 1 } }]), /Kennung/);
});

test('Startseiten-Layout: Kennzahl mit Viertelbreite und optionalem Grenzwert', function() {
    const ok = layout.validate([
        { id : 'kpi', uid : 'kpi-abc123', cfg : { wsId : 82, viewId : 1764, title : 'Offene PR', limit : 50 } },
        { id : 'kpi', uid : 'kpi-def456', size : 'M', cfg : { wsId : 82, viewId : 1764 } }
    ]);
    assert.deepStrictEqual(ok[0], { id : 'kpi', uid : 'kpi-abc123', size : 'S', cfg : { wsId : 82, viewId : 1764, title : 'Offene PR', limit : 50 } });
    assert.strictEqual(ok[1].cfg.limit, undefined);
    assert.throws(() => layout.validate([{ id : 'kpi', uid : 'kpi-abc123', size : 'L', cfg : { wsId : 82, viewId : 1 } }]), /Größe/);
    assert.throws(() => layout.validate([{ id : 'kpi', uid : 'kpi-abc123', cfg : { wsId : 82, viewId : 1, limit : -1 } }]), /Einstellungen/);
    assert.throws(() => layout.validate([{ id : 'urgent', size : 'S' }]), /Größe/);
});
