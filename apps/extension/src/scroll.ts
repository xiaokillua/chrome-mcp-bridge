import type { RefState } from './page';

// This fixed function is serialized into the tab's isolated world.
export function scrollVertical(deltaY: number, ref?: string) {
  if (!Number.isInteger(deltaY) || Math.abs(deltaY) > 6000) return { error: 'INVALID_ARGUMENT' } as const;
  const root = document.scrollingElement;
  let element = root;
  let reversed = false;

  if (ref !== undefined) {
    const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
    if (!state || !ref.startsWith(state.nonce + ':region:')) return { error: 'STALE_REF' } as const;
    element = state.refs.get(ref) ?? null;
    if (!element?.isConnected || element.ownerDocument !== document ||
        state.fingerprints.get(ref) !== state.regionFingerprint(element)) {
      return { error: 'STALE_REF' } as const;
    }
    const style = getComputedStyle(element);
    if (element === root || !['auto', 'scroll', 'overlay'].includes(style.overflowY) ||
        typeof state.regionVisible !== 'function' || !state.regionVisible(element) ||
        element.scrollHeight <= element.clientHeight + 1) {
      return { error: 'SCROLL_REGION_UNAVAILABLE' } as const;
    }
    reversed = (style.display === 'flex' || style.display === 'inline-flex') &&
      style.flexDirection === 'column-reverse' && style.writingMode === 'horizontal-tb';
  }

  if (!element?.isConnected) return { error: 'SCROLL_TARGET_UNAVAILABLE' } as const;
  const before = element.scrollTop;
  if (deltaY !== 0) element.scrollBy({ top: deltaY, behavior: 'instant' });
  const after = element.scrollTop;
  const extent = Math.max(0, element.scrollHeight - element.clientHeight);
  const top = reversed ? -extent : 0;
  const bottom = reversed ? 0 : extent;
  return {
    deltaY,
    before,
    after,
    movedBy: after - before,
    atTop: after <= top + 1,
    atBottom: after >= bottom - 1,
    target: ref === undefined ? 'document' as const : 'region' as const,
  };
}
