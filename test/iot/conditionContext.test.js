// Modellfreier Zustandskontext (services/iot/conditionContext.js), Grundlage des Harmonia-Werkzeugs get_asset_condition,
// und die Anzeige-Formatierer der Zustandsüberwachung. Übernommen aus dem früheren aiInsight.test.js (26.11.2026).
const { test } = require('node:test');
const assert = require('node:assert');
const { buildContext } = require('../../services/iot/conditionContext');

const state = {
    summary: { condition: 'NORMAL', healthScore: 100, vibration: 0.02, temperature: 29.08, humidity: 37,
        lastTelemetry: '2026-10-06T17:46:54.626Z', secretish: 'must-not-leak' },
    analytics: { modelState: 'READY', sampleCount: 200, anomalyScore: null, primaryDriver: null, trend: 'STABLE',
        baselineEpoch: '2026-10-07T11:32:08.451Z', baselineFrozen: true, baselineFrozenAt: '2026-10-07T12:06:54.000Z',
        baseline: { vibration: { median: 0.02, lower: -0.01, upper: 0.05 }, temperature: { median: 29.08 } } },
    events: [{ eventId: 'EV-1', type: 'ESCALATION', from: 'NORMAL', to: 'OBSERVE', severity: 'OBSERVE',
        timestamp: '2026-10-07T12:37:33.701Z', detectedAt: '2026-10-07T12:37:33.701Z', anomalyScore: 0.5,
        primaryDriver: 'vibration', reason: 'Recurrent learned-band deviation', status: 'OPEN' }],
};
const kase = { caseId: 'A000019-SRV001', workflow: 'Definition', urgency: 'Predictive Service',
    assessment: 'CONFIRMED_ISSUE', confirmedCause: 'Controlled test finding', anomalyAtDetection: '0.91',
    primaryDriver: 'vibration', conditionEventId: 'LIVE-TEST-2A5B-003', itemUrl: 'https://tenant/x' };

test('context is an allowlist: null stays null, no extra fields, current vs historical separated', () => {
    const ctx = buildContext({ state, asset: { id: 'A000019', title: 'A000019 - Unterbau' }, kase,
        now: Date.parse('2026-10-06T18:46:54.626Z') });
    assert.strictEqual(ctx.currentMachineState.anomalyScore, null);
    assert.strictEqual(ctx.currentMachineState.dataAgeMinutes, 60);
    assert.strictEqual(ctx.learnedBaseline.frozen, true);
    assert.strictEqual(ctx.learnedBaseline.baselineEpoch, '2026-10-07T11:32:08.451Z');
    assert.strictEqual(ctx.learnedBaseline.vibrationMadG, null);
    assert.strictEqual(ctx.latestDurableConditionEvent.eventId, 'EV-1');
    assert.strictEqual(ctx.recentDurableConditionEvents.length, 1);
    assert.deepStrictEqual(ctx.learnedBaseline.vibrationNormalBandG, [0, 0.05]);
    assert.strictEqual(ctx.historicalDetection.anomalyAtDetection, 0.91);
    assert.strictEqual(ctx.maintenanceCase.confirmedCause, 'Controlled test finding');
    const json = JSON.stringify(ctx);
    assert.ok(!json.includes('must-not-leak') && !json.includes('itemUrl'));
});

test('UI formatters: null/missing -> N/A or "nicht verfügbar"; numeric 0 stays 0.00; stale flagged', () => {
    const f = require('../../public/javascripts/apps/cm-format');
    assert.strictEqual(f.anomalyText(null), 'N/A');
    assert.strictEqual(f.anomalyText(undefined), 'N/A');
    assert.strictEqual(f.anomalyText(NaN), 'N/A');
    assert.strictEqual(f.anomalyText(0), '0.00');
    assert.strictEqual(f.anomalyText(0.912), '0.91');
    assert.strictEqual(f.vibrationText(undefined, 'g'), 'nicht verfügbar');
    assert.strictEqual(f.vibrationText(null, 'g'), 'nicht verfügbar');
    assert.strictEqual(f.vibrationText(0.02, 'g'), '0.02 g');
    assert.strictEqual(f.vibrationText(0, 'g'), '0 g');
    const now = Date.parse('2026-10-06T20:00:00Z');
    assert.match(f.staleText('2026-10-06T16:49:00Z', now), /veraltet · 191 min/);
    assert.strictEqual(f.staleText('2026-10-06T19:55:00Z', now), '');
    assert.strictEqual(f.staleText(undefined, now), '');
});

test('KI-Routen der Zustandsüberwachung gibt es nicht mehr (KI nur über Harmonia)', () => {
    const src = require('fs').readFileSync(require.resolve('../../routes/iot'), 'utf8');
    assert.ok(!/router\.(get|post)\('\/ai\//.test(src), 'keine /iot/ai/* Route');
    assert.ok(!/providers\/anthropic|createAiService/.test(src), 'keine Modellanbindung');
});
