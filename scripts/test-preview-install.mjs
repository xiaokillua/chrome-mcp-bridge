import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { connectCodexFixture } from './codex-fixture.mjs';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const scratch = join(process.env.RUNNER_TEMP, 'install-check');
const archive = 'chrome-mcp-bridge-extension-0.1.0.zip';
const extension = join(scratch, 'Chrome MCP Bridge');
const url = 'https://example.com/';

function powershell(script) {
  return run('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 90_000 });
}

function windowsDesktop(action, path, input) {
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', [
      '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/install-preview-windows.ps1', '-Action', action, '-Path', path,
    ], { timeout: 55_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error('Windows ' + action + ' failed: ' + stderr.trim(), { cause: error }));
      else resolve(stdout.trim());
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// Run the same install commands that Windows and Linux readers copy from the guide.
async function installHelper() {
  const guide = (await readFile('docs/INSTALL.md', 'utf8')).replace(/\r\n/g, '\n');
  const install = guide.slice(guide.indexOf('## 2.'), guide.indexOf('## 3.'));
  const syntax = windows ? 'powershell' : 'sh';
  const opening = '```' + syntax + '\n';
  const commands = install.split(opening)[1].split('\n```')[0].split('\n');
  assert.equal(commands.length, 2);
  const execute = windows ? powershell : cmd => run('bash', ['-c', cmd], { timeout: 90_000 });
  await execute(commands[0]);
  // Capture setup output rather than sending generated credentials to the Actions log.
  const { stdout } = await execute(commands[1]);
  const lines = stdout.split(/\r?\n/);
  const pairing = lines[lines.findIndex(line => line.endsWith('paste this pairing JSON:')) + 1];
  const config = lines.slice(lines.indexOf('Codex configuration:') + 1, -1).join('\n').split('\n\n')[0];
  assert.ok(JSON.parse(pairing).port > 0);
  assert.ok(config.startsWith('[mcp_servers.chrome-mcp-bridge]\n'));
  return { pairing, config, doctor: () => execute(commands[1].replace(/setup --client codex$/, 'doctor')) };
}

const bytes = await readFile(join(scratch, archive));
const sums = await readFile(join(scratch, 'SHA256SUMS'), 'utf8');
assert.ok(sums.includes(createHash('sha256').update(bytes).digest('hex') + '  ' + archive));
await mkdir(extension);
if (windows) {
  const command = 'Expand-Archive -LiteralPath $env:BRIDGE_ZIP -DestinationPath $env:BRIDGE_EXTENSION';
  process.env.BRIDGE_ZIP = join(scratch, archive);
  process.env.BRIDGE_EXTENSION = extension;
  await powershell(command);
} else {
  await run('unzip', ['-q', join(scratch, archive), '-d', extension]);
}
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
assert.equal(manifest.name, 'Chrome MCP Bridge');

let browser;
let codex;
try {
  browser = await chromium.launchPersistentContext(join(scratch, 'chrome-profile'), {
    channel: 'chrome',
    headless: false,
    locale: 'en-US',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: windows ? ['--lang=en-US'] : ['--lang=en-US', '--ozone-platform=x11', '--gtk-version=3'],
  });
  const extensions = await browser.newPage();
  await extensions.goto('chrome://extensions/');
  await extensions.locator('extensions-toolbar').locator('#devMode').click();
  const load = extensions.getByRole('button', { name: 'Load unpacked', exact: true });
  await load.click();
  if (windows) await windowsDesktop('ChooseFolder', extension);
  else await run('bash', ['scripts/install-preview-linux.sh', extension], { timeout: 35_000 });
  const installed = extensions.locator('extensions-item').filter({ hasText: manifest.name });
  await installed.waitFor({ timeout: 15_000 });
  const id = await installed.getAttribute('id');
  assert.match(id, /^[a-p]{32}$/);
  const cdp = await browser.newCDPSession(extensions);
  const { product } = await cdp.send('Browser.getVersion');
  await cdp.detach();
  console.log(product + ': loaded the published ZIP through Load unpacked.');

  const { pairing, config, doctor } = await installHelper();
  console.log('Ran both commands in the installation guide on Node ' + process.version + '.');
  const popup = await browser.newPage();
  await popup.goto('chrome-extension://' + id + '/' + manifest.action.default_popup);
  await popup.getByText('Offline', { exact: true }).waitFor();
  await popup.getByRole('textbox', { name: 'Setup string' }).fill(pairing);
  await popup.getByRole('button', { name: 'Pair browser' }).click();
  await popup.getByText('Connected', { exact: true }).waitFor();
  const status = JSON.parse((await doctor()).stdout);
  assert.deepEqual([status.bridge, status.chrome, status.paused], [true, true, false]);
  console.log('Paired in the extension popup and confirmed the connection with doctor.');

  codex = await connectCodexFixture({
    executable: join(scratch, process.env.CODEX_BINARY_NAME),
    directory: scratch,
    origin: 'http://127.0.0.1',
    config,
    ...(windows ? { saveConfig: (path, contents) => windowsDesktop('SaveConfig', path, contents) } : {}),
  });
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
  const result = 'Codex CLI 0.154.0 discovered ' + codex.toolCount + ' tools and read **Example Domain** from a new Chrome tab.';
  console.log(result);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, result + '\n');
} finally {
  if (codex) await codex.close();
  if (browser) await browser.close();
}
