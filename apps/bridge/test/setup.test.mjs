import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { editConfig } from '../dist/config.js';

const invoke = promisify(execFile);

test('rerunning setup preserves revoked trust and invalid rotation leaves the bridge running', { timeout: 15_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'chrome-mcp-setup-test-'));
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const command = async (...args) => {
    const { stdout } = await invoke(process.execPath, [cli, ...args], {
      env: { ...process.env, CHROME_MCP_BRIDGE_HOME: directory },
      timeout: 7_000,
    });
    return stdout;
  };
  t.after(async () => {
    try { await command('stop'); } finally { rmSync(directory, { recursive: true, force: true }); }
  });
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  const first = JSON.parse(await command('setup', '--port', String(port), '--json'));
  assert.deepEqual(first.clients.map(({ id }) => id), ['codex', 'claude-code']);
  editConfig((current) => ({ ...current, clients: current.clients.filter((client) => client.id !== 'codex') }), directory);
  const next = JSON.parse(await command('setup', '--json'));
  assert.deepEqual(next.clients.map(({ id }) => id), ['claude-code']);
  assert.deepEqual(next.pairing, first.pairing);
  const pidBefore = (await command('start')).match(/PID (\d+)/u)?.[1];
  assert.ok(pidBefore);
  await assert.rejects(() => command('setup', '--port', port === 65535 ? '65534' : String(port + 1), '--rotate-pairing'),
    /configured port cannot change/u);
  const pidAfter = (await command('start')).match(/PID (\d+)/u)?.[1];
  assert.equal(pidAfter, pidBefore);
  const restartedPid = (await command('restart')).match(/PID (\d+)/u)?.[1];
  assert.ok(restartedPid);
  assert.notEqual(restartedPid, pidBefore, 'restart must not reuse the closing helper');
  assert.ok((await command('start')).includes('PID ' + restartedPid + ')'));
  await assert.rejects(() => command('setup', '--client', 'codex', '--scopes', 'write'), /Include read/u);
  const restored = JSON.parse(await command('setup', '--client', 'codex', '--json'));
  assert.equal(restored.clients[0].id, 'codex');
  assert.notEqual(restored.clients[0].token, first.clients[0].token);
});
