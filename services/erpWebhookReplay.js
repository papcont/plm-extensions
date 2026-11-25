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
const RETRY_MS   = [5 * 60 * 1000, 30 * 60 * 1000, 2 * 60 * 60 * 1000];   // Abstände der erneuten Versuche (REV-PLAT-007)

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
// Transferschlüssel nur mit Zeitstempel des Workflow-Schritts: ohne ihn fielen verschiedene Ausführungen derselben
// Transition zusammen (REV-PLAT-006); dann gilt nur der Ereignisschlüssel (Provider-ID oder Hash des Rohtexts).
function keysOf(body, rawBody) {
    return eventTime(body) ? [eventKey(body, rawBody), transferKey(body)] : [eventKey(body, rawBody)];
}

function claim(body, rawBody) {
    const now  = Date.now();
    const seen = load(now);
    const keys = keysOf(body, rawBody);
    for(const k of keys) {
        const entry = seen[k];
        if(!entry) continue;
        if(entry.state === 'done') { dataStore.writeJson('erp', FILE, seen); return 'duplicate'; }
        if(entry.state === 'processing' && now - entry.at < LEASE_MS) { dataStore.writeJson('erp', FILE, seen); return 'busy'; }
    }
    // Versuche zählen weiter; die Nachricht wird gleich mitgespeichert, damit sie auch nach einem Absturz wiederholbar ist
    const attempts = (seen[keys[0]] && seen[keys[0]].attempts) || 0;
    for(const k of keys) seen[k] = { state : 'processing', at : now, attempts };
    seen[keys[0]].retry = { body, raw : Buffer.from(rawBody || '').toString('base64') };
    dataStore.writeJson('erp', FILE, seen);
    return 'new';
}

// Ergebnis der Verarbeitung festhalten: ok -> done (dauerhaft gesperrt), sonst failed (erneute Zustellung erlaubt)
// Fehlschlag: Nachricht samt Rohtext bleibt gespeichert und wird mit wachsendem Abstand erneut verarbeitet (dueRetries)
function finish(body, rawBody, ok) {
    const now  = Date.now();
    const seen = load(now);
    const keys = keysOf(body, rawBody);
    const attempts = ok ? 0 : ((seen[keys[0]] && seen[keys[0]].attempts) || 0) + 1;
    const retry = seen[keys[0]] && seen[keys[0]].retry;
    for(const k of keys) seen[k] = ok ? { state : 'done', at : now } : { state : 'failed', at : now, attempts };
    if(!ok) seen[keys[0]].retry = retry || { body, raw : Buffer.from(rawBody || '').toString('base64') };
    dataStore.writeJson('erp', FILE, seen);
}

// Fällige Wiederholungen: fehlgeschlagen, Versuche übrig, Abstand abgewartet
function dueRetries() {
    const now  = Date.now();
    const seen = load(now);
    return Object.keys(seen).map(function(k) { return seen[k]; })
        .filter(function(e) {
            if(!e.retry) return false;
            if(e.state === 'processing') return now - e.at >= LEASE_MS;   // abgebrochen (Absturz)
            return e.state === 'failed' && e.attempts <= RETRY_MS.length && now - e.at >= RETRY_MS[e.attempts - 1];
        })
        .map(function(e) { return { body : e.retry.body, rawBody : Buffer.from(e.retry.raw, 'base64'), attempts : e.attempts }; });
}

// Endgültig fehlgeschlagen (alle Versuche verbraucht): beim Start melden
function exhausted() {
    const seen = load(Date.now());
    return Object.keys(seen).filter(function(k) { return seen[k].state === 'failed' && seen[k].retry && seen[k].attempts > RETRY_MS.length; })
        .map(function(k) { return seen[k].retry.body && seen[k].retry.body.resourceUrn; });
}

// Beim Start: Ereignisse, deren Verarbeitung abgebrochen ist (Absturz), zur Nacharbeit melden
function abandoned() {
    const now = Date.now();
    const seen = load(now);
    return Object.keys(seen).filter(function(k) { return seen[k].retry && seen[k].state === 'processing' && now - seen[k].at >= LEASE_MS; })
        .map(function(k) { return seen[k].retry.body && seen[k].retry.body.resourceUrn; });
}

// Zeitstempel im Payload älter als 24 h -> zu alt (ohne Zeitstempel: nicht prüfbar, dann nur die Sperre)
function tooOld(body) {
    const t = Date.parse(eventTime(body));
    return Number.isFinite(t) && (Date.now() - t) > MAX_AGE_MS;
}

module.exports = { claim, finish, dueRetries, exhausted, abandoned, tooOld, eventKey, transferKey, LEASE_MS, RETRY_MS };
