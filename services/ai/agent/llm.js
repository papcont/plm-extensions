// Modellaufruf des PLM-Assistenten. Heute nur Anthropic/Claude.
// Ein weiterer Anbieter kommt als zweiter Zweig in chat() dazu, wenn er gebraucht wird (claude/PLAN-home-agent.md E5).

const Anthropic = require('@anthropic-ai/sdk');
const Client    = Anthropic.default || Anthropic;

let client = null;

// Ein Modellschritt: liefert die vollständige Antwort (content, stop_reason, usage)
async function chat({ model, effort, system, tools, messages, signal }) {

    if(!client) client = new Client({ maxRetries : 1 });   // Key aus ANTHROPIC_API_KEY

    return client.beta.messages.create({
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

module.exports = { chat, Anthropic : Client };
