// pnpm build && node scripts/record-demo.mjs  (requires Google Chrome and ffmpeg)
// The local example app is on the right. The left rail annotates real MCP
// actions. Use explicit frame durations so readers can follow fast calls.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium } from 'playwright';

const steps = [
  ['Read the settings', 'browser_snapshot'],
  ['Change the name', 'browser_fill'],
  ['Scroll the panel', 'browser_scroll'],
  ['Save changes', 'browser_click'],
  ['Check the result', 'browser_wait'],
];
const fields = [
  ['Default view', 'Board'], ['Start of week', 'Monday'], ['Time zone', 'UTC'],
  ['Language', 'English'], ['Email summary', 'Weekly'], ['Team access', 'Editors only'],
];
const pageHtml = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Project settings</title>
<style>
  * {box-sizing:border-box}
  body {margin:0;background:#101a31;color:#eef4ff;font:16px system-ui,sans-serif;--mint:#78f5cb}
  header, h2, li, footer {display:flex;align-items:center}
  header {padding:0 36px;height:78px;gap:14px;font-weight:680;font-size:24px;letter-spacing:-.7px}
  header span {margin-left:auto;font-size:15px;letter-spacing:0;color:var(--mint);font-weight:500}
  header span:before {content:"";display:inline-block;width:9px;height:9px;background:var(--mint);border-radius:50%;margin-right:10px}
  aside {float:left;width:342px;margin:14px 16px 0 36px}
  h1 {font-size:26px;letter-spacing:-.65px;line-height:1.28;margin:0 0 24px;font-weight:630}
  b {color:var(--mint);font-weight:inherit}
  ol {padding:0;list-style:none;margin:0}
  li {height:68px;position:relative;gap:16px;color:#a4b3cd;font-size:18px;font-weight:600}
  li + li:before {content:"";background:#354564;position:absolute;left:16px;top:-17px;height:34px;width:2px}
  i {z-index:1;font:600 16px system-ui;display:grid;place-items:center;width:34px;height:34px;border:2px solid #43526e;border-radius:50%}
  code {display:block;font:15px ui-monospace,monospace;margin-top:3px;color:#8c9ebb}
  .active {color:white}
  .active i {background:var(--mint);color:#132a32;border-color:var(--mint);box-shadow:0 0 0 5px #224347}
  .done i {border-color:var(--mint);color:var(--mint);background:#17363f}
  .done {color:#e0ebff}
  .active code {color:var(--mint)}
  .done + li:before {background:#478773}
  article {position:absolute;top:78px;left:380px;right:32px;bottom:32px;border-radius:16px;background:white;color:#152342;overflow:hidden}
  h2 {height:70px;border-bottom:1px solid #dfe5ed;padding:0 26px;gap:12px;margin:0;font-size:21px;letter-spacing:-.5px}
  h2 svg {background:#535cd8;border-radius:9px;padding:6px}
  small {margin-left:auto;color:#606c85;font-size:14px;letter-spacing:0;font-weight:550}
  main {height:calc(100% - 70px);overflow-y:auto}
  main::-webkit-scrollbar {width:11px}
  main::-webkit-scrollbar-thumb {background:#b5c1d4;border-radius:8px;border:3px solid white}
  form {padding:24px 24px 24px 28px}
  label {display:block;font-weight:590;font-size:16px;margin-bottom:22px}
  input,select {width:100%;display:block;font:400 18px system-ui;border:1px solid #b9c3d4;border-radius:8px;margin-top:8px;
    background:#fff;height:46px;padding:0 12px;color:#263451;caret-color:transparent}
  input:focus {outline:2px solid #5961d8;border-color:transparent;box-shadow:0 0 0 5px #e9ebff}
  button {margin-left:auto;padding:13px 21px;border:0;border-radius:9px;background:#4a50ca;color:white;font:620 17px system-ui}
  button:disabled {background:#343c9f;min-width:152px;box-shadow:0 0 0 5px #e9ebff}
  footer {padding-top:20px;border-top:1px solid #dfe5ed}
  section {height:100%;display:grid;place-content:center;justify-items:center}
  section svg {background:#d6f9ec;padding:18px;border-radius:100%}
  h3 {font-size:26px;margin:18px 0 6px;letter-spacing:-.5px}
  p {margin:0;color:#51627f;font-size:18px}
</style>
<header>
  <svg width="40" height="32" viewBox="0 0 40 32" fill="none" stroke="#78f5cb" stroke-width="3" stroke-linecap="round">
    <path d="M2 23h36M9 4v24m22-24v24M2 15l7-9Q20 24 31 6l7 9M15 14v9m10-9v9"/>
  </svg>
  Chrome MCP Bridge <span>Chrome connected</span>
</header>
<aside>
  <h1>Rename the project to<br><b>“Moonrise”</b> and save it.</h1>
  <ol>${steps.map(([title, tool], index) => `<li><i>${index+1}</i><div>${title}<code>${tool}</code></div></li>`).join('')}</ol>
</aside>
<article>
  <h2>
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round">
      <path d="m2 7 10-5 10 5-10 5Z M2 12l10 5 10-5M2 17l10 5 10-5"/>
    </svg>
    Project settings <small>Demo workspace</small>
  </h2>
  <main aria-label="Settings panel">
    <form method="POST">
      <label>Project name<input value="Harbor" name="name" required></label>
      ${fields.map(([title, value]) => `<label>${title}<select><option>${value}</option></select></label>`).join('')}
      <footer><button>Save changes</button></footer>
    </form>
  </main>
</article>
<template>
  <section>
    <svg width="86" height="86" viewBox="0 0 24 24" fill="none" stroke="#088465" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="m4 12 5 5 11-11"/>
    </svg>
    <h3>Project saved</h3><p></p>
  </section>
</template>
<script>
  const form = document.querySelector("form");
  const statusText = document.querySelector("small");
  form.oninput = () => { statusText.textContent = "Unsaved changes"; };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.textContent = "Saving…";
    button.disabled = true;
    const response = await fetch("/", {method:"POST",body:new URLSearchParams(new FormData(form))});
    if (!response.ok) throw Error("Save failed");
    const confirmation = document.querySelector("template").content.cloneNode(true);
    confirmation.querySelector("p").textContent = "Project name: " + await response.text();
    form.replaceWith(confirmation);
    statusText.textContent = "Demo workspace";
  };
</script></html>`;

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'chrome-mcp-demo-'));
const cli = join(root, 'apps/bridge/dist/cli.js');
const env = { CHROME_MCP_BRIDGE_HOME: join(temp, 'bridge') };
const client = new Client({ name: 'Demo', version: '1.0.0' });
const updates = [];
// Hold the response until Chrome has painted the in-progress state.
const saving = Promise.withResolvers();
const fixture = createServer(async (req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  if (req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const name = new URLSearchParams(body).get('name');
    updates.push(name);
    await saving.promise;
    return res.end(name);
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pageHtml);
});

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.notEqual(result.isError, true, `${name} failed`);
  return result.structuredContent.result;
}

let browser;
try {
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const url = `http://127.0.0.1:${fixture.address().port}/`;
  const port = createServer().listen(0, '127.0.0.1');
  await once(port, 'listening');
  const number = String(port.address().port);
  await new Promise(resolve => port.close(resolve));
  const { stdout } = await run(process.execPath, [cli, 'setup', '--port', number, '--client', 'demo', '--json'], { env });
  const setup = JSON.parse(stdout);
  browser = await chromium.launchPersistentContext(join(temp, 'profile'), {
    headless: true, channel: 'chrome', viewport: { width: 960, height: 570 },
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'],
  });
  const cdp = await browser.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: join(root, 'apps/extension/dist') });
  await cdp.detach();
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/index.html`);
  await popup.getByTestId('pairing-setup').fill(JSON.stringify(setup.pairing));
  await popup.getByTestId('pair-button').click();
  await popup.getByText('Connected', { exact: true }).waitFor();
  await client.connect(new StdioClientTransport(setup.clientConfigs.demo));
  const session = await call('session_open');
  const { tabId } = await call('browser_open', { ...session, url });
  const args = { ...session, tabId };
  const snapshot = () => call('browser_snapshot', { ...args, scope: 'viewport' });
  const page = browser.pages().find(p => p.url() === url);
  const frames = [];
  async function frame(step, duration) {
    await page.locator('li').evaluateAll((rows, step) => rows.forEach((row, i) => {
      row.className = i < step ? 'done' : i === step ? 'active' : '';
      if (i < step) row.firstChild.textContent = '✓';
    }), step);
    const file = `frame-${frames.length}.png`;
    await page.screenshot({ path: join(temp, file) });
    frames.push(`file '${file}'\nduration ${duration}`);
  }

  const first = await snapshot();
  const field = first.elements.find(e => e.name === 'Project name');
  assert.ok(!first.elements.some(e => e.name === 'Save changes'));
  await frame(0, 1.8);
  const fill = await call('browser_fill', { ...args, ref: field.ref, text: 'Moonrise' });
  assert.equal(fill.verified, true);
  await frame(1, 1.8);
  await frame(2, 0.52);
  for (let i = 1; i <= 18; i++) {
    const panel = (await snapshot()).scrollRegions.find(r => r.name === 'Settings panel');
    const position = Math.round(panel.maxScrollTop * (1 - Math.cos(Math.PI * i / 18)) / 2);
    const moved = await call('browser_scroll', { ...args, ref: panel.ref, deltaY: position - panel.top });
    assert.equal(moved.target, 'region');
    assert.equal(moved.after, position);
    await frame(2, i === 18 ? 0.84 : 0.08);
  }
  const save = (await snapshot()).elements.find(e => e.name === 'Save changes');
  await frame(3, 0.88);
  await call('browser_click', { ...args, ref: save.ref });
  await page.getByText('Saving…', { exact: true }).waitFor();
  await frame(3, 0.60);
  saving.resolve();
  await call('browser_wait', { ...args, text: 'Project saved' });
  assert.match((await snapshot()).text, /Project name: Moonrise/);
  assert.deepEqual(updates, ['Moonrise']);
  await frame(4, 1.04);
  await frame(5, 1.92);
  await call('session_close', session);

  await writeFile(join(temp, 'frames.txt'), frames.join('\n'));
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', 'frames.txt', '-filter_complex',
    'split[x][y];[x]palettegen[p];[y][p]paletteuse=dither=none', '-fps_mode', 'vfr', '-loop', '0',
    '-final_delay', '192', join(root, 'docs/images/chrome-mcp-bridge.gif')], { cwd: temp });
  console.log(`Chrome ${browser.browser().version()} verified one POST and read the saved name through MCP.`);
} finally {
  saving.resolve();
  await client.close();
  await browser?.close();
  await run(process.execPath, [cli, 'stop'], { env }).catch(() => {});
  fixture.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
