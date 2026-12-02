import type { ServerResponse } from 'node:http';
import { BridgeError } from '@chrome-mcp-bridge/core';
import WebSocket, { type RawData } from 'ws';

export type Args = Record<string, unknown>;

export function isRecord(value: unknown): value is Args {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function parseWire(data: RawData, binary: boolean): Args | undefined {
  if (binary) return undefined;
  try {
    const value: unknown = JSON.parse(data.toString());
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function describeError(error: unknown): { code: string; message: string } {
  if (error instanceof BridgeError) return { code: error.code, message: error.message };
  return { code: 'internal_error', message: 'The bridge could not complete the operation.' };
}

export function wsSend(socket: WebSocket | undefined, message: Args): boolean {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  if (socket.bufferedAmount > 16 * 1024 * 1024) return false;
  try {
    socket.send(JSON.stringify(message), (error) => {
      if (error) socket.terminate();
    });
    return true;
  } catch {
    socket.terminate();
    return false;
  }
}

export function jsonResponse(response: ServerResponse, status: number, body: Args): void {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(JSON.stringify(body));
}
