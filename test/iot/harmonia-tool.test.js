// Harmonia-Werkzeug get_asset_condition (routes/iot.js assetCondition): Zustandsdaten mit eigenem Lesezugriff, ohne Admin-Zugang
const test = require('node:test');
const assert = require('node:assert');
const router = require('../../routes/iot');

const req = { app : { locals : { tenant : 'demo', tenantLink : 'https://demo.autodeskplm360.net' } } };
const reader = async (ws, id) => ({ title : 'A000019 - Unterbau', __self__ : '/api/v3/workspaces/' + ws + '/items/' + id, sections : [] });

test('assetCondition: überwachtes Asset liefert Kontext über den übergebenen Leser', async () => {
    const out = await router.assetCondition(req, 30057, reader);
    assert.ok(out && typeof out === 'object', 'Kontext erwartet');
    assert.ok(JSON.stringify(out).length < 40000, 'begrenzt');
});

test('assetCondition: nicht überwachtes Item gibt null, überwachte Assets als Links', async () => {
    assert.strictEqual(await router.assetCondition(req, 1, reader), null);
    assert.ok(router.monitoredAssets().every(l => /^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(l)));
});
