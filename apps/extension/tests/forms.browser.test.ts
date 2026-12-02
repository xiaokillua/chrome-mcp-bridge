import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { elementPoint, pageSnapshot, readCheckState, selectOption } from '../src/page.ts';

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); });
const run = (page, fn, args = []) => page.evaluate(`(${fn.toString()})(${args.map(JSON.stringify).join(',')})`);
const refFor = (snapshot, label) => {
  const ref = snapshot.elements.find((element) => element.name === label)?.ref;
  assert.ok(ref, `Missing control ${label}`);
  return ref;
};

test('snapshot includes bounded select labels and checked state without option values', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`<label>Plan<select><option value="secret-basic-id"> Basic </option><option value="secret-pro-id">Pro</option><option disabled>Disabled choice</option><optgroup label="Unavailable" disabled><option>Disabled group choice</option></optgroup><option hidden>Hidden choice</option></select></label><label><input type="checkbox" checked value="secret-check-id">Updates</label><select aria-label="Many">${Array.from({ length: 35 }, (_, index) => `<option>Choice ${index}</option>`).join('')}</select><select aria-label="Payment month" autocomplete="cc-exp-month"><option value="01">January</option></select>`);
    const snapshot = await run(page, pageSnapshot, ['choices', 'controls']);
    const plan = snapshot.elements.find((element) => element.name === 'Plan');
    assert.deepEqual(plan.options, ['Basic', 'Pro']);
    assert.equal(plan.selectedLabel, 'Basic');
    assert.equal(snapshot.elements.find((element) => element.name === 'Updates').checked, true);
    assert.equal(snapshot.elements.find((element) => element.name === 'Many').options.length, 30);
    assert.equal(snapshot.elements.find((element) => element.name === 'Many').optionsTruncated, true);
    assert.equal(snapshot.elements.find((element) => element.name === 'Payment month').options, undefined);
    assert.doesNotMatch(JSON.stringify(snapshot), /secret-basic-id|secret-pro-id|secret-check-id/);
  } finally { await page.close(); }
});

test('native selection matches an exact trimmed label, is idempotent, and preserves other controls', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input aria-label="Notes" value="keep me"><label>Plan<select id="plan"><option value="a">Basic</option><option value="b"> Pro </option></select></label><select id="unrelated"><option>Keep</option><option>Other</option></select><input id="check" type="checkbox" checked>');
    await page.evaluate(() => {
      globalThis.events = [];
      for (const type of ['input', 'change']) document.querySelector('#plan').addEventListener(type, (event) => globalThis.events.push({ type, trusted: event.isTrusted }));
    });
    const snapshot = await run(page, pageSnapshot, ['select']);
    const ref = refFor(snapshot, 'Plan');
    assert.deepEqual(await run(page, selectOption, [ref, '  Pro  ']), { changed: true, selectedLabel: 'Pro', verified: true });
    assert.deepEqual(await run(page, selectOption, [ref, 'Pro']), { changed: false, selectedLabel: 'Pro', verified: true });
    assert.equal(await page.locator('#plan').inputValue(), 'b');
    assert.equal(await page.getByLabel('Notes').inputValue(), 'keep me');
    assert.equal(await page.locator('#unrelated').inputValue(), 'Keep');
    assert.equal(await page.locator('#check').isChecked(), true);
    assert.deepEqual(await page.evaluate(() => globalThis.events), [{ type: 'input', trusted: false }, { type: 'change', trusted: false }]);
  } finally { await page.close(); }
});

test('selection rejects ambiguous, disabled, hidden, unsupported and stale targets without changing state', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<select aria-label="Choice"><option>Keep</option><option>Duplicate</option><option>Duplicate</option><option disabled>Disabled</option><optgroup disabled><option>Disabled group</option></optgroup><option hidden>Hidden</option><optgroup style="display:none"><option>CSS-hidden group</option></optgroup></select><select aria-label="Multiple" multiple><option>Keep</option></select>');
    const snapshot = await run(page, pageSnapshot, ['invalid']);
    const ref = refFor(snapshot, 'Choice');
    for (const [label, error] of [['Duplicate', 'AMBIGUOUS_OPTION'], ['Disabled', 'OPTION_DISABLED'], ['Disabled group', 'OPTION_DISABLED'], ['Hidden', 'OPTION_NOT_FOUND'], ['CSS-hidden group', 'OPTION_NOT_FOUND'], ['Unknown', 'OPTION_NOT_FOUND']]) {
      assert.equal((await run(page, selectOption, [ref, label])).error, error);
      assert.equal(await page.getByLabel('Choice').inputValue(), 'Keep');
    }
    assert.equal((await run(page, selectOption, [refFor(snapshot, 'Multiple'), 'Keep'])).error, 'UNSUPPORTED_FIELD');
    await page.getByLabel('Choice').evaluate((element) => element.setAttribute('aria-label', 'Changed meaning'));
    assert.equal((await run(page, selectOption, [ref, 'Keep'])).error, 'STALE_REF');
  } finally { await page.close(); }
});

test('selection reports synchronous reversion and detects deferred reversion without a second mutation', async () => {
  const page = await browser.newPage();
  try {
    for (const deferred of [false, true]) {
      await page.setContent('<select aria-label="Choice"><option>Keep</option><option>Change</option></select>');
      await page.evaluate((deferred) => {
        const select = document.querySelector('select');
        globalThis.changeCount = 0;
        select.addEventListener('change', () => {
          globalThis.changeCount++;
          if (deferred) queueMicrotask(() => { select.selectedIndex = 0; });
          else select.selectedIndex = 0;
        });
      }, deferred);
      const snapshot = await run(page, pageSnapshot, ['revert']);
      const ref = refFor(snapshot, 'Choice');
      const result = await run(page, selectOption, [ref, 'Change']);
      if (!deferred) assert.equal(result.error, 'OUTCOME_UNKNOWN');
      assert.equal((await run(page, selectOption, [ref, 'Change', true])).verified, false);
      assert.equal(await page.evaluate(() => globalThis.changeCount), 1);
      assert.equal(await page.getByLabel('Choice').inputValue(), 'Keep');
    }
  } finally { await page.close(); }
});

test('native and ARIA checkbox state can be verified after real CDP clicks', async () => {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  try {
    await page.setContent('<label><input id="native" type="checkbox">Native</label><div role="checkbox" aria-checked="false" aria-label="ARIA" tabindex="0" style="width:100px;height:30px">ARIA checkbox</div><label><input type="radio" name="r">Radio</label>');
    await page.evaluate(() => {
      globalThis.trustedClicks = [];
      document.addEventListener('click', (event) => globalThis.trustedClicks.push(event.isTrusted));
      const aria = document.querySelector('[role=checkbox]');
      aria.addEventListener('click', () => aria.setAttribute('aria-checked', aria.getAttribute('aria-checked') === 'true' ? 'false' : 'true'));
    });
    const snapshot = await run(page, pageSnapshot, ['check']);
    for (const name of ['Native', 'ARIA', 'Radio']) {
      const ref = refFor(snapshot, name);
      assert.equal((await run(page, readCheckState, [ref])).checked, false);
      const point = await run(page, elementPoint, [ref, true]);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      assert.equal((await run(page, readCheckState, [ref])).checked, true);
    }
    assert.deepEqual(await page.evaluate(() => globalThis.trustedClicks), [true, true, true]);
    await page.locator('#native').evaluate((element) => { element.disabled = true; });
    assert.equal((await run(page, readCheckState, [refFor(snapshot, 'Native')])).error, 'ELEMENT_DISABLED');
  } finally { await cdp.detach(); await page.close(); }
});

test('snapshot and click metadata recognize explicit and inherited new-tab anchors', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<base target="_blank"><a href="https://example.com/next?private=value">Inherited</a><a href="https://example.com/same" target="_self">Same tab</a>');
    const snapshot = await run(page, pageSnapshot, ['new-tab']);
    assert.equal(snapshot.elements.find((element) => element.name === 'Inherited').opensNewTab, true);
    assert.equal(snapshot.elements.find((element) => element.name === 'Same tab').opensNewTab, undefined);
    assert.equal((await run(page, elementPoint, [refFor(snapshot, 'Inherited'), true])).newTabUrl, 'https://example.com/next?private=value');
    assert.equal((await run(page, elementPoint, [refFor(snapshot, 'Same tab'), true])).newTabUrl, undefined);
  } finally { await page.close(); }
});
