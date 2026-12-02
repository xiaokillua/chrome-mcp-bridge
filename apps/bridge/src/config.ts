import { randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const scopes = ['read', 'write', 'debug'] as const;
export type Scope = typeof scopes[number];

export type Client = {
  id: string;
  label: string;
  token: string;
  scopes: Scope[];
};

export type GatewayConfig = { url: string; token: string; scopes: Scope[] };

export type Config = {
  version: 1;
  port: number;
  pairToken: string;
  extensionId?: string;
  adminToken: string;
  clients: Client[];
  gateway?: GatewayConfig;
  deniedRemote: string[];
  remoteDisabled?: boolean;
};

export function configHome(): string {
  return resolve(process.env.CHROME_MCP_BRIDGE_HOME || join(homedir(), '.chrome-mcp-bridge'));
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function validToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(value);
}

export function tokenMatches(candidate: unknown, token: string): boolean {
  if (typeof candidate !== 'string' || candidate.length !== token.length) return false;
  const encoded = Buffer.from(candidate);
  const expected = Buffer.from(token);
  return encoded.length === expected.length && timingSafeEqual(encoded, expected);
}

export function makeConfig(port: number): Config {
  return {
    version: 1,
    port,
    pairToken: newToken(),
    adminToken: newToken(),
    clients: [],
    deniedRemote: [],
  };
}

export function readConfig(directory = configHome()): Config {
  const config = JSON.parse(readFileSync(join(directory, 'config.json'), 'utf8')) as Config;
  if (config.version !== 1 || !Number.isInteger(config.port) ||
      config.port < 1024 || config.port > 65535 || !validToken(config.pairToken) ||
      !validToken(config.adminToken) || !Array.isArray(config.clients) ||
      !Array.isArray(config.deniedRemote)) {
    throw new Error('Bridge configuration is invalid. Run setup with a new configuration directory.');
  }
  return config;
}

export function editConfig(
  update: (current: Config | undefined) => Config,
  directory = configHome(),
): Config {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lockPath = join(directory, 'config.lock');
  let lock: number;
  try {
    lock = openSync(lockPath, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error('The bridge configuration is locked. Stop any active setup before trying again.');
  }
  const target = join(directory, 'config.json');
  const temporary = join(directory, `config-${newToken()}.tmp`);
  try {
    let current: Config | undefined;
    try {
      current = readConfig(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const next = update(current);
    writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, target);
    return next;
  } finally {
    rmSync(temporary, { force: true });
    closeSync(lock);
    rmSync(lockPath, { force: true });
  }
}

export function gatewayUrl(raw: string): string {
  const endpoint = new URL(raw);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash ||
      (endpoint.pathname !== '/' && endpoint.pathname !== '/device')) {
    throw new Error('Use the gateway HTTPS origin, such as https://bridge.example.com.');
  }
  endpoint.protocol = 'wss:';
  endpoint.pathname = '/device';
  return endpoint.href;
}
