// Modellaufruf des PLM-Assistenten. Heute nur Anthropic/Claude.
// Ein weiterer Anbieter kommt als zweiter Zweig in chat() dazu, wenn er gebraucht wird (claude/PLAN-home-agent.md E5).

const Anthropic = require('@anthropic-ai/sdk');
const Client    = Anthropic.default || Anthropic;

let client = null;

// Eigener Schlüssel des Nutzers (user-keys.js) oder der Server-Schlüssel aus ANTHROPIC_API_KEY
function clientFor(apiKey) {
    if(apiKey) return new Client({ apiKey, maxRetries : 1 });
    if(!client) client = new Client({ maxRetries : 1 });
    return client;
}

// Ein Modellschritt: liefert die vollständige Antwort (content, stop_reason, usage)
async function chat({ model, effort, system, tools, messages, signal, apiKey }) {

    return clientFor(apiKey).beta.messages.create({
        model,
        max_tokens    : 16000,
        system,
        tools,
        messages,
        output_config : { effort },
        cache_control : { type : 'ephemeral' },            // System + Werkzeuge + Verlauf cachen
        betas         : ['server-side-fallback-2026-07-01'],
        fallbacks     : 'default'                          // bei Ablehnung serverseitig auf Ausweichmodell
    }, { signal, timeout : 90000 });

}

// Prüft einen Schlüssel und liefert die Claude-Modelle, die er nutzen darf (wirft bei ungültigem Schlüssel)
async function listModels(apiKey) {
    const page = await clientFor(apiKey).models.list({ limit : 100 }, { timeout : 15000 });
    return (page.data || []).filter(function(m) { return /^claude-/.test(m.id); }).map(function(m) { return { id : m.id, name : m.display_name || m.id }; });
}

module.exports = { chat, listModels, Anthropic : Client };
