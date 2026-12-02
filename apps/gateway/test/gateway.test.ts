import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { WebSocket } from 'ws';
import { createServer } from 'node:http';
import { createGateway } from '../src/app.js';
import { DeviceBridge } from '../src/device.js';
import { hashPassword, validateConfig, verifyPassword, type GatewayConfig } from '../src/config.js';
import { openStore } from '../src/storage.js';

const password = 'test owner password with enough entropy';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config: GatewayConfig = validateConfig({
  publicOrigin: 'https://gateway.example', owner: { id: 'owner-test', passwordHash: hashPassword(password) },
  deviceToken: randomBytes(32).toString('hex'), cookieKeys: [randomBytes(32).toString('hex')],
  jwks: { keys: [{ ...privateKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig', alg: 'RS256' }] },
  clients: [
    { id: 'chatgpt', secret: randomBytes(32).toString('hex'), redirects: ['https://chatgpt.example/callback'] },
    { id: 'claude', secret: randomBytes(32).toString('hex'), redirects: ['https://claude.example/callback'] },
  ],
});

async function start(db: string) {
  const gateway = createGateway(config, db);
  gateway.server.listen(0, '127.0.0.1');
  await once(gateway.server, 'listening');
  const address = gateway.server.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  const base = `http://127.0.0.1:${address.port}`;
  const jar = new Map<string, string>();
  async function request(path: string, init: RequestInit = {}) {
    const url = new URL(path, config.publicOrigin);
    const res = await new Promise<Response>((resolve, reject) => {
      const req = httpRequest(`${base}${url.pathname}${url.search}`, {
      method: init.method ?? 'GET', headers: {
        host: 'gateway.example', 'x-forwarded-proto': 'https', cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; '),
        ...Object.fromEntries(new Headers(init.headers).entries()),
      } }, incoming => {
        const chunks: Buffer[] = [];
        incoming.on('data', chunk => chunks.push(chunk));
        incoming.on('end', () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (Array.isArray(value)) for (const item of value) headers.append(name, item);
            else if (value !== undefined) headers.set(name, value);
          }
          resolve(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers }));
        });
      });
      req.on('error', reject); if (init.body) req.write(String(init.body)); req.end();
    });
    for (const cookie of res.headers.getSetCookie()) { const pair = cookie.split(';')[0]; const at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
    return res;
  }
  const post = (path: string, body: Record<string, string>) => request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(!path.startsWith('/oauth/') ? { origin: config.publicOrigin } : {}) }, body: new URLSearchParams(body) });
  async function authorize(clientId: 'chatgpt' | 'claude') {
    const client = config.clients.find(c => c.id === clientId)!;
    const verifier = randomBytes(32).toString('base64url');
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: client.redirects[0], response_type: 'code', scope: 'openid offline_access browser', resource: `${config.publicOrigin}/mcp`, state: 'test-state', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    let res = await request(`/oauth/auth?${params}`);
    let code = '';
    for (let step = 0; step < 12; step++) {
      const location = res.headers.get('location');
      if (location?.startsWith(client.redirects[0])) {
        const redirected = new URL(location);
        assert.equal(redirected.searchParams.get('error'), null, location);
        assert.equal(redirected.searchParams.get('iss'), `${config.publicOrigin}/oauth`);
        code = redirected.searchParams.get('code') ?? ''; break;
      }
      assert.ok(location, `Expected redirect: ${res.status} ${await res.text()}`);
      res = await request(location);
      if (res.status === 200 && new URL(location, config.publicOrigin).pathname.startsWith('/interaction/')) {
        const body = await res.text();
        const csrf = body.match(/name="csrf" value="([^"]+)"/)?.[1];
        assert.ok(csrf, body);
        res = await post(location, body.includes('name="password"') ? { csrf, action: 'login', password } : { csrf, action: 'approve' });
      }
    }
    assert.ok(code, 'Authorization code issued');
    const tokenResponse = await post('/oauth/token', { grant_type: 'authorization_code', code, client_id: clientId, client_secret: client.secret, redirect_uri: client.redirects[0], code_verifier: verifier, resource: `${config.publicOrigin}/mcp` });
    const tokens = await tokenResponse.json() as { access_token: string; refresh_token: string; error?: string };
    assert.equal(tokenResponse.status, 200, JSON.stringify(tokens));
    return tokens;
  }
  return { gateway, base, request, post, authorize };
}

test('password hashing and exact redirect validation', () => {
  assert.ok(verifyPassword(password, config.owner.passwordHash));
  assert.equal(verifyPassword('wrong', config.owner.passwordHash), false);
  assert.throws(() => validateConfig({ ...config, clients: [{ ...config.clients[0], redirects: ['https://example.com/*'] }, config.clients[1]] }));
});

test('setup rejects unusable owner passwords and incomplete device credentials', () => {
  assert.throws(() => hashPassword('a'.repeat(1025)), /1024/);
  assert.throws(() => validateConfig({ ...config, deviceToken: undefined } as unknown as GatewayConfig), /[Ss]ecret/);
  assert.throws(() => validateConfig({ ...config, cookieKeys: [undefined] } as unknown as GatewayConfig), /[Ss]ecret/);
  assert.throws(() => validateConfig({ ...config, owner: { ...config.owner, passwordHash: 'scrypt$broken' } }), /owner/i);
});

test('SQLite persists grants, rejects concurrent code consumption, and revokes all related tokens', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-store-'));
  const path = join(dir, 'store.sqlite');
  let store = openStore(path);
  try {
    const adapter = new store.Adapter('AuthorizationCode');
    await adapter.upsert('code', { grantId: 'grant', clientId: 'chatgpt' }, 600);
    await new store.Adapter('Grant').upsert('grant', { clientId: 'chatgpt' }, 600);
    const consumed = await Promise.allSettled([adapter.consume('code'), adapter.consume('code')]);
    assert.equal(consumed.filter(r => r.status === 'fulfilled').length, 1);
    store.close(); store = openStore(path);
    assert.ok((await new store.Adapter('AuthorizationCode').find('code'))?.consumed);
    store.revokeClient('chatgpt');
    assert.equal(await new store.Adapter('AuthorizationCode').find('code'), undefined);
    assert.equal(await new store.Adapter('Grant').find('grant'), undefined);
    const replay = new store.Adapter('ReplayDetection');
    await replay.upsert('nonce', {}, 600);
    await assert.rejects(replay.upsert('nonce', {}, 600));
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('OAuth code + PKCE, isolated clients, refresh, immediate revoke and restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-oauth-'));
  const path = join(dir, 'store.sqlite');
  let ctx = await start(path);
  try {
    const discovery = await ctx.request('/.well-known/oauth-authorization-server/oauth');
    assert.equal(discovery.status, 200);
    const metadata = await discovery.json() as Record<string, unknown>;
    assert.equal(metadata.issuer, `${config.publicOrigin}/oauth`);
    assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(metadata.token_endpoint_auth_methods_supported, ['client_secret_post']);
    assert.equal(metadata.authorization_response_iss_parameter_supported, true);
    const first = await ctx.authorize('chatgpt');
    const second = await ctx.authorize('claude');
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${first.access_token}`)).principal, 'oauth:chatgpt:owner-test');
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${second.access_token}`)).principal, 'oauth:claude:owner-test');
    await ctx.gateway.close(); ctx = await start(path);
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${first.access_token}`)).label, 'ChatGPT');
    const refreshed = await ctx.post('/oauth/token', { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: 'chatgpt', client_secret: config.clients[0].secret, resource: `${config.publicOrigin}/mcp` });
    assert.equal(refreshed.status, 200, await refreshed.clone().text());
    const refreshedTokens = await refreshed.json() as { access_token: string; refresh_token: string };
    assert.notEqual(refreshedTokens.refresh_token, first.refresh_token);
    const replay = await ctx.post('/oauth/token', { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: 'chatgpt', client_secret: config.clients[0].secret, resource: `${config.publicOrigin}/mcp` });
    assert.equal(replay.status, 400);
    await assert.rejects(ctx.gateway.oauth.authenticate(`Bearer ${refreshedTokens.access_token}`));
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${second.access_token}`)).label, 'Claude');
    const login = await ctx.post('/admin/login', { password });
    assert.equal(login.status, 303);
    const admin = await ctx.request('/admin');
    const form = await admin.text();
    const csrf = form.match(/name="csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf);
    const revoked = await ctx.post('/admin/revoke', { client: 'claude', csrf });
    assert.equal(revoked.status, 303);
    await assert.rejects(ctx.gateway.oauth.authenticate(`Bearer ${second.access_token}`));
  } finally { await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('MCP discovery is public, calls require OAuth, and device identity is server-derived', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-mcp-'));
  const ctx = await start(join(dir, 'store.sqlite'));
  let ws: WebSocket | undefined;
  try {
    const rpc = (method: string, params: object = {}, token?: string) => ctx.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const denied = await rpc('tools/call', { name: 'session_open', arguments: {} });
    assert.equal(denied.status, 401);
    assert.match(denied.headers.get('www-authenticate')!, /resource_metadata/);
    const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
    assert.equal(init.status, 200, await init.clone().text());
    const list = await rpc('tools/list');
    assert.equal(list.status, 200, await list.clone().text());
    assert.match(await list.text(), /session_open/);
    const modern = await ctx.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'server/discover' }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'server/discover', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } } }) });
    assert.equal(modern.status, 200, await modern.clone().text());
    assert.match(await modern.text(), /2026-07-28/);
    const tokens = await ctx.authorize('claude');
    ws = new WebSocket(`${ctx.base.replace('http:', 'ws:')}/device`, { headers: { authorization: `Bearer ${config.deviceToken}` } });
    await once(ws, 'open');
    ws.on('message', data => {
      const request = JSON.parse(data.toString());
      if (request.type !== 'request') return;
      assert.equal(request.principal, 'oauth:claude:owner-test');
      assert.equal(request.label, 'Claude');
      ws!.send(JSON.stringify({ type: 'response', id: request.id, result: { sessionId: 'session-from-test-device' } }));
    });
    const called = await rpc('tools/call', { name: 'session_open', arguments: {} }, tokens.access_token);
    assert.equal(called.status, 200, await called.clone().text());
    assert.match(await called.text(), /session-from-test-device/);
    const invalidWs = new WebSocket(`${ctx.base.replace('http:', 'ws:')}/device`, { headers: { authorization: 'Bearer wrong' } });
    const [error] = await once(invalidWs, 'error');
    assert.match(error.message, /401/);
  } finally { ws?.terminate(); await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('rejects bad PKCE and foreign resources; admin mutations need an authenticated owner session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-reject-'));
  const ctx = await start(join(dir, 'store.sqlite'));
  try {
    const common = { client_id: 'chatgpt', redirect_uri: config.clients[0].redirects[0], response_type: 'code', scope: 'browser' };
    for (const extra of [{ resource: `${config.publicOrigin}/mcp` }, { resource: 'https://foreign.example/mcp', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' }]) {
      const res = await ctx.request(`/oauth/auth?${new URLSearchParams({ ...common, ...extra })}`);
      const location = res.headers.get('location') ?? '';
      assert.ok(res.status >= 400 || new URL(location, config.publicOrigin).searchParams.has('error'));
    }
    const revoke = await ctx.post('/admin/revoke', { client: 'claude', csrf: 'wrong' });
    assert.equal(revoke.status, 403);
    const badRedirect = await ctx.request(`/oauth/auth?${new URLSearchParams({ ...common, redirect_uri: 'https://evil.example/callback' })}`);
    assert.equal(badRedirect.status, 400);
    assert.equal(badRedirect.headers.get('location'), null);
    const badOrigin = await ctx.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    assert.equal(badOrigin.status, 403);
    const metadata = await ctx.request('/.well-known/oauth-protected-resource/mcp');
    assert.equal((await metadata.json() as { resource: string }).resource, `${config.publicOrigin}/mcp`);
  } finally { await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('device disconnect marks mutation outcome unknown; pending limits, cancellation and reconnect do not replay', async () => {
  const server = createServer();
  const device = new DeviceBridge(server, config.deviceToken, 5000, 1);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  const url = `ws://127.0.0.1:${address.port}/device`;
  let ws = new WebSocket(url, { headers: { authorization: `Bearer ${config.deviceToken}` } });
  try {
    await once(ws, 'open');
    const message = once(ws, 'message');
    const mutation = device.dispatch('owner-a', 'A', 'browser_open', { sessionId: 'session-1234567890', url: 'https://example.com' }, new AbortController().signal);
    const outcome = assert.rejects(mutation, (e: unknown) => !!e && typeof e === 'object' && 'code' in e && e.code === 'outcome_unknown');
    await message;
    await assert.rejects(device.dispatch('owner-b', 'B', 'session_open', {}, new AbortController().signal), (e: unknown) => !!e && typeof e === 'object' && 'code' in e && e.code === 'busy');
    ws.terminate(); await outcome;
    ws = new WebSocket(url, { headers: { authorization: `Bearer ${config.deviceToken}` } });
    await once(ws, 'open');
    const seen: { type: string; id: string }[] = [];
    ws.on('message', raw => seen.push(JSON.parse(raw.toString())));
    const controller = new AbortController();
    const arrived = once(ws, 'message');
    const read = device.dispatch('owner-b', 'B', 'session_open', {}, controller.signal);
    const cancelled = assert.rejects(read, (e: unknown) => !!e && typeof e === 'object' && 'code' in e && e.code === 'cancelled');
    await arrived;
    const cancellation = once(ws, 'message'); controller.abort(); await cancelled; await cancellation;
    assert.deepEqual(seen.map(m => m.type), ['request', 'cancel']);
    assert.equal(seen[0].id, seen[1].id);
  } finally { ws.terminate(); device.close(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('OAuth token revocation cancels in-flight browser operations without affecting the other client', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-revocation-'));
  const ctx = await start(join(dir, 'store.sqlite'));
  const ws = new WebSocket(`${ctx.base.replace('http:', 'ws:')}/device`, { headers: { authorization: `Bearer ${config.deviceToken}` } });
  try {
    await once(ws, 'open');
    const chatgpt = await ctx.authorize('chatgpt');
    const claude = await ctx.authorize('claude');
    const rpc = (token: string, name: string, args: object) => ctx.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name, arguments: args } }) });
    const sent = once(ws, 'message');
    const pending = rpc(chatgpt.access_token, 'browser_open', { sessionId: 'test-session-123456', url: 'https://example.com' });
    const [wire] = await sent;
    const operation = JSON.parse(wire.toString());
    const otherSent = once(ws, 'message');
    const otherPending = rpc(claude.access_token, 'browser_tabs', { sessionId: 'test-session-654321' });
    const [otherWire] = await otherSent;
    const otherOperation = JSON.parse(otherWire.toString());
    const foreignRevocation = await ctx.post('/oauth/token/revocation', { token: chatgpt.refresh_token, token_type_hint: 'refresh_token', client_id: 'claude', client_secret: config.clients[1].secret });
    assert.equal(foreignRevocation.status, 200);
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${chatgpt.access_token}`)).label, 'ChatGPT');
    const revoked = await ctx.post('/oauth/token/revocation', { token: chatgpt.refresh_token, token_type_hint: 'refresh_token', client_id: 'chatgpt', client_secret: config.clients[0].secret });
    assert.equal(revoked.status, 200);
    // A late device result after revocation must not become a reported success.
    ws.send(JSON.stringify({ type: 'response', id: operation.id, result: { tabId: 123 } }));
    ws.send(JSON.stringify({ type: 'response', id: otherOperation.id, result: { tabs: [456] } }));
    assert.match(await (await pending).text(), /outcome_unknown/);
    assert.match(await (await otherPending).text(), /456/);
    await assert.rejects(ctx.gateway.oauth.authenticate(`Bearer ${chatgpt.access_token}`));
    assert.equal((await ctx.gateway.oauth.authenticate(`Bearer ${claude.access_token}`)).label, 'Claude');
  } finally { ws.terminate(); await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('access-token revocation and refresh replay also cancel only their active client', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-revoke-variants-'));
  const ctx = await start(join(dir, 'store.sqlite'));
  const ws = new WebSocket(`${ctx.base.replace('http:', 'ws:')}/device`, { headers: { authorization: `Bearer ${config.deviceToken}` } });
  try {
    await once(ws, 'open');
    for (const mode of ['access-token', 'refresh-replay']) {
      const tokens = await ctx.authorize('chatgpt');
      if (mode === 'refresh-replay') {
        const rotate = await ctx.post('/oauth/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: 'chatgpt', client_secret: config.clients[0].secret, resource: `${config.publicOrigin}/mcp` });
        assert.equal(rotate.status, 200);
      }
      const sent = once(ws, 'message', { signal: AbortSignal.timeout(2000) });
      const pending = ctx.gateway.device.dispatch('oauth:chatgpt:owner-test', 'ChatGPT', 'browser_open', { sessionId: 'test-session-123456', url: 'https://example.com' }, new AbortController().signal);
      const rejection = assert.rejects(pending, (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'outcome_unknown');
      const [wire] = await sent;
      const id = JSON.parse(wire.toString()).id;
      const cancelled = once(ws, 'message', { signal: AbortSignal.timeout(2000) });
      const response = mode === 'access-token'
        ? await ctx.post('/oauth/token/revocation', { token: tokens.access_token, token_type_hint: 'access_token', client_id: 'chatgpt', client_secret: config.clients[0].secret })
        : await ctx.post('/oauth/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: 'chatgpt', client_secret: config.clients[0].secret, resource: `${config.publicOrigin}/mcp` });
      assert.equal(response.status, mode === 'access-token' ? 200 : 400);
      await rejection;
      const [cancelWire] = await cancelled;
      assert.deepEqual(JSON.parse(cancelWire.toString()), { type: 'cancel', id });
    }
  } finally { ws.terminate(); await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('closing an MCP HTTP request forwards cancellation to the device', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-http-cancel-'));
  const ctx = await start(join(dir, 'store.sqlite'));
  const ws = new WebSocket(`${ctx.base.replace('http:', 'ws:')}/device`, { headers: { authorization: `Bearer ${config.deviceToken}` } });
  let outgoing: ReturnType<typeof httpRequest> | undefined;
  try {
    await once(ws, 'open');
    const tokens = await ctx.authorize('chatgpt');
    const sent = once(ws, 'message', { signal: AbortSignal.timeout(2000) });
    outgoing = httpRequest(`${ctx.base}/mcp`, { method: 'POST', headers: { host: 'gateway.example', 'x-forwarded-proto': 'https', 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tokens.access_token}` } });
    outgoing.on('error', () => {});
    outgoing.end(JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'browser_wait', arguments: { sessionId: 'test-session-123456', tabId: 1, timeoutMs: 15000 } } }));
    const [wire] = await sent;
    const operation = JSON.parse(wire.toString());
    const cancelled = once(ws, 'message', { signal: AbortSignal.timeout(2000) });
    outgoing.destroy();
    const [cancelWire] = await cancelled;
    assert.deepEqual(JSON.parse(cancelWire.toString()), { type: 'cancel', id: operation.id });
  } finally { outgoing?.destroy(); ws.terminate(); await ctx.gateway.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a malformed correlated device response cannot report a successful browser mutation', async () => {
  const server = createServer();
  const bridge = new DeviceBridge(server, config.deviceToken, 1000);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/device`, { headers: { authorization: `Bearer ${config.deviceToken}` } });
  try {
    await once(ws, 'open');
    ws.on('message', data => {
      const request = JSON.parse(data.toString());
      if (request.type === 'request') ws.send(JSON.stringify({ type: 'response', id: request.id }));
    });
    await assert.rejects(bridge.dispatch('owner', 'Owner', 'browser_open', { sessionId: 'test-session-123456', url: 'https://example.com' }, new AbortController().signal), (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'outcome_unknown');
  } finally { ws.terminate(); bridge.close(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
