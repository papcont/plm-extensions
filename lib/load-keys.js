// Anthropic-Key für den KI-Kern: aus ANTHROPIC_API_KEY, sonst aus keys/anthropic.key bzw. der ersten keys/*anthropic*.txt
// (gitignored). Grund: der Dev-Server wird aus der Claude-App gestartet und sieht neue Umgebungsvariablen erst nach
// deren Neustart. Der Wert wird nie geloggt. Plan docs/platform/PLAN-platform.md, Phase 0 Schritt 11.

const fs   = require('fs');
const path = require('path');

const KEY_FORMAT = /sk-ant-[A-Za-z0-9_\-]{20,}/;

function loadAnthropicKey(keysDir) {
    if(process.env.ANTHROPIC_API_KEY) return 'env';
    const dir = keysDir || path.resolve(__dirname, '..', 'keys');
    if(!fs.existsSync(dir)) return null;
    const candidates = ['anthropic.key'].concat(fs.readdirSync(dir).filter(f => /anthropic/i.test(f) && /\.txt$/i.test(f)).sort());
    for(const name of candidates) {
        const file = path.join(dir, name);
        if(!fs.existsSync(file)) continue;
        const match = KEY_FORMAT.exec(fs.readFileSync(file, 'utf8'));
        if(match) { process.env.ANTHROPIC_API_KEY = match[0]; return 'file:' + name; }
    }
    return null;
}

module.exports = { loadAnthropicKey };
