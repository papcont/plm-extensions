// Harmonia-Werkzeug get_sourcing_analysis (routes/sourcing.js sourcingAnalysis): Daten statt eigener KI der Erweiterung
const test = require('node:test');
const assert = require('node:assert');

process.env.SOURCING_DATA_SOURCE = 'demo';
const router = require('../../routes/sourcing');

test('sourcingAnalysis: Demo-Item liefert begrenzten Kontext mit Empfehlung der Berechnung und Regeln', async () => {
    const list = await router.sourcingAnalysis({ itemId: '' });
    assert.ok(list.hinweis && list.items.length > 0, 'ohne itemId: Liste der Items');
    const out = await router.sourcingAnalysis({ itemId: list.items[0].itemId, quantity: 20 });
    assert.ok(Array.isArray(out.regeln) && out.regeln.some(r => /FAIL/.test(r)));
    const k = out.kontext;
    assert.ok(k.verifiedFacts && k.calculatedResults && Array.isArray(k.missingInformation));
    const rec = k.calculatedResults.recommendedSupplierId;
    if (rec) assert.notStrictEqual(k.calculatedResults.ranking.find(r => r.supplierId === rec).technicalStatus, 'FAIL');
});

test('sourcingAnalysis: unbekanntes Item gibt Hinweis und Liste, keine Analyse', async () => {
    const out = await router.sourcingAnalysis({ itemId: 'GIBT-ES-NICHT-1' });
    assert.ok(out.hinweis && Array.isArray(out.items) && !out.kontext);
});
