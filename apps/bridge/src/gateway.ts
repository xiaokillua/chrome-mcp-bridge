import WebSocket from 'ws';
import { BridgeError } from '@chrome-mcp-bridge/core';
import type { GatewayConfig } from './config.js';
import { describeError, isRecord, parseWire, wsSend, type Args } from './wire.js';

export type Identity = {
  principal: string;
  label: string;
  credential: string;
} & ({ remote: false } | { remote: true; gatewayUrl: string });

type Dispatch = (identity: Identity, tool: string, args: Args, signal: AbortSignal) => Promise<unknown>;

export function linkGateway(config: () => GatewayConfig | undefined, dispatch: Dispatch) {
  let current: GatewayConfig | undefined;
  let socket: WebSocket | undefined;
  let nextAttempt = 0;
  let retryMs = 1_000;
  let lastAlive = 0;
  let closed = false;
  let connected = false;
  const requests = new Map<string, AbortController>();

  function abortRequests() {
    for (const controller of requests.values()) controller.abort();
    requests.clear();
  }

  function maintain() {
    const next = config();
    if (next?.url !== current?.url || next?.token !== current?.token ||
        next?.scopes.join(',') !== current?.scopes.join(',')) {
      current = next;
      reset();
      nextAttempt = 0;
    }
    if (socket) {
      if (connected && Date.now() - lastAlive > 35_000) socket.terminate();
      return;
    }
    if (!current || closed || Date.now() < nextAttempt) return;

    const activeConfig = current;
    const link = new WebSocket(activeConfig.url, {
      headers: { authorization: `Bearer ${activeConfig.token}` },
      handshakeTimeout: 8_000,
      followRedirects: false,
      maxPayload: 128 * 1024,
    });
    socket = link;
    link.on('open', () => {
      if (socket !== link) return;
      connected = true;
      lastAlive = Date.now();
      retryMs = 1_000;
    });
    link.on('ping', () => {
      if (socket === link) lastAlive = Date.now();
    });
    link.on('pong', () => {
      if (socket === link) lastAlive = Date.now();
    });
    link.on('message', (raw, binary) => {
      if (socket !== link) return;
      const message = parseWire(raw, binary);
      if (!message || typeof message.id !== 'string' || message.id.length > 160) {
        link.close(1008, 'Invalid gateway message');
        return;
      }
      lastAlive = Date.now();
      const { id } = message;
      if (message.type === 'cancel') {
        requests.get(id)?.abort();
        return;
      }
      if (message.type !== 'request' || typeof message.tool !== 'string' ||
          typeof message.principal !== 'string' || message.principal.length > 250 ||
          !message.principal || typeof message.label !== 'string' || !isRecord(message.args)) {
        link.close(1008, 'Invalid gateway request');
        return;
      }
      if (requests.has(id)) return;
      if (requests.size >= 64) {
        wsSend(link, { type: 'response', id, error: { code: 'busy', message: 'Too many pending operations.' } });
        return;
      }
      const controller = new AbortController();
      requests.set(id, controller);
      void dispatch({
        principal: 'remote:' + message.principal,
        label: message.label.slice(0, 80),
        remote: true,
        gatewayUrl: activeConfig.url,
        credential: activeConfig.token,
      }, message.tool, message.args, controller.signal)
        .then((result) => wsSend(link, { type: 'response', id, result }))
        .catch((error: unknown) => wsSend(link, { type: 'response', id, error: describeError(error) }))
        .finally(() => {
          if (requests.get(id) === controller) requests.delete(id);
        });
    });
    link.on('error', () => link.terminate());
    link.on('close', () => {
      if (socket !== link) return;
      socket = undefined;
      connected = false;
      abortRequests();
      nextAttempt = Date.now() + retryMs;
      retryMs = Math.min(retryMs * 2, 30_000);
    });
  }

  function reset() {
    const old = socket;
    socket = undefined;
    connected = false;
    abortRequests();
    old?.terminate();
  }

  const monitor = setInterval(() => {
    maintain();
    if (socket?.readyState === WebSocket.OPEN) socket.ping();
  }, 2_000);
  monitor.unref();
  maintain();
  return {
    get connected() { return connected; },
    close() {
      closed = true;
      clearInterval(monitor);
      reset();
    },
  };
}

export function interrupted(dispatched: boolean, writes: boolean, code: string, message: string): BridgeError {
  if (dispatched && writes) {
    return new BridgeError('outcome_unknown', 'This operation may have completed. Inspect the page before retrying.');
  }
  return new BridgeError(code, message);
}
