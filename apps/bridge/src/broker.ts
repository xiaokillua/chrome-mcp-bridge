import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { BridgeError, parseToolCall } from '@chrome-mcp-bridge/core';
import WebSocket, { WebSocketServer } from 'ws';
import { editConfig, readConfig, tokenMatches, type Config, type Scope } from './config.js';
import { interrupted, linkGateway, type Identity } from './gateway.js';
import { describeError, isRecord, jsonResponse, parseWire, wsSend, type Args } from './wire.js';

const defaultTimeout = 30_000;
const sidPattern = /^[0-9a-f-]{36}$/u;
// These extension errors can occur either before or after Chrome accepts a mutation.
const ambiguousMutationErrors = new Set([
  'BROWSER_ERROR', 'CANCELLED', 'DISCONNECTED', 'DUPLICATE_OPERATION',
  'OUTCOME_UNKNOWN', 'PAUSED', 'TIMEOUT',
]);

type Session = { id: string; principal: string; binding: string; label: string; remote: boolean; queue: Job[]; touched: number };

type Job = {
  id: string;
  session: Session;
  tool: string;
  identity: Identity;
  scope: Scope;
  args: Args;
  writes: boolean;
  dispatched: boolean;
  resolve(result: unknown): void;
  reject(error: BridgeError): void;
  signal: AbortSignal;
  abort(): void;
  timer: NodeJS.Timeout;
};

function identityBinding(identity: Identity): string {
  return createHash('sha256')
    .update(identity.credential)
    .update('\0')
    .update(identity.remote ? identity.gatewayUrl : '')
    .digest('base64url');
}

function readBody(request: IncomingMessage): Promise<Args> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let excessive = false;
    request.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 128 * 1024) {
        excessive = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    request.once('error', reject);
    request.once('aborted', () => reject(new BridgeError('cancelled', 'The client cancelled the operation.')));
    request.once('end', () => {
      try {
        const value: unknown = excessive ? undefined : JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!isRecord(value)) throw new Error('Expected JSON object.');
        resolve(value);
      } catch {
        reject(new BridgeError('invalid_request', 'Send a JSON object under 128 KiB.'));
      }
    });
  });
}

export async function runBroker(directory: string) {
  const initial = readConfig(directory);
  const sessions = new Map<string, Session>();
  const jobs = new Map<string, Job>();
  let paused = true;
  let extension: WebSocket | undefined;
  let extensionPairToken: string | undefined;
  let confirmed = false;
  let shuttingDown = false;
  let extensions: { client: WebSocket; tick: ReturnType<typeof setTimeout> } | undefined;

  function current(): Config {
    return readConfig(directory);
  }

  function available(identity: Identity): Scope[] {
    const config = current();
    let permitted: Scope[];
    if (identity.remote) {
      if (!config.gateway || config.gateway.url !== identity.gatewayUrl || !tokenMatches(identity.credential, config.gateway.token) || config.remoteDisabled ||
          config.deniedRemote.includes(identity.principal)) {
        throw new BridgeError('trust_revoked', 'Remote access has been revoked.');
      }
      permitted = config.gateway.scopes;
    } else {
      const client = config.clients.find((stored) => 'local:' + stored.id === identity.principal &&
        tokenMatches(identity.credential, stored.token));
      if (!client) throw new BridgeError('trust_revoked', 'Local client access has been revoked.');
      permitted = client.scopes;
    }
    if (!extension || !confirmed || !tokenMatches(extensionPairToken, config.pairToken)) {
      throw new BridgeError('extension_offline', 'Pair Chrome using the extension popup, then try again.');
    }
    if (paused) throw new BridgeError('paused', 'Resume browser access in the extension popup.');
    return permitted;
  }

  function refreshOwners(): void {
    wsSend(extension, { type: 'owners', owners: [...sessions.values()].map((session) => ({
      id: session.id,
      label: session.label,
      remote: session.remote,
    })) });
  }

  function finishJob(job: Job, outcome: { result: unknown } | { error: BridgeError }, drain = true) {
    if (!jobs.delete(job.id)) return;
    clearTimeout(job.timer);
    job.signal.removeEventListener('abort', job.abort);
    const index = job.session.queue.indexOf(job);
    job.session.queue.splice(index, 1);
    if ('error' in outcome) job.reject(outcome.error);
    else job.resolve(outcome.result);
    if (drain && index === 0) {
      const next = job.session.queue[0];
      if (next) execute(next);
    }
  }

  function rejectJob(job: Job, error: BridgeError, drain = true) {
    const needsInspection = drain && job.writes && error.code === 'outcome_unknown';
    finishJob(job, { error }, drain && !needsInspection);
    if (needsInspection) {
      invalidate(job.session, 'invalid_session', 'The earlier operation needs inspection. Open a new session.');
      refreshOwners();
    }
  }

  function cancelJob(job: Job, code: string, message: string, drain = true) {
    if (job.dispatched) wsSend(extension, { type: 'cancel', id: job.id });
    rejectJob(job, interrupted(job.dispatched, job.writes, code, message), drain);
  }

  function execute(job: Job) {
    try {
      if (!available(job.identity).includes(job.scope)) {
        throw new BridgeError('permission_denied', 'This tool is outside the authorized capabilities.');
      }
    } catch (error) {
      const { code, message } = describeError(error);
      cancelJob(job, code, message);
      return;
    }
    if (wsSend(extension, {
      type: 'command',
      id: job.id,
      owner: job.session.id,
      remote: job.session.remote,
      tool: job.tool,
      args: job.args,
    })) {
      job.dispatched = true;
    } else {
      cancelJob(job, 'extension_offline', 'Chrome is disconnected or busy.');
    }
  }

  function invalidate(session: Session, code: string, message: string) {
    sessions.delete(session.id);
    for (const job of [...session.queue]) cancelJob(job, code, message, false);
    wsSend(extension, { type: 'invalidate', owner: session.id });
  }

  function invalidateAll(code: string, message: string) {
    for (const session of sessions.values()) invalidate(session, code, message);
    refreshOwners();
  }

  async function dispatch(identity: Identity, tool: string, args: Args, signal: AbortSignal): Promise<unknown> {
    if (signal.aborted) throw new BridgeError('cancelled', 'The client cancelled the operation.');
    const permitted = available(identity);
    const call = parseToolCall(tool, args);
    if (!permitted.includes(call.scope)) {
      throw new BridgeError('permission_denied', 'This tool is outside the authorized capabilities.');
    }
    if (tool === 'session_open') {
      if (sessions.size >= 32) throw new BridgeError('busy', 'Close an idle session and try again.');
      const id = randomUUID();
      sessions.set(id, { id, principal: identity.principal, binding: identityBinding(identity),
        label: identity.label, remote: identity.remote, queue: [], touched: Date.now() });
      refreshOwners();
      return { sessionId: id };
    }
    const sessionId = args.sessionId;
    const session = typeof sessionId === 'string' && sidPattern.test(sessionId) ? sessions.get(sessionId) : undefined;
    if (!session || session.principal !== identity.principal || session.binding !== identityBinding(identity)) {
      throw new BridgeError('invalid_session', 'Open a new session for this client.');
    }
    session.touched = Date.now();
    if (tool === 'session_close') {
      invalidate(session, 'cancelled', 'The session closed.');
      refreshOwners();
      return { closed: true };
    }

    if (jobs.size >= 64 || session.queue.length >= 8) {
      throw new BridgeError('busy', 'Too many pending operations.');
    }
    const { sessionId: _sessionId, ...extensionArgs } = call.args as Args;
    return new Promise((resolve, reject) => {
      const job: Job = {
        id: randomUUID(),
        session,
        tool,
        identity,
        scope: call.scope,
        args: extensionArgs,
        writes: call.mutation,
        dispatched: false,
        resolve,
        reject,
        signal,
        abort: () => cancelJob(job, 'cancelled', 'The client cancelled the operation.'),
        timer: setTimeout(() => cancelJob(job, 'timeout', 'The operation timed out.'), defaultTimeout),
      };
      jobs.set(job.id, job);
      session.queue.push(job);
      signal.addEventListener('abort', job.abort, { once: true });
      if (session.queue.length === 1) execute(job);
    });
  }

  let gateway: ReturnType<typeof linkGateway> | undefined;

  function revoke(owner: unknown) {
    const session = typeof owner === 'string' ? sessions.get(owner) : undefined;
    if (owner !== undefined && !session) throw new BridgeError('invalid_session', 'That client session is no longer active.');
    const principal = session?.principal;
    editConfig((previous) => {
      const config = previous!;
      if (!principal) return { ...config, clients: [], remoteDisabled: true };
      if (principal.startsWith('remote:')) {
        if (!config.deniedRemote.includes(principal)) config.deniedRemote.push(principal);
      } else {
        config.clients = config.clients.filter((client) => 'local:' + client.id !== principal);
      }
      return config;
    }, directory);

    for (const active of sessions.values()) {
      if (!principal || active.principal === principal) invalidate(active, 'trust_revoked', 'User revoked client access.');
    }
    refreshOwners();
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
  let stop: () => void;
  const server = createServer({ requestTimeout: 40_000, headersTimeout: 6_000 }, (request, response) => {
    void handleHttp(request, response).catch((error: unknown) => {
      jsonResponse(response, error instanceof BridgeError ? 400 : 500, { error: describeError(error) });
    });
  });

  async function handleHttp(request: IncomingMessage, response: ServerResponse) {
    if (shuttingDown) {
      response.setHeader('Connection', 'close');
      jsonResponse(response, 503, { error: { code: 'bridge_offline', message: 'The bridge is stopping.' } });
      return;
    }
    if (request.headers.host !== `127.0.0.1:${initial.port}` || request.headers.origin !== undefined) {
      jsonResponse(response, 403, { error: { code: 'forbidden', message: 'Invalid bridge request origin.' } });
      return;
    }
    const config = current();
    const supplied = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/u)?.[1];
    const admin = tokenMatches(supplied, config.adminToken);
    if (admin && request.method === 'GET' && request.url === '/status') {
      jsonResponse(response, 200, { result: {
        pid: process.pid,
        extension: confirmed,
        paused,
        gateway: Boolean(gateway?.connected),
        sessions: sessions.size,
        pending: jobs.size,
      } });
      return;
    }
    if (admin && request.method === 'POST' && request.url === '/stop') {
      response.setHeader('Connection', 'close');
      jsonResponse(response, 200, { result: { stopped: true } });
      stop();
      return;
    }
    const client = config.clients.find((value) => tokenMatches(supplied, value.token));
    if (!client) {
      jsonResponse(response, 401, { error: { code: 'client_unauthorized', message: 'Run setup to authorize this client.' } });
      return;
    }
    if (request.method !== 'POST' || request.url !== '/rpc' ||
        !request.headers['content-type']?.startsWith('application/json')) {
      jsonResponse(response, 404, { error: { code: 'not_found', message: 'Unknown bridge endpoint.' } });
      return;
    }

    const controller = new AbortController();
    response.once('close', () => controller.abort());
    const body = await readBody(request);
    if (typeof body.tool !== 'string' || !isRecord(body.args)) {
      throw new BridgeError('invalid_request', 'A tool name and argument object are required.');
    }
    const result = await dispatch({
      principal: 'local:' + client.id,
      label: client.label,
      remote: false,
      credential: client.token,
    }, body.tool, body.args, controller.signal);
    jsonResponse(response, 200, { result });
  }

  server.on('upgrade', (request, socket, head) => {
    const origin = request.headers.origin?.match(/^chrome-extension:\/\/([a-p]{32})$/u)?.[1];
    let pinned: string | undefined;
    try {
      pinned = current().extensionId;
    } catch {
      socket.destroy();
      return;
    }
    if (request.url !== '/extension' || request.headers.host !== `127.0.0.1:${initial.port}` ||
        !origin || (pinned && origin !== pinned) || extensions || confirmed) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, (client) => {
      const tick = setTimeout(() => client.close(1008, 'Pairing timed out'), 3_000);
      extensions = { client, tick };
      client.on('error', () => client.terminate());
      client.on('close', () => {
        clearTimeout(tick);
        if (extensions?.client === client) extensions = undefined;
        if (extension !== client) return;
        extension = undefined;
        extensionPairToken = undefined;
        confirmed = false;
        paused = true;
        invalidateAll('extension_offline', 'Chrome disconnected. Open a new session after reconnecting.');
      });
      client.on('message', (raw, binary) => {
        const message = parseWire(raw, binary);
        if (!message) {
          client.close(1008, 'Invalid bridge message');
          return;
        }
        if (extension !== client) {
          try {
            const config = current();
            if (message.type !== 'hello' || !tokenMatches(message.token, config.pairToken)) {
              client.close(1008, 'Chrome pairing token rejected');
              return;
            }
            clearTimeout(tick);
            extensionPairToken = config.pairToken;
            if (!config.extensionId) editConfig((config) => ({ ...config!, extensionId: origin }), directory);
          } catch {
            client.close(1011, 'Cannot save pairing');
            return;
          }
          extension = client;
          confirmed = true;
          paused = true;
          wsSend(client, { type: 'ready' });
          wsSend(client, { type: 'invalidate' });
          refreshOwners();
          return;
        }
        if (message.type === 'result' && typeof message.id === 'string') {
          const job = jobs.get(message.id);
          if (!job?.dispatched) return;
          if (isRecord(message.error) && typeof message.error.code === 'string' && typeof message.error.message === 'string') {
            const code = message.error.code.slice(0, 80);
            const description = message.error.message.slice(0, 400);
            const error = ambiguousMutationErrors.has(code.toUpperCase())
              ? interrupted(true, job.writes, code, description)
              : new BridgeError(code, description);
            rejectJob(job, error);
          } else if ('result' in message) {
            finishJob(job, { result: message.result });
          } else {
            cancelJob(job, 'invalid_result', 'Chrome returned an invalid operation result.');
          }
        } else if (message.type === 'paused' && typeof message.paused === 'boolean') {
          paused = message.paused;
          if (paused) invalidateAll('paused', 'Browser access stopped in the extension.');
        } else if (message.type === 'revoke') {
          try {
            revoke(message.owner);
            wsSend(client, { type: 'revoked', owner: message.owner });
          } catch {
            wsSend(client, { type: 'revoke_failed', owner: message.owner });
          }
        }
      });
    });
  });

  const expiry = setInterval(() => {
    for (const session of sessions.values()) {
      if (!session.queue.length && Date.now() - session.touched > 60 * 60 * 1000) {
        invalidate(session, 'expired', 'The session expired.');
      }
    }
    refreshOwners();
  }, 60_000);
  expiry.unref();

  stop = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
    gateway?.close();
    clearInterval(expiry);
    invalidateAll('broker_offline', 'The bridge is stopping.');
    for (const client of wss.clients) client.terminate();
    wss.close();
    server.close();
    setTimeout(() => server.closeAllConnections(), 1_000).unref();
  };

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(initial.port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    stop();
    throw error;
  }
  gateway = linkGateway(() => {
    try {
      const config = current();
      return config.remoteDisabled ? undefined : config.gateway;
    } catch {
      return undefined;
    }
  }, dispatch);
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  return { stop };
}
