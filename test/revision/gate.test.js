// Freigabe-Sperre je FM-Mandant und Vault (PLAN-integration Schritt 4, PLAT-INT-009): ohne passende Sperre keine Freigabe,
// auch wenn releaseWrites an ist. Geprüft bei Vorschau (kein Nachweis) und Ausführung (kein PUT).
const test = require('node:test');
const assert = require('node:assert');
const { setup, REQ, exec } = require('./helpers');

function item(s) { s.fm.setItem('100', [{ label: null }]); return s; }

test('releaseWrites an, Sperre fehlt: Vorschau ohne Nachweis, Ausführung abgelehnt, kein Schreiben', async () => {
    const s = item(setup({}, { releaseGate: null }));
    const p = await s.svc.preview(REQ());
    assert.strictEqual(p.canExecute, false);
    assert.strictEqual(p.notExecutableReason, 'RELEASE_GATE_CLOSED');
    assert.strictEqual(p.previewToken, undefined);
    const r = await exec(s.svc, REQ());
    assert.strictEqual(r.status, 'WRITE_DISABLED');
    assert.strictEqual(r.code, 'RELEASE_GATE_CLOSED');
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('Sperre für anderen Mandanten oder anderen Vault: abgelehnt', async () => {
    for (const [gate, code] of [[{ tenant: 'anderer', vaultName: 'Vault' }, 'RELEASE_GATE_TENANT_MISMATCH'], [{ tenant: 't', vaultName: 'Fremd' }, 'RELEASE_GATE_VAULT_MISMATCH']]) {
        const s = item(setup({}, { releaseGate: gate }));
        assert.strictEqual((await s.svc.preview(REQ())).notExecutableReason, code);
        const r = await exec(s.svc, REQ());
        assert.strictEqual(r.code, code);
        assert.strictEqual(s.fm.calls.puts.length, 0);
    }
});

test('Sperre passt, aber Installation ohne Vault: abgelehnt', async () => {
    const s = item(setup({}, { deploymentVault: null }));
    assert.strictEqual((await exec(s.svc, REQ())).code, 'RELEASE_GATE_VAULT_MISMATCH');
    assert.strictEqual(s.fm.calls.puts.length, 0);
});

test('Sperre passt (Groß-/Kleinschreibung egal): Freigabe läuft', async () => {
    const s = item(setup({}, {}));
    const r = await exec(s.svc, REQ());
    assert.strictEqual(r.status, 'RELEASED');
    assert.strictEqual(s.fm.calls.puts.length, 1);
});
