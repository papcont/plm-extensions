// Smoke test - no tenant credentials needed. Run: node tools/fm-mcp/test.mjs
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = path.join(here, 'tenants.example.json');
process.env.FM_TENANTS = config;

const { diff, cfg } = await import('./server.mjs');

// "*" supplies shared credentials; unlisted aliases become the tenant name; per-alias values win
assert.strictEqual(cfg('anytenant').tenant, 'anytenant');
assert.strictEqual(cfg('anytenant').clientId, 'APS_2LEGGED_CLIENT_ID');
assert.strictEqual(cfg('example-tenant').tenant, 'your-tenant-name');
assert.strictEqual(cfg('example-tenant-sandbox').clientId, 'OTHER_CLIENT_ID');
console.log('ok  cfg');

// order-independent matching by natural key, value changes, adds and removes
assert.deepStrictEqual(diff([{ name: 'A', v: 1 }, { name: 'B', v: 2 }], [{ name: 'B', v: 2 }, { name: 'A', v: 1 }]), []);
assert.strictEqual(diff([{ name: 'A', v: 1 }], [{ name: 'A', v: 9 }]).length, 1);
assert.strictEqual(diff([{ name: 'A' }], [{ name: 'A' }, { name: 'B' }])[0].only_in, 'b');
assert.strictEqual(diff({ a: { b: 1 } }, { a: { b: 1 } }).length, 0);
console.log('ok  diff');

const server = spawn(process.execPath, [path.join(here, 'server.mjs')], { env: { ...process.env, FM_TENANTS: config, FM_ALLOW_WRITE: '' } });
const replies = [];
let buf = '';
server.stdout.on('data', (c) => {
    buf += c;
    const lines = buf.split('\n');
    buf = lines.pop();
    lines.filter((l) => l.trim()).forEach((l) => replies.push(JSON.parse(l)));
});
server.stderr.on('data', (c) => console.error(String(c)));

const say = (id, method, params) => server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
say(1, 'initialize', {});
say(2, 'tools/list', {});
say(3, 'tools/call', { name: 'fm_tenants', arguments: {} });

// fm_batch: dry run summarizes, bad ops are rejected, real run is blocked without FM_ALLOW_WRITE
const plan = path.join(os.tmpdir(), 'fm-batch-test-plan.json');
fs.writeFileSync(plan, JSON.stringify([{ method: 'PATCH', path: '/api/v3/workspaces/1/items/1', body: {} }, { method: 'PATCH', path: '/api/v3/workspaces/1/items/2', body: {} }]));
const badPlan = path.join(os.tmpdir(), 'fm-batch-test-bad.json');
fs.writeFileSync(badPlan, JSON.stringify([{ method: 'GET', path: '/x' }]));
say(4, 'tools/call', { name: 'fm_batch', arguments: { alias: 'example-tenant', plan } });
say(5, 'tools/call', { name: 'fm_batch', arguments: { alias: 'example-tenant', plan: badPlan } });
say(6, 'tools/call', { name: 'fm_batch', arguments: { alias: 'example-tenant', plan, dryRun: false } });

await new Promise((r) => setTimeout(r, 800));
server.kill();

replies.sort((a, b) => a.id - b.id);
assert.strictEqual(replies.length, 6, `expected 3 replies, got ${JSON.stringify(replies)}`);
assert.strictEqual(replies[0].result.serverInfo.name, 'fm-mcp');
assert.strictEqual(replies[1].result.tools.length, 8);
assert.ok(JSON.parse(replies[2].result.content[0].text)['example-tenant']);
const dry = JSON.parse(replies[3].result.content[0].text);
assert.deepStrictEqual([dry.dryRun, dry.ops, dry.byMethod.PATCH], [true, 2, 2]);
assert.match(replies[4].error.message, /invalid ops .* index 0/);
assert.match(replies[5].error.message, /writes disabled/);
console.log('ok  mcp protocol (8 tools, fm_batch)');
process.exit(0);
