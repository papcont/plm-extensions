// Alle Client-Skripte (public/javascripts) müssen sich parsen lassen. Upstream 8ea46ca7 brachte einen Syntaxfehler in
// registry.js mit, durch den kein Panel mehr lud; der Test fängt das vor dem Browser ab (PLAN-integration Schritt 3).
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const vm     = require('node:vm');

const ROOT = path.join(__dirname, '..', '..', 'public', 'javascripts');

function files(dir) {
    return fs.readdirSync(dir, { withFileTypes : true }).flatMap(e => {
        const p = path.join(dir, e.name);
        if(e.isDirectory()) return e.name === 'libs' ? [] : files(p);   // libs: fremde, minifizierte Bibliotheken
        return e.name.endsWith('.js') ? [p] : [];
    });
}

test('alle Client-Skripte lassen sich parsen', () => {
    const broken = [];
    for(const f of files(ROOT)) {
        try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename : f }); }
        catch(e) { broken.push(path.relative(ROOT, f) + ': ' + e.message); }
    }
    assert.deepEqual(broken, []);
});
