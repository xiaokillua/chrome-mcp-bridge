import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { connectCodexFixture, prepareCodexFixture } from './codex-fixture.mjs';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const archive = `chrome-mcp-bridge-${version}.tgz`;
const release = `https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v${version}/${archive}`;
const published = process.env.CHROME_MCP_TEST_PUBLISHED === 'true';
const sums = (await readFile('release/SHA256SUMS', 'utf8')).split(/\r?\n/);
async function verified(name) {
  const bytes = await readFile(join('release', name));
  assert.ok(sums.includes(createHash('sha256').update(bytes).digest('hex') + '  ' + name), 'Checksum failed: ' + name);
  return bytes;
}
const zip = `chrome-mcp-bridge-extension-${version}.zip`;
await verified(zip);
const setupZip = `chrome-mcp-bridge-setup-${version}.zip`;
await verified(setupZip);
const tarball = await verified(archive);

// Serve the actual pre-release tarball over HTTP so only the URL changes in the guide.
const server = createServer((request, response) => {
  if (request.url !== '/' + archive) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': tarball.length });
  response.end(tarball);
});
const scratch = await realpath(await mkdtemp(join(tmpdir(), 'Bridge install ')));
const extension = join(scratch, 'Chrome MCP Bridge', 'extension');
const helper = join(scratch, '.chrome-mcp-bridge-cli', 'bridge.mjs');
const env = {
  ...process.env,
  HOME: scratch,
  USERPROFILE: scratch,
  CHROME_MCP_BRIDGE_HOME: join(scratch, 'test bridge'),
  CODEX_HOME: await prepareCodexFixture(scratch, 'http://127.0.0.1'),
  npm_config_cache: join(scratch, 'npm-cache'),
};
const url = 'https://example.com/';

// Never pass a child error containing pairing data or the Codex configuration to the Actions log.
async function execute(file, args, cwd = scratch) {
  try {
    return (await run(file, args, { cwd, env, timeout: 90_000 })).stdout;
  } catch (error) {
    const diagnostic = args[1] === 'check' ? error.stdout : error.stderr;
    const detail = diagnostic?.replace(/[A-Za-z0-9_-]{32,}/g, '[redacted]').slice(-800) ?? '';
    throw new Error(`${file} failed (${error.code ?? error.signal}). ${detail}`);
  }
}
const cli = command => execute(process.execPath, [helper, command]);

async function installHelper() {
  const syntax = windows ? 'powershell' : 'sh';
  const npx = windows ? 'npx.cmd' : 'npx';
  const expected = `${npx} --yes ${release} install`;
  for (const file of ['docs/INSTALL.md', 'docs/INSTALL.zh-CN.md']) {
    const guide = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
    const command = guide.split('```' + syntax + '\n')[1]?.split('\n```')[0];
    assert.equal(command, expected, 'Unexpected one-line installer in ' + file);
  }
  let command = expected;
  if (!published) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    command = command.replace(release, `http://127.0.0.1:${server.address().port}/${archive}`);
  }
  if (process.env.CHROME_MCP_TEST_PORT) {
    assert.match(process.env.CHROME_MCP_TEST_PORT, /^\d+$/);
    command += ' --port ' + process.env.CHROME_MCP_TEST_PORT;
  }
  const install = () => windows
    ? execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command + '; exit $LASTEXITCODE'])
    : execute('bash', ['-c', command]);

  const profile = join(env.CODEX_HOME, 'config.toml');
  const backupNames = async () => (await readdir(env.CODEX_HOME)).filter(name =>
    name.startsWith('config.toml.chrome-mcp-bridge-') && name.endsWith('.bak'));
  const before = await readFile(profile, 'utf8');
  const output = await install();
  const pairing = output.split(/\r?\n/).find(line => line.startsWith('{"port":'));
  assert.ok(pairing && JSON.parse(pairing).port > 0, 'Missing pairing string');
  const config = await readFile(profile, 'utf8');
  assert.ok(config.includes(before.trim()), 'Installer changed existing Codex settings');
  assert.equal(config.split('[mcp_servers.chrome-mcp-bridge]').length, 2);
  assert.ok(config.includes(JSON.stringify(helper)), 'Codex must run the stable helper outside the npx cache');
  const backups = await backupNames();
  assert.equal(backups.length, 1);
  assert.ok(await readFile(join(env.CODEX_HOME, backups[0]), 'utf8') === before, 'Backup differed from the original');
  await install();
  assert.ok(await readFile(profile, 'utf8') === config, 'Reinstall changed the generated config');
  assert.deepEqual(await backupNames(), backups);
  console.log(`Installed ${published ? 'published' : 'candidate'} v${version} twice on Node ${process.version}. Verified settings and backup.`);
  return pairing;
}

let browser;
let codex;
try {
  const pairing = await installHelper();
  // The stable helper and unpacked extension must survive normal npx cache eviction.
  await rm(env.npm_config_cache, { recursive: true, force: true, maxRetries: 5 });
  const unpacked = join(scratch, 'from-zip');
  async function unpack(file, destination) {
    const path = resolve('release', file);
    if (windows) await execute(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', path, '-C', destination]);
    else await execute('unzip', ['-q', path, '-d', destination]);
  }
  await mkdir(unpacked);
  await unpack(zip, unpacked);
  await unpack(setupZip, scratch);
  const setup = join(scratch, 'Chrome MCP Bridge Setup');
  const config = join(env.CODEX_HOME, 'config.toml');
  const before = await readFile(config, 'utf8');
  // Invoke the same script a double-click launches. No real OS dialogs are automated.
  const launcher = windows
    ? await execute('cmd.exe', ['/d', '/c', 'Install.cmd', '<nul'], setup)
    : await execute(join(setup, 'Install.command'), []);
  assert.ok(launcher.includes('Local helper running'), 'Installer did not start the helper');
  assert.ok(launcher.includes(pairing), 'Launcher changed the pairing string');
  assert.ok(await readFile(config, 'utf8') === before, 'Launcher changed the Codex configuration');
  assert.ok((await readFile(helper)).equals(await readFile(join(setup, 'cli.mjs'))));
  console.log('Verified the setup ZIP launcher and the stable helper.');
  const entries = async path => (await readdir(path, { recursive: true, withFileTypes: true }))
    .filter(item => item.isFile()).map(item => join(item.parentPath, item.name).slice(path.length + 1)).sort();
  const expected = await entries(unpacked);
  assert.deepEqual(await entries(extension), expected);
  for (const entry of expected) {
    const bytes = await readFile(join(unpacked, entry));
    assert.ok(bytes.equals(await readFile(join(extension, entry))), 'The ZIP differs from the installed extension: ' + entry);
  }
  console.log('Verified that the standalone ZIP and installed extension match.');
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  assert.equal(manifest.name, 'Chrome MCP Bridge');
  assert.equal(manifest.version, version);

  browser = await chromium.launchPersistentContext(join(scratch, 'chrome-profile'), {
    channel: 'chrome',
    headless: true,
    locale: 'en-US',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
  });
  const extensions = await browser.newPage();
  await extensions.goto('chrome://extensions/');
  // The Chrome UI may use the OS language even with an en-US page locale.
  const toolbar = extensions.locator('extensions-toolbar');
  await toolbar.locator('#devMode').click();
  await toolbar.locator('#loadUnpacked').waitFor({ state: 'visible' });
  // A hosted runner can open the native chooser, but its desktop may refuse input.
  // Use the browser-level test API to choose the folder in this disposable profile.
  const cdp = await browser.browser().newBrowserCDPSession();
  const { product } = await cdp.send('Browser.getVersion');
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: extension });
  await cdp.detach();
  const installed = extensions.locator('extensions-item').filter({ hasText: manifest.name });
  await installed.waitFor({ timeout: 15_000 });
  assert.equal(await installed.getAttribute('id'), id);
  console.log(product + ': loaded the installed extension in stock Google Chrome via its test API.');

  const popup = await browser.newPage();
  await popup.goto('chrome-extension://' + id + '/' + manifest.action.default_popup);
  await popup.getByText('Offline', { exact: true }).waitFor();
  await popup.getByRole('textbox', { name: 'Setup string' }).fill(pairing).catch(() => {
    throw new Error('Could not fill the extension pairing field.');
  });
  await popup.getByRole('button', { name: 'Pair browser' }).click();
  await popup.getByText('Connected', { exact: true }).waitFor();
  const status = JSON.parse(await cli('doctor'));
  assert.deepEqual([status.bridge, status.chrome, status.paused], [true, true, false]);
  const getPid = async command => {
    const pid = (await cli(command)).match(/PID (\d+)/)?.[1];
    assert.ok(pid, 'Expected the helper PID after ' + command);
    return pid;
  };
  const previousPid = await getPid('start');
  assert.notEqual(await getPid('restart'), previousPid, 'Restart returned the previous, closing process');
  // Wait for both the extension and the first pause-state update after reconnection.
  for (let attempt = 0; attempt < 30; attempt++) {
    const current = await cli('doctor').then(stdout => JSON.parse(stdout), () => undefined);
    if (current?.chrome && !current.paused) break;
    await sleep(500);
  }
  await cli('check');
  console.log('Paired in the extension popup and confirmed reconnection after restart.');

  codex = await connectCodexFixture({
    executable: process.env.CHROME_MCP_TEST_CODEX || 'codex',
    directory: scratch,
    installedProfile: env.CODEX_HOME,
  });
  assert.equal(codex.toolCount, 18);
  async function call(name, args = {}) {
    const result = await codex.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, result.content?.[0]?.text);
    return result.structuredContent?.result ?? result.content;
  }
  const session = await call('session_open');
  try {
    const { tabId } = await call('browser_open', { ...session, url });
    const snapshot = await call('browser_snapshot', { ...session, tabId });
    assert.equal(snapshot.title, 'Example Domain');
  } finally {
    await call('session_close', session);
  }
  const result = product + ' · Node ' + process.version + ' · Codex CLI discovered ' + codex.toolCount +
    ' tools in the installed profile and read **Example Domain** from a new Chrome tab.';
  console.log(result);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, result + '\n');
} finally {
  server.close();
  await codex?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await cli('stop').catch(() => {});
  await rm(scratch, { recursive: true, force: true, maxRetries: 5 });
}
