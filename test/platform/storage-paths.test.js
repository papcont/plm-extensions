// Phase 0 Schritt 5: sichere Storage-Pfade (docs/platform/PLAN-platform.md)
const test   = require('node:test');
const assert = require('node:assert/strict');
const sp     = require('../../lib/storage-paths');

test('storagePath bleibt unter storage/', () => {
    assert.equal(sp.storagePath(''), 'storage');
    assert.equal(sp.storagePath('exports/Items Files'), 'storage/exports/Items Files');
    for (const bad of ['../..', '../environments', 'exports/../../app.js', '..\\..\\x', 'a\u0000b']) {
        assert.throws(() => sp.storagePath(bad), sp.StoragePathError, bad);
    }
    assert.throws(() => sp.storagePath('C:/Windows'), sp.StoragePathError);
});

test('safeFileName entfernt Verzeichnisanteile', () => {
    assert.equal(sp.safeFileName('../../app.js', 'x'), 'app.js');
    assert.equal(sp.safeFileName('a\\b\\c.xlsx', 'x'), 'c.xlsx');
    assert.equal(sp.safeFileName('', 'fallback.zip'), 'fallback.zip');
    assert.equal(sp.safeFileName('..', 'f'), 'f');
    assert.equal(sp.safeFileName(undefined, 'f'), 'f');
});

test('Exporte je Session, fremde Session bekommt 404', () => {
    const a = { sessionID : 'session-a' }, b = { sessionID : 'session-b' };
    assert.notEqual(sp.sessionDir(a), sp.sessionDir(b));
    assert.equal(sp.exportPath(a, 'excel-export'), 'storage/excel-export/' + sp.sessionDir(a));
    assert.throws(() => sp.exportPath(a, '../x'), sp.StoragePathError);

    const run = (req, path) => { let status = 200, nextCalled = false; sp.exportOwnerOnly(Object.assign({ path }, req), { status(c) { status = c; return { send() {} }; } }, () => { nextCalled = true; }); return nextCalled ? 200 : status; };
    assert.equal(run(a, '/excel-export/' + sp.sessionDir(a) + '/f.xlsx'), 200);
    assert.equal(run(b, '/excel-export/' + sp.sessionDir(a) + '/f.xlsx'), 404);
    assert.equal(run(b, '/zip-export/'), 404);
    assert.equal(run(b, '/cache/img.png'), 200);   // Bild-Cache bleibt für alle angemeldeten Nutzer
});
