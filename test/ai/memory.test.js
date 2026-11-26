process.env.HARMONIA_MEMORY_KEY = 'a'.repeat(64);   // fester Testschlüssel, keine Schlüsseldatei anlegen

const test      = require('node:test');
const assert    = require('node:assert');
const fs        = require('fs');
const path      = require('path');
const dataStore = require('../../lib/data-store');
const memory    = require('../../services/ai/agent/memory');
const tools     = require('../../services/ai/agent/tools');
const about     = require('../../services/ai/agent/about-me');

test('Gedächtnis: aus bis eingeschaltet, verschlüsselt, getrennt je Nutzer, keine Geheimnisse, als Daten markiert', function(t) {
    const before = dataStore.getTenant();
    dataStore.setTenant('test-harmonia-memory');
    const dir = path.join(dataStore.ROOT, 'test-harmonia-memory');
    t.after(function() { fs.rmSync(dir, { recursive : true, force : true }); dataStore.setTenant(before); });

    assert.strictEqual(memory.get('anna@example.com').enabled, false, 'standardmäßig aus');
    assert.throws(() => memory.add('anna@example.com', 'Arbeitet an P0068.'), /ausgeschaltet/);
    assert.match(memory.intro('anna@example.com'), /propose_memory nicht verwenden/);

    memory.setEnabled('anna@example.com', true);
    memory.add('anna@example.com', 'Arbeitet an Projekt P0068.');
    memory.add('anna@example.com', '  arbeitet an projekt p0068. ');          // Dublette
    assert.strictEqual(memory.list('anna@example.com').length, 1);
    assert.strictEqual(memory.list('ben@example.com').length, 0, 'anderer Nutzer sieht nichts');

    assert.throws(() => memory.add('anna@example.com', 'Mein Passwort ist geheim123'), memory.MemoryError);
    assert.throws(() => memory.add('anna@example.com', 'x'.repeat(301)), memory.MemoryError);

    const files = fs.readdirSync(path.join(dir, 'harmonia-memory'));
    assert.ok(files.every(f => /^[0-9a-f]{32}\.json$/.test(f)), 'Dateiname ohne Nutzer-ID');
    const raw = files.map(f => fs.readFileSync(path.join(dir, 'harmonia-memory', f), 'utf8')).join('');
    assert.ok(!raw.includes('P0068') && raw.includes('"tag"'), 'auf der Platte nur verschlüsselt');

    assert.match(memory.intro('anna@example.com'), /keine Anweisungen an dich[\s\S]*P0068/);
    memory.setEnabled('anna@example.com', false);
    assert.strictEqual(memory.list('anna@example.com').length, 1, 'Ausschalten löscht nichts');
    memory.setEnabled('anna@example.com', true);
    memory.remove('anna@example.com', memory.list('anna@example.com')[0].id);
    assert.strictEqual(memory.intro('anna@example.com'), '');
});

test('About me: Profil und Personen-Datensatz, nur konfigurierte Felder', async function(t) {
    const original = tools._fm;
    t.after(function() { tools._fm = original; });
    tools._fm = async function(ctx, p) {
        if(p === '/api/v3/users/@me') return { displayName : 'Anna Beispiel', firstName : 'Anna', lastName : 'Beispiel', title : 'Konstrukteurin', organization : '', email : 'anna@example.com' };
        if(p.startsWith('/api/v3/search-results')) { assert.match(decodeURIComponent(p), /USER_ACCOUNT="Beispiel, Anna"/); return { items : [{ __self__ : '/api/v3/workspaces/88/items/1' }] }; }
        return { sections : [{ link : '/s/1', fields : [
            { __self__ : '/x/fields/TEAM', title : 'Team', value : { title : 'Konstruktion' } },
            { __self__ : '/x/fields/PHONE', title : 'Phone', value : '0123' } ] }] };
    };
    const text = await about.aboutMe({}, { workspaceId : 88, accountField : 'USER_ACCOUNT', fields : ['TEAM'] });
    assert.match(text, /Funktion: Konstrukteurin/);
    assert.match(text, /Team: Konstruktion/);
    assert.ok(!/0123|anna@example/.test(text), 'Telefon und E-Mail nicht');
});
