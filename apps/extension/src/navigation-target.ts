interface PendingNavigation {
  destination: string;
  finish: (tabId?: number) => void;
}

// A new tab belongs to a click only while we are handling that click and only
// when Chrome confirms the source frame and expected destination.
const pending = new Map<number, PendingNavigation>();

chrome.webNavigation.onCreatedNavigationTarget.addListener(details => {
  const click = pending.get(details.sourceTabId);
  if (click && details.sourceFrameId === 0 && details.tabId !== details.sourceTabId &&
      details.url === click.destination) {
    click.finish(details.tabId);
  }
});

export function watchNavigationTarget(sourceTabId: number, destination: string, signal: AbortSignal) {
  pending.get(sourceTabId)?.finish();
  let complete: (tabId?: number) => void = () => {};
  const result = new Promise<number | undefined>(resolve => { complete = resolve; });
  const cancel = () => finish();
  const finish = (tabId?: number) => {
    if (pending.get(sourceTabId)?.finish !== finish) return;
    pending.delete(sourceTabId);
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
    complete(tabId);
  };
  const timeout = setTimeout(cancel, 1_000);
  pending.set(sourceTabId, { destination, finish });
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  return { result, cancel };
}
