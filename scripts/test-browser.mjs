import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium } from 'playwright';
import { connectCodexFixture } from './codex-fixture.mjs';
import { createRemoteFixture } from './remote-fixture.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), 'chrome-mcp-test-'));
const cli = resolve(process.env.CHROME_MCP_TEST_CLI || join(root, 'apps/bridge/dist/cli.js'));
const extension = resolve(process.env.CHROME_MCP_TEST_EXTENSION || join(root, 'apps/extension/dist'));
const codexExecutable = process.env.CHROME_MCP_TEST_CODEX;
const env = { CHROME_MCP_BRIDGE_HOME: join(temporary, 'bridge') };
const clients = [];
const benchmarkFile = process.env.CHROME_MCP_BENCHMARK_FILE;
const developerHost = 'bridge-dev.test';
const dashboardRows = Array.from({ length: 48 }, (_, index) => `<tr>
  <th scope="row">Account ${index + 1}</th>
  <td>Regional operations desk reviewing renewal, service quality, and recent billing changes.</td>
  <td>${index % 2 ? 'Awaiting review' : 'Ready for verification'}</td>
  <td>${25 + index} cases this month with an updated service target and follow-up request.</td>
</tr>`).join('');
let context;
let remote;
const profileUpdates = [];
const preferenceUpdates = [];
const longDocumentUpdates = [];
const panelUpdates = [];
const codexUpdates = [];
let codexModelRequests = 0;
const longDocumentControls = Array.from({ length: 130 }, (_, index) =>
  `<div class="control-row"><button type="button">Document action ${String(index + 1).padStart(3, '0')}</button></div>`).join('');

const fixture = createServer((request, response) => {
  if (request.url?.startsWith('/codex-no-model/')) {
    codexModelRequests++;
    response.writeHead(400);
    return response.end('Model requests are outside this synthetic test.');
  }
  if (request.method === 'GET' && request.url === '/codex-release') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><meta charset="utf-8"><title>Codex release fixture</title>
      <form method="post" action="/codex-release">
        <label>Verification note <input name="message" required></label>
        <button type="submit">Save release fixture</button>
      </form>`);
  }
  if (request.url === '/long-document') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><meta charset="utf-8"><title>Long document controls</title>
      <style>html{scroll-behavior:auto}body{margin:16px;font:16px sans-serif}.control-row{height:44px}button{height:32px}form{height:64px}</style>
      <h1>Long document controls</h1>${longDocumentControls}
      <form method="post" action="/long-document-save"><input type="hidden" name="source" value="long-document"><button type="submit">保存</button></form>`);
  }
  if (request.url === '/scroll-panels') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><meta charset="utf-8"><title>Independent scroll regions</title>
      <style>
        html{scroll-behavior:auto}body{margin:0;min-height:2600px;font:16px sans-serif}
        .panel{position:fixed;overflow-y:auto;overscroll-behavior:auto;scroll-behavior:auto;box-sizing:border-box;background:white;border:2px solid #777}
        #sidebar{left:0;top:0;width:260px;height:640px}
        #main-panel{left:320px;top:60px;width:800px;height:560px}
        .content{height:1900px;display:flex;flex-direction:column;align-items:flex-start;padding:16px;box-sizing:border-box}
        .spacer{flex:1}button{min-height:36px}output{min-height:28px;display:block}
      </style>
      <aside id="sidebar" class="panel" aria-label="导航侧栏"><div class="content"><h2>导航侧栏</h2><p>Sidebar stays under the old wheel coordinates.</p><div class="spacer"></div><button type="button">侧栏底部操作</button></div></aside>
      <main id="main-panel" class="panel" aria-label="主要内容"><div class="content"><h1>主要内容</h1><p>Scroll this panel independently.</p><div class="spacer"></div><button id="next" type="button">下一页</button><output id="panel-result">尚未翻页</output></div></main>
      <script>
        window.fixtureClicks = 0;
        document.addEventListener('click', () => { window.fixtureClicks++; });
        document.querySelector('#next').addEventListener('click', async () => {
          await fetch('/panel-next', { method: 'POST', body: new URLSearchParams({ panel: 'main' }) });
          document.querySelector('#panel-result').textContent = '面板已翻页';
        });
      </script>`);
  }
  if (request.url === '/tab-redirect') {
    response.writeHead(302, { Location: `http://${developerHost}:${fixture.address().port}/details` });
    return response.end();
  }
  if (request.url === '/tabs') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><title>Tab targets</title>
      <a href="/details" target="_blank" rel="noopener">Open details tab</a>
      <a href="/tab-redirect" target="_blank">Open redirected tab</a>`);
  }
  if (request.url === '/details') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end('<!doctype html><title>New tab fixture</title><h1>New tab fixture</h1>');
  }
  if (request.url === '/input-limits') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><title>Input limits</title>
      <label>Short name <input id="short" maxlength="3"></label>
      <label>Unavailable alias <input id="alias"></label>
      <script>document.getElementById('alias').addEventListener('beforeinput', event => event.preventDefault());</script>`);
  }
  if (request.url === '/preferences') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><title>Preferences</title>
      <form method="post" action="/preferences-update">
        <label>Preferred region <select name="region">
          <option value="png-001">Penang</option><option value="kl-002">Kuala Lumpur</option>
          <optgroup label="Unavailable" disabled><option value="unavailable">Unavailable region</option></optgroup>
        </select></label>
        <label><input type="checkbox" name="updates" value="enabled"> Send updates</label>
        <button type="submit">Save preferences</button>
      </form>
      <script>
        document.querySelector('form').addEventListener('submit', async event => {
          event.preventDefault();
          await fetch(event.target.action, { method: 'POST', body: new URLSearchParams(new FormData(event.target)) });
          setTimeout(() => {
            const confirmation = document.createElement('p');
            confirmation.textContent = 'Preferences updated';
            document.body.append(confirmation);
          }, 300);
        });
      </script>`);
  }
  if (request.url === '/profile') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return response.end(`<!doctype html><title>Profile fixture</title><h1>Profile fixture</h1>
      <main style="min-height: 2200px">
        <p style="margin-top: 900px">Already rendered profile details</p>
        <section id="load-profile" style="margin-top: 320px; min-height: 100px">Scroll to load the form</section>
      </main>
      <script>
        const target = document.querySelector('#load-profile');
        const observer = new IntersectionObserver(entries => {
          if (!entries.some(entry => entry.isIntersecting)) return;
          observer.disconnect();
          setTimeout(() => {
            target.innerHTML = '<form method="post" action="/profile-update">' +
              '<label>Display name <input name="displayName" required value="Old name"></label>' +
              '<button type="submit">Save profile update</button></form>';
          }, 150);
        });
        observer.observe(target);
      </script>`);
  }
  if (request.method === 'POST' && ['/profile-update', '/preferences-update', '/long-document-save', '/panel-next', '/codex-release'].includes(request.url)) {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const updates = ({
        '/profile-update': profileUpdates, '/preferences-update': preferenceUpdates,
        '/long-document-save': longDocumentUpdates, '/panel-next': panelUpdates, '/codex-release': codexUpdates,
      })[request.url];
      updates.push(Object.fromEntries(new URLSearchParams(body)));
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (request.url === '/codex-release') return response.end('<!doctype html><h1>Release fixture saved</h1>');
      response.end(request.url === '/long-document-save'
        ? '<!doctype html><meta charset="utf-8"><title>Long document saved</title><h1>长文档已保存</h1>'
        : request.url === '/profile-update'
        ? '<!doctype html><title>Profile saved</title><h1>Profile update saved</h1>'
        : 'ok');
    });
    return;
  }
  if (request.url === '/fixture.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    return response.end(`
      document.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        const entry = document.querySelector('#entry').value;
        console.info('Fixture saved');
        await fetch('/status?private=should-not-appear');
        document.querySelector('output').textContent = 'Saved ' + entry;
      });
    `);
  }
  if (request.url?.startsWith('/status')) {
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    return response.end('response body should stay private');
  }
  const dense = request.url === '/dense';
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(`<!doctype html>
    <title>Bridge fixture</title><h1>Bridge fixture</h1>
    <form><label>Test entry <input id="entry" autocomplete="off"></label>
      <label>Fixture password <input type="password" value="invisible-secret"></label>
      <button type="submit">Save fixture</button>
    </form><output></output><a href="/next">Next fixture</a>
    ${dense ? `<h2>Account activity dashboard</h2><table><tbody>${dashboardRows}</tbody></table>` : ''}
    <script src="/fixture.js"></script>`);
});

async function runCli(args) {
  return exec(process.execPath, [cli, ...args], { env: { ...process.env, ...env } });
}

async function connect(config) {
  const client = new Client({ name: config.label, version: '0.1.0' });
  clients.push(client);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp'],
    env: { ...env, CHROME_MCP_CLIENT_TOKEN: config.token },
    stderr: 'inherit',
  });
  await client.connect(transport);
  return client;
}

async function toolReply(client, name, args) {
  const reply = await client.callTool({ name, arguments: args });
  assert.notEqual(reply.isError, true, `${name}: ${reply.content[0]?.text}`);
  return reply;
}

async function call(client, name, args = {}) {
  const reply = await toolReply(client, name, args);
  return reply.structuredContent?.result ?? reply.content;
}

function screenshotSize(image) {
  assert.equal(image.type, 'image');
  const png = Buffer.from(image.data, 'base64');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

async function captureObservations(client, args) {
  const full = await toolReply(client, 'browser_snapshot', args);
  const controls = await toolReply(client, 'browser_snapshot', { ...args, mode: 'controls' });
  const [image] = await call(client, 'browser_screenshot', args);
  const controlsResult = controls.structuredContent.result;
  assert.equal(controlsResult.text, '');
  assert.ok(findRef(controlsResult, 'Test entry'));
  assert.ok(findRef(controlsResult, 'Save fixture'));
  return {
    full: full.content[0].text,
    controls: controls.content[0].text,
    screenshot: screenshotSize(image),
  };
}

async function expectToolError(client, name, args, pattern) {
  const reply = await client.callTool({ name, arguments: args });
  assert.equal(reply.isError, true, name);
  assert.match(JSON.stringify(reply.structuredContent ?? reply.content), pattern);
}

async function freePort() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function until(callback, message) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const value = await callback();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

function findRef(snapshot, label) {
  const queue = [snapshot];
  while (queue.length) {
    const item = queue.shift();
    if (!item || typeof item !== 'object') continue;
    if (typeof item.ref === 'string' && [item.name, item.label, item.text, item.description].includes(label)) {
      return item.ref;
    }
    queue.push(...Object.values(item));
  }
  throw new Error(`Missing element reference for ${label}: ${JSON.stringify(snapshot)}`);
}

function assertScrollResult(result, before, after, max, deltaY, target) {
  assert.equal(result.deltaY, deltaY, 'The requested scroll delta was changed');
  assert.equal(result.target, target);
  assert.equal(result.before, before);
  assert.equal(result.after, after);
  assert.equal(result.movedBy, after - before);
  assert.equal(result.atTop, after <= 1);
  assert.equal(result.atBottom, max - after <= 1);
}

async function panelPositions(page) {
  return page.evaluate(() => {
    const position = element => ({ top: element.scrollTop, max: element.scrollHeight - element.clientHeight });
    return {
      document: position(document.scrollingElement),
      sidebar: position(document.querySelector('#sidebar')),
      main: position(document.querySelector('#main-panel')),
      clicks: window.fixtureClicks,
    };
  });
}

try {
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const url = `http://127.0.0.1:${fixture.address().port}`;
  remote = await createRemoteFixture(temporary);
  env.NODE_EXTRA_CA_CERTS = remote.certificate;
  env.CHROME_MCP_DEVICE_TOKEN = remote.deviceToken;
  const { stdout } = await runCli(['setup', '--port', String(await freePort()), '--gateway', remote.publicOrigin, '--json']);
  const setup = JSON.parse(stdout);

  async function launchProfile() {
    context = await chromium.launchPersistentContext(join(temporary, 'profile'), {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      args: [
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        `--host-resolver-rules=MAP ${developerHost} 127.0.0.1`, '--no-proxy-server',
      ],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
    return page;
  }
  const popup = await launchProfile();
  await popup.getByTestId('pairing-setup').fill(JSON.stringify(setup.pairing));
  await popup.getByTestId('pair-button').click();
  await until(async () => {
    const state = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'get_state' }));
    return state?.state?.connected;
  }, 'Chrome did not pair with the bridge');

  if (codexExecutable) {
    const codex = await connectCodexFixture({ executable: codexExecutable, directory: temporary, origin: url, config: setup.codex });
    try {
      const session = await call(codex, 'session_open');
      const { tabId } = await call(codex, 'browser_open', { ...session, url: url + '/codex-release' });
      const args = { ...session, tabId };
      const snapshot = await call(codex, 'browser_snapshot', { ...args, mode: 'controls' });
      await call(codex, 'browser_fill', { ...args, ref: findRef(snapshot, 'Verification note'), text: 'Installed Codex bridge' });
      await call(codex, 'browser_click', { ...args, ref: findRef(snapshot, 'Save release fixture') });
      await until(() => codexUpdates.length === 1, 'The Codex tool call did not submit the form');
      await call(codex, 'browser_wait', args);
      assert.match((await call(codex, 'browser_snapshot', args)).text, /Release fixture saved/);
      assert.deepEqual(codexUpdates, [{ message: 'Installed Codex bridge' }]);
      await call(codex, 'browser_close', args);
      await call(codex, 'session_close', session);
      assert.equal(codexModelRequests, 0);
      console.log(`Codex app-server passed: ${codex.toolCount} tools discovered, form POST verified, confirmation text read back, zero model requests.`);
    } finally {
      await codex.close();
    }
  }

  await until(remote.deviceConnected, 'Gateway did not connect to the local helper over WSS');
  const remoteSessionReply = await remote.call('session_open');
  assert.notEqual(remoteSessionReply.isError, true, JSON.stringify(remoteSessionReply));
  const remoteSession = remoteSessionReply.structuredContent.result;
  const deniedRemote = await remote.call('browser_open', { ...remoteSession, url });
  assert.equal(deniedRemote.isError, true);
  assert.match(JSON.stringify(deniedRemote.structuredContent), /origin/i);
  const allowlisted = await popup.evaluate(origin => chrome.runtime.sendMessage({
    type: 'set_remote_origins', origins: [origin],
  }), url);
  assert.equal(allowlisted?.ok, true);
  const openedRemote = await remote.call('browser_open', { ...remoteSession, url });
  assert.notEqual(openedRemote.isError, true, JSON.stringify(openedRemote));
  const remoteSnapshot = await remote.call('browser_snapshot', {
    ...remoteSession, tabId: openedRemote.structuredContent.result.tabId,
  });
  assert.match(JSON.stringify(remoteSnapshot.structuredContent?.result), /Bridge fixture/);

  const [first, second] = await Promise.all(setup.clients.slice(0, 2).map(connect));
  const listed = new Set((await first.listTools()).tools.map(tool => tool.name));
  for (const name of ['browser_snapshot', 'browser_wait', 'browser_select', 'browser_set_checked']) {
    assert.ok(listed.has(name), `${name} was not discovered through MCP`);
  }
  const [one, two] = await Promise.all([call(first, 'session_open'), call(second, 'session_open')]);
  const temporarySession = await call(first, 'session_open');
  const sessionSelect = popup.getByTestId('owner-select');
  await sessionSelect.selectOption(temporarySession.sessionId);
  const revokeClient = popup.getByRole('button', { name: 'Revoke client access', exact: true });
  assert.ok(await revokeClient.isEnabled());
  await call(first, 'session_close', temporarySession);
  await until(() => revokeClient.isDisabled(), 'An expired selection still allowed client revocation');
  await sessionSelect.selectOption(one.sessionId);
  const [a, b] = await Promise.all([
    call(first, 'browser_open', { ...one, url }),
    call(second, 'browser_open', { ...two, url }),
  ]);
  assert.notEqual(a.tabId, b.tabId);

  const args = { sessionId: one.sessionId, tabId: a.tabId };
  await expectToolError(second, 'browser_snapshot', args, /session|owner/i);
  await expectToolError(second, 'browser_snapshot', { sessionId: two.sessionId, tabId: a.tabId }, /tab|owner/i);

  await call(first, 'browser_wait', args);
  await call(first, 'debug_console', args);
  await call(first, 'debug_network', args);
  const snapshot = await call(first, 'browser_snapshot', { ...args, mode: 'controls' });
  assert.equal(snapshot.title, 'Bridge fixture');
  assert.equal(snapshot.text, '');
  assert.doesNotMatch(JSON.stringify(snapshot), /invisible-secret/);
  const fill = await call(first, 'browser_fill', { ...args, ref: findRef(snapshot, 'Test entry'), text: 'Hello' });
  assert.equal(fill.verified, true);
  assert.equal(fill.characterCount, 5);
  await call(first, 'browser_click', { ...args, ref: findRef(snapshot, 'Save fixture') });
  await until(async () => JSON.stringify(await call(first, 'browser_snapshot', args)).includes('Saved Hello'),
    'The fixture did not display the saved value');

  const consoleEntries = await call(first, 'debug_console', args);
  assert.ok(consoleEntries.entries.some(entry => entry.level === 'info' && entry.text === 'Fixture saved'));
  const laterConsole = await call(first, 'debug_console', { ...args, cursor: consoleEntries.nextCursor });
  assert.ok(laterConsole.entries.every(entry => entry.cursor > consoleEntries.nextCursor));

  const netEntries = await until(async () => {
    const result = await call(first, 'debug_network', args);
    return result.entries.some(entry => entry.url === `${url}/status` && Number.isFinite(entry.durationMs)) && result;
  }, 'Chrome did not report the completed fixture request');
  const statusRequest = netEntries.entries.find(entry => entry.url === `${url}/status`);
  assert.equal(statusRequest.method, 'GET');
  assert.equal(statusRequest.status, 200);
  assert.equal(statusRequest.failed, false);
  assert.ok(statusRequest.durationMs >= 0);
  assert.doesNotMatch(JSON.stringify(netEntries), /should-not-appear|response body should stay private/);
  const metrics = await call(first, 'debug_performance', args);
  assert.ok(Number.isFinite(metrics.navigation?.durationMs));
  assert.ok(metrics.navigation.durationMs >= 0);
  assert.ok(Array.isArray(metrics.paint));
  assert.ok(Number.isInteger(metrics.resourceCount) && metrics.resourceCount > 0);
  const [image] = await call(first, 'browser_screenshot', args);
  assert.deepEqual(screenshotSize(image), { width: 1280, height: 720 });
  for (const [label, selector, expected] of [['Short name', '#short', 'ABC'], ['Unavailable alias', '#alias', '']]) {
    const session = await call(first, 'session_open');
    const inputUrl = `${url}/input-limits`;
    const tab = await call(first, 'browser_open', { ...session, url: inputUrl });
    const inputArgs = { ...session, tabId: tab.tabId };
    const form = await call(first, 'browser_snapshot', { ...inputArgs, mode: 'controls' });
    await expectToolError(first, 'browser_fill', { ...inputArgs, ref: findRef(form, label), text: 'ABCDEF' }, /outcome_unknown/i);
    const fixturePage = context.pages().find(page => page.url() === inputUrl);
    assert.ok(fixturePage);
    assert.equal(await fixturePage.locator(selector).inputValue(), expected);
    await expectToolError(first, 'browser_tabs', session, /invalid_session/);
    await fixturePage.close();
  }
  if (benchmarkFile) {
    const small = await captureObservations(first, args);
    const denseTab = await call(first, 'browser_open', { ...one, url: `${url}/dense` });
    const dense = await captureObservations(first, { ...one, tabId: denseTab.tabId });
    await call(first, 'browser_close', { ...one, tabId: denseTab.tabId });
    assert.match(dense.full, /Account activity dashboard/);
    assert.doesNotMatch(dense.controls, /Account activity dashboard/);
    await writeFile(benchmarkFile, JSON.stringify({ small, dense }), { mode: 0o600 });
  }

  const profileTab = await call(first, 'browser_open', { ...one, url: `${url}/profile` });
  const profileArgs = { ...one, tabId: profileTab.tabId };
  const beforeScroll = await call(first, 'browser_snapshot', profileArgs);
  assert.match(beforeScroll.text, /Already rendered profile details/);
  assert.ok(!beforeScroll.elements.some(element => element.name === 'Display name'));
  await call(first, 'browser_scroll', { ...profileArgs, deltaY: 1050 });
  const profileForm = await until(async () => {
    const result = await call(first, 'browser_snapshot', { ...profileArgs, mode: 'controls' });
    return result.elements.some(element => element.name === 'Display name') && result;
  }, 'The form was not rendered after scrolling');
  await call(first, 'browser_fill', {
    ...profileArgs, ref: findRef(profileForm, 'Display name'), text: 'Updated fixture name',
  });
  await call(first, 'browser_click', { ...profileArgs, ref: findRef(profileForm, 'Save profile update') });
  await until(() => profileUpdates.length === 1, 'The server did not receive a native form POST');
  assert.deepEqual(profileUpdates, [{ displayName: 'Updated fixture name' }]);
  await call(first, 'browser_wait', profileArgs);
  const submitted = await call(first, 'browser_snapshot', profileArgs);
  assert.equal(submitted.url, `${url}/profile-update`);
  assert.match(submitted.text, /Profile update saved/);
  await call(first, 'browser_close', profileArgs);

  const longDocumentUrl = `${url}/long-document`;
  const longTab = await call(first, 'browser_open', { ...one, url: longDocumentUrl });
  const longArgs = { ...one, tabId: longTab.tabId };
  const longPage = context.pages().find(page => page.url() === longDocumentUrl);
  assert.ok(longPage);
  const initialLong = await call(first, 'browser_snapshot', longArgs);
  assert.ok(initialLong.elements.length <= 100);
  assert.ok(!initialLong.elements.some(element => element.name === '保存'),
    'The default initial snapshot unexpectedly exposed the capped bottom action');
  const firstDocumentPage = await call(first, 'browser_snapshot', {
    ...longArgs, scope: 'document', mode: 'controls', controlOffset: 0,
  });
  assert.equal(firstDocumentPage.elements.length, 100);
  assert.equal(firstDocumentPage.nextControlOffset, 100);
  assert.equal(firstDocumentPage.text, '');
  assert.ok(!firstDocumentPage.elements.some(element => element.name === '保存'));
  const secondDocumentPage = await call(first, 'browser_snapshot', {
    ...longArgs, scope: 'document', mode: 'controls', controlOffset: firstDocumentPage.nextControlOffset,
  });
  assert.equal(secondDocumentPage.elements.length, 31);
  assert.equal(secondDocumentPage.nextControlOffset, undefined);
  const pagedNames = [...firstDocumentPage.elements, ...secondDocumentPage.elements].map(element => element.name);
  assert.deepEqual(pagedNames, [
    ...Array.from({ length: 130 }, (_, index) => `Document action ${String(index + 1).padStart(3, '0')}`), '保存',
  ], 'Public document paging skipped or repeated controls');
  assert.ok(findRef(secondDocumentPage, '保存'));
  assert.equal(await longPage.evaluate(() => window.scrollY), 0, 'Snapshot paging moved the page');
  const longScroll = await call(first, 'browser_scroll', { ...longArgs, deltaY: 6000 });
  const longPosition = await longPage.evaluate(() => ({
    top: window.scrollY, max: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight,
  }));
  assertScrollResult(longScroll, 0, longPosition.top, longPosition.max, 6000, 'document');
  assert.equal(longScroll.atBottom, true);
  const defaultBottom = await call(first, 'browser_snapshot', longArgs);
  assert.ok(findRef(defaultBottom, '保存'), 'The default fresh snapshot still omitted the bottom action');
  const visibleBottom = await call(first, 'browser_snapshot', { ...longArgs, scope: 'viewport', mode: 'controls' });
  assert.ok(findRef(visibleBottom, '保存'));
  assert.ok(!visibleBottom.elements.some(element => element.name === 'Document action 001'));
  const actionableBottom = await call(first, 'browser_snapshot', longArgs);
  await call(first, 'browser_click', { ...longArgs, ref: findRef(actionableBottom, '保存') });
  await until(() => longDocumentUpdates.length === 1, 'The long-document save did not reach the server');
  assert.deepEqual(longDocumentUpdates, [{ source: 'long-document' }]);
  await call(first, 'browser_wait', longArgs);
  const longSaved = await call(first, 'browser_snapshot', longArgs);
  assert.equal(longSaved.url, `${url}/long-document-save`);
  assert.match(longSaved.text, /长文档已保存/);
  await call(first, 'browser_close', longArgs);

  const panelsUrl = `${url}/scroll-panels`;
  const panelTab = await call(first, 'browser_open', { ...one, url: panelsUrl });
  const panelArgs = { ...one, tabId: panelTab.tabId };
  const panelPage = context.pages().find(page => page.url() === panelsUrl);
  assert.ok(panelPage);
  assert.equal(await panelPage.evaluate(() => document.elementFromPoint(200, 200)?.closest('aside')?.id), 'sidebar');
  const initialPanels = await call(first, 'browser_snapshot', { ...panelArgs, scope: 'viewport', mode: 'controls' });
  const mainRegion = initialPanels.scrollRegions?.find(region => region.name === '主要内容');
  const sidebarRegion = initialPanels.scrollRegions?.find(region => region.name === '导航侧栏');
  assert.ok(mainRegion?.ref && sidebarRegion?.ref, 'Named panel references were not discoverable through MCP');
  assert.notEqual(mainRegion.ref, sidebarRegion.ref);
  assert.ok(!initialPanels.elements.some(element => element.name === '下一页'));
  const initialPositions = await panelPositions(panelPage);
  for (const name of ['document', 'sidebar', 'main']) assert.equal(initialPositions[name].top, 0);
  assert.equal(mainRegion.top, initialPositions.main.top);
  assert.equal(mainRegion.maxScrollTop, initialPositions.main.max);
  assert.equal(sidebarRegion.maxScrollTop, initialPositions.sidebar.max);
  await expectToolError(first, 'browser_click', { ...panelArgs, ref: mainRegion.ref }, /invalid|stale|region|reference/i);
  assert.deepEqual(await panelPositions(panelPage), initialPositions, 'Clicking a region reference affected page state');

  const rootScroll = await call(first, 'browser_scroll', { ...panelArgs, deltaY: 600 });
  const afterRoot = await panelPositions(panelPage);
  assert.equal(afterRoot.document.top, 600);
  assertScrollResult(rootScroll, 0, afterRoot.document.top, afterRoot.document.max, 600, 'document');
  assert.deepEqual(afterRoot.sidebar, initialPositions.sidebar, 'Default scrolling was stolen by the sidebar');
  assert.deepEqual(afterRoot.main, initialPositions.main);
  const rootBack = await call(first, 'browser_scroll', { ...panelArgs, deltaY: -6000 });
  const afterRootBack = await panelPositions(panelPage);
  assert.equal(afterRootBack.document.top, 0);
  assertScrollResult(rootBack, 600, 0, afterRootBack.document.max, -6000, 'document');
  assert.deepEqual(afterRootBack.sidebar, initialPositions.sidebar);
  assert.deepEqual(afterRootBack.main, initialPositions.main);

  const mainSnapshot = await call(first, 'browser_snapshot', { ...panelArgs, scope: 'viewport', mode: 'controls' });
  const mainScroll = await call(first, 'browser_scroll', { ...panelArgs, ref: findRef(mainSnapshot, '主要内容'), deltaY: 6000 });
  const afterMain = await panelPositions(panelPage);
  assertScrollResult(mainScroll, 0, afterMain.main.top, afterMain.main.max, 6000, 'region');
  assert.equal(mainScroll.atBottom, true);
  assert.deepEqual(afterMain.document, initialPositions.document);
  assert.deepEqual(afterMain.sidebar, initialPositions.sidebar);
  const mainBottom = await call(first, 'browser_snapshot', { ...panelArgs, scope: 'viewport', mode: 'controls' });
  assert.ok(findRef(mainBottom, '下一页'));
  assert.ok(!mainBottom.elements.some(element => element.name === '侧栏底部操作'));
  await call(first, 'browser_click', { ...panelArgs, ref: findRef(mainBottom, '下一页') });
  await until(() => panelUpdates.length === 1, 'The panel action did not reach the server');
  assert.deepEqual(panelUpdates, [{ panel: 'main' }]);
  await call(first, 'browser_wait', { ...panelArgs, text: '面板已翻页', timeoutMs: 3000 });
  assert.equal(await panelPage.locator('#panel-result').textContent(), '面板已翻页');
  assert.equal((await panelPositions(panelPage)).clicks, 1);

  const sidebarSnapshot = await call(first, 'browser_snapshot', { ...panelArgs, scope: 'viewport', mode: 'controls' });
  const sidebarRef = findRef(sidebarSnapshot, '导航侧栏');
  const sidebarScroll = await call(first, 'browser_scroll', { ...panelArgs, ref: sidebarRef, deltaY: 6000 });
  const afterSidebar = await panelPositions(panelPage);
  assertScrollResult(sidebarScroll, 0, afterSidebar.sidebar.top, afterSidebar.sidebar.max, 6000, 'region');
  assert.equal(sidebarScroll.atBottom, true);
  assert.deepEqual(afterSidebar.document, afterMain.document);
  assert.deepEqual(afterSidebar.main, afterMain.main);
  const sidebarBoundary = await call(first, 'browser_scroll', { ...panelArgs, ref: sidebarRef, deltaY: 6000 });
  assertScrollResult(sidebarBoundary, afterSidebar.sidebar.top, afterSidebar.sidebar.top, afterSidebar.sidebar.max, 6000, 'region');
  assert.equal(sidebarBoundary.movedBy, 0);
  assert.deepEqual(await panelPositions(panelPage), afterSidebar, 'A panel boundary scroll leaked into another scroll container');
  const sidebarBack = await call(first, 'browser_scroll', { ...panelArgs, ref: sidebarRef, deltaY: -6000 });
  const afterSidebarBack = await panelPositions(panelPage);
  assertScrollResult(sidebarBack, afterSidebar.sidebar.top, 0, afterSidebarBack.sidebar.max, -6000, 'region');
  assert.deepEqual(afterSidebarBack.document, afterSidebar.document);
  assert.deepEqual(afterSidebarBack.main, afterSidebar.main);
  const regionPage = await call(first, 'browser_snapshot', { ...panelArgs, mode: 'controls', regionOffset: 1 });
  assert.deepEqual(regionPage.scrollRegions.map(region => region.name), ['主要内容']);
  assert.ok(regionPage.scrollRegions[0].bounds.x > 260);
  await call(first, 'browser_close', panelArgs);
  console.log('Scrolling E2E evidence: ' + JSON.stringify({
    documentControlPages: [firstDocumentPage.elements.length, secondDocumentPage.elements.length],
    longDocumentBottom: longPosition.top,
    defaultRootMovedBy: rootScroll.movedBy,
    mainPanelBottom: afterMain.main.top,
    sidebarBottom: afterSidebar.sidebar.top,
    sidebarBoundaryMovedBy: sidebarBoundary.movedBy,
    verifiedPosts: { longDocument: longDocumentUpdates.length, panel: panelUpdates.length },
  }));

  const opener = await call(first, 'browser_open', { ...one, url: `${url}/tabs` });
  const openerArgs = { ...one, tabId: opener.tabId };
  const tabLinks = await call(first, 'browser_snapshot', { ...openerArgs, mode: 'controls' });
  assert.equal(tabLinks.elements.find(element => element.name === 'Open details tab')?.opensNewTab, true);
  const newTab = await call(first, 'browser_click', { ...openerArgs, ref: findRef(tabLinks, 'Open details tab') });
  assert.ok(Number.isInteger(newTab.newTabId), JSON.stringify(newTab));
  const childArgs = { ...one, tabId: newTab.newTabId };
  assert.equal((await call(first, 'browser_snapshot', childArgs)).title, 'New tab fixture');
  await expectToolError(second, 'browser_snapshot', { ...two, tabId: newTab.newTabId }, /tab|owner/i);
  await call(first, 'browser_close', childArgs);
  await call(first, 'browser_close', openerArgs);

  const remoteOpener = (await remote.call('browser_open', { ...remoteSession, url: `${url}/tabs` })).structuredContent.result;
  const remoteOpenerArgs = { ...remoteSession, tabId: remoteOpener.tabId };
  const remoteLinks = (await remote.call('browser_snapshot', remoteOpenerArgs)).structuredContent.result;
  const remoteTabsBefore = (await remote.call('browser_tabs', remoteSession)).structuredContent.result;
  const redirected = await remote.call('browser_click', {
    ...remoteOpenerArgs, ref: findRef(remoteLinks, 'Open redirected tab'),
  });
  assert.equal(redirected.isError, undefined);
  assert.equal(redirected.structuredContent?.result.newTabStatus, 'unassigned');
  assert.equal(redirected.structuredContent.result.newTabId, undefined);
  assert.doesNotMatch(JSON.stringify(redirected), /bridge-dev\.test|New tab fixture/);
  const remoteTabsAfter = (await remote.call('browser_tabs', remoteSession)).structuredContent.result;
  assert.deepEqual(remoteTabsAfter, remoteTabsBefore);

  const preferenceTab = await call(first, 'browser_open', { ...one, url: `${url}/preferences` });
  const preferenceArgs = { ...one, tabId: preferenceTab.tabId };
  const preferences = await call(first, 'browser_snapshot', { ...preferenceArgs, mode: 'controls' });
  const region = preferences.elements.find(element => element.name === 'Preferred region');
  assert.ok(region);
  assert.deepEqual(region.options, ['Penang', 'Kuala Lumpur']);
  assert.doesNotMatch(JSON.stringify(preferences), /png-001|kl-002|Unavailable region/);
  const regionResult = await call(first, 'browser_select', {
    ...preferenceArgs, ref: region.ref, optionLabel: 'Kuala Lumpur',
  });
  assert.equal(regionResult.selectedLabel, 'Kuala Lumpur');
  const updatesRef = findRef(preferences, 'Send updates');
  const check = { ...preferenceArgs, ref: updatesRef, checked: true };
  const checked = await call(first, 'browser_set_checked', check);
  assert.equal(checked.checked, true);
  assert.equal(checked.changed, true);
  const stillChecked = await call(first, 'browser_set_checked', check);
  assert.equal(stillChecked.checked, true);
  assert.equal(stillChecked.changed, false);
  await expectToolError(first, 'browser_wait', { ...preferenceArgs, text: 'Preferences updated', timeoutMs: 150 }, /timeout/i);
  await call(first, 'browser_click', { ...preferenceArgs, ref: findRef(preferences, 'Save preferences') });
  const confirmation = await call(first, 'browser_wait', {
    ...preferenceArgs, text: 'Preferences updated', timeoutMs: 3000,
  });
  assert.equal(confirmation.matched, 'text');
  assert.deepEqual(preferenceUpdates, [{ region: 'kl-002', updates: 'enabled' }]);
  await call(first, 'browser_close', preferenceArgs);

  const developerOrigin = `http://${developerHost}:${fixture.address().port}`;
  const developerTab = await call(first, 'browser_open', { ...one, url: developerOrigin });
  const developerArgs = { ...one, tabId: developerTab.tabId };
  assert.equal((await call(first, 'browser_snapshot', developerArgs)).title, 'Bridge fixture');
  for (const name of ['debug_console', 'debug_network', 'debug_performance']) {
    await expectToolError(first, name, developerArgs, /DEBUG_ORIGIN_NOT_ALLOWED/);
  }
  await popup.getByText('Remote & developer permissions', { exact: true }).click();
  await popup.getByTestId('developer-origins').fill(developerOrigin);
  await popup.getByRole('button', { name: 'Save developer origins' }).click();
  await popup.getByText('Developer origin permissions saved.', { exact: true }).waitFor();
  await call(first, 'debug_console', developerArgs);
  await call(first, 'debug_network', developerArgs);
  await call(first, 'debug_performance', developerArgs);
  await popup.getByTestId('developer-origins').fill('');
  await popup.getByRole('button', { name: 'Save developer origins' }).click();
  await popup.getByText('Developer origin permissions saved.', { exact: true }).waitFor();
  await expectToolError(first, 'debug_console', developerArgs, /DEBUG_ORIGIN_NOT_ALLOWED/);
  await call(first, 'browser_close', developerArgs);

  await call(first, 'browser_navigate', { ...args, url: `${url}/next` });
  await expectToolError(first, 'browser_click', { ...args, ref: findRef(snapshot, 'Save fixture') }, /reference|stale/i);
  await popup.getByTestId('pause-toggle').click();
  await expectToolError(first, 'browser_snapshot', args, /pause|session/i);
  await popup.getByRole('button', { name: 'Resume control' }).click();
  await until(async () => JSON.parse((await runCli(['doctor'])).stdout).paused === false,
    'Chrome did not resume');

  await runCli(['stop']);
  await runCli(['start']);
  await until(async () => {
    const reply = await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'get_state' }));
    return reply?.state?.connected;
  }, 'Chrome could not reconnect after the broker restarted');
  await until(remote.deviceConnected, 'Gateway did not reconnect after broker restart');
  await expectToolError(first, 'browser_snapshot', args, /session/i);
  const afterBrokerRestart = await call(first, 'session_open');

  await context.close();
  const restartedPopup = await launchProfile();
  await until(async () => {
    const reply = await restartedPopup.evaluate(() => chrome.runtime.sendMessage({ type: 'get_state' }));
    return reply?.state?.connected;
  }, 'Chrome did not recover its pairing after a browser restart');
  await expectToolError(first, 'browser_tabs', afterBrokerRestart, /session/i);
  const fresh = await call(first, 'session_open');
  assert.deepEqual((await call(first, 'browser_tabs', fresh)).tabs, []);

  console.log('Chromium E2E passed: pairing, discovery, independent tabs, verified fills, truncated and rejected input, scroll-triggered loading, paged 131-control documents and bottom saves, independent named scroll panels and measured boundaries, native form POST, dropdowns, checkboxes, asynchronous confirmation, new-tab ownership, screenshots, DevTools diagnostics and origin permissions, stale refs, pause, restarts, and HTTPS/OAuth through WSS.');
} finally {
  await Promise.allSettled(clients.map(client => client.close()));
  await context?.close();
  await runCli(['stop']).catch(() => {});
  await remote?.close();
  fixture.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
  await rm(temporary, { recursive: true, force: true, maxRetries: 4, retryDelay: 60 });
}
