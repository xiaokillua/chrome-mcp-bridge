import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { request } from 'playwright';
import { createGateway } from '../apps/gateway/dist/app.js';
import { hashPassword } from '../apps/gateway/dist/config.js';

const random = () => randomBytes(32).toString('base64url');

export async function createRemoteFixture(directory) {
  const key = join(directory, 'https.key');
  const certificate = join(directory, 'https.pem');
  const opensslConfig = join(directory, 'https.cnf');
  await writeFile(opensslConfig, `[req]
distinguished_name = dn
prompt = no
x509_extensions = v3
[dn]
CN = 127.0.0.1
[v3]
subjectAltName = IP:127.0.0.1
basicConstraints = critical,CA:TRUE
`);
  execFileSync('openssl', ['req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '1',
    '-config', opensslConfig, '-keyout', key, '-out', certificate], { stdio: 'ignore' });
  const server = createServer({ key: await readFile(key), cert: await readFile(certificate) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let gateway;
  let http;
  try {
    const publicOrigin = `https://127.0.0.1:${server.address().port}`;
    const resource = `${publicOrigin}/mcp`;
    const password = random();
    const deviceToken = random();
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const clients = ['chatgpt', 'claude'].map(id => ({
      id, secret: random(), redirects: [`https://${id}.example/callback`],
    }));
    gateway = createGateway({
      publicOrigin, owner: { id: 'browser-fixture', passwordHash: hashPassword(password) },
      deviceToken, cookieKeys: [random()], clients,
      jwks: { keys: [{ ...privateKey.export({ format: 'jwk' }), kid: 'fixture', use: 'sig', alg: 'RS256' }] },
    }, join(directory, 'gateway.sqlite'));
    server.on('request', gateway.app);
    server.on('upgrade', (...args) => gateway.server.emit('upgrade', ...args));
    http = await request.newContext({
      baseURL: publicOrigin, ignoreHTTPSErrors: true, maxRedirects: 0,
    });
    const meta = await (await http.get('/.well-known/oauth-protected-resource/mcp')).json();
    const [scope] = meta.scopes_supported;
    const [client] = clients;
    const [redirect] = client.redirects;
    const verifier = random();
    const state = random();
    let response = await http.get('/oauth/auth?' + new URLSearchParams({
      client_id: client.id, redirect_uri: redirect, response_type: 'code',
      scope: `openid offline_access ${scope}`, resource, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }));
    let code;
    for (let step = 0; step < 12; step++) {
      const location = response.headers().location;
      assert.ok(location, `Missing OAuth redirect (${response.status()})`);
      if (location.startsWith(redirect)) {
        const callback = new URL(location);
        assert.equal(callback.searchParams.get('state'), state);
        code = callback.searchParams.get('code');
        assert.ok(code, callback.searchParams.get('error_description'));
        break;
      }
      response = await http.get(location);
      if (response.ok() && new URL(location, publicOrigin).pathname.startsWith('/interaction/')) {
        const form = await response.text();
        const csrf = form.match(/name="csrf" value="([^"]+)"/)?.[1];
        assert.ok(csrf);
        response = await http.post(location, {
          headers: { origin: publicOrigin },
          form: form.includes('name="password"') ? { csrf, action: 'login', password } : { csrf, action: 'approve' },
        });
      }
    }
    assert.ok(code);
    const exchange = await http.post('/oauth/token', { form: {
      grant_type: 'authorization_code', code, client_id: client.id, client_secret: client.secret,
      redirect_uri: redirect, code_verifier: verifier, resource,
    } });
    assert.ok(exchange.ok(), await exchange.text());
    const { access_token: accessToken } = await exchange.json();
    let id = 0;
    async function call(name, args = {}) {
      const response = await http.post('/mcp', { headers: {
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${accessToken}`,
        'mcp-protocol-version': '2025-11-25',
      }, data: { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } } });
      const payload = await response.text();
      assert.ok(response.ok(), `${name}: HTTP ${response.status()} ${payload}`);
      const json = payload.trimStart().startsWith('{')
        ? payload
        : payload.split('\n').find(line => line.startsWith('data: '))?.slice(6);
      assert.ok(json, `${name}: no JSON-RPC payload`);
      const message = JSON.parse(json);
      assert.ok(message.result, JSON.stringify(message));
      return message.result;
    }
    return {
      call, certificate, deviceToken, publicOrigin,
      deviceConnected: () => gateway.device.connected,
      async close() {
        await http.dispose();
        await gateway.close();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      },
    };
  } catch (error) {
    await http?.dispose();
    await gateway?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    throw error;
  }
}
