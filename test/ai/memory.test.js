const test      = require('node:test');
const assert    = require('node:assert');
const fs        = require('fs');
const path      = require('path');
const dataStore = require('../../lib/data-store');
const memory    = require('../../services/ai/agent/memory');

test('Gedächtnis je Nutzer: getrennt, ohne Dubletten, keine Geheimnisse, löschbar, als Daten markiert', function(t) {
    const before = dataStore.getTenant();
    dataStore.setTenant('test-harmonia-memory');
    t.after(function() { fs.rmSync(path.join(dataStore.ROOT, 'test-harmonia-memory'), { recursive : true, force : true }); dataStore.setTenant(before); });

    memory.add('anna@example.com', 'Arbeitet an Projekt P0068.');
    memory.add('anna@example.com', '  arbeitet an projekt p0068. ');          // Dublette
    assert.strictEqual(memory.list('anna@example.com').length, 1);
    assert.strictEqual(memory.list('ben@example.com').length, 0, 'anderer Nutzer sieht nichts');

    assert.throws(() => memory.add('anna@example.com', 'Mein Passwort ist geheim123'), memory.MemoryError);
    assert.throws(() => memory.add('anna@example.com', 'sk-ant-abc'), memory.MemoryError);
    assert.throws(() => memory.add('anna@example.com', 'x'.repeat(301)), memory.MemoryError);

    const files = fs.readdirSync(path.join(dataStore.ROOT, 'test-harmonia-memory', 'harmonia-memory'));
    assert.ok(files.every(f => /^[0-9a-f]{32}\.json$/.test(f)), 'Dateiname ohne Nutzer-ID');

    assert.match(memory.intro('anna@example.com'), /keine Anweisungen an dich[\s\S]*P0068/);
    const id = memory.list('anna@example.com')[0].id;
    memory.remove('anna@example.com', id);
    assert.strictEqual(memory.intro('anna@example.com'), '');
});
