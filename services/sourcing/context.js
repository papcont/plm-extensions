// Modellfreie Teile der früheren Sourcing-KI (26.11.2026, PLAN-integration Schritt 0): feste Fragen mit festen Antworten
// ohne Datenquelle und der begrenzte Kontext der deterministischen Analyse. Nutzer: Harmonia-Werkzeug get_sourcing_analysis.

// Stage assistant: fixed question ids (no free text). `unavailable` questions have no evidence source in this
// app (no Vault/ERP/where-used connection), so they get a fixed deterministic answer and never reach the model.
const QUESTIONS = {
    similar:         { text: 'Gibt es ähnliche Teile?' },
    similarSuppliers:{ text: 'Welche Lieferanten haben vergleichbare Teile gefertigt?' },
    revision:        { text: 'Welche Revision?', unavailable: {
        answer: 'Eine belastbare Revision ist hier nicht verfügbar. Die angezeigte Revision stammt aus der Konferenz-Konfiguration, nicht aus Fusion Manage oder Vault.',
        sources: ['Konferenz-Konfiguration'], openItems: ['Revision aus Vault / Fusion Manage ist nicht angebunden', 'Eignung eines ähnlichen Teils für diese Revision ist nicht bewertbar'] } },
    eligible:        { text: 'Ist die Alternative technisch zulässig?' },
    faster:          { text: 'Warum ist sie schneller?' },
    whereUsed:       { text: 'Wo wurde dieses Teil bereits verwendet?', unavailable: {
        answer: 'Eine Verwendungsnachweis (Where-used) ist in dieser Analyse nicht verfügbar. Weder Vault noch Fusion Manage Where-used sind angebunden.',
        sources: [], openItems: ['Where-used aus Vault / Fusion Manage nicht angebunden', 'Bestand (ERP) nicht angebunden'] } },
    why:             { text: 'Warum empfiehlst du diese Option?' },
};

const MAX_CANDIDATES = 8;

// The ONLY data the model sees. Explicit allowlist of engine output; no raw master data beyond what the
// engine already used, no credentials, no free text from users.
function buildSourcingContext(a) {
    const cands = (a.candidates || []).slice(0, MAX_CANDIDATES);
    return {
        verifiedFacts: {
            dataSources: a.dataSources || {},
            item: a.item,
            request: a.request,
            suppliers: cands.map(c => ({ supplierId: c.supplierId, displayName: c.displayName || c.name, country: c.country, status: c.status,
                capabilitySource: c.capabilitySource, capabilityUpdatedAt: c.capabilityUpdatedAt,
                technicalChecks: c.technicalChecks.map(t => ({ check: t.check, required: t.required, actual: t.actual, status: t.status, source: t.source })),
                unitPrice: c.unitPrice, priceSource: c.priceSource, leadTimeDays: c.leadTimeDays, leadTimeSource: c.leadTimeSource,
                purchaseCount: c.purchaseCount, onTimeRate: c.onTimeRate, defectRate: c.defectRate, purchases: c.evidence.purchases })),
            similarityEvidence: (a.similarityEvidence || []).slice(0, 6),
            standardAlternatives: (a.standardAlternatives || []).slice(0, 3),
        },
        calculatedResults: {
            recommendedSupplierId: a.recommendedSupplierId,
            summary: a.summary,
            ranking: cands.map(c => ({ rank: c.rank, supplierId: c.supplierId, displayName: c.displayName || c.name, technicalStatus: c.technicalStatus, technicalReasons: c.technicalReasons.slice(0, 6),
                scores: { commercial: c.commercialScore, history: c.historyScore, delivery: c.deliveryScore, quality: c.qualityScore, overall: c.overallScore },
                dataCompleteness: c.dataCompleteness, confidence: c.confidence, deliveryRisk: c.deliveryRisk, qualityTrend: c.qualityTrend })),
            conflicts: (a.conflicts || []).slice(0, 6),
        },
        missingInformation: (a.missingData || []).slice(0, 24),
        limitations: [
            'Scores are deterministic engine outputs from local master data, quotes and purchase history; they are not forecasts.',
            'No live ERP prices, no supplier risk feeds, no geometry similarity beyond similarityEvidence.',
            'Technical PASS/FAIL comes from recorded capability data; a conflict means the record may be outdated and needs human review.',
        ],
    };
}

module.exports = { QUESTIONS, buildSourcingContext, MAX_CANDIDATES };
