import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse, type TomlTable } from 'smol-toml';

const serverId = 'chrome-mcp-bridge';
const environment = ['CHROME_MCP_BRIDGE_HOME', 'CHROME_MCP_CLIENT_TOKEN'];
const conflict = () => new Error('Cannot safely update the existing Chrome MCP Bridge settings. Review the chrome-mcp-bridge entry in Codex config.toml and retry.');

function configPath(directory?: string) {
  return resolve(directory || process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml');
}

function readConfig(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new Error('Codex config.toml must be a regular file without links. Configure Codex manually.');
  }
  const bytes = readFileSync(path);
  if (!isUtf8(bytes)) throw new Error('Save Codex config.toml as UTF-8 and retry.');
  return bytes.toString('utf8');
}

function document(text: string) {
  try {
    return parse(text, { integersAsBigInt: 'asNeeded' });
  } catch {
    // TOML errors can include arbitrary source lines, including private values.
    throw new Error('Could not parse Codex config.toml. Check the TOML syntax and duplicate keys, then retry.');
  }
}

function table(value: unknown): TomlTable {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value instanceof Date) throw conflict();
  return value as TomlTable;
}

function settings(servers: TomlTable) {
  const server = table(servers[serverId]);
  if (server.enabled === false) throw new Error('Chrome MCP Bridge is disabled in Codex config.toml. Enable it there first or leave it disabled.');
  if ((server.enabled !== undefined && server.enabled !== true) || server.url !== undefined ||
      typeof server.command !== 'string' || !Array.isArray(server.args) || server.args.length !== 2 ||
      typeof server.args[0] !== 'string' || server.args[1] !== 'mcp') throw conflict();
  const env = table(server.env);
  if (!environment.every(key => typeof env[key] === 'string')) throw conflict();
  return { server, env };
}

export function codexConfigured(block: string, directory?: string): boolean {
  try {
    const current = settings(table(document(readConfig(configPath(directory)) ?? '').mcp_servers));
    const wanted = settings(table(document(block).mcp_servers));
    return current.server.command === wanted.server.command && isDeepStrictEqual(current.server.args, wanted.server.args)
      && environment.every(key => current.env[key] === wanted.env[key]);
  } catch {
    return false;
  }
}

function merged(source: string, block: string) {
  const expected = document(source);
  const template = table(document(block).mcp_servers);
  const wanted = settings(template);
  const servers = expected.mcp_servers === undefined ? undefined : table(expected.mcp_servers);
  let result: string;

  if (!servers || !Object.hasOwn(servers, serverId)) {
    if (servers) servers[serverId] = wanted.server;
    else expected.mcp_servers = template;
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const separator = !source ? '' : source.endsWith('\n') ? eol : eol + eol;
    result = source + separator + block.trim().replace(/\r?\n/gu, eol) + eol;
  } else {
    // Patch only single-line assignments written by the old setup. Keep comments,
    // custom options, credentials for other servers, and line endings verbatim.
    const current = settings(servers);
    const changes = new Map<string, string>();
    for (const [before, after, keys] of [
      [current.server, wanted.server, ['command', 'args']],
      [current.env, wanted.env, environment],
    ] as const) {
      for (const key of keys) {
        if (isDeepStrictEqual(before[key], after[key])) continue;
        changes.set(key, JSON.stringify(after[key]));
        before[key] = after[key];
      }
    }
    if (!changes.size) return source;
    let section: 'server' | 'env' | undefined;
    result = source.replace(/^[^\r\n]+/gmu, line => {
      if (line.trimStart().startsWith('[')) {
        const header = /^\s*\[\s*mcp_servers\s*\.\s*(?:chrome-mcp-bridge|"chrome-mcp-bridge"|'chrome-mcp-bridge')(?:\s*\.\s*(env))?\s*\]\s*(?:#.*)?$/u.exec(line);
        section = !header ? undefined : header[1] ? 'env' : 'server';
      }
      if (!section) return line;
      // A hash inside a quoted path belongs to the value, not the comment.
      const assignment = /^(\s*(\w+)\s*=\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^'"#])+?(\s*(?:#.*)?)$/u.exec(line);
      if (!assignment) return line;
      const [, prefix, key, suffix] = assignment;
      if (!changes.has(key) || environment.includes(key) !== (section === 'env')) return line;
      return prefix + changes.get(key) + suffix;
    });
  }
  // The full document must decode to exactly the expected tree. This also catches
  // apparent headers in multiline strings and unsupported inline/nested tables.
  if (!isDeepStrictEqual(document(result), expected)) throw conflict();
  return result;
}

export function configureCodex(block: string, directory?: string): { path: string; backup?: string; changed: boolean } {
  const path = configPath(directory);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const lockPath = path + '.chrome-mcp-bridge.lock';
  const stem = path + '.chrome-mcp-bridge-' + Date.now() + '-' + randomUUID();
  const temporary = stem + '.tmp';
  let lock: number;
  try {
    lock = openSync(lockPath, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error('Another setup has locked Codex config.toml. Wait for it to finish and retry.');
  }
  try {
    const original = readConfig(path);
    const next = merged(original ?? '', block);
    if (next === original) return { path, changed: false };
    const options = { mode: 0o600, flag: 'wx', flush: true };
    writeFileSync(temporary, next, options);
    let backup: string | undefined;
    if (original !== undefined) {
      backup = stem + '.bak';
      writeFileSync(backup, original, options);
    }
    if (readConfig(path) !== original) throw new Error('Codex config.toml changed during setup. Close your editor and retry.');
    renameSync(temporary, path);
    return { path, backup, changed: true };
  } finally {
    closeSync(lock);
    rmSync(lockPath, { force: true });
    rmSync(temporary, { force: true });
  }
}
