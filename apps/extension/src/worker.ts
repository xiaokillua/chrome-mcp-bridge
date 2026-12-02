import { BridgeError, type Audit, type Command, type ExtensionState, type Owner, type PublicTab } from './types';
import { redact, safeUrl } from './redact';
import { watchNavigationTarget } from './navigation-target';
import { containsRenderedText } from './wait-text';
import { scrollVertical } from './scroll';
import { checkActiveField, confirmFillTarget, elementExists, elementPoint, pageSnapshot, performanceSnapshot, prepareFill, readCheckState, selectOption, verifyFilledValue } from './page';

interface Assignment { owner: string; remote: boolean }
interface PageState { contextId?: number; nonce?: string; generation: number }
interface ConsoleEntry { cursor: number; level: string; text: string; time: string }
interface NetworkEntry { cursor: number; url: string; method: string; status?: number; durationMs?: number; failed?: boolean }
interface DebugState { console: ConsoleEntry[]; network: NetworkEntry[]; next: number; requests: Map<string, { entry: NetworkEntry; start: number }> }
interface Config { pair?: { port: number; token: string }; paused?: boolean; developerOrigins?: string[]; remoteOrigins?: string[] }

let socket: WebSocket | undefined;
let connected = false;
let paused = false;
let lastError: string | undefined;
let config: Config = {};
let owners: Owner[] = [];
let connectionGeneration = 0;
let heartbeat: ReturnType<typeof setInterval> | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
const assignments = new Map<number, Assignment>();
const pages = new Map<number, PageState>();
const attached = new Set<number>();
const debug = new Map<number, DebugState>();
const audit: Audit[] = [];
const controllers = new Map<string, AbortController>();
const commandOwners = new Map<string, string>();
const commandTabs = new Map<string, number>();
const pendingRevocations = new Map<string, { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
const completed = new Map<string, unknown>();
const seen = new Set<string>();
const tabQueues = new Map<number, Promise<unknown>>();

function fail(code: string, message: string): never { throw new BridgeError(code, message); }
const isLoopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
function parsePageUrl(value: unknown): URL {
  if (typeof value !== 'string') return fail('INVALID_ARGUMENT', 'A full HTTP or HTTPS URL is required.');
  let url: URL;
  try { url = new URL(value); } catch { return fail('INVALID_URL', 'A full HTTP or HTTPS URL is required.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return fail('RESTRICTED_URL', 'Only HTTP and HTTPS pages without embedded credentials are supported.');
  if (['chromewebstore.google.com', 'chrome.google.com'].includes(url.hostname)) return fail('RESTRICTED_URL', 'Chrome extension store pages are not supported.');
  return url;
}
const allowsRemote = (url: URL) => (config.remoteOrigins ?? []).includes(url.origin);
const allowsDebug = (url: URL) => isLoopback(url) || (config.developerOrigins ?? []).includes(url.origin);
function send(value: unknown) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value)); }
function log(action: string, status: string, owner?: string, tabId?: number) {
  audit.unshift({ time: new Date().toISOString(), action, status, owner, tabId });
  if (audit.length > 80) audit.length = 80;
}
async function tabData(ownedOnly: boolean): Promise<PublicTab[]> {
  const all = await chrome.tabs.query({});
  return all.filter((tab) => {
    if (tab.id === undefined || tab.incognito || !/^https?:\/\//.test(tab.url ?? '') || (ownedOnly && !assignments.has(tab.id))) return false;
    if (ownedOnly && assignments.get(tab.id)?.remote) {
      try { if (!allowsRemote(parsePageUrl(tab.url))) return false; } catch { return false; }
    }
    return true;
  })
    .map((tab) => ({ tabId: tab.id!, owner: assignments.get(tab.id!)?.owner, title: redact(tab.title, 160), url: safeUrl(tab.url ?? '') }));
}
async function publishState() {
  send({ type: 'state', paused, tabs: await tabData(true), audit: audit.slice(0, 30) });
  await chrome.action.setBadgeText({ text: paused ? 'STOP' : connected ? 'ON' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: paused ? '#a83232' : '#176a51' });
}
async function state(): Promise<ExtensionState> {
  return { connected, paired: !!config.pair, paused, owners, tabs: await tabData(false), audit: audit.slice(0, 30), developerOrigins: config.developerOrigins ?? [], remoteOrigins: config.remoteOrigins ?? [], error: lastError };
}
function clearPage(tabId: number) {
  const previous = pages.get(tabId);
  pages.set(tabId, { generation: (previous?.generation ?? 0) + 1 });
  debug.delete(tabId);
}
async function detach(tabId: number) {
  attached.delete(tabId);
  debug.delete(tabId);
  try { await chrome.debugger.detach({ tabId }); } catch { /* Already detached or tab closed. */ }
}
async function invalidate(owner?: string) {
  const removed: number[] = [];
  for (const [tabId, assignment] of assignments) {
    if (!owner || owner === assignment.owner) { assignments.delete(tabId); clearPage(tabId); removed.push(tabId); }
  }
  for (const [id, controller] of controllers) { if (!owner || commandOwners.get(id) === owner) controller.abort(); }
  await Promise.allSettled(removed.map(detach));
  await publishState();
}
async function setPaused(value: boolean) {
  paused = value; config.paused = value;
  await chrome.storage.local.set({ config });
  if (value) {
    for (const controller of controllers.values()) controller.abort();
    for (const tabId of assignments.keys()) { clearPage(tabId); await detach(tabId); }
  }
  send({ type: 'paused', paused });
  log(value ? 'pause' : 'resume', 'ok');
  await publishState();
}
function ensureRunning(signal: AbortSignal) {
  if (signal.aborted) fail('CANCELLED', 'The operation was cancelled; any completed browser action cannot be undone.');
  if (paused) fail('PAUSED', 'Browser control is paused in the extension.');
  if (!connected) fail('DISCONNECTED', 'The broker is disconnected.');
}
function numberArg(args: Record<string, unknown>, name: string): number {
  const value = args[name];
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail('INVALID_ARGUMENT', `${name} must be a finite number.`);
  return value;
}
function stringArg(args: Record<string, unknown>, name: string, max = 10000): string {
  const value = args[name];
  if (typeof value !== 'string' || value.length > max) return fail('INVALID_ARGUMENT', `${name} must be a string of at most ${max} characters.`);
  return value;
}
async function ownedTab(command: Command, signal: AbortSignal): Promise<{ tab: chrome.tabs.Tab; url: URL; tabId: number }> {
  ensureRunning(signal);
  const tabId = numberArg(command.args, 'tabId');
  if (!Number.isInteger(tabId)) fail('INVALID_ARGUMENT', 'tabId must be an integer.');
  const assignment = assignments.get(tabId);
  if (!assignment || assignment.owner !== command.owner) fail('TAB_NOT_OWNED', 'Assign this tab to the client in the extension, or create a new tab.');
  let tab: chrome.tabs.Tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return fail('TAB_CLOSED', 'The tab was closed.'); }
  ensureRunning(signal);
  if (assignments.get(tabId) !== assignment) fail('TAB_NOT_OWNED', 'This tab no longer belongs to the session.');
  if (tab.incognito) fail('RESTRICTED_TAB', 'Incognito tabs are not supported.');
  const url = parsePageUrl(tab.url ?? tab.pendingUrl);
  if ((command.remote || assignment.remote) && !allowsRemote(url)) fail('ORIGIN_NOT_ALLOWED', 'Add this exact origin to Remote allowed origins in the extension.');
  return { tab, tabId, url };
}
async function cdp<T = Record<string, unknown>>(tabId: number, method: string, params: Record<string, unknown> = {}): Promise<T> {
  return await chrome.debugger.sendCommand({ tabId }, method, params) as T;
}
async function attach(tabId: number) {
  if (attached.has(tabId)) return;
  const assignment = assignments.get(tabId);
  if (!assignment) fail('TAB_NOT_OWNED', 'This tab no longer belongs to the session.');
  try { await chrome.debugger.attach({ tabId }, '1.3'); }
  catch { return fail('DEBUGGER_UNAVAILABLE', 'Chrome refused the debugger connection. Close conflicting DevTools or another debugging client, then retry.'); }
  if (assignments.get(tabId) !== assignment || paused || !connected) {
    await detach(tabId);
    return fail('CANCELLED', 'Browser control stopped while Chrome was attaching the debugger.');
  }
  attached.add(tabId);
  await cdp(tabId, 'Page.enable');
}
async function world(tabId: number): Promise<number> {
  await attach(tabId);
  let page = pages.get(tabId);
  if (!page) { page = { generation: 0 }; pages.set(tabId, page); }
  if (page.contextId !== undefined) return page.contextId;
  const tree = await cdp<{ frameTree: { frame: { id: string } } }>(tabId, 'Page.getFrameTree');
  const result = await cdp<{ executionContextId: number }>(tabId, 'Page.createIsolatedWorld', { frameId: tree.frameTree.frame.id, worldName: 'chrome-mcp-bridge', grantUniveralAccess: false });
  page.contextId = result.executionContextId;
  return result.executionContextId;
}
async function runFixed<T>(tabId: number, fn: (...args: any[]) => T, args: unknown[] = []): Promise<T> {
  const contextId = await world(tabId);
  const result = await cdp<{ result: { value?: T }; exceptionDetails?: unknown }>(tabId, 'Runtime.evaluate', {
    contextId,
    expression: `(${fn.toString()})(${args.map((arg) => JSON.stringify(arg)).join(',')})`,
    returnByValue: true,
    awaitPromise: false,
  });
  if (result.exceptionDetails) fail('PAGE_CHANGED', 'The page changed during the operation. Read a fresh snapshot.');
  return result.result.value as T;
}
function checkPageResult<T extends { error?: string }>(result: T): asserts result is Exclude<T, { error: string }> {
  if (result?.error) {
    const messages: Record<string, string> = {
      SENSITIVE_FIELD: 'Password, one-time-code and payment fields require manual entry.',
      OUTCOME_UNKNOWN: 'The control may have changed. Read a fresh snapshot before taking another action.',
      AMBIGUOUS_OPTION: 'Multiple visible options have that exact label. Choose an unambiguous option.',
      OPTION_NOT_FOUND: 'No visible option matches that exact trimmed label. Read a fresh snapshot.',
      OPTION_DISABLED: 'That option or its option group is disabled.',
      UNSUPPORTED_FIELD: 'This control type is not supported by the requested tool.',
    };
    fail(result.error, messages[result.error] ?? 'The element is unavailable. Read a new snapshot and retry.');
  }
}
function validateRef(tabId: number, ref: string, kind: 'control' | 'region' = 'control') {
  const nonce = pages.get(tabId)?.nonce;
  if (!nonce || !ref.startsWith(`${nonce}:`)) fail('STALE_REF', 'The reference expired. Read a fresh browser_snapshot.');
  const isRegion = ref.startsWith(`${nonce}:region:`);
  if (isRegion !== (kind === 'region')) fail('WRONG_REF_TYPE', 'Use scrollRegions refs for scrolling and elements refs for control actions.');
}
async function waitLoaded(tabId: number, signal: AbortSignal, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    ensureRunning(signal);
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  fail('TIMEOUT', 'The page did not finish loading before the timeout. Inspect its current state before retrying.');
}
async function assignNavigationTarget(
  sourceTabId: number,
  source: Assignment,
  tabId: number,
  signal: AbortSignal,
): Promise<number | undefined> {
  const deadline = Date.now() + 2_500;
  while (Date.now() < deadline) {
    ensureRunning(signal);
    if (assignments.get(sourceTabId) !== source || assignments.has(tabId)) return undefined;
    let tab: chrome.tabs.Tab;
    try { tab = await chrome.tabs.get(tabId); } catch { return undefined; }
    ensureRunning(signal);
    if (assignments.get(sourceTabId) !== source || assignments.has(tabId) || tab.incognito) return undefined;
    if (tab.status === 'complete' && !tab.pendingUrl && tab.url !== 'about:blank') {
      let url: URL;
      try { url = parsePageUrl(tab.url); } catch { return undefined; }
      if (source.remote && !allowsRemote(url)) return undefined;
      assignments.set(tabId, { ...source });
      clearPage(tabId);
      return tabId;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return undefined;
}

async function startDebug(tabId: number, guard: () => Promise<void>) {
  await guard();
  await attach(tabId);
  await guard();
  if (debug.has(tabId)) return;
  const buffer: DebugState = { console: [], network: [], next: 1, requests: new Map() };
  debug.set(tabId, buffer);
  try {
    await cdp(tabId, 'Runtime.enable');
    await guard();
    await cdp(tabId, 'Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
    await guard();
  } catch (error) {
    if (debug.get(tabId) === buffer) debug.delete(tabId);
    throw error;
  }
}

async function execute(command: Command, signal: AbortSignal): Promise<unknown> {
  ensureRunning(signal);
  const args = command.args;
  if (command.tool === 'browser_tabs') {
    return { tabs: (await tabData(true)).filter((tab) => tab.owner === command.owner && (!command.remote || allowsRemote(parsePageUrl(tab.url)))) };
  }
  if (command.tool === 'browser_open') {
    const url = parsePageUrl(args.url);
    if (command.remote && !allowsRemote(url)) fail('ORIGIN_NOT_ALLOWED', 'Allow this exact remote origin in the extension first.');
    ensureRunning(signal);
    const tab = await chrome.tabs.create({ url: url.href, active: false });
    ensureRunning(signal);
    if (tab.id === undefined) fail('TAB_CREATE_FAILED', 'Chrome did not return a new tab.');
    assignments.set(tab.id!, { owner: command.owner, remote: !!command.remote });
    clearPage(tab.id!);
    try {
      await waitLoaded(tab.id!, signal);
      const result = await ownedTab({ ...command, args: { tabId: tab.id! } }, signal);
      return { tabId: result.tabId, url: safeUrl(result.url.href), title: redact(result.tab.title, 160) };
    } finally { await publishState(); }
  }
  const { tabId, url } = await ownedTab(command, signal);
  const generation = pages.get(tabId)?.generation ?? 0;
  const guard = async () => {
    ensureRunning(signal);
    const current = await ownedTab(command, signal);
    if ((pages.get(tabId)?.generation ?? 0) !== generation) fail('PAGE_CHANGED', 'Navigation invalidated the operation. Read a fresh snapshot.');
    return current;
  };
  const guardDebug = async () => {
    const current = await guard();
    if (!allowsDebug(current.url)) fail('DEBUG_ORIGIN_NOT_ALLOWED', 'Developer tools are enabled for loopback pages and explicitly listed developer origins only.');
  };
  switch (command.tool) {
    case 'browser_navigate': {
      const target = parsePageUrl(args.url);
      if (command.remote && !allowsRemote(target)) fail('ORIGIN_NOT_ALLOWED', 'Allow this exact remote origin in the extension first.');
      await guard(); clearPage(tabId);
      await chrome.tabs.update(tabId, { url: target.href });
      await waitLoaded(tabId, signal);
      const result = await ownedTab(command, signal);
      return { tabId, url: safeUrl(result.url.href), title: redact(result.tab.title, 160) };
    }
    case 'browser_close': {
      const assignment = assignments.get(tabId);
      const confirmAssignment = () => {
        ensureRunning(signal);
        if (assignments.get(tabId) !== assignment) fail('TAB_NOT_OWNED', 'This tab no longer belongs to the session.');
      };
      await guard(); confirmAssignment();
      await detach(tabId);
      await ownedTab(command, signal); confirmAssignment();
      await chrome.tabs.remove(tabId);
      return { closed: true, tabId };
    }
    case 'browser_snapshot': {
      const nonce = crypto.randomUUID();
      const scope = args.scope ?? 'auto';
      const controlOffset = args.controlOffset ?? 0;
      const regionOffset = args.regionOffset ?? 0;
      if (scope !== 'auto' && scope !== 'viewport' && scope !== 'document') fail('INVALID_ARGUMENT', 'Unknown snapshot scope.');
      for (const offset of [controlOffset, regionOffset]) {
        if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
          fail('INVALID_ARGUMENT', 'Snapshot offsets must be non-negative integers.');
        }
      }
      const result = await runFixed(tabId, pageSnapshot, [nonce, args.mode === 'controls' ? 'controls' : 'full', scope, controlOffset, regionOffset]);
      await guard();
      pages.get(tabId)!.nonce = nonce;
      return {
        tabId, url: safeUrl(url.href), ...result, title: redact(result.title, 200), text: redact(result.text, 12000),
        ...(result.scrollRegions && { scrollRegions: result.scrollRegions.map(region => ({ ...region, name: redact(region.name, 160) })) }),
        elements: result.elements.map((element) => ({
          ...element, name: redact(element.name, 160),
          ...(element.href ? { href: safeUrl(element.href) } : {}),
          ...(element.options ? { options: element.options.map((label) => redact(label, 200)) } : {}),
          ...(element.selectedLabel !== undefined ? { selectedLabel: redact(element.selectedLabel, 200) } : {}),
        })),
      };
    }
    case 'browser_screenshot': {
      await attach(tabId); await guard();
      const result = await cdp<{ data: string }>(tabId, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
      await guard();
      if (result.data.length > 12_000_000) fail('OUTPUT_TOO_LARGE', 'Screenshot exceeds the 9 MB image limit.');
      return { tabId, mimeType: 'image/png', data: result.data };
    }
    case 'browser_click': {
      const ref = stringArg(args, 'ref', 150); validateRef(tabId, ref);
      const point = await runFixed(tabId, elementPoint, [ref, true]); checkPageResult(point);
      await guard();
      const source = assignments.get(tabId);
      if (!source) return fail('TAB_NOT_OWNED', 'This tab no longer belongs to the session.');
      const destination = point.newTabUrl ? parsePageUrl(point.newTabUrl) : undefined;
      if (destination && (source.remote || command.remote) && !allowsRemote(destination)) {
        return fail('ORIGIN_NOT_ALLOWED', 'Allow the exact link destination in the extension before opening it.');
      }
      const target = destination ? watchNavigationTarget(tabId, destination.href, signal) : undefined;
      try {
        await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
        await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
        ensureRunning(signal);
        await ownedTab(command, signal);
        if (!target) return { tabId, clicked: ref };
        const targetId = await target.result;
        if (targetId === undefined) return { tabId, clicked: ref, newTabStatus: 'not_detected' };
        const newTabId = await assignNavigationTarget(tabId, source, targetId, signal);
        return newTabId === undefined
          ? { tabId, clicked: ref, newTabStatus: 'unassigned' }
          : { tabId, clicked: ref, newTabId };
      } finally {
        target?.cancel();
      }
    }
    case 'browser_fill': {
      const ref = stringArg(args, 'ref', 150); const text = stringArg(args, 'text', 20000); validateRef(tabId, ref);
      const result = await runFixed(tabId, prepareFill, [ref, true]); checkPageResult(result);
      await guard();
      checkPageResult(await runFixed(tabId, confirmFillTarget, [ref]));
      ensureRunning(signal);
      try {
        if (text.length) await cdp(tabId, 'Input.insertText', { text });
        else {
          await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
          await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        }
        // This confirms local field state, not submission or server persistence.
        for (let sample = 0; sample < 2; sample++) {
          if (sample > 0) await new Promise((resolve) => setTimeout(resolve, 100));
          await guard();
          const observed = await runFixed(tabId, verifyFilledValue, [ref, text]);
          if (observed.error || observed.matches !== true) fail('OUTCOME_UNKNOWN', 'The field did not retain the requested text. Inspect the page before taking another action.');
          await guard();
        }
        return { tabId, filled: ref, characterCount: text.length, verified: true };
      } catch {
        return fail('OUTCOME_UNKNOWN', 'Text entry may have changed the field, but its final value was not confirmed. Inspect the page before taking another action.');
      }
    }
    case 'browser_select': {
      const ref = stringArg(args, 'ref', 150); const optionLabel = stringArg(args, 'optionLabel', 200); validateRef(tabId, ref);
      await guard();
      let selected: ReturnType<typeof selectOption>;
      try { selected = await runFixed(tabId, selectOption, [ref, optionLabel]); }
      catch { return fail('OUTCOME_UNKNOWN', 'The option may have changed. Read a fresh snapshot before taking another action.'); }
      checkPageResult(selected);
      try {
        await guard();
        const observed = await runFixed(tabId, selectOption, [ref, optionLabel, true]);
        if (observed.error || !observed.verified) fail('OUTCOME_UNKNOWN', 'The requested selection was not confirmed. Read a fresh snapshot before taking another action.');
        await guard();
        return { tabId, ref, changed: selected.changed ?? false, selectedLabel: redact(observed.selectedLabel, 200), verified: true };
      } catch { return fail('OUTCOME_UNKNOWN', 'The option may have changed. Read a fresh snapshot before taking another action.'); }
    }
    case 'browser_set_checked': {
      const ref = stringArg(args, 'ref', 150); validateRef(tabId, ref);
      if (typeof args.checked !== 'boolean') fail('INVALID_ARGUMENT', 'checked must be true or false.');
      const wanted = args.checked;
      const initial = await runFixed(tabId, readCheckState, [ref]); checkPageResult(initial);
      if (initial.kind === 'radio' && !wanted) fail('UNSUPPORTED_STATE', 'A native radio can only be selected. Select another radio in its group to change the choice.');
      await guard();
      if (initial.checked === wanted) return { tabId, ref, changed: false, checked: wanted, verified: true };
      const point = await runFixed(tabId, elementPoint, [ref, true]); checkPageResult(point);
      await guard();
      const before = await runFixed(tabId, readCheckState, [ref]); checkPageResult(before);
      ensureRunning(signal);
      if (before.checked === wanted) return { tabId, ref, changed: false, checked: wanted, verified: true };
      try {
        await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
        await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
        const deadline = Date.now() + 750;
        do {
          await guard();
          const observed = await runFixed(tabId, readCheckState, [ref]);
          if (observed.error) break;
          if (observed.checked === wanted) { await guard(); return { tabId, ref, changed: true, checked: wanted, verified: true }; }
          await new Promise((resolve) => setTimeout(resolve, 50));
        } while (Date.now() < deadline);
      } catch { /* A click may already have been accepted; never replay it. */ }
      return fail('OUTCOME_UNKNOWN', 'The checkbox or radio may have changed, but its requested state was not confirmed. Read a fresh snapshot before taking another action.');
    }
    case 'browser_press': {
      const key = stringArg(args, 'key', 30);
      const keys: Record<string, [string, string, number, number?]> = { Enter: ['Enter', 'Enter', 13], Tab: ['Tab', 'Tab', 9], Escape: ['Escape', 'Escape', 27], Backspace: ['Backspace', 'Backspace', 8], Delete: ['Delete', 'Delete', 46], ArrowUp: ['ArrowUp', 'ArrowUp', 38], ArrowDown: ['ArrowDown', 'ArrowDown', 40], ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37], ArrowRight: ['ArrowRight', 'ArrowRight', 39], Home: ['Home', 'Home', 36], End: ['End', 'End', 35], PageUp: ['PageUp', 'PageUp', 33], PageDown: ['PageDown', 'PageDown', 34], Space: [' ', 'Space', 32], 'Control+A': ['a', 'KeyA', 65, 2], 'Meta+A': ['a', 'KeyA', 65, 4], 'Shift+Tab': ['Tab', 'Tab', 9, 8] };
      const definition = keys[key]; if (!definition) fail('UNSUPPORTED_KEY', 'Use a navigation key, Enter, Space, Control+A, Meta+A, or Shift+Tab.');
      checkPageResult(await runFixed(tabId, checkActiveField, [true])); await guard();
      const params = { key: definition[0], code: definition[1], windowsVirtualKeyCode: definition[2], modifiers: definition[3] ?? 0 };
      await cdp(tabId, 'Input.dispatchKeyEvent', { ...params, type: 'keyDown' });
      await cdp(tabId, 'Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
      ensureRunning(signal); await ownedTab(command, signal); return { tabId, pressed: key };
    }
    case 'browser_scroll': {
      const deltaY = numberArg(args, 'deltaY');
      if (!Number.isInteger(deltaY) || Math.abs(deltaY) > 6000) fail('INVALID_ARGUMENT', 'deltaY must be a whole number between -6000 and 6000.');
      const ref = args.ref === undefined ? undefined : stringArg(args, 'ref', 128);
      if (ref !== undefined) validateRef(tabId, ref, 'region');
      await world(tabId);
      await guard();
      let result: ReturnType<typeof scrollVertical>;
      try {
        result = await runFixed(tabId, scrollVertical, ref === undefined ? [deltaY] : [deltaY, ref]);
      } catch (error) {
        if (error instanceof BridgeError && error.code === 'PAGE_CHANGED') {
          return fail('OUTCOME_UNKNOWN', 'The tab changed while scrolling. Inspect its position before retrying.');
        }
        throw error;
      }
      if (result.error) {
        const message = result.error === 'STALE_REF'
          ? 'The scroll region reference expired. Take a fresh browser snapshot.'
          : 'The requested scroll target is unavailable. Take a fresh browser snapshot.';
        return fail(result.error, message);
      }
      try {
        await guard();
      } catch {
        return fail('OUTCOME_UNKNOWN', 'The tab changed after scrolling. Inspect its position before retrying.');
      }
      return { tabId, ...result };
    }
    case 'browser_wait': {
      const timeout = Math.min(15000, Math.max(0, typeof args.timeoutMs === 'number' ? args.timeoutMs : 5000));
      if (!Number.isFinite(timeout)) fail('INVALID_ARGUMENT', 'timeoutMs must be finite.');
      if (args.text !== undefined) {
        const text = stringArg(args, 'text', 300).trim();
        if (!text || args.ref !== undefined) return fail('INVALID_ARGUMENT', 'Provide a text value or an element reference.');
        const deadline = Date.now() + timeout;
        do {
          await guard();
          const found = await runFixed(tabId, containsRenderedText, [text]);
          await guard();
          if (found) return { tabId, ready: true, matched: 'text' };
          await new Promise(resolve => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        return fail('TIMEOUT', 'The specified text was not rendered before the timeout.');
      }
      if (args.ref === undefined) { await waitLoaded(tabId, signal, timeout); await ownedTab(command, signal); return { tabId, ready: true }; }
      const ref = stringArg(args, 'ref', 150); validateRef(tabId, ref);
      const deadline = Date.now() + timeout;
      do {
        await guard();
        if (await runFixed(tabId, elementExists, [ref])) return { tabId, ready: true, ref };
        await new Promise((resolve) => setTimeout(resolve, 100));
      } while (Date.now() < deadline);
      return fail('TIMEOUT', 'The referenced element was not visible before the timeout.');
    }
    case 'debug_console':
    case 'debug_network': {
      await startDebug(tabId, guardDebug); await guardDebug();
      const buffer = debug.get(tabId)!;
      const cursor = typeof args.cursor === 'number' ? args.cursor : 0;
      const entries = command.tool === 'debug_console' ? buffer.console : buffer.network;
      return { tabId, entries: entries.filter((item) => item.cursor > cursor).sort((a, b) => a.cursor - b.cursor).slice(-100), nextCursor: buffer.next - 1, collection: 'Events are collected after the first debug call; navigation clears the buffer.' };
    }
    case 'debug_performance': {
      await guardDebug();
      const result = await runFixed(tabId, performanceSnapshot); await guardDebug(); return { tabId, ...result };
    }
    default: return fail('UNKNOWN_TOOL', 'This browser tool is not supported.');
  }
}

async function handleCommand(command: Command) {
  if (typeof command.id !== 'string' || command.id.length > 150 || typeof command.owner !== 'string' || command.owner.length > 150 || typeof command.tool !== 'string' || command.tool.length > 80 || !command.args || typeof command.args !== 'object' || Array.isArray(command.args)) return;
  if (!seen.has(command.id) && seen.size >= 5000) {
    send({ type: 'result', id: command.id, error: { code: 'SESSION_LIMIT', message: 'Reconnect the broker after 5000 operations to start a fresh control session.' } });
    return;
  }
  if (seen.has(command.id)) {
    if (completed.has(command.id)) send(completed.get(command.id));
    else send({ type: 'result', id: command.id, error: { code: 'DUPLICATE_OPERATION', message: 'This operation was already dispatched; it will not be repeated.' } });
    return;
  }
  seen.add(command.id);
  const controller = new AbortController(); controllers.set(command.id, controller);
  commandOwners.set(command.id, command.owner);
  if (typeof command.args.tabId === 'number') commandTabs.set(command.id, command.args.tabId);
  const epoch = connectionGeneration;
  const run = async () => {
    let response: unknown;
    try {
      if (epoch !== connectionGeneration) fail('CANCELLED', 'The connection changed before this operation could run.');
      const result = await execute(command, controller.signal);
      response = { type: 'result', id: command.id, result };
      log(command.tool, 'ok', command.owner, typeof command.args.tabId === 'number' ? command.args.tabId : undefined);
    } catch (error) {
      const code = error instanceof BridgeError ? error.code : 'BROWSER_ERROR';
      const message = error instanceof BridgeError ? error.message : 'The browser operation failed. Inspect the tab and retry with a fresh snapshot.';
      response = { type: 'result', id: command.id, error: { code, message } };
      log(command.tool, code, command.owner, typeof command.args.tabId === 'number' ? command.args.tabId : undefined);
    }
    controllers.delete(command.id); commandOwners.delete(command.id); commandTabs.delete(command.id);
    if (epoch !== connectionGeneration) return;
    // Large screenshots must not accumulate in the service worker's response cache.
    completed.set(command.id, JSON.stringify(response).length <= 100_000 ? response : { type: 'result', id: command.id, error: { code: 'RESULT_NOT_RETAINED', message: 'The operation already completed; its large result is not retained. It will not be replayed.' } });
    while (completed.size > 50) completed.delete(completed.keys().next().value!);
    send(response); await publishState();
  };
  const tabId = typeof command.args.tabId === 'number' ? command.args.tabId : -1;
  const previous = tabQueues.get(tabId) ?? Promise.resolve();
  const queued = previous.catch(() => {}).then(run);
  tabQueues.set(tabId, queued);
  void queued.finally(() => { if (tabQueues.get(tabId) === queued) tabQueues.delete(tabId); });
}

function connect() {
  if (!config.pair || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
  const current = new WebSocket(`ws://127.0.0.1:${config.pair.port}/extension`);
  socket = current;
  current.onopen = () => current.send(JSON.stringify({ type: 'hello', token: config.pair!.token }));
  current.onmessage = (event) => {
    if (socket !== current || typeof event.data !== 'string' || event.data.length > 1_000_000) return;
    let message: any;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === 'ready') {
      connectionGeneration++; seen.clear(); completed.clear(); owners = []; connected = true; lastError = undefined;
      void invalidate().then(() => { send({ type: 'paused', paused }); void publishState(); });
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = setInterval(() => send({ type: 'ping' }), 20000);
    } else if (message.type === 'owners' && connected) {
      owners = Array.isArray(message.owners) ? message.owners.filter((owner: Owner) => typeof owner.id === 'string' && typeof owner.label === 'string').map((owner: Owner) => ({ ...owner, label: redact(owner.label, 100) })) : [];
    } else if (message.type === 'revoked' || message.type === 'revoke_failed') {
      const key = typeof message.owner === 'string' ? message.owner : '*';
      const pending = pendingRevocations.get(key);
      if (pending) { clearTimeout(pending.timer); pendingRevocations.delete(key); if (message.type === 'revoked') pending.resolve(); else pending.reject(new Error('Local control stopped, but the broker could not confirm credential revocation.')); }
    } else if (message.type === 'invalidate') { void invalidate(typeof message.owner === 'string' ? message.owner : undefined); }
    else if (message.type === 'cancel') { controllers.get(message.id)?.abort(); }
    else if (message.type === 'command' && connected) { void handleCommand(message); }
    else if (message.type === 'error') { lastError = 'Pairing was rejected. Copy a new setup string from the broker.'; }
  };
  current.onerror = () => { lastError = 'Cannot connect to the local broker. Start it and check the pairing string.'; };
  current.onclose = () => {
    if (socket !== current) return;
    socket = undefined; connected = false; owners = []; connectionGeneration++;
    for (const pending of pendingRevocations.values()) { clearTimeout(pending.timer); pending.reject(new Error('Local control stopped, but the connection closed before credential revocation was confirmed.')); }
    pendingRevocations.clear();
    if (heartbeat) clearInterval(heartbeat);
    void invalidate();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  };
}

chrome.debugger.onEvent.addListener((source, method, raw) => {
  const tabId = source.tabId;
  if (tabId === undefined || !assignments.has(tabId)) return;
  const params = raw as Record<string, any> | undefined;
  if (method === 'Page.frameNavigated' && !params?.frame?.parentId) { clearPage(tabId); return; }
  const buffer = debug.get(tabId); if (!buffer || !params) return;
  if (method === 'Runtime.consoleAPICalled') {
    const values = (Array.isArray(params.args) ? params.args : []).map((arg: any) => {
      if (['string', 'number', 'boolean'].includes(arg.type)) return redact(arg.value, 1000);
      if (arg.subtype === 'null') return 'null';
      return `[${arg.subtype || arg.type || 'object'}]`;
    });
    buffer.console.push({ cursor: buffer.next++, level: String(params.type ?? 'log'), text: redact(values.join(' '), 3000), time: new Date().toISOString() });
    if (buffer.console.length > 200) buffer.console.shift();
  } else if (method === 'Runtime.exceptionThrown') {
    buffer.console.push({ cursor: buffer.next++, level: 'error', text: redact(params.exceptionDetails?.text ?? 'Uncaught exception', 1000), time: new Date().toISOString() });
    if (buffer.console.length > 200) buffer.console.shift();
  } else if (method === 'Network.requestWillBeSent') {
    if (!/^https?:\/\//.test(params.request?.url ?? '')) return;
    const entry = { cursor: buffer.next++, url: safeUrl(params.request.url), method: String(params.request.method).slice(0, 16) };
    buffer.network.push(entry); buffer.requests.set(params.requestId, { entry, start: params.timestamp });
    if (buffer.network.length > 200) buffer.network.shift();
    if (buffer.requests.size > 200) buffer.requests.delete(buffer.requests.keys().next().value!);
  } else if (method === 'Network.responseReceived') {
    const request = buffer.requests.get(params.requestId);
    if (request) { request.entry.status = Number(params.response?.status); request.entry.cursor = buffer.next++; }
  } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
    const request = buffer.requests.get(params.requestId);
    if (request) { request.entry.durationMs = Math.max(0, Math.round((params.timestamp - request.start) * 1000)); request.entry.failed = method === 'Network.loadingFailed'; request.entry.cursor = buffer.next++; buffer.requests.delete(params.requestId); }
  }
});
chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = source.tabId;
  if (tabId === undefined) return;
  attached.delete(tabId); clearPage(tabId);
  if (reason === 'canceled_by_user') {
    // Chrome's Cancel / DevTools takeover is a user stop, not a reconnect hint.
    // Release synchronously before another queued command can attach again.
    const assignment = assignments.get(tabId);
    assignments.delete(tabId);
    for (const [id, controller] of controllers) { if (commandTabs.get(id) === tabId) controller.abort(); }
    if (assignment) log('debugger_detached', 'CONTROL_RELEASED', assignment.owner, tabId);
    void publishState();
  }
});
chrome.tabs.onRemoved.addListener((tabId) => { assignments.delete(tabId); pages.delete(tabId); attached.delete(tabId); debug.delete(tabId); void publishState(); });
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!assignments.has(tabId)) return;
  if (change.status === 'loading' || change.url) clearPage(tabId);
  if (change.url) {
    const assignment = assignments.get(tabId)!;
    try {
      const url = parsePageUrl(tab.url ?? change.url);
      if (assignment.remote && !allowsRemote(url)) throw new Error('Origin denied');
    } catch { assignments.delete(tabId); void detach(tabId); log('navigation', 'ORIGIN_NOT_ALLOWED', assignment.owner, tabId); }
  }
  void publishState();
});

function originList(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) return fail('INVALID_ARGUMENT', 'Provide at most 100 exact HTTP or HTTPS origins.');
  return [...new Set(value.filter((item) => typeof item === 'string' && item.trim()).map((item) => parsePageUrl(item.trim()).origin))];
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('index.html')) return false;
  const handle = async () => {
    switch (message?.type) {
      case 'get_state': return state();
      case 'pair': {
        let pair: unknown;
        try { pair = JSON.parse(message.setup); } catch { fail('INVALID_PAIRING', 'Paste the JSON setup string printed by the broker.'); }
        const value = pair as { port?: unknown; token?: unknown };
        if (!value || typeof value.port !== 'number' || !Number.isInteger(value.port) || value.port < 1024 || value.port > 65535 || typeof value.token !== 'string' || value.token.length < 16 || value.token.length > 512) fail('INVALID_PAIRING', 'The setup string must contain a valid port and token.');
        const previous = socket; socket = undefined; previous?.close(); connected = false; connectionGeneration++;
        config.pair = { port: value.port as number, token: value.token as string };
        await chrome.storage.local.set({ config }); await invalidate(); connect(); return state();
      }
      case 'set_paused': await setPaused(!!message.paused); return state();
      case 'revoke': {
        if (!connected) fail('DISCONNECTED', 'Connect to the local broker to revoke its stored client credentials.');
        const owner = typeof message.owner === 'string' ? message.owner : undefined;
        const key = owner ?? '*';
        if (pendingRevocations.has(key)) fail('REVOKE_PENDING', 'Revocation is already pending.');
        const acknowledged = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { pendingRevocations.delete(key); reject(new Error('Local control stopped, but broker revocation was not confirmed. Reconnect and retry.')); }, 5000);
          pendingRevocations.set(key, { resolve, reject, timer });
        });
        send({ type: 'revoke', ...(owner ? { owner } : {}) });
        await invalidate(owner); await acknowledged; log('revoke', 'ok', owner); return state();
      }
      case 'assign_tab': {
        if (!connected) fail('DISCONNECTED', 'Connect to the local broker first.');
        const owner = owners.find((item) => item.id === message.owner); if (!owner) fail('UNKNOWN_OWNER', 'Choose an active client session.');
        const tab = await chrome.tabs.get(message.tabId);
        if (tab.incognito) fail('RESTRICTED_TAB', 'Incognito tabs are not supported.');
        const url = parsePageUrl(tab.url);
        if (owner.remote && !allowsRemote(url)) fail('ORIGIN_NOT_ALLOWED', 'Allow this origin before assigning it to a remote client.');
        const previous = assignments.get(message.tabId);
        if (previous && previous.owner !== owner.id) fail('TAB_BUSY', 'Revoke the existing assignment before changing the tab owner.');
        assignments.set(message.tabId, { owner: owner.id, remote: !!owner.remote }); clearPage(message.tabId);
        log('assign_tab', 'ok', owner.id, message.tabId); await publishState(); return state();
      }
      case 'set_developer_origins': {
        config.developerOrigins = originList(message.origins);
        const collectingTabs = [...debug.keys()];
        debug.clear();
        await chrome.storage.local.set({ config });
        await Promise.allSettled(collectingTabs.map(detach));
        return state();
      }
      case 'set_remote_origins':
        config.remoteOrigins = originList(message.origins); await chrome.storage.local.set({ config });
        for (const [tabId, assignment] of assignments) {
          if (!assignment.remote) continue;
          const tab = await chrome.tabs.get(tabId);
          if (!allowsRemote(parsePageUrl(tab.url))) { assignments.delete(tabId); clearPage(tabId); await detach(tabId); }
        }
        await publishState(); return state();
      default: return fail('UNKNOWN_MESSAGE', 'Unknown extension request.');
    }
  };
  void handle().then((result) => respond({ ok: true, state: result })).catch((error) => respond({ ok: false, error: error instanceof Error ? error.message : 'Extension request failed.' }));
  return true;
});
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'reconnect') connect(); });
void chrome.storage.local.get('config').then((stored) => {
  config = stored.config ?? {}; paused = config.paused ?? false;
  void chrome.alarms.create('reconnect', { periodInMinutes: 0.5 });
  connect(); void publishState();
});
