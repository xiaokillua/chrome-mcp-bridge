import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export async function prepareCodexFixture(directory, origin, config = '') {
  const codexDirectory = join(directory, 'isolated-codex');
  await mkdir(codexDirectory, { mode: 0o700 });
  await writeFile(join(codexDirectory, 'config.toml'), `
model_provider = "release_fixture"
model = "gpt-5"

[features]
plugins = false
plugin_sharing = false
recommended_plugins = false
remote_plugin = false

[model_providers.release_fixture]
name = "Local release fixture"
base_url = "${origin}/codex-no-model/v1"
wire_api = "responses"
requires_openai_auth = false

${config}
`, { mode: 0o600 });
  return codexDirectory;
}

// Exercise the installed client's actual MCP host without invoking a model.
// Installation tests supply an existing profile so Codex reads the installer's file unchanged.
export async function connectCodexFixture({ executable, directory, origin, config, installedProfile }) {
  const codexDirectory = installedProfile ?? await prepareCodexFixture(directory, origin, config);
  const child = spawn(executable, ['app-server', '--stdio'], {
    cwd: directory,
    env: {
      PATH: process.env.PATH,
      ...(process.platform === 'win32' ? {
        SystemRoot: process.env.SystemRoot,
        USERPROFILE: process.env.USERPROFILE,
        APPDATA: process.env.APPDATA,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
      } : {}),
      CODEX_HOME: codexDirectory,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let lastId = 0;
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  const closed = new Promise(resolve => child.once('close', resolve));
  const failPending = (error) => {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };
  child.on('error', failPending);
  child.on('close', (code) => failPending(new Error(`Codex app-server closed (${code}): ${stderr}`)));
  child.stdin.on('error', failPending);

  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message;
    try { message = JSON.parse(line); }
    catch { failPending(new Error('Codex app-server returned a non-JSON line.')); return; }
    const entry = pending.get(message.id);
    if (!entry || message.method) return;
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });

  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++lastId;
      const timer = setTimeout(() => {
        pending.get(id)?.reject(new Error(`Timed out calling Codex ${method}: ${stderr}`));
      }, 15_000);
      const done = (settle) => (value) => {
        clearTimeout(timer);
        pending.delete(id);
        settle(value);
      };
      pending.set(id, { resolve: done(resolve), reject: done(reject) });
      send({ id, method, params });
    });
  }

  async function close() {
    child.stdin.end();
    const terminate = setTimeout(() => child.kill(), 1500);
    const kill = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await closed; }
    finally { clearTimeout(terminate); clearTimeout(kill); }
  }

  try {
    await request('initialize', {
      clientInfo: { name: 'chrome-mcp-release-check', version: '1' },
      capabilities: { experimentalApi: true },
    });
    send({ method: 'initialized' });
    const inventory = await request('mcpServerStatus/list', { detail: 'toolsAndAuthOnly' });
    const server = inventory.data.find(entry => entry.name === 'chrome-mcp-bridge');
    for (const tool of ['session_open', 'browser_open', 'browser_snapshot', 'browser_fill', 'browser_click', 'browser_wait']) {
      assert.ok(server?.tools?.[tool], `Codex did not discover ${tool}`);
    }
    const { thread } = await request('thread/start', { ephemeral: true, cwd: directory });
    return {
      close,
      toolCount: Object.keys(server.tools).length,
      callTool: ({ name, arguments: args }) => request('mcpServer/tool/call', {
        threadId: thread.id, server: server.name, tool: name, arguments: args,
      }),
    };
  } catch (error) {
    await close();
    throw error;
  }
}
