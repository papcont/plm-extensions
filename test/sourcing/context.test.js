// Modellfreier Sourcing-Kontext (services/sourcing/context.js), Grundlage des Harmonia-Werkzeugs get_sourcing_analysis.
// Übernommen aus dem früheren ai.test.js (26.11.2026).
const { test } = require('node:test');
const assert = require('node:assert');

const { buildSourcingContext, QUESTIONS } = require('../../services/sourcing/context');
const { createSourcingService } = require('../../services/sourcing/service');
const data = require('../../services/sourcing/demoData');
const { createSimilarityAdapter, createHistoryFamilyProvider } = require('../../services/sourcing/similarity');

const NOW = '2026-10-07T00:00:00.000Z';
const REQ = { itemId: 'ITM-1001', quantity: 100, requiredDate: '2026-12-06' };

function build() {
    const similarity = createSimilarityAdapter(createHistoryFamilyProvider({ items: data.items, history: data.history }));
    return createSourcingService({ config: { rfqWrites: false }, data, similarity, now: () => NOW });
}

test('context is bounded and allowlisted: no raw price breaks / capability objects, at most 8 candidates, sections kept apart', async () => {
    const a = await build().analyze(REQ);
    const ctx = buildSourcingContext(a);
    assert.deepStrictEqual(Object.keys(ctx), ['verifiedFacts', 'calculatedResults', 'missingInformation', 'limitations']);
    const json = JSON.stringify(ctx);
    for (const k of ['priceBreaks', 'capacityPerMonth', 'ANTHROPIC', 'adminClient']) assert.ok(!json.includes(k), k);
    assert.ok(ctx.verifiedFacts.suppliers.length <= 8 && ctx.calculatedResults.ranking.length <= 8);
    assert.strictEqual(ctx.calculatedResults.recommendedSupplierId, 'SUP-A');
    assert.ok(ctx.missingInformation.some(m => m.supplierId === 'SUP-C' && m.field === 'history'));
    assert.ok(ctx.calculatedResults.conflicts.some(c => c.supplierId === 'SUP-E'));
    const many = Object.assign({}, a, { candidates: a.candidates.concat(a.candidates, a.candidates) });
    assert.strictEqual(buildSourcingContext(many).calculatedResults.ranking.length, 8);
});

test('feste Antworten ohne Datenquelle bleiben erhalten (Revision, Verwendung)', () => {
    const fixed = Object.values(QUESTIONS).filter(q => q.unavailable);
    assert.strictEqual(fixed.length, 2);
    assert.ok(fixed.every(q => q.unavailable.answer.length > 20));
});

test('KI-Routen der Lieferantenauswahl gibt es nicht mehr (KI nur über Harmonia)', () => {
    const src = require('fs').readFileSync(require.resolve('../../routes/sourcing'), 'utf8');
    assert.ok(!/router\.(get|post)\('\/ai\//.test(src), 'keine /sourcing/ai/* Route');
    assert.ok(!/providers\/anthropic|createSourcingAiService/.test(src), 'keine Modellanbindung');
});
