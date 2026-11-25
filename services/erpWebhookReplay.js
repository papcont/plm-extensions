// Wiederholungssperre für den Lean-Change-Order-Webhook (Plan PLAT-034, Codex PLAT-REV-009).
// Je Ereignis ein Zustand: processing (mit Frist), done oder failed. Erst "done" sperrt Wiederholungen dauerhaft;
// "failed" und eine abgelaufene Frist (Absturz während der Verarbeitung) lassen eine erneute Zustellung zu.
// Prüfen und Merken passieren synchron in einem Schritt, gleichzeitige Zustellungen sehen also "processing".

const crypto    = require('crypto');
const dataStore = require('../lib/data-store');

const KEEP_MS    = 7 * 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LEASE_MS   = 15 * 60 * 1000;
const FILE       = 'processed.json';

function eventKey(body, rawBody) {
    const id = body && (body.id || body.eventId || body.deliveryId || (body.hook && body.hook.eventId));
    return id ? 'id:' + id : 'sha256:' + crypto.createHash('sha256').update(rawBody || '').digest('hex');
}

function transferKey(body) {
    const scope = body && body.hook && body.hook.scope ? JSON.stringify(body.hook.scope) : '';
    const stamp = eventTime(body) || '';
    return 'transfer:' + (body && body.resourceUrn) + '|' + scope + '|' + stamp;
}

function eventTime(body) {
    const p = body && body.payload;
    return (p && (p.timestamp || p.ts || p.createdAt)) || (body && (body.timestamp || body.ts)) || null;
}

// alte Einträge (nur Zeitstempel) gelten als erledigt
function entryOf(value) {
    return (typeof value === 'number') ? { state : 'done', at : value } : value;
}

function load(now) {
    const seen = dataStore.readJson('erp', FILE, {}, null);
    for(const key of Object.keys(seen)) {
        seen[key] = entryOf(seen[key]);
        if(now - seen[key].at > KEEP_MS) delete seen[key];
    }
    return seen;
}

// 'new' = Verarbeitung darf starten, 'busy' = läuft gerade (Absender soll später wiederholen), 'duplicate' = schon erledigt
function claim(body, rawBody) {
    const now  = Date.now();
    const seen = load(now);
    const keys = [eventKey(body, rawBody), transferKey(body)];
    for(const k of keys) {
        const entry = seen[k];
        if(!entry) continue;
        if(entry.state === 'done') { dataStore.writeJson('erp', FILE, seen); return 'duplicate'; }
        if(entry.state === 'processing' && now - entry.at < LEASE_MS) { dataStore.writeJson('erp', FILE, seen); return 'busy'; }
    }
    for(const k of keys) seen[k] = { state : 'processing', at : now };
    dataStore.writeJson('erp', FILE, seen);
    return 'new';
}

// Ergebnis der Verarbeitung festhalten: ok -> done (dauerhaft gesperrt), sonst failed (erneute Zustellung erlaubt)
function finish(body, rawBody, ok) {
    const now  = Date.now();
    const seen = load(now);
    for(const k of [eventKey(body, rawBody), transferKey(body)]) seen[k] = { state : ok ? 'done' : 'failed', at : now };
    dataStore.writeJson('erp', FILE, seen);
}

// Beim Start: Ereignisse, deren Verarbeitung abgebrochen ist (Absturz), zur Nacharbeit melden
function abandoned() {
    const now = Date.now();
    const seen = load(now);
    return Object.keys(seen).filter(function(k) { return k.startsWith('transfer:') && seen[k].state === 'processing' && now - seen[k].at >= LEASE_MS; })
        .map(function(k) { return k.slice('transfer:'.length).split('|')[0]; });
}

// Zeitstempel im Payload älter als 24 h -> zu alt (ohne Zeitstempel: nicht prüfbar, dann nur die Sperre)
function tooOld(body) {
    const t = Date.parse(eventTime(body));
    return Number.isFinite(t) && (Date.now() - t) > MAX_AGE_MS;
}

module.exports = { claim, finish, abandoned, tooOld, eventKey, transferKey, LEASE_MS };
