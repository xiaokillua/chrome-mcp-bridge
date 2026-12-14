#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { BridgeError, createToolServer, parseToolCall } from '@chrome-mcp-bridge/core';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { codexConfigured, configureCodex } from './codex.js';
import { extensionFolder, installRelease, installedCli } from './install.js';
import { runBroker } from './broker.js';
import { configHome, editConfig, gatewayUrl, makeConfig, newToken, readConfig, scopes, tokenMatches, type Client, type Config, type Scope } from './config.js';
import { setLaunchAtLogin } from './login.js';
import { isRecord, type Args } from './wire.js';

const entrypoint = fileURLToPath(import.meta.url);
const home = configHome();
const defaultPort = 39831;
const help = `chrome-mcp-bridge <command>

  install                 Install the packaged helper and extension files, and configure Codex
  check                   Explain the local Chrome and Codex connection status
  restart                 Restart the helper and release current tab assignments
  setup                   Create credentials, start the bridge and print MCP configuration
  doctor                  Show local bridge, Chrome extension and remote gateway connection status
  start                   Start the shared background program
  stop                    Stop the shared background program
  mcp                     Serve MCP over stdio using CHROME_MCP_CLIENT_TOKEN

Setup options:
  --json                  Output private setup and MCP configuration as JSON
  --client <id>           Authorize a named local client (default on first setup: codex, claude-code)
  --scopes <list>         Capabilities for the named client (read is required): read,write,debug
  --port <port>           Loopback port, set on initial setup only (default: 39831)
  --gateway <https-url>   Connect to your self-hosted gateway using CHROME_MCP_DEVICE_TOKEN
  --remote-scopes <list>  Remote capabilities (read is required; default: read,write,debug)
  --without-gateway       Remove the current gateway binding
  --restore-remote        Restore remote authorization previously revoked in Chrome
  --start-on-login        Register an optional macOS LaunchAgent
  --disable-start-on-login   Remove the macOS LaunchAgent for this configuration
  --rotate-pairing        Invalidate the previous extension and create a new pairing token
`;

type Status = { pid: number; extension: boolean; paused: boolean; gateway: boolean; sessions: number };
type SetupOptions = Partial<Record<'client' | 'port' | 'gateway' | 'scopes' | 'remote-scopes', string>> &
  Partial<Record<'json' | 'restore-remote' | 'rotate-pairing' | 'without-gateway' | 'start-on-login' | 'disable-start-on-login', boolean>>;

function parseSetupOptions(argv: string[]): SetupOptions {
  const values = new Set(['client', 'port', 'gateway', 'scopes', 'remote-scopes']);
  const booleans = new Set(['json', 'restore-remote', 'rotate-pairing', 'without-gateway', 'start-on-login', 'disable-start-on-login']);
  const result: Record<string, boolean | string> = {};
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    const key = flag.slice(2);
    if (!flag.startsWith('--') || Object.hasOwn(result, key)) throw new Error(`Invalid setup option: ${flag}`);
    if (booleans.has(key)) {
      result[key] = true;
    } else if (values.has(key) && argv[index + 1] && !argv[index + 1].startsWith('--')) {
      result[key] = argv[++index];
    } else {
      throw new Error(`Unknown setup option, or missing value: ${flag}`);
    }
  }
  return result as SetupOptions;
}

function parseScopes(raw?: string): Scope[] {
  if (raw === undefined) return [...scopes];
  const wanted = raw.split(',').map((value) => value.trim());
  if (!wanted.every((value) => scopes.includes(value as Scope))) {
    throw new Error('Choose one or more scopes from read,write,debug.');
  }
  if (!wanted.includes('read')) throw new Error('Include read in --scopes or --remote-scopes to allow opening a browser session.');
  return [...new Set(wanted)] as Scope[];
}

function labelFor(id: string): string {
  return ({ codex: 'Codex', 'claude-code': 'Claude Code' } as Record<string, string>)[id] ?? id;
}

async function rpc(config: Config, path: string, token: string, request?: Args, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`http://127.0.0.1:${config.port}/${path}`, {
    method: request ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      // Never reuse the old daemon's socket when probing a restart, including
      // upgrades from 0.1.0 which can briefly serve /status after /stop.
      ...(path === 'rpc' ? {} : { connection: 'close' }),
      ...(request ? { 'content-type': 'application/json' } : {}),
    },
    ...(request ? { body: JSON.stringify(request) } : {}),
    redirect: 'error',
    signal,
  });
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error('The local bridge returned an invalid response.');
  if (isRecord(body.error) && typeof body.error.code === 'string' && typeof body.error.message === 'string') {
    throw new BridgeError(body.error.code, body.error.message);
  }
  if (!response.ok || !Object.hasOwn(body, 'result')) throw new Error('The local bridge request failed.');
  return body.result;
}

async function status(config: Config): Promise<Status | undefined> {
  try {
    return await rpc(config, 'status', config.adminToken, undefined, AbortSignal.timeout(400)) as Status;
  } catch {
    return undefined;
  }
}

async function start(config: Config, executable = entrypoint): Promise<Status> {
  const existing = await status(config);
  if (existing) return existing;
  const child = spawn(process.execPath, [executable, 'foreground'], {
    // Do not keep the extracted installer directory open on Windows.
    cwd: home,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, CHROME_MCP_BRIDGE_HOME: home },
    windowsHide: true,
  });
  let launchFailed = false;
  child.once('error', () => { launchFailed = true; });
  child.unref();
  for (let attempt = 0; attempt < 30 && !launchFailed; attempt++) {
    const state = await status(config);
    if (state) return state;
    await sleep(100);
  }
  throw new Error(`Could not start the bridge on 127.0.0.1:${config.port}. Run foreground to inspect startup errors.`);
}

async function stop(config: Config): Promise<boolean> {
  if (!await status(config)) return false;
  await rpc(config, 'stop', config.adminToken, {}, AbortSignal.timeout(2_000));
  for (let index = 0; index < 15; index++) {
    if (!await status(config)) return true;
    await sleep(100);
  }
  throw new Error('The bridge did not stop in time.');
}

function configForClient(client: Client, executable = entrypoint) {
  return {
    command: process.execPath,
    args: [executable, 'mcp'],
    env: {
      CHROME_MCP_BRIDGE_HOME: home,
      CHROME_MCP_CLIENT_TOKEN: client.token,
    },
  };
}

function tomlClient(client: Client, executable = entrypoint): string {
  const config = configForClient(client, executable);
  return [
    '[mcp_servers.chrome-mcp-bridge]',
    `command = ${JSON.stringify(config.command)}`,
    `args = ${JSON.stringify(config.args)}`,
    '[mcp_servers.chrome-mcp-bridge.env]',
    ...Object.entries(config.env).map(([key, value]) => `${key} = ${JSON.stringify(value)}`),
  ].join('\n');
}

async function setup(argv: string[]) {
  const options = parseSetupOptions(argv);
  if (options.client !== undefined && !/^[a-z0-9][a-z0-9-]{0,39}$/u.test(options.client)) {
    throw new Error('Use a lowercase client ID with letters, numbers and dashes.');
  }
  if (options.scopes && !options.client) throw new Error('Provide a client ID when configuring scopes.');
  if (options['remote-scopes'] && !options.gateway) throw new Error('Provide a gateway URL when configuring remote scopes.');
  if (options.gateway && options['without-gateway']) throw new Error('Choose a gateway URL or remove the gateway binding.');
  if (options['start-on-login'] && options['disable-start-on-login']) {
    throw new Error('Choose whether to install or remove the login service.');
  }
  const changeLogin = options['start-on-login'] || options['disable-start-on-login'];
  if (changeLogin && process.platform !== 'darwin') {
    throw new Error('The login service option is available on macOS. Start the bridge manually on this system.');
  }
  const port = options.port === undefined ? defaultPort : Number(options.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a port between 1024 and 65535.');

  const config = editConfig((previous) => {
    if (previous && options.port && port !== previous.port) {
      throw new Error('The configured port cannot change. Use a separate CHROME_MCP_BRIDGE_HOME for a different port.');
    }
    const next = previous ?? makeConfig(port);
    const ids = options.client ? [options.client] : (previous ? [] : ['codex', 'claude-code']);
    for (const id of ids) {
      const existing = next.clients.find((client) => client.id === id);
      if (!existing) {
        next.clients.push({ id, label: labelFor(id), token: newToken(), scopes: parseScopes(options.scopes) });
      } else if (options.scopes) {
        existing.scopes = parseScopes(options.scopes);
      }
    }
    if (options.gateway) {
      const url = gatewayUrl(options.gateway);
      const provided = process.env.CHROME_MCP_DEVICE_TOKEN;
      const token = provided || (next.gateway?.url === url ? next.gateway.token : undefined);
      if (!token || token.length < 32 || token.length > 128 || !/^[A-Za-z0-9_-]+$/u.test(token)) {
        throw new Error('Set CHROME_MCP_DEVICE_TOKEN to the device credential generated by your gateway.');
      }
      next.gateway = { url, token, scopes: options['remote-scopes'] || !next.gateway
        ? parseScopes(options['remote-scopes']) : next.gateway.scopes };
    }
    if (options['without-gateway']) delete next.gateway;
    if (options['restore-remote']) {
      next.remoteDisabled = false;
      next.deniedRemote = [];
    }
    if (options['rotate-pairing']) {
      next.pairToken = newToken();
      delete next.extensionId;
    }
    return next;
  }, home);
  if (options['rotate-pairing']) await stop(config);
  if (changeLogin) {
    if (options['start-on-login']) await stop(config);
    try {
      await setLaunchAtLogin(Boolean(options['start-on-login']), process.execPath, entrypoint, home);
    } catch (error) {
      await start(config).catch(() => {});
      throw error;
    }
  }
  await start(config);

  const pairing = { port: config.port, token: config.pairToken };
  const clients = config.clients.filter(({ id }) => !options.client || options.client === id);
  const codex = clients.find(({ id }) => id === 'codex');
  const claudeCode = clients.find(({ id }) => id === 'claude-code');
  const output = {
    pairing,
    clients,
    ...(codex ? { codex: tomlClient(codex) } : {}),
    ...(claudeCode ? { claudeCode: { mcpServers: { 'chrome-mcp-bridge': configForClient(claudeCode) } } } : {}),
    clientConfigs: Object.fromEntries(clients.map((client) => [client.id, configForClient(client)])),
  };
  if (options.json) {
    console.log(JSON.stringify(output, null, 2));
    return;
  }
  console.log('Load the Chrome extension, open its popup and paste this pairing JSON:');
  console.log(JSON.stringify(pairing));
  if (output.codex) console.log('\nCodex configuration:\n' + output.codex);
  if (output.claudeCode) console.log('\nClaude Code configuration:\n' + JSON.stringify(output.claudeCode, null, 2));
  if (!codex && !claudeCode && clients.length) console.log('\nClient configuration:\n' + JSON.stringify(output.clientConfigs, null, 2));
  if (!clients.length) console.log('\nTo authorize a local client, run setup --client <id>.');
  console.log('\nKeep the pairing and client credentials private.');
}

async function install(argv: string[]) {
  const options = parseSetupOptions(argv);
  const clientId = options.client ?? 'codex';
  if (Object.keys(options).some(key => !['port', 'client'].includes(key)) ||
      !['codex', 'claude-code'].includes(clientId)) {
    throw new Error('Use install [--client codex|claude-code] [--port <port>]. Use setup for advanced options.');
  }
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Install Node.js 24 or newer first.');
  const port = options.port === undefined ? defaultPort : Number(options.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a port between 1024 and 65535.');

  const { updated, result, config } = installRelease(entrypoint, updated => {
    let result: ReturnType<typeof configureCodex> | undefined;
    const config = editConfig(previous => {
      if (previous && options.port && port !== previous.port) throw new Error('The configured port cannot change.');
      const next = previous ?? makeConfig(port);
      let client = next.clients.find(item => item.id === clientId);
      if (!client) {
        if (previous && !options.client) {
          throw new Error('Codex access is missing or was revoked. To explicitly authorize it, rerun install with --client codex.');
        }
        client = { id: clientId, label: labelFor(clientId), token: newToken(), scopes: [...scopes] };
        next.clients.push(client);
      }
      if (clientId === 'codex') result = configureCodex(tomlClient(client, installedCli));
      return next;
    }, home);
    return { updated, result, config };
  });
  if (result) {
    console.log(`Codex configuration ${result.changed ? 'saved' : 'already up to date'}: ${result.path}`);
    if (result.backup) console.log('Private backup: ' + result.backup);
  }
  if (updated) await stop(config);
  const state = await start(config, installedCli);
  console.log('Local helper running. Extension folder:');
  console.log(extensionFolder);
  if (!config.extensionId) {
    console.log('\n1. In Chrome open chrome://extensions, enable Developer mode and click Load unpacked.');
    console.log('2. Select the extension folder above. Open Chrome MCP Bridge from the puzzle icon.');
    console.log('3. Paste this private line into Setup string and click Pair browser:');
    console.log(JSON.stringify({ port: config.port, token: config.pairToken }));
  } else {
    console.log('Existing pairing kept. Use the original extension folder and click Reload in chrome://extensions after an update.');
    if (!state.extension) console.log('Open the paired Chrome profile and wait for Connected.');
  }
  console.log(clientId === 'codex'
    ? '\nOnce Connected, restart Codex. Try: Use Chrome MCP Bridge to open https://example.com and tell me its title.'
    : '\nFinish adding the server to Claude Code as shown in the installation guide.');
}

async function check(config: Config) {
  const running = await status(config);
  const codex = config.clients.find(({ id }) => id === 'codex');
  const ready = codex && (codexConfigured(tomlClient(codex)) || codexConfigured(tomlClient(codex, installedCli)));
  console.log('Helper: ' + (running ? 'running' : 'stopped — run restart.'));
  console.log('Chrome: ' + (!running ? 'unknown until the helper starts.'
    : !running.extension ? 'offline — open the paired profile or finish pairing in the extension.'
    : running.paused ? 'paused — click Resume control in the extension when ready.'
    : 'connected'));
  console.log('Codex: ' + (ready ? 'configuration matches' : !codex ? 'not authorized' : 'configuration missing or changed — rerun the install command.'));
  if (config.gateway && !config.remoteDisabled) console.log('Gateway: ' + (running?.gateway ? 'connected' : 'offline'));
  if (running?.extension && !running.paused && ready) {
    console.log('Ready for local Codex. Try asking for the title of https://example.com in a new Chrome tab.');
  } else {
    process.exitCode = 1;
  }
}

async function main(argv: string[]) {
  const [command, ...args] = argv;
  if (command === 'install') return install(args);
  if (command === 'setup') return setup(args);
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    console.log(help);
    return;
  }
  if (!['doctor', 'check', 'restart', 'start', 'stop', 'mcp', 'foreground'].includes(command) || args.length) {
    throw new Error('Unknown command or arguments. Run with --help.');
  }
  let config: Config;
  try {
    config = readConfig(home);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error('Run the installation command in the setup guide first.');
  }
  if (command === 'foreground') {
    await runBroker(home);
  } else if (command === 'check') {
    await check(config);
  } else if (command === 'restart' || command === 'start') {
    if (command === 'restart') await stop(config);
    const running = await start(config);
    console.log(`Bridge running on 127.0.0.1:${config.port} (PID ${running.pid}).`);
    if (command === 'restart') console.log('Allow Chrome a few seconds to reconnect. Open a new session and reassign any existing tabs.');
  } else if (command === 'stop') {
    console.log(await stop(config) ? 'Bridge stopped.' : 'Bridge is already stopped.');
  } else if (command === 'doctor') {
    const running = await status(config);
    console.log(JSON.stringify({
      config: home,
      port: config.port,
      bridge: Boolean(running),
      chrome: running?.extension ?? false,
      paused: running?.paused ?? true,
      gatewayConfigured: Boolean(config.gateway && !config.remoteDisabled),
      gateway: running?.gateway ?? false,
      clients: config.clients.map(({ id, scopes }) => ({ id, scopes })),
    }, null, 2));
    if (!running || !running.extension || (config.gateway && !config.remoteDisabled && !running.gateway)) {
      process.exitCode = 1;
    }
  } else {
    const token = process.env.CHROME_MCP_CLIENT_TOKEN;
    if (!token || !config.clients.some((client) => tokenMatches(token, client.token))) {
      throw new Error('Set CHROME_MCP_CLIENT_TOKEN from this client’s generated setup configuration.');
    }
    await start(config);
    serveStdio(() => createToolServer(async (tool, args, signal) => {
      try {
        return await rpc(config, 'rpc', token, { tool, args }, signal);
      } catch (error) {
        if (error instanceof BridgeError || signal.aborted) throw error;
        if (parseToolCall(tool, args).mutation) {
          throw new BridgeError('outcome_unknown', 'The bridge disconnected during this operation. Inspect the page before retrying.');
        }
        try {
          await start(config);
          return await rpc(config, 'rpc', token, { tool, args }, signal);
        } catch (retryError) {
          if (retryError instanceof BridgeError || signal.aborted) throw retryError;
          throw new BridgeError('bridge_offline', 'Start the local bridge again and check the extension.');
        }
      }
    }));
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Bridge failed to start.');
  process.exitCode = 1;
});
