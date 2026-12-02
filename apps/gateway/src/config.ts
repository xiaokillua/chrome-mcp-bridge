import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface GatewayConfig {
  publicOrigin: string;
  owner: { id: string; passwordHash: string };
  deviceToken: string;
  cookieKeys: string[];
  jwks: { keys: Record<string, unknown>[] };
  clients: { id: 'chatgpt' | 'claude'; secret: string; redirects: string[] }[];
}

export function hashPassword(password: string): string {
  if (password.length < 16) throw new Error('Owner password must contain at least 16 characters');
  if (password.length > 1024) throw new Error('Owner password must contain at most 1024 characters');
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password: string, encoded: string): boolean {
  const [algorithm, salt, expected] = encoded.split('$');
  if (algorithm !== 'scrypt' || !salt || !expected || !/^[a-f0-9]{128}$/.test(expected)) return false;
  if (password.length > 1024) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, 'hex'));
}

export function secureEqual(actual: string, expected: string): boolean {
  return timingSafeEqual(createHash('sha256').update(actual).digest(), createHash('sha256').update(expected).digest());
}

export function validateConfig(config: GatewayConfig): GatewayConfig {
  const origin = new URL(config.publicOrigin);
  if (origin.protocol !== 'https:' || origin.origin !== config.publicOrigin || origin.username || origin.password) {
    throw new Error('publicOrigin must be an HTTPS origin without path, query, or credentials');
  }
  if (!config.owner?.id || typeof config.owner.passwordHash !== 'string' || !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(config.owner.passwordHash)) throw new Error('Invalid owner configuration');
  if (typeof config.deviceToken !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(config.deviceToken)
    || !Array.isArray(config.cookieKeys) || !config.cookieKeys.length
    || config.cookieKeys.some(key => typeof key !== 'string' || key.length < 32)) throw new Error('Secrets are missing or invalid');
  if (!config.jwks?.keys?.length) throw new Error('Persistent signing keys are required');
  if (config.clients?.length !== 2 || new Set(config.clients.map(c => c.id)).size !== 2) throw new Error('Configure both OAuth clients');
  for (const client of config.clients) {
    if (!['chatgpt', 'claude'].includes(client.id) || client.secret.length < 32 || !client.redirects.length) throw new Error('Invalid OAuth client');
    for (const redirect of client.redirects) {
      const url = new URL(redirect);
      if (url.protocol !== 'https:' || url.hash || url.username || url.password || redirect.includes('*')) throw new Error('OAuth redirects must be exact HTTPS URLs');
    }
  }
  return config;
}

export function loadConfig(path: string): GatewayConfig {
  return validateConfig(JSON.parse(readFileSync(path, 'utf8')) as GatewayConfig);
}
