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

async function browserFixture() {
  const id = 'a'.repeat(32);
  const extensionUrl = 'chrome-extension://' + id + '/';
  const tabs = [7, 8].map(tabId => ({ id: tabId, url: 'https://example.test/', title: 'Fixture', status: 'complete', incognito: false }));
  const attaches: number[] = [];
  const captures: number[] = [];
  const methods: string[] = [];
  const responses = new Map<string, (value: any) => void>();
  let socket: MockSocket;
  let onPopup: (message: unknown, sender: unknown, respond: (result: any) => void) => void;
  let onDetach: (source: { tabId: number }, reason: string) => void;
  let nextGet: Promise<void> | undefined;
  let nextCapture: Promise<void> | undefined;
  let nextAttach: Promise<void> | undefined;
  const blockedMethods = new Map<string, Promise<void>>();
  let nextCommand = 0;

  class MockSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = MockSocket.OPEN;
    onmessage: (event: { data: string }) => void;
    constructor() { socket = this; }
    send(raw: string) {
      const message = JSON.parse(raw);
      if (message.type === 'result') responses.get(message.id)?.(message);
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
      storage: { local: {
        get: async () => ({ config: { pair: { port: 39831, token: 'x'.repeat(43) }, developerOrigins: ['https://example.test'] } }),
        set: async () => {},
      } },
      tabs: {
        get: async (tabId: number) => { const pending = nextGet; nextGet = undefined; await pending; return tabs.find(tab => tab.id === tabId); },
        query: async () => tabs,
        onRemoved: event(),
        onUpdated: event(),
      },
      debugger: {
        onEvent: event(),
        onDetach: { addListener(callback: typeof onDetach) { onDetach = callback; } },
        attach: async ({ tabId }: { tabId: number }) => { attaches.push(tabId); const pending = nextAttach; nextAttach = undefined; await pending; },
        detach: async () => {},
        sendCommand: async ({ tabId }: { tabId: number }, method: string) => {
          methods.push(method);
          const blocked = blockedMethods.get(method); blockedMethods.delete(method); await blocked;
          if (method === 'Page.captureScreenshot') {
            captures.push(tabId);
            const pending = nextCapture; nextCapture = undefined; await pending;
            return { data: 'fixture-image' };
          }
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame' } } };
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
          if (method === 'Runtime.evaluate') return { result: { value: { timing: 'fixture' } } };
          return {};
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
  const assign = (tabId: number, owner = 'first') => popup({ type: 'assign_tab', owner, tabId });
  const command = (tool: string, tabId: number, owner = 'first') => new Promise<any>(resolve => {
    const commandId = `shot-${nextCommand++}`;
    responses.set(commandId, resolve);
    socket!.receive({ type: 'command', id: commandId, owner, tool, args: { tabId } });
  });
  const screenshot = (tabId: number, owner = 'first') => command('browser_screenshot', tabId, owner);
  assert.equal((await assign(7)).ok, true);
  assert.equal((await assign(8, 'second')).ok, true);
  return {
    popup, assign, screenshot, command, attaches, captures, methods,
    cancel: (tabId: number) => onDetach!({ tabId }, 'canceled_by_user'),
    blockNextGet: (pending: Promise<void>) => { nextGet = pending; },
    blockNextCapture: (pending: Promise<void>) => { nextCapture = pending; },
    blockNextAttach: (pending: Promise<void>) => { nextAttach = pending; },
    blockNextMethod: (method: string, pending: Promise<void>) => { blockedMethods.set(method, pending); },
  };
}

test('Chrome user cancellation releases only the affected tab until explicit reassignment', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  assert.equal((await browser.screenshot(7)).result.data, 'fixture-image');
  browser.cancel(7);
  assert.equal((await browser.screenshot(7)).error.code, 'TAB_NOT_OWNED');
  assert.deepEqual(browser.attaches, [7]);
  const state = (await browser.popup({ type: 'get_state' })).state;
  assert.equal(state.tabs.find((tab: any) => tab.tabId === 7).owner, undefined);
  assert.equal(state.tabs.find((tab: any) => tab.tabId === 8).owner, 'second');
  assert.equal((await browser.screenshot(8, 'second')).result.data, 'fixture-image');
  assert.equal((await browser.assign(7)).ok, true);
  assert.equal((await browser.screenshot(7)).result.data, 'fixture-image');
  assert.deepEqual(browser.attaches, [7, 8, 7]);
});

test('user cancellation during tab lookup prevents a debugger reattach', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  await browser.screenshot(7);
  const pending = Promise.withResolvers<void>();
  browser.blockNextGet(pending.promise);
  const result = browser.screenshot(7);
  await new Promise(setImmediate);
  browser.cancel(7);
  pending.resolve();
  assert.equal((await result).error.code, 'CANCELLED');
  assert.deepEqual(browser.attaches, [7]);
  assert.deepEqual(browser.captures, [7]);
});

test('user cancellation while attaching leaves no cached debugger connection after reassignment', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers<void>();
  browser.blockNextAttach(pending.promise);
  const result = browser.screenshot(7);
  await new Promise(setImmediate);
  browser.cancel(7);
  pending.resolve();
  assert.equal((await result).error.code, 'CANCELLED');
  assert.equal((await browser.assign(7)).ok, true);
  assert.equal((await browser.screenshot(7)).result.data, 'fixture-image');
  assert.deepEqual(browser.attaches, [7, 7]);
});

test('user cancellation drops in-flight image output and queued commands even after reassignment', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers<void>();
  browser.blockNextCapture(pending.promise);
  const first = browser.screenshot(7);
  await new Promise(setImmediate);
  const queued = browser.screenshot(7);
  browser.cancel(7);
  assert.equal((await browser.assign(7)).ok, true);
  pending.resolve();
  assert.equal((await first).error.code, 'CANCELLED');
  assert.equal((await queued).error.code, 'CANCELLED');
  assert.deepEqual(browser.captures, [7]);
  assert.deepEqual(browser.attaches, [7]);
  assert.equal((await browser.screenshot(7)).result.data, 'fixture-image');
});

test('removing a developer origin while debugger attach is pending prevents diagnostic collection', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers<void>();
  browser.blockNextAttach(pending.promise);
  const result = browser.command('debug_console', 7);
  await new Promise(setImmediate);
  assert.equal((await browser.popup({ type: 'set_developer_origins', origins: [] })).ok, true);
  pending.resolve();
  assert.equal((await result).error.code, 'DEBUG_ORIGIN_NOT_ALLOWED');
  assert.equal(browser.methods.includes('Runtime.enable'), false);
  assert.equal(browser.methods.includes('Network.enable'), false);
  assert.equal((await browser.screenshot(7)).result.data, 'fixture-image');
  assert.equal((await browser.popup({ type: 'set_developer_origins', origins: ['https://example.test'] })).ok, true);
  assert.equal((await browser.command('debug_console', 7)).result.entries.length, 0);
});

test('removing a developer origin during initialization does not enable subsequent network collection', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers<void>();
  browser.blockNextMethod('Runtime.enable', pending.promise);
  const result = browser.command('debug_network', 7);
  await new Promise(setImmediate);
  assert.equal((await browser.popup({ type: 'set_developer_origins', origins: [] })).ok, true);
  pending.resolve();
  assert.equal((await result).error.code, 'DEBUG_ORIGIN_NOT_ALLOWED');
  assert.equal(browser.methods.includes('Network.enable'), false);
  assert.equal((await browser.popup({ type: 'set_developer_origins', origins: ['https://example.test'] })).ok, true);
  assert.equal((await browser.command('debug_network', 7)).result.entries.length, 0);
});

test('removing a developer origin suppresses a pending performance result', { timeout: 5_000 }, async () => {
  const browser = await browserFixture();
  const pending = Promise.withResolvers<void>();
  browser.blockNextMethod('Runtime.evaluate', pending.promise);
  const result = browser.command('debug_performance', 7);
  await new Promise(setImmediate);
  assert.equal((await browser.popup({ type: 'set_developer_origins', origins: [] })).ok, true);
  pending.resolve();
  assert.equal((await result).error.code, 'DEBUG_ORIGIN_NOT_ALLOWED');
});
