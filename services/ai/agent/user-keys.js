// Eigene API-Schlüssel der Nutzer für Harmonia (26.11.2026).
// Nur im Arbeitsspeicher des Servers, je Browser-Sitzung (Session-ID aus dem HttpOnly-Cookie), nie auf Platte,
// nie im Protokoll, nie zurück an den Browser. Gelöscht beim Entfernen, nach IDLE_MS ohne Nutzung und beim Neustart.

const IDLE_MS = 60 * 60 * 1000;

// Anbieter: heute nur Anthropic; die übrigen sind vorgesehen und in der Auswahl als "folgt" sichtbar
const PROVIDERS = [
    { id : 'anthropic' , label : 'Anthropic (Claude)', ready : true  },
    { id : 'google'    , label : 'Google (Gemini)'   , ready : false },
    { id : 'openrouter', label : 'OpenRouter'        , ready : false },
    { id : 'ollama'    , label : 'Ollama (lokal)'    , ready : false }
];

const keys = new Map();   // sessionID -> { provider, key, model, models, used }

function get(sid) {
    const entry = keys.get(sid);
    if(!entry) return null;
    if(Date.now() - entry.used > IDLE_MS) { keys.delete(sid); return null; }
    entry.used = Date.now();
    return entry;
}

function set(sid, entry) { keys.set(sid, Object.assign({}, entry, { used : Date.now() })); }
function clear(sid) { keys.delete(sid); }

// Was der Browser sehen darf: nie der Schlüssel, nur die letzten vier Zeichen zur Wiedererkennung
function info(entry) {
    if(!entry) return { active : false };
    return { active : true, provider : entry.provider, model : entry.model, models : entry.models, hint : '…' + entry.key.slice(-4), idleMinutes : IDLE_MS / 60000 };
}

setInterval(function() {
    const now = Date.now();
    for(const [sid, entry] of keys) if(now - entry.used > IDLE_MS) keys.delete(sid);
}, 10 * 60 * 1000).unref();

module.exports = { get, set, clear, info, PROVIDERS, IDLE_MS };
