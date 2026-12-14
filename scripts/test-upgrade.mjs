// Run after pnpm package:preview. Optionally pass a cached copy of the published v0.1.0 TGZ.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import WebSocket from 'ws';

const run = promisify(execFile);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const url = 'https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-0.1.0.tgz';
const legacy = process.argv[2] ? await readFile(process.argv[2]) : Buffer.from(await (await fetch(url)).arrayBuffer());
assert.equal(sha(legacy), '22c028929ba832f6edf4ce9b28045eaa3cfd8b4e90e8568e2fdc3a82fa717883');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const filename = `chrome-mcp-bridge-${version}.tgz`;
const candidate = await readFile(join('release', filename));
assert.ok((await readFile('release/SHA256SUMS', 'utf8')).split(/\r?\n/).includes(sha(candidate) + '  ' + filename));

const scratch = await realpath(await mkdtemp(join(tmpdir(), 'Bridge upgrade ')));
const env = {
  ...process.env, HOME: scratch, USERPROFILE: scratch, npm_config_cache: join(scratch, 'npm-cache'),
  CODEX_HOME: join(scratch, 'test codex'), CHROME_MCP_BRIDGE_HOME: join(scratch, 'test bridge'),
};
const profile = join(env.CODEX_HOME, 'config.toml');
const bridgeConfig = join(env.CHROME_MCP_BRIDGE_HOME, 'config.json');
const prefix = '.chrome-mcp-bridge-cli';
const oldCli = join(scratch, prefix, 'node_modules', 'chrome-mcp-bridge', 'cli.js');
const newCli = join(scratch, prefix, 'bridge.mjs');
const text = path => readFile(path, 'utf8');

async function execute(tool, args, expectedError) {
  if (process.platform === 'win32' && tool !== process.execPath) {
    args = ['-NoProfile', '-NonInteractive', '-Command', `${tool}.cmd ${args.join(' ')}; exit $LASTEXITCODE`];
    tool = 'powershell.exe';
  }
  let stdout;
  try {
    ({ stdout } = await run(tool, args, { cwd: scratch, env, timeout: 90_000 }));
  } catch (error) {
    if (error.code === 1 && expectedError?.test(error.stderr)) return;
    // Never log the setup JSON or private configuration on failure.
    throw new Error(`${tool} ${args[0]} failed (${error.code ?? error.signal})`);
  }
  if (expectedError) assert.fail('Installer unexpectedly accepted a conflicting configuration');
  return stdout;
}

// Exercise the pairing protocol with a test extension, without touching the user's Chrome.
async function connect({ port, token }) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/extension`, { origin: 'chrome-extension://' + 'a'.repeat(32) });
  const signal = AbortSignal.timeout(5000);
  try {
    await once(socket, 'open', { signal });
    socket.send(JSON.stringify({ type: 'hello', token }));
    const [message] = await once(socket, 'message', { signal });
    assert.equal(JSON.parse(message).type, 'ready');
    return socket;
  } catch (error) {
    socket.terminate();
    throw error;
  }
}

const install = expectedError => execute('npx', ['--yes', './candidate.tgz', 'install'], expectedError);
let extension;
try {
  await writeFile(join(scratch, 'legacy.tgz'), legacy);
  await writeFile(join(scratch, 'candidate.tgz'), candidate);
  await execute('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', prefix, './legacy.tgz']);
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const { pairing, codex } = JSON.parse(await execute(process.execPath, [
    oldCli, 'setup', '--client', 'codex', '--scopes', 'read', '--port', String(port), '--json',
  ]));
  console.log('v0.1.0 helper started. Pairing a test extension.');
  extension = await connect(pairing);
  const original = await text(bridgeConfig);
  const state = JSON.parse(original);
  assert.ok(state.extensionId && state.port === port && state.clients[0].scopes.join() === 'read');
  const before = '# Existing settings\n[projects.example]\ntrust_level = "trusted"\n' +
    codex.replace('command =', 'startup_timeout_sec = 60\ncommand =') + '\n[mcp_servers.other]\ncommand = "other"\n';
  await mkdir(env.CODEX_HOME);
  for (const [source, error] of [[before.replace('command =', 'enabled = false\ncommand ='), /disabled/i], ['broken = [', /parse/i]]) {
    await writeFile(profile, source);
    await install(error);
    assert.ok(await text(profile) === source && await text(bridgeConfig) === original);
    assert.equal(extension.readyState, WebSocket.OPEN);
  }
  await writeFile(profile, before);
  console.log('Disabled and invalid profiles preserved. Upgrading the valid profile.');
  await install();
  assert.ok(await text(profile) === before.replace(JSON.stringify(oldCli), JSON.stringify(newCli)), 'Unexpected Codex changes');
  const backups = (await readdir(env.CODEX_HOME)).filter(name => name.endsWith('.bak'));
  assert.equal(backups.length, 1);
  assert.ok(await text(join(env.CODEX_HOME, backups[0])) === before);
  assert.ok(await text(bridgeConfig) === original, 'Pairing, permissions or other settings changed');
  console.log('Backup, pairing and permissions verified. Reconnecting the test extension.');
  extension.terminate();
  extension = await connect(pairing);
  extension.send(JSON.stringify({ type: 'paused', paused: false }));
  const check = await execute(process.execPath, [newCli, 'check']);
  assert.ok(check.includes('Ready for local Codex'));
  console.log(`Passed v0.1.0 → v${version} upgrade on ${process.platform} ${process.arch} Node ${process.version}. Verified backup, settings, read-only scope, test extension reconnection, and disabled/invalid config protection.`);
} finally {
  extension?.terminate();
  await execute(process.execPath, [oldCli, 'stop']).catch(() => {});
  await rm(scratch, { recursive: true, force: true, maxRetries: 5 });
}
