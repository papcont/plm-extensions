const test   = require('node:test');
const assert = require('node:assert');
const keys   = require('../../services/ai/agent/user-keys');

const KEY = 'sk-ant-test-0000000000000000000000abcd';

test('eigener Schlüssel: Info verrät den Schlüssel nie, Entfernen und Ablauf löschen ihn', function() {
    keys.set('s1', { provider : 'anthropic', key : KEY, model : 'claude-opus-5-5', models : [{ id : 'claude-opus-5-5', name : 'Opus' }] });
    const info = keys.info(keys.get('s1'));
    assert.strictEqual(info.active, true);
    assert.strictEqual(info.hint, '…abcd');
    assert.ok(!JSON.stringify(info).includes(KEY.slice(0, 20)), 'Schlüssel darf nicht in der Info stehen');
    assert.strictEqual(keys.get('s2'), null, 'andere Sitzung sieht nichts');

    keys.clear('s1');
    assert.strictEqual(keys.get('s1'), null);

    keys.set('s3', { provider : 'anthropic', key : KEY, model : 'm', models : [] });
    keys.get('s3').used = Date.now() - keys.IDLE_MS - 1;
    assert.strictEqual(keys.get('s3'), null, 'nach Leerlauf gelöscht');
    assert.deepStrictEqual(keys.info(null), { active : false });
});
