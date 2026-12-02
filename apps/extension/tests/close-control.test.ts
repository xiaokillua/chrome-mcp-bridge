import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const [worker] = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/worker.ts', import.meta.url))],
  bundle: true,
  format: 'iife',
  write: false,
}).outputFiles;

async function runPendingClose() {
  const id = 'a'.repeat(32);
  const extensionUrl = 'chrome-extension://' + id + '/';
  const tab = { id: 7, url: 'https://example.test/', title: 'Fixture', status: 'complete', incognito: false };
  const detachStarted = Promise.withResolvers<void>();
  const detachFinished = Promise.withResolvers<void>();
  const result = Promise.withResolvers<Record<string, any>>();
  const removed: number[] = [];
  let detachCount = 0;
  let socket: MockSocket;
  let onPopup: (message: unknown, sender: unknown, respond: (result: any) => void) => void;

  class MockSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = MockSocket.OPEN;
    onmessage: (event: { data: string }) => void;
    constructor() { socket = this; }
    send(raw: string) {
      const message = JSON.parse(raw);
      if (message.type === 'result' && message.id === 'close') result.resolve(message);
    }
    receive(message: unknown) { this.onmessage({ data: JSON.stringify(message) }); }
  }

  const event = () => ({ addListener() {} });
  runInNewContext(worker.text, {
    WebSocket: MockSocket,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
    chrome: {
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
      alarms: { create: async () => {}, onAlarm: event() },
      runtime: {
        id,
        getURL: (file: string) => extensionUrl + file,
        onMessage: { addListener(callback: typeof onPopup) { onPopup = callback; } },
      },
      storage: {
        local: {
          get: async () => ({ config: { pair: { port: 39831, token: 'x'.repeat(43) } } }),
          set: async () => {},
        },
      },
      tabs: {
        get: async () => tab,
        query: async () => [tab],
        remove: async (tabId: number) => { removed.push(tabId); },
        onRemoved: event(),
        onUpdated: event(),
      },
      debugger: {
        onEvent: event(),
        onDetach: event(),
        detach: async () => {
          if (detachCount++ !== 0) return;
          detachStarted.resolve();
          await detachFinished.promise;
        },
      },
      webNavigation: { onCreatedNavigationTarget: event() },
    },
  });
  await new Promise(setImmediate);
  socket!.receive({ type: 'ready' });
  socket!.receive({ type: 'owners', owners: [
    { id: 'first', label: 'First client', remote: false },
    { id: 'second', label: 'Second client', remote: false },
  ] });
  const popup = (message: unknown) => new Promise<any>((resolve) => onPopup!(
    message, { id, url: extensionUrl + 'index.html' }, resolve,
  ));
  assert.equal((await popup({ type: 'assign_tab', owner: 'first', tabId: tab.id })).ok, true);
  socket!.receive({ type: 'command', id: 'close', owner: 'first', tool: 'browser_close', args: { tabId: tab.id } });
  await detachStarted.promise;
  return { popup, socket: socket!, finishDetach: detachFinished.resolve, result: result.promise, removed, tabId: tab.id };
}

test('a pending tab close stops when the popup confirms Pause', { timeout: 5_000 }, async () => {
  const close = await runPendingClose();
  assert.equal((await close.popup({ type: 'set_paused', paused: true })).ok, true);
  close.finishDetach();
  assert.equal((await close.result).error.code, 'CANCELLED');
  assert.deepEqual(close.removed, []);
});

test('a pending tab close leaves a reassigned tab with its new owner', { timeout: 5_000 }, async () => {
  const close = await runPendingClose();
  close.socket.receive({ type: 'invalidate', owner: 'first' });
  assert.equal((await close.popup({ type: 'assign_tab', owner: 'second', tabId: close.tabId })).ok, true);
  close.finishDetach();
  assert.equal((await close.result).error.code, 'CANCELLED');
  assert.deepEqual(close.removed, []);
  assert.equal((await close.popup({ type: 'get_state' })).state.tabs[0].owner, 'second');
});

test('an authorized tab close still reaches Chrome', { timeout: 5_000 }, async () => {
  const close = await runPendingClose();
  close.finishDetach();
  const outcome = await close.result;
  assert.equal(outcome.result.closed, true);
  assert.equal(outcome.result.tabId, close.tabId);
  assert.deepEqual(close.removed, [close.tabId]);
});
