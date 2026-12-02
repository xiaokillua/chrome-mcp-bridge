/* These fixed functions run in an isolated world. Never accept executable source from a tool. */
export interface RefState {
  nonce: string;
  refs: Map<string, Element>;
  fingerprints: Map<string, string>;
  fingerprint: (element: Element) => string;
  regionFingerprint: (element: Element) => string;
  regionVisible: (element: Element) => boolean;
}

export function pageSnapshot(nonce: string, mode: 'full' | 'controls' = 'full', scope: 'auto' | 'viewport' | 'document' = 'auto', controlOffset = 0, regionOffset = 0) {
  const root = globalThis as typeof globalThis & { __mcpRefs?: RefState };
  const refs = new Map<string, Element>();
  const fingerprints = new Map<string, string>();
  const styles = new WeakMap<Element, CSSStyleDeclaration>();
  const rectangles = new WeakMap<Element, DOMRect>();
  const styleFor = (element: Element, live = false) => {
    if (live) return getComputedStyle(element);
    let style = styles.get(element);
    if (!style) { style = getComputedStyle(element); styles.set(element, style); }
    return style;
  };
  const rectFor = (element: Element, live = false) => {
    if (live) return element.getBoundingClientRect();
    let rect = rectangles.get(element);
    if (!rect) { rect = element.getBoundingClientRect(); rectangles.set(element, rect); }
    return rect;
  };
  const captionText = (element: Element) => {
    const caption = element.cloneNode(true) as HTMLElement;
    caption.querySelectorAll('input,textarea,select,option,button,[contenteditable],script,style,[hidden],[aria-hidden=true]').forEach((control) => control.remove());
    return (caption.textContent ?? '').replace(/\s+/g, ' ').trim();
  };
  const accessibleName = (element: Element) => {
    const isField = element.matches('input,textarea,select,[contenteditable]');
    const labelledBy = element.getAttribute('aria-labelledby');
    const labelledText = labelledBy?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    const labelText = (element as HTMLInputElement).labels ? Array.from((element as HTMLInputElement).labels!).map((item) => {
      return captionText(item);
    }).join(' ') : '';
    return (element.getAttribute('aria-label') || labelledText || labelText ||
      element.getAttribute('placeholder') || element.getAttribute('title') ||
      (isField ? '' : (element as HTMLElement).innerText || element.textContent || '')).replace(/\s+/g, ' ').trim();
  };
  const regionName = (element: Element) => {
    const labelledBy = element.getAttribute('aria-labelledby');
    const labelled = labelledBy?.split(/\s+/).map((id) => {
      const label = document.getElementById(id);
      return label ? captionText(label) : '';
    }).join(' ');
    const heading = element.querySelector('h1,h2,h3,h4,[role=heading]');
    return (element.getAttribute('aria-label') || labelled || (heading ? captionText(heading) : '') || element.getAttribute('title') || `${element.tagName.toLowerCase()} scroll area`).replace(/\s+/g, ' ').trim().slice(0, 100);
  };
  const fingerprint = (element: Element) => {
    const field = element as HTMLInputElement;
    return JSON.stringify([
      element.tagName, element.id, element.getAttribute('name'), element.getAttribute('type'),
      element.getAttribute('role'), element.getAttribute('autocomplete'), accessibleName(element).trim(),
      element instanceof HTMLAnchorElement ? element.href : '',
      element instanceof HTMLAnchorElement ? (element.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target') ?? '').toLowerCase() : '',
      field.form?.action ?? '', field.form?.method ?? '',
    ]);
  };
  const regionFingerprint = (element: Element) =>
    JSON.stringify([element.tagName, element.id, element.getAttribute('role'), regionName(element)]);
  const rendered = (element: Element, live = false) => {
    if (element.closest('[hidden],[aria-hidden=true],[inert]')) return false;
    const rect = rectFor(element, live);
    const style = styleFor(element, live);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.contentVisibility !== 'hidden';
  };
  type Box = { left: number; right: number; top: number; bottom: number };
  const intersect = (a: Box, b: Box): Box | undefined => {
    const result = { left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) };
    return result.right > result.left && result.bottom > result.top ? result : undefined;
  };
  const clipFor = (element: Element, live = false): Box | undefined => {
    let clip: Box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    let fixed = styleFor(element, live).position === 'fixed';
    for (let ancestor = element.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
      const style = styleFor(ancestor, live);
      // Fixed UI normally escapes a scrolling ancestor; transformed containing blocks do not.
      if (fixed && (style.transform !== 'none' || style.perspective !== 'none' || style.filter !== 'none' || /paint|layout|strict|content/.test(style.contain))) fixed = false;
      if (fixed) continue;
      const clipsX = /hidden|clip|scroll|auto|overlay/.test(style.overflowX);
      const clipsY = /hidden|clip|scroll|auto|overlay/.test(style.overflowY);
      fixed = style.position === 'fixed';
      if (!clipsX && !clipsY) continue;
      const rect = rectFor(ancestor, live);
      // Client dimensions are in layout pixels. Compare them in the same
      // viewport coordinates as getBoundingClientRect, including CSS scaling.
      const scaleX = ancestor instanceof HTMLElement && ancestor.offsetWidth > 0 ? rect.width / ancestor.offsetWidth : 1;
      const scaleY = ancestor instanceof HTMLElement && ancestor.offsetHeight > 0 ? rect.height / ancestor.offsetHeight : 1;
      const box = {
        left: clipsX ? rect.left + ancestor.clientLeft * scaleX : clip.left,
        right: clipsX ? rect.left + (ancestor.clientLeft + ancestor.clientWidth) * scaleX : clip.right,
        top: clipsY ? rect.top + ancestor.clientTop * scaleY : clip.top,
        bottom: clipsY ? rect.top + (ancestor.clientTop + ancestor.clientHeight) * scaleY : clip.bottom,
      };
      const next = intersect(clip, box);
      if (!next) return undefined;
      clip = next;
    }
    return clip;
  };
  const inViewport = (element: Element, live = false) => {
    if (!rendered(element, live)) return false;
    const clip = clipFor(element, live);
    return !!clip && !!intersect(rectFor(element, live), clip);
  };
  // The scroll handler reuses a live check; snapshot-local geometry caches must not leak into it.
  const regionVisible = (element: Element) => element.isConnected && inViewport(element, true);
  const referenceState = { nonce, refs, fingerprints, fingerprint, regionFingerprint, regionVisible };
  root.__mcpRefs = referenceState;
  const elements: { ref: string; tag: string; role: string; name: string; type?: string; href?: string; opensNewTab?: boolean; options?: string[]; optionsTruncated?: boolean; selectedLabel?: string; checked?: boolean | 'mixed' }[] = [];
  const candidates = Array.from(document.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=checkbox],[role=textbox],[contenteditable=true]'));
  const eligible = candidates.filter((element) => scope === 'viewport' ? inViewport(element) : rendered(element));
  const visibleControls = new Set<Element>();
  if (scope === 'auto' && eligible.length > 100) {
    for (const element of eligible) if (inViewport(element)) visibleControls.add(element);
    eligible.sort((left, right) => Number(visibleControls.has(right)) - Number(visibleControls.has(left)));
  }
  const offset = Number.isInteger(controlOffset) && controlOffset >= 0 ? controlOffset : 0;
  for (const element of eligible.slice(offset, offset + 100)) {
    const ref = `${nonce}:${elements.length}`;
    refs.set(ref, element);
    fingerprints.set(ref, fingerprint(element));
    const label = accessibleName(element);
    const href = element instanceof HTMLAnchorElement && /^https?:\/\//.test(element.href) ? element.href : undefined;
    const opensNewTab = !!href && (element.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target') ?? '').toLowerCase() === '_blank';
    const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
    const sensitive = /password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint);
    const details: { options?: string[]; optionsTruncated?: boolean; selectedLabel?: string; checked?: boolean | 'mixed' } = {};
    if (element instanceof HTMLSelectElement && !element.multiple && !sensitive) {
      const available = Array.from(element.options).filter((option) => {
        const group = option.closest('optgroup');
        return !option.disabled && !option.closest('optgroup[disabled],[hidden]') && getComputedStyle(option).display !== 'none' && getComputedStyle(option).visibility !== 'hidden' && (!group || (getComputedStyle(group).display !== 'none' && getComputedStyle(group).visibility !== 'hidden'));
      }).map((option) => option.label.trim());
      const bounded = available.filter((option) => option.length <= 200);
      details.options = bounded.slice(0, 30);
      details.optionsTruncated = bounded.length > 30 || bounded.length < available.length;
      const selected = element.selectedOptions[0]?.label.trim();
      if (selected !== undefined && selected.length <= 200) details.selectedLabel = selected;
    }
    if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type) && !sensitive) details.checked = element.indeterminate ? 'mixed' : element.checked;
    else if (element.getAttribute('role') === 'checkbox' && !sensitive) {
      const checked = element.getAttribute('aria-checked');
      if (checked === 'true' || checked === 'false' || checked === 'mixed') details.checked = checked === 'mixed' ? 'mixed' : checked === 'true';
    }
    elements.push({ ref, tag: element.tagName.toLowerCase(), role: element.getAttribute('role') || '', name: label.trim().slice(0, 160), ...(element instanceof HTMLInputElement ? { type: element.type } : {}), ...(href ? { href } : {}), ...(opensNewTab ? { opensNewTab: true } : {}), ...details });
  }
  const scrollRegions: { ref: string; name: string; top: number; maxScrollTop: number; minScrollTop?: number; bounds: { x: number; y: number; width: number; height: number } }[] = [];
  const names = new Map<string, number>();
  let regionCount = 0;
  let hasScrolledPanel = false;
  // An unnamed panel may contain only text until its first scroll. Check native
  // overflow before computing styles so small panels between controls are discoverable.
  for (const element of document.getElementsByTagName('*')) {
    if (!(element instanceof HTMLElement) || element === document.scrollingElement || element === document.documentElement) continue;
    if (element.scrollHeight <= element.clientHeight + 1 || element.matches('input,textarea,select,[contenteditable]')) continue;
    if (!/^(auto|scroll|overlay)$/.test(styleFor(element).overflowY) || !inViewport(element)) continue;
    hasScrolledPanel ||= Math.abs(element.scrollTop) > 1;
    const index = regionCount++;
    if (index < regionOffset || scrollRegions.length >= 8) continue;
    const ref = `${nonce}:region:${scrollRegions.length}`;
    refs.set(ref, element); fingerprints.set(ref, regionFingerprint(element));
    const baseName = regionName(element);
    const count = (names.get(baseName) ?? 0) + 1; names.set(baseName, count);
    const { display, flexDirection, writingMode } = styleFor(element);
    const reversed = (display === 'flex' || display === 'inline-flex') && flexDirection === 'column-reverse' && writingMode === 'horizontal-tb';
    const extent = Math.max(0, element.scrollHeight - element.clientHeight);
    const { x, y, width, height } = rectFor(element);
    const bounds = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
    scrollRegions.push({ ref, name: count === 1 ? baseName : `${baseName} (${count})`, bounds, top: element.scrollTop, maxScrollTop: reversed ? 0 : extent, ...(reversed ? { minScrollTop: -extent } : {}) });
  }
  const metadata = {
    ...(scope !== 'auto' ? { scope } : {}),
    ...(offset > 0 ? { controlOffset: offset } : {}),
    ...(offset + elements.length < eligible.length ? { nextControlOffset: offset + elements.length } : {}),
    ...(scrollRegions.length ? { scrollRegions } : {}),
    ...(regionOffset + scrollRegions.length < regionCount ? { nextRegionOffset: regionOffset + scrollRegions.length, scrollRegionsTruncated: true } : {}),
  };
  const controlTruncated = offset + elements.length < eligible.length;
  if (mode === 'controls') return { title: document.title, text: '', elements, truncated: controlTruncated, frame: 'main', mode: 'controls' as const, ...metadata };
  const viewportText = scope === 'viewport' || (scope === 'auto' && (Math.abs(scrollY) > 1 || hasScrolledPanel));
  const chunks: string[] = [];
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let visited = 0;
  let length = 0;
  let rangeChecks = 0;
  let textTruncated = false;
  const range = document.createRange();
  const visibleText = (node: Text, clip: Box) => {
    const pieces: string[] = [];
    const collect = (start: number, end: number) => {
      if (start >= end) return;
      if (rangeChecks++ >= 1000) { textTruncated = true; return; }
      range.setStart(node, start); range.setEnd(node, end);
      const rect = range.getBoundingClientRect();
      if (!intersect(rect, clip)) return;
      if (end - start <= 1 || (rect.left >= clip.left && rect.right <= clip.right && rect.top >= clip.top && rect.bottom <= clip.bottom)) { pieces.push(node.data.slice(start, end)); return; }
      const middle = start + Math.floor((end - start) / 2);
      collect(start, middle); collect(middle, end);
    };
    collect(0, node.length);
    return pieces.join('');
  };
  while (walker.nextNode() && visited < 4000 && length < 12000) {
    if (!viewportText) visited++;
    const parent = walker.currentNode.parentElement;
    if (!parent || parent.closest('script,style,noscript,input,textarea,select,[contenteditable],[hidden],[aria-hidden=true]')) continue;
    if (!rendered(parent)) continue;
    let raw: string;
    if (viewportText) {
      const clip = clipFor(parent);
      if (!clip || !intersect(rectFor(parent), clip)) continue;
      // Offscreen rows must not exhaust the document-prefix budget before a visible footer.
      visited++;
      raw = visibleText(walker.currentNode as Text, clip);
    } else raw = walker.currentNode.textContent ?? '';
    const text = raw.replace(/\s+/g, ' ').trim();
    if (text) { chunks.push(text); length += text.length + 1; }
    if (rangeChecks >= 1000) { textTruncated = true; break; }
  }
  return { title: document.title, text: chunks.join('\n').slice(0, 12000), elements, truncated: controlTruncated || visited >= 4000 || length >= 12000 || textTruncated, frame: 'main', ...(viewportText && scope === 'auto' ? { textScope: 'viewport' as const } : {}), ...metadata };
}

export function elementPoint(ref: string, blockSecret: boolean) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  if (blockSecret && /password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint)) return { error: 'SENSITIVE_FIELD' };
  if (element.matches(':disabled,[aria-disabled=true]')) return { error: 'ELEMENT_DISABLED' };
  if (element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const rect = element.getBoundingClientRect();
  const x = Math.max(0, Math.min(innerWidth - 1, rect.x + rect.width / 2));
  const y = Math.max(0, Math.min(innerHeight - 1, rect.y + rect.height / 2));
  const hit = document.elementFromPoint(x, y);
  if (rect.width <= 0 || rect.height <= 0 || !hit || (hit !== element && !element.contains(hit))) return { error: 'ELEMENT_OBSCURED' };
  const newTabUrl = element instanceof HTMLAnchorElement && /^https?:\/\//.test(element.href) && (element.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target') ?? '').toLowerCase() === '_blank' ? element.href : undefined;
  return { x, y, tag: element.tagName.toLowerCase(), editable: element.matches('input,textarea,[contenteditable=true]'), ...(newTabUrl ? { newTabUrl } : {}) };
}

export function selectOption(ref: string, optionLabel: string, verifyOnly = false) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  if (/password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint)) return { error: 'SENSITIVE_FIELD' };
  if (!(element instanceof HTMLSelectElement) || element.multiple) return { error: 'UNSUPPORTED_FIELD' };
  if (element.matches(':disabled,[aria-disabled=true]')) return { error: 'ELEMENT_DISABLED' };
  if (element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const rect = element.getBoundingClientRect();
  const hit = document.elementFromPoint(Math.max(0, Math.min(innerWidth - 1, rect.x + rect.width / 2)), Math.max(0, Math.min(innerHeight - 1, rect.y + rect.height / 2)));
  if (rect.width <= 0 || rect.height <= 0 || !hit || (hit !== element && !element.contains(hit))) return { error: 'ELEMENT_OBSCURED' };
  const wanted = optionLabel.trim();
  const matches = Array.from(element.options).filter((option) => {
    const group = option.closest('optgroup');
    return !option.closest('[hidden]') && getComputedStyle(option).display !== 'none' && getComputedStyle(option).visibility !== 'hidden' && (!group || (getComputedStyle(group).display !== 'none' && getComputedStyle(group).visibility !== 'hidden')) && option.label.trim() === wanted;
  });
  if (matches.length === 0) return { error: 'OPTION_NOT_FOUND' };
  if (matches.length !== 1) return { error: 'AMBIGUOUS_OPTION' };
  const option = matches[0];
  if (option.disabled || option.closest('optgroup[disabled]')) return { error: 'OPTION_DISABLED' };
  if (verifyOnly) return { selectedLabel: element.selectedOptions[0]?.label.trim().slice(0, 200), verified: element.selectedOptions.length === 1 && element.selectedOptions[0] === option };
  if (element.selectedOptions.length === 1 && element.selectedOptions[0] === option) return { changed: false, selectedLabel: wanted, verified: true };
  const setIndex = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')?.set;
  if (!setIndex) return { error: 'UNSUPPORTED_FIELD' };
  setIndex.call(element, option.index);
  element.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  if (!element.isConnected || state!.fingerprint(element) !== state!.fingerprints.get(ref) || element.selectedOptions.length !== 1 || element.selectedOptions[0] !== option || option.label.trim() !== wanted) return { error: 'OUTCOME_UNKNOWN' };
  return { changed: true, selectedLabel: wanted, verified: true };
}

export function readCheckState(ref: string) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  if (/password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint)) return { error: 'SENSITIVE_FIELD' };
  if (element.matches(':disabled,[aria-disabled=true]')) return { error: 'ELEMENT_DISABLED' };
  if (element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { error: 'ELEMENT_UNAVAILABLE' };
  if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) return { kind: element.type, checked: element.indeterminate ? 'mixed' as const : element.checked };
  if (element.getAttribute('role') === 'checkbox') {
    const checked = element.getAttribute('aria-checked');
    if (checked === 'true' || checked === 'false' || checked === 'mixed') return { kind: 'aria-checkbox', checked: checked === 'mixed' ? 'mixed' as const : checked === 'true' };
  }
  return { error: 'UNSUPPORTED_FIELD' };
}

export function prepareFill(ref: string, blockSecret: boolean) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  if (blockSecret && /password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint)) return { error: 'SENSITIVE_FIELD' };
  if (!element.matches('input,textarea,[contenteditable=true]')) return { error: 'NOT_EDITABLE' };
  if (element.matches(':disabled,[aria-disabled=true]') || (element as HTMLInputElement).readOnly) return { error: 'ELEMENT_DISABLED' };
  if (element instanceof HTMLInputElement && !['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(element.type)) return { error: 'UNSUPPORTED_FIELD' };
  if (element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { error: 'ELEMENT_UNAVAILABLE' };
  const hit = document.elementFromPoint(Math.max(0, Math.min(innerWidth - 1, rect.x + rect.width / 2)), Math.max(0, Math.min(innerHeight - 1, rect.y + rect.height / 2)));
  if (!hit || (hit !== element && !element.contains(hit))) return { error: 'ELEMENT_OBSCURED' };
  (element as HTMLElement).focus();
  if (document.activeElement !== element) return { error: 'FOCUS_CHANGED' };
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    element.select();
  } else {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
  }
  if (document.activeElement !== element) return { error: 'FOCUS_CHANGED' };
  return { ok: true };
}

export function checkActiveField(blockSecret: boolean) {
  const element = document.activeElement;
  if (!element) return { ok: true };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  return blockSecret && /password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint) ? { error: 'SENSITIVE_FIELD' } : { ok: true };
}

export function confirmFillTarget(ref: string) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  if (document.activeElement !== element) return { error: 'FOCUS_CHANGED' };
  if (element.matches(':disabled,[aria-disabled=true]') || (element as HTMLInputElement).readOnly) return { error: 'ELEMENT_DISABLED' };
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  return { ok: true };
}

/** Observe only equality; never return either field contents or the expected text. */
export function verifyFilledValue(ref: string, expected: string) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return { error: 'STALE_REF' };
  const hint = [element.getAttribute('type'), element.getAttribute('autocomplete'), element.getAttribute('name'), element.id].join(' ');
  if (/password|one.?time|\botp\b|credit.?card|card.?number|\bcvv\b|\bcvc\b|cc-/i.test(hint)) return { error: 'SENSITIVE_FIELD' };
  if (document.activeElement !== element) return { error: 'FOCUS_CHANGED' };
  if (element.matches(':disabled,[aria-disabled=true]') || (element as HTMLInputElement).readOnly) return { error: 'ELEMENT_DISABLED' };
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || element.closest('[inert],[hidden],[aria-hidden=true]') || getComputedStyle(element).visibility !== 'visible') return { error: 'ELEMENT_UNAVAILABLE' };
  if (element instanceof HTMLInputElement) {
    if (!['text', 'search', 'email', 'url', 'tel', 'number'].includes(element.type)) return { error: 'UNSUPPORTED_FIELD' };
    return { matches: element.value === expected };
  }
  const normalizeLines = (value: string) => value.replace(/\r\n?/g, '\n');
  if (element instanceof HTMLTextAreaElement) return { matches: normalizeLines(element.value) === normalizeLines(expected) };
  if (element instanceof HTMLElement && element.matches('[contenteditable=true]') && element.isContentEditable) {
    // Compare rendered plain text without trimming or collapsing significant whitespace.
    // A sole BR is Chromium's empty editing placeholder, not a requested newline.
    const emptyPlaceholder = element.childNodes.length === 1 && element.firstChild instanceof HTMLBRElement;
    const actual = emptyPlaceholder && expected === '' ? '' : element.innerText;
    return { matches: normalizeLines(actual) === normalizeLines(expected) };
  }
  return { error: 'UNSUPPORTED_FIELD' };
}

export function elementExists(ref: string) {
  const state = (globalThis as typeof globalThis & { __mcpRefs?: RefState }).__mcpRefs;
  const element = state?.refs.get(ref);
  if (!element || !element.isConnected || state!.fingerprints.get(ref) !== state!.fingerprint(element)) return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function performanceSnapshot() {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  return {
    navigation: nav ? { durationMs: nav.duration, domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd, responseStartMs: nav.responseStart, transferSize: nav.transferSize } : null,
    paint: performance.getEntriesByType('paint').map((entry) => ({ name: entry.name, startTimeMs: entry.startTime })),
    resourceCount: performance.getEntriesByType('resource').length,
  };
}
