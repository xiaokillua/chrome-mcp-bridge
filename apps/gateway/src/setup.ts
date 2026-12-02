import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { hashPassword, validateConfig, type GatewayConfig } from './config.js';

const secret = () => randomBytes(32).toString('base64url');
const publicOrigin = process.env.GATEWAY_PUBLIC_ORIGIN;
const chatgptRedirects = process.env.CHATGPT_REDIRECT_URIS;
const claudeRedirects = process.env.CLAUDE_REDIRECT_URIS;
if (!publicOrigin || !chatgptRedirects || !claudeRedirects) {
  console.error('Set GATEWAY_PUBLIC_ORIGIN, CHATGPT_REDIRECT_URIS, and CLAUDE_REDIRECT_URIS. Redirect lists are comma-separated exact HTTPS URLs shown by each client.');
  process.exitCode = 1;
} else {
  const path = resolve(process.env.GATEWAY_CONFIG ?? `${homedir()}/.config/chrome-mcp-bridge/gateway/config.json`);
  const password = process.env.GATEWAY_OWNER_PASSWORD ?? secret();
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...privateKey.export({ format: 'jwk' }), kid: randomUUID(), alg: 'RS256', use: 'sig' };
  const config: GatewayConfig = validateConfig({
    publicOrigin, owner: { id: randomUUID(), passwordHash: hashPassword(password) },
    deviceToken: secret(), cookieKeys: [secret(), secret()], jwks: { keys: [key] },
    clients: [
      { id: 'chatgpt', secret: secret(), redirects: chatgptRedirects.split(',').map(s => s.trim()) },
      { id: 'claude', secret: secret(), redirects: claudeRedirects.split(',').map(s => s.trim()) },
    ],
  });
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  console.log(`Created ${path}. Keep this file outside the repository and back it up securely.`);
  if (!process.env.GATEWAY_OWNER_PASSWORD) console.log(`Owner password (shown once): ${password}`);
  console.log(`MCP URL: ${publicOrigin}/mcp`);
  for (const client of config.clients) console.log(`${client.id}: client ID ${client.id}; client secret ${client.secret}`);
  console.log(`Device URL: ${publicOrigin.replace('https:', 'wss:')}/device\nDevice token: ${config.deviceToken}`);
}
