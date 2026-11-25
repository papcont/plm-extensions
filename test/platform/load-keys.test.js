// Phase 0 Schritt 11: Key-Lader
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const os     = require('node:os');
const path   = require('node:path');
const { loadAnthropicKey } = require('../../lib/load-keys');

test('Key aus Datei, nur sk-ant-Wert, Umgebung hat Vorrang', () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-'));
    try {
        delete process.env.ANTHROPIC_API_KEY;
        assert.equal(loadAnthropicKey(dir), null);
        fs.writeFileSync(path.join(dir, 'Anthropic_Key.txt'), 'ANTHROPIC_API_KEY=sk-ant-' + 'a'.repeat(40) + '\r\n');
        assert.equal(loadAnthropicKey(dir), 'file:Anthropic_Key.txt');
        assert.equal(process.env.ANTHROPIC_API_KEY, 'sk-ant-' + 'a'.repeat(40));
        process.env.ANTHROPIC_API_KEY = 'from-env';
        assert.equal(loadAnthropicKey(dir), 'env');
        delete process.env.ANTHROPIC_API_KEY;
        fs.writeFileSync(path.join(dir, 'Anthropic_Key.txt'), 'kein key');
        assert.equal(loadAnthropicKey(dir), null);
    } finally {
        fs.rmSync(dir, { recursive : true, force : true });
        if(saved === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved;
    }
});
