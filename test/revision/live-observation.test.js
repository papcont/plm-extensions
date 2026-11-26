// Regression tests for what the first real (UI-read) Vault + Fusion Manage observation showed. See docs/VAULT-FM-EVIDENCE.md, LIVE-UI.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { checkConnectorSync } = require('../../services/revision/vaultMapping');
const { resolvePolicy } = require('../../services/revision/policy');

const OBS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'evidence', 'live-ui-observation.json'), 'utf8'));
const pol = (c) => resolvePolicy({ default: { sequence: ['0', 'A'], connector: c }, tenants: {} }, 't', 1);
const vault = { masterId: 'M', itemId: '12345', vaultName: 'Vault', lifecycleState: 'Work in Progress', revision: 'A', itemVersion: 3, sourceType: 'Adsk.Vault', sourceId: '0f0f0f0f-1111-2222-3333-444444444444' };
const fm = { masterId: 'M', itemId: '12345', vaultName: 'Vault', itemVersion: 3, sourceType: 'Adsk.Vault:31.2.115.0', sourceId: '0f0f0f0f-1111-2222-3333-444444444444', revision: 'A', status: 'Work in Progress' };
const codes = (p, v, f) => checkConnectorSync(p, v, f).map(b => b.code).filter(c => c !== 'VAULT_NOT_RELEASED');

test('observation: PDM_SOURCE_TYPE carries the build version, so only the family is compared', () => {
    assert.match(fm.sourceType, new RegExp(OBS.formats.sourceType));
    const strict = pol({ requireSourceIdentity: true });
    assert.deepStrictEqual(codes(strict, vault, fm), []);
    assert.deepStrictEqual(codes(strict, vault, { ...fm, sourceType: 'Adsk.Vault:99.1.0.7' }), []);                 // another build of the same product is the same source
    assert.deepStrictEqual(codes(strict, vault, { ...fm, sourceType: 'Other.System:1.0' }), ['IDENTITY_MISMATCH']);
    assert.deepStrictEqual(codes(strict, vault, { ...fm, sourceId: '0f0f0f0f-1111-2222-3333-555555555555' }), ['IDENTITY_MISMATCH']);   // the id itself stays exact
    assert.match(fm.sourceId, new RegExp(OBS.formats.sourceId)); assert.match(fm.itemId, new RegExp(OBS.formats.itemId));
});

test('observation: PDM_VAULT_NAME is capitalised in FM while the Vault name is lower case; the comparison ignores case, not the name', () => {
    const p = pol();
    assert.deepStrictEqual(codes(p, { ...vault, vaultName: 'vault' }, { ...fm, vaultName: 'Vault' }), []);
    assert.deepStrictEqual(codes(p, { ...vault, vaultName: 'vault' }, { ...fm, vaultName: 'Vault2' }), ['IDENTITY_MISMATCH']);
    assert.match(OBS.vaultRest.basePath, /^AutodeskDM\/Services\/api\/vault\/v2$/);
});

test('one normalization: compareClaims() and checkConnectorSync() agree for every identity key', () => {
    const { compareClaims } = require('../../services/revision/vaultMapping');
    const strict = pol({ requireSourceIdentity: true });
    const base = { masterId: 'M', itemId: '1', vaultName: 'vault', lifecycleState: 'Work in Progress', itemVersion: 2, sourceType: 'Adsk.Vault', sourceId: 'g' };
    const baseFm = { masterId: 'M', itemId: '1', vaultName: 'vault', itemVersion: 2, sourceType: 'Adsk.Vault', sourceId: 'g' };
    const cases = [['vaultName', 'vault', 'Vault', false], ['vaultName', 'vault', 'VAULT', false], ['vaultName', 'vault', 'vault2', true], ['vaultName', 'vault', ' vault', true],
        ['sourceType', 'Adsk.Vault', 'Adsk.Vault:31.2.115.0', false], ['sourceType', 'Adsk.Vault:1.0.0.1', 'Adsk.Vault:9.9.9.9', false], ['sourceType', 'Adsk.Vault', 'adsk.vault:1.0', true],
        ['masterId', 'M', 'm', true], ['itemId', '1', '01', true], ['sourceId', 'g', 'G', true]];
    for (const [k, a, b, differs] of cases) {
        const viaClaims = compareClaims({ ...base, [k]: a }, { ...base, [k]: b }).includes(k);        // client claim a against Vault fact b
        const viaSync = checkConnectorSync(strict, { ...base, [k]: a }, { ...baseFm, [k]: b }).some(x => x.code === 'IDENTITY_MISMATCH');   // Vault a against FM field b
        assert.strictEqual(viaClaims, differs, 'compareClaims ' + k + ' ' + a + ' / ' + b);
        assert.strictEqual(viaSync, differs, 'checkConnectorSync ' + k + ' ' + a + ' / ' + b);
        assert.strictEqual(viaClaims, viaSync);
    }
    assert.deepStrictEqual(compareClaims({ vaultName: 'x' }, {}), ['vaultName']);                      // a claim without a Vault fact is a difference, not a match
});

test('observation: the connector writes the Vault revision label and state name as FM fields; a difference means not synced', () => {
    const p = pol();
    assert.deepStrictEqual(codes(p, vault, fm), []);
    assert.deepStrictEqual(codes(p, vault, { ...fm, revision: 'B' }), ['CONNECTOR_NOT_SYNCED']);
    assert.deepStrictEqual(codes(p, vault, { ...fm, status: 'Released' }), ['CONNECTOR_NOT_SYNCED']);
    // the fields are extra evidence: if they are not on the item the existing identity and version checks still decide
    const { revision, status, ...without } = fm;
    assert.deepStrictEqual(codes(p, vault, without), []);
    assert.match(fm.revision, new RegExp(OBS.formats.revision));
});

test('observation fixture holds formats and field names only, never article values', () => {
    const text = JSON.stringify(OBS);
    const stripped = text.replace(JSON.stringify(OBS.formats), '');                       // the regex patterns themselves are allowed
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(stripped), 'no guid value');
    assert.ok(!/\d{4,}/.test(stripped.replace(OBS.provenance.date, '').replace(/2026/g, '')), 'no id or number values');   // the date and the product year are fine
    assert.ok(!/@|\d+\.\d+\.\d+\.\d+/.test(stripped), 'no mail address, no host or version value');
    const leaves = []; (function walk(x, k) { if (Array.isArray(x)) x.forEach(y => walk(y, k)); else if (x && typeof x === 'object') Object.keys(x).forEach(kk => walk(x[kk], kk)); else if (typeof x === 'string') leaves.push([k, x]); })(OBS.fmSide, ''); 
    assert.deepStrictEqual(leaves.map(l => l[1]), ['[REV:w]', 'Ausstehend', 'Unreleased']);   // the only free text: status badges of the workflow/lifecycle, no item text
    assert.deepStrictEqual(OBS.fmFieldsNotSeen, ['PDM_MASTER_ID', 'PDM_ITEM_VERSION']);   // not seen is not "absent": 5 of 21 sections were viewed
});
