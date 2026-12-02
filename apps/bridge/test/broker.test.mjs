import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { runBroker } from '../dist/broker.js';
import { editConfig, makeConfig, newToken, readConfig } from '../dist/config.js';

async function freePort() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  return port;
}

function messages(ws) {
  const queued = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const message = JSON.parse(raw);
    const index = waiters.findIndex(({ type }) => type === message.type);
    if (index >= 0) waiters.splice(index, 1)[0].resolve(message);
    else queued.push(message);
  });
  return (type) => {
    const index = queued.findIndex((message) => message.type === type);
    if (index >= 0) return Promise.resolve(queued.splice(index, 1)[0]);
    return new Promise((resolve) => waiters.push({ type, resolve }));
  };
}

function send(ws, message) {
  ws.send(JSON.stringify(message));
}

test('broker isolates clients, cancels unknown mutations and persists revocation', { timeout: 15_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'chrome-mcp-broker-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const port = await freePort();
  const alpha = { id: 'alpha', label: 'Alpha', token: newToken(), scopes: ['read', 'write'] };
  const beta = { id: 'beta', label: 'Beta', token: newToken(), scopes: ['read'] };
  const config = editConfig(() => ({ ...makeConfig(port), clients: [alpha, beta] }), directory);
  if (process.platform !== 'win32') assert.equal(statSync(join(directory, 'config.json')).mode & 0o777, 0o600);
  const broker = await runBroker(directory);
  t.after(broker.stop);

  const base = `http://127.0.0.1:${port}`;
  const call = async (token, tool, args, origin) => {
    const response = await fetch(base + '/rpc', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify({ tool, args }),
    });
    return { status: response.status, ...await response.json() };
  };
  const waitPending = async (count) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const response = await fetch(base + '/status', { headers: { authorization: `Bearer ${config.adminToken}` } });
      if ((await response.json()).result.pending === count) return;
      await sleep(10);
    }
    assert.fail('operations should be admitted by the broker');
  };
  const extensionOrigin = 'chrome-extension://' + 'a'.repeat(32);
  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/extension`, { origin: extensionOrigin });
    t.after(() => ws.terminate());
    const message = messages(ws);
    await once(ws, 'open');
    send(ws, { type: 'hello', token: config.pairToken });
    await message('ready');
    return { ws, message };
  };

  assert.equal((await call(alpha.token, 'session_open', {}, 'https://untrusted.example')).status, 403);
  assert.equal((await call(newToken(), 'session_open', {})).status, 401);
  assert.equal((await call(alpha.token, 'session_open', {})).error.code, 'extension_offline');
  const { ws, message } = await connect();
  assert.equal(readConfig(directory).extensionId, 'a'.repeat(32));
  assert.equal((await call(alpha.token, 'session_open', {})).error.code, 'paused');
  send(ws, { type: 'paused', paused: false });

  const { result: { sessionId } } = await call(alpha.token, 'session_open', {});
  const { result: { sessionId: other } } = await call(beta.token, 'session_open', {});
  assert.notEqual(sessionId, other);
  assert.equal((await call(beta.token, 'browser_tabs', { sessionId })).error.code, 'invalid_session');
  const writeArgs = { url: 'https://example.org', sessionId };
  assert.equal((await call(beta.token, 'browser_open', { ...writeArgs, sessionId: other })).error.code, 'permission_denied');

  const started = call(alpha.token, 'browser_open', writeArgs);
  const job = await message('command');
  assert.equal(job.owner, sessionId);
  assert.equal(job.remote, false);
  assert.deepEqual(job.args, { url: 'https://example.org' });
  send(ws, { type: 'result', id: job.id, result: { tabId: 22 } });
  assert.deepEqual((await started).result, { tabId: 22 });

  const reading = call(alpha.token, 'browser_tabs', { sessionId });
  const readJob = await message('command');
  const queuedWrite = call(alpha.token, 'browser_open', writeArgs);
  await waitPending(2);
  editConfig((current) => ({ ...current, clients: [{ ...alpha, scopes: ['read'] }, beta] }), directory);
  send(ws, { type: 'result', id: readJob.id, result: [] });
  assert.deepEqual((await reading).result, []);
  assert.equal((await queuedWrite).error.code, 'permission_denied');
  editConfig((current) => ({ ...current, clients: [alpha, beta] }), directory);

  const interruptedWrite = call(alpha.token, 'browser_open', writeArgs);
  const interruptedJob = await message('command');
  const followupWrite = call(alpha.token, 'browser_open', writeArgs);
  await waitPending(2);
  send(ws, { type: 'result', id: interruptedJob.id, error: { code: 'CANCELLED', message: 'Chrome paused during the operation.' } });
  assert.equal((await interruptedWrite).error.code, 'outcome_unknown');
  assert.equal((await followupWrite).error.code, 'invalid_session');
  const otherRead = call(beta.token, 'browser_tabs', { sessionId: other });
  const otherJob = await message('command');
  assert.equal(otherJob.owner, other);
  send(ws, { type: 'result', id: otherJob.id, result: [] });
  assert.deepEqual((await otherRead).result, []);

  const afterError = (await call(alpha.token, 'session_open', {})).result.sessionId;
  const writing = call(alpha.token, 'browser_open', { ...writeArgs, sessionId: afterError });
  const inFlight = await message('command');
  send(ws, { type: 'paused', paused: true });
  assert.equal((await message('cancel')).id, inFlight.id);
  assert.equal((await writing).error.code, 'outcome_unknown');
  send(ws, { type: 'paused', paused: false });
  assert.equal((await call(alpha.token, 'browser_tabs', { sessionId: afterError })).error.code, 'invalid_session');
  const reopened = (await call(alpha.token, 'session_open', {})).result.sessionId;
  send(ws, { type: 'revoke', owner: reopened });
  await message('revoked');
  assert.equal((await call(alpha.token, 'session_open', {})).status, 401);
  assert.deepEqual(readConfig(directory).clients.map(({ id }) => id), ['beta']);

  const betaSession = (await call(beta.token, 'session_open', {})).result.sessionId;
  const disconnected = once(ws, 'close');
  ws.close();
  await disconnected;
  const reconnected = await connect();
  send(reconnected.ws, { type: 'paused', paused: false });
  assert.equal((await call(beta.token, 'browser_tabs', { sessionId: betaSession })).error.code, 'invalid_session');
  assert.equal((await call(beta.token, 'session_open', {})).status, 200);
});
