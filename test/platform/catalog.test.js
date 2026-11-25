// Katalog und Modulfreigabe (docs/platform/PLAN-platform.md §6, Kriterien 2 und 3)
const test    = require('node:test');
const assert  = require('node:assert/strict');
const fs      = require('node:fs');
const path    = require('node:path');
const catalog = require('../../settings/catalog');
const modules = require('../../lib/modules');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function endpoints(file) {
    const out = new Set(); const r = /router\.(get|post|put|patch|delete)\('([^']+)'/g; let m; const t = read(file);
    while ((m = r.exec(t))) out.add(m[2]);
    return [...out];
}

test('jede App-Route aus routes/landing.js steht im Katalog, IDs eindeutig', () => {
    const views = new Set(catalog.apps.map(a => a.view));
    const code = read('routes/landing.js').split(/\r?\n/).filter(l => !/^\s*\/\//.test(l)).join('\n');   // auskommentierte Zeilen nicht
    const launched = [...code.matchAll(/launch\('([^']+)'/g)].map(m => m[1]).filter(v => !v.startsWith('<'));
    const checked = [...code.matchAll(/isServiceDisabled\('([^']+)'/g)].map(m => m[1]);   // Framework-Seiten ohne launch()
    const missing = launched.concat(checked).filter(v => !views.has(v));
    assert.deepEqual(missing, [], 'nicht katalogisiert: ' + missing.join(', '));
    const ids = catalog.apps.map(a => a.id);
    assert.equal(new Set(ids).size, ids.length, 'doppelte App-IDs');
    assert.ok(ids.includes('projects') && ids.includes('addins-projects'), 'projects und addins/projects getrennt');
});

test('jeder /plm- und /aps-Endpunkt ist klassifiziert, nur bekannte Module', () => {
    const known = new Set(catalog.modules.concat(['core']));
    for (const [area, file] of [['plm', 'routes/plm.js'], ['aps', 'routes/aps.js']]) {
        const matrix = catalog.api[area];
        const missing = endpoints(file).filter(e => !(e in matrix));
        assert.deepEqual(missing, [], area + ' ohne Klassifizierung: ' + missing.join(', '));
        for (const [ep, need] of Object.entries(matrix)) for (const m of [].concat(need)) assert.ok(known.has(m), area + ep + ' -> unbekanntes Modul ' + m);
    }
    for (const app of catalog.apps) assert.ok(known.has(app.module) || app.module === 'dev', app.id + ' -> ' + app.module);
    // /services: jedes erste Pfadsegment klassifiziert (REV-PLAT-005)
    const segments = [...new Set(endpoints('routes/services.js').map(e => '/' + e.split('/').filter(Boolean)[0]))];
    const missingServices = segments.filter(s => !(s in catalog.api.services));
    assert.deepEqual(missingServices, [], 'services ohne Klassifizierung: ' + missingServices.join(', '));
    for (const need of Object.values(catalog.api.services)) for (const m of [].concat(need)) assert.ok(known.has(m) || m === 'dev', 'services -> unbekanntes Modul ' + m);
    const coreOnly = modules.resolve(catalog, [], {});
    assert.equal(coreOnly.isApiAllowed('services', '/storage/folders'), true);
    assert.equal(coreOnly.isApiAllowed('services', '/chrome-installer'), false);
    assert.equal(coreOnly.isApiAllowed('services', '/resupply'), false, 'Drucker-Simulation nur im Entwicklungsmodus');
});

test('Freigabe-Regeln: fehlt modules -> altes Verhalten, [] -> nur core, unbekannt -> Fehler, servicesEnabled schaltet nur ab', () => {
    const services = { portal : true, compare : true, projects : true, insights : false };
    const compat = modules.resolve(catalog, undefined, services);
    assert.equal(compat.isAppEnabled('apps/portal'), true);
    assert.equal(compat.isAppEnabled('apps/explorer'), false, 'Kompatibilität: wie bisher nur mit servicesEnabled');
    assert.equal(compat.isApiAllowed('plm', '/bom-update'), true);

    const coreOnly = modules.resolve(catalog, [], {});
    assert.deepEqual(coreOnly.modules, ['core']);
    assert.equal(coreOnly.isAppEnabled('apps/portal'), true);
    assert.equal(coreOnly.isAppEnabled('apps/compare'), false);
    assert.equal(coreOnly.isAppEnabled('admin/insights'), false);
    assert.equal(coreOnly.isApiAllowed('plm', '/bom-update'), false, 'nur core -> /plm/bom-update gesperrt');
    assert.equal(coreOnly.isApiAllowed('plm', '/details'), true);
    for(const ep of ['/bom-add', '/bom-remove', '/bom-update', '/users', '/login-admin']) assert.equal(coreOnly.isApiAllowed('plm', ep), false, 'nur core -> /plm' + ep + ' gesperrt (PLAT-REV-005)');
    assert.equal(coreOnly.isApiAllowed('plm', '/upload/57/1'), true, 'Endpunkt mit Parametern');
    assert.equal(coreOnly.isApiAllowed('plm', '/gibt-es-nicht'), false, 'unbekannt im Modulmodus gesperrt');
    assert.equal(coreOnly.isModuleEnabled('iot'), false);
    assert.equal(coreOnly.isAppEnabled('dev/matrix'), false, 'dev nie ohne devMode');

    assert.throws(() => modules.resolve(catalog, ['core', 'gibts-nicht'], {}), /Unbekannte Module/);
    assert.throws(() => modules.resolve(catalog, ['dev'], {}), /Unbekannte Module/);
    assert.throws(() => modules.resolve(catalog, 'bom', {}), /Liste/);

    const withBom = modules.resolve(catalog, ['bom', 'admin'], { compare : false });
    assert.equal(withBom.isAppEnabled('apps/compare'), false, 'servicesEnabled:false schaltet ab');
    assert.equal(withBom.isAppEnabled('apps/mbom'), true);
    assert.equal(withBom.isAppEnabled('admin/insights'), true, 'servicesEnabled kann nicht freischalten, aber auch nicht sperren wenn nicht false');
    assert.equal(modules.resolve(catalog, ['core'], { insights : true }).isAppEnabled('admin/insights'), false, 'servicesEnabled:true schaltet nichts frei');

    const product = modules.resolve(catalog, ['product'], {});
    const integration = modules.resolve(catalog, ['integration'], {});
    assert.equal(product.isAppEnabled('apps/projects'), true);
    assert.equal(product.isAppEnabled('addins/projects'), false);
    assert.equal(integration.isAppEnabled('addins/projects'), true);
    assert.equal(integration.isAppEnabled('apps/projects'), false);
});

test('Rollen der Kontext-Apps lösen sich in den Settings auf', () => {
    const s = require('../../settings.js'), c = require('../../settings/custom.js');
    const ids = Object.assign({}, s.common.workspaceIds, c.common && c.common.workspaceIds);
    for (const app of catalog.apps.filter(a => a.context)) for (const role of app.context.roles) assert.ok(ids[role], app.id + ': Rolle ' + role + ' fehlt in common.workspaceIds');
});

test('Assistent-Einstellungen: Rollen werden zu Workspace-IDs, IDs überschreiben Rollen (PLAT-REV-017)', () => {
    const { byWorkspaceId } = require('../../routes/agent')._internal;
    assert.deepEqual(byWorkspaceId({ items : { a : 1, b : 2 }, 57 : { b : 3 }, products : { c : 1 } }, { items : 57 }), { 57 : { a : 1, b : 3 } }, 'unbekannte Rolle fällt weg');
    assert.deepEqual(byWorkspaceId({ items : ['X'] }, { items : 900 }), { 900 : ['X'] });
});
