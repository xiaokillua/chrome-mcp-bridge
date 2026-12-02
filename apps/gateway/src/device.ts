import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { BridgeError, parseToolCall } from '@chrome-mcp-bridge/core';
import { secureEqual } from './config.js';

interface Pending { principal: string; mutation: boolean; resolve: (value: unknown) => void; reject: (error: Error) => void; cleanup: () => void }
export class DeviceBridge {
  private socket?: WebSocket;
  private pending = new Map<string, Pending>();
  private wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
  private heartbeat: ReturnType<typeof setInterval>;
  private alive = true;
  constructor(server: Server, private readonly deviceToken: string, private readonly timeoutMs = 60_000, private readonly maxPending = 32) {
    server.on('upgrade', (request, socket, head) => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      const auth = request.headers.authorization ?? '';
      if (path !== '/device' || !auth.startsWith('Bearer ') || !secureEqual(auth.slice(7), this.deviceToken) || request.headers.origin) {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        return;
      }
      this.wss.handleUpgrade(request, socket, head, ws => this.attach(ws));
    });
    this.heartbeat = setInterval(() => {
      if (!this.socket) return;
      if (!this.alive) { this.socket.terminate(); return; }
      this.alive = false;
      this.socket.ping();
    }, 25_000);
    this.heartbeat.unref();
  }
  get connected() { return this.socket?.readyState === WebSocket.OPEN; }
  private failAll(message: string) {
    for (const [id, task] of this.pending) {
      this.pending.delete(id); task.cleanup(); task.reject(new BridgeError(task.mutation ? 'outcome_unknown' : 'device_disconnected', message));
    }
  }
  private attach(ws: WebSocket) {
    this.failAll('Device connection changed; operation outcome may be unknown. Inspect before retrying.');
    const previous = this.socket;
    this.socket = ws;
    previous?.close(4001, 'Replaced by a new device connection');
    this.alive = true;
    ws.on('pong', () => { if (ws === this.socket) this.alive = true; });
    ws.on('message', raw => {
      if (ws !== this.socket) return;
      let message: unknown;
      try { message = JSON.parse(raw.toString()); } catch { ws.close(1003, 'Invalid JSON'); return; }
      if (!message || typeof message !== 'object') return;
      const msg = message as { type?: string; id?: string; result?: unknown; error?: { code?: unknown; message?: unknown } };
      if (msg.type !== 'response' || typeof msg.id !== 'string') return;
      const task = this.pending.get(msg.id);
      if (!task) return;
      this.pending.delete(msg.id); task.cleanup();
      const hasResult = Object.hasOwn(msg, 'result');
      const hasError = Object.hasOwn(msg, 'error');
      const validError = msg.error !== null && typeof msg.error === 'object' && !Array.isArray(msg.error)
        && typeof msg.error.code === 'string' && msg.error.code.length > 0 && typeof msg.error.message === 'string';
      if (hasResult === hasError || (hasError && !validError)) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'cancel', id: msg.id }));
        task.reject(new BridgeError(task.mutation ? 'outcome_unknown' : 'invalid_device_response', 'Device returned an invalid response; inspect browser state before retrying.'));
      } else if (hasError) task.reject(new BridgeError(msg.error!.code as string, msg.error!.message as string));
      else task.resolve(msg.result);
    });
    ws.on('close', () => { if (ws === this.socket) { this.socket = undefined; this.failAll('Device disconnected; operation outcome may be unknown. Inspect before retrying.'); } });
    ws.on('error', () => { ws.terminate(); });
  }
  async dispatch(principal: string, label: string, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const ws = this.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new BridgeError('device_disconnected', 'Start the paired local bridge to connect Chrome.');
    if (this.pending.size >= this.maxPending) throw new BridgeError('busy', 'Too many browser requests are pending.');
    if (signal.aborted) throw new BridgeError('cancelled', 'Request cancelled.');
    const { mutation } = parseToolCall(tool, args);
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const cancel = (code: string, message: string) => {
        const task = this.pending.get(id);
        if (!task) return;
        this.pending.delete(id); task.cleanup();
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'cancel', id }));
        reject(new BridgeError(mutation ? 'outcome_unknown' : code, message));
      };
      const abort = () => cancel('cancelled', 'Request cancelled; inspect browser state before retrying.');
      const timer = setTimeout(() => cancel('timeout', 'Browser request timed out; inspect browser state before retrying.'), this.timeoutMs);
      timer.unref();
      this.pending.set(id, { principal, mutation, resolve, reject, cleanup: () => { clearTimeout(timer); signal.removeEventListener('abort', abort); } });
      signal.addEventListener('abort', abort, { once: true });
      ws.send(JSON.stringify({ type: 'request', id, principal, label, tool, args }), error => { if (error) cancel('device_disconnected', 'Could not send browser request.'); });
    });
  }
  cancelPrincipal(principal: string) {
    for (const [id, task] of this.pending) {
      if (task.principal !== principal) continue;
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'cancel', id }));
      this.pending.delete(id); task.cleanup();
      task.reject(new BridgeError(task.mutation ? 'outcome_unknown' : 'unauthorized', 'Client authorization was revoked; inspect browser state before retrying.'));
    }
  }
  close() { clearInterval(this.heartbeat); this.failAll('Gateway stopped.'); this.socket?.terminate(); this.wss.close(); }
}
