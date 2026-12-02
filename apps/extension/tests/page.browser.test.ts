import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { confirmFillTarget, elementPoint, pageSnapshot, prepareFill, verifyFilledValue } from '../src/page.ts';

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); });

// Mirrors the extension's isolated-world invocation using only these fixed functions.
const run = (page, fn, args = []) => page.evaluate(`(${fn.toString()})(${args.map(JSON.stringify).join(',')})`);
const refFor = (snapshot, name) => {
  const ref = snapshot.elements.find((element) => element.name === name)?.ref;
  assert.ok(ref, `No ref for ${name}`);
  return ref;
};

test('fill refuses fields hidden or made inert after the snapshot', async () => {
  const page = await browser.newPage();
  try {
    for (const attribute of ['hidden', 'inert']) {
      await page.setContent('<input id="other" aria-label="Other"><input id="target" aria-label="Target">');
      const snapshot = await run(page, pageSnapshot, ['one']);
      await page.evaluate((name) => {
        document.querySelector('#other').focus();
        document.querySelector('#target').setAttribute(name, '');
      }, attribute);
      const prepared = await run(page, prepareFill, [refFor(snapshot, 'Target'), true]);
      assert.ok(prepared.error, `A ${attribute} field must not allow input into the previously focused field`);
      assert.equal(await page.locator('#other').inputValue(), '');
    }
  } finally { await page.close(); }
});

test('fill rejects a focus handler that redirects input to another field', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input id="other" aria-label="Other"><input id="target" aria-label="Target">');
    const snapshot = await run(page, pageSnapshot, ['two']);
    await page.evaluate(() => document.querySelector('#target').addEventListener('focus', () => document.querySelector('#other').focus()));
    const prepared = await run(page, prepareFill, [refFor(snapshot, 'Target'), true]);
    assert.equal(prepared.error, 'FOCUS_CHANGED');
  } finally { await page.close(); }
});

test('fill rechecks focus after page microtasks and before inserting text', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input id="other" aria-label="Other"><input id="target" aria-label="Target">');
    const snapshot = await run(page, pageSnapshot, ['async-focus']);
    await page.evaluate(() => document.querySelector('#target').addEventListener('focus', () => queueMicrotask(() => document.querySelector('#other').focus())));
    const ref = refFor(snapshot, 'Target');
    await run(page, prepareFill, [ref, true]);
    assert.equal((await run(page, confirmFillTarget, [ref])).error, 'FOCUS_CHANGED');
    assert.equal(await page.locator('#other').inputValue(), '');
  } finally { await page.close(); }
});

test('a reused button or link invalidates its ref when its meaning changes', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<button id="action">Save draft</button><a id="link" href="https://example.com/preview">Preview</a>');
    const snapshot = await run(page, pageSnapshot, ['three']);
    await page.evaluate(() => {
      document.querySelector('#action').textContent = 'Delete draft';
      document.querySelector('#link').setAttribute('href', 'https://example.com/delete');
    });
    assert.equal((await run(page, elementPoint, [refFor(snapshot, 'Save draft'), true])).error, 'STALE_REF');
    assert.equal((await run(page, elementPoint, [refFor(snapshot, 'Preview'), true])).error, 'STALE_REF');
  } finally { await page.close(); }
});

test('controls snapshots omit prose but preserve controls and navigation links', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`<h1>Annual report</h1><p>${'Revenue analysis and operating expenses. '.repeat(100)}</p><input aria-label="Search"><button>Apply filter</button><a href="https://example.com/next">Next page</a>`);
    const full = await run(page, pageSnapshot, ['full']);
    const controls = await run(page, pageSnapshot, ['controls', 'controls']);
    assert.match(full.text, /Revenue analysis/);
    assert.equal(controls.text, '');
    assert.equal(controls.mode, 'controls');
    assert.deepEqual(controls.elements.map(({ name }) => name), full.elements.map(({ name }) => name));
    assert.ok(JSON.stringify(controls).length < JSON.stringify(full).length / 2);
  } finally { await page.close(); }
});

test('viewport discovery includes small unnamed scroll panels even before they contain a control', async () => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  try {
    await page.setContent(`<div style="position:fixed;left:8px;top:8px;width:70px;height:60px;overflow:auto">
      <p style="height:500px">More data loads here on scroll</p></div>`);
    const result = await run(page, pageSnapshot, ['small-panel', 'controls', 'viewport']);
    assert.equal(result.elements.length, 0);
    assert.equal(result.scrollRegions.length, 1);
    const [region] = result.scrollRegions;
    assert.ok(region.maxScrollTop > 0);
    assert.deepEqual(region.bounds, { x: 8, y: 8, width: 70, height: 60 });
  } finally { await page.close(); }
});

test('visible panel references can be paged beyond eight panels without scrolling', async () => {
  const page = await browser.newPage();
  try {
    const panels = Array.from({ length: 11 }, (_, i) =>
      `<section aria-label="Panel ${i + 1}" style="height:36px;overflow:auto"><div style="height:200px">More</div></section>`);
    await page.setContent(panels.join(''));
    const first = await run(page, pageSnapshot, ['first-regions', 'controls']);
    assert.equal(first.scrollRegions.length, 8);
    assert.equal(first.nextRegionOffset, 8);
    const second = await run(page, pageSnapshot, ['more-regions', 'controls', 'auto', 0, first.nextRegionOffset]);
    assert.deepEqual(second.scrollRegions.map(region => region.name), ['Panel 9', 'Panel 10', 'Panel 11']);
    assert.equal(second.nextRegionOffset, undefined);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  } finally { await page.close(); }
});

test('a button inside a fixed toolbar can escape an outer scrolling box', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`<div style="width:100px;height:100px;overflow:hidden">
      <aside style="position:fixed;left:220px;top:180px"><button>Save changes</button></aside></div>`);
    assert.equal(await page.getByRole('button').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el;
    }), true);
    const result = await run(page, pageSnapshot, ['fixed-toolbar', 'full', 'viewport']);
    assert.ok(refFor(result, 'Save changes'));
    assert.match(result.text, /Save changes/);
  } finally { await page.close(); }
});

test('viewport snapshots use the displayed bounds of a scaled scrolling panel', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`<main style="height:120px;width:220px;overflow:auto;transform:scale(2);transform-origin:top left">
      <div style="height:86px"></div><button>Next page</button>
      <div style="height:80px"></div><button>Clipped button</button></main>`);
    const snap = await run(page, pageSnapshot, ['scaled-panel', 'controls', 'viewport']);
    assert.deepEqual(snap.elements.map(element => element.name), ['Next page']);
  } finally { await page.close(); }
});

async function insertIntoRef(page, ref, text) {
  assert.equal((await run(page, prepareFill, [ref, true])).ok, true);
  assert.equal((await run(page, confirmFillTarget, [ref])).ok, true);
  const cdp = await page.context().newCDPSession(page);
  try {
    if (text) await cdp.send('Input.insertText', { text });
    else {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    }
  } finally { await cdp.detach(); }
}

test('fill verification confirms ordinary text and clearing without exposing values', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input aria-label="Entry" value="old">');
    const snapshot = await run(page, pageSnapshot, ['verify-input']);
    const ref = refFor(snapshot, 'Entry');
    for (const expected of ['  keep  spaces  ', '']) {
      await insertIntoRef(page, ref, expected);
      assert.deepEqual(await run(page, verifyFilledValue, [ref, expected]), { matches: true });
      assert.equal(await page.getByLabel('Entry').inputValue(), expected);
    }
  } finally { await page.close(); }
});

test('fill verification detects maxlength truncation and cancelled beforeinput', async () => {
  const page = await browser.newPage();
  try {
    for (const cancelled of [false, true]) {
      await page.setContent(cancelled ? '<input aria-label="Entry" value="old">' : '<input aria-label="Entry" maxlength="3" value="old">');
      if (cancelled) await page.getByLabel('Entry').evaluate((element) => element.addEventListener('beforeinput', (event) => event.preventDefault()));
      const snapshot = await run(page, pageSnapshot, ['rejected']);
      const ref = refFor(snapshot, 'Entry');
      await insertIntoRef(page, ref, 'abcdef');
      assert.deepEqual(await run(page, verifyFilledValue, [ref, 'abcdef']), { matches: false });
      assert.equal(await page.getByLabel('Entry').inputValue(), cancelled ? 'old' : 'abc');
    }
  } finally { await page.close(); }
});

test('follow-up fill verification detects a deferred value reversion', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input aria-label="Entry" value="old">');
    await page.getByLabel('Entry').evaluate((element) => element.addEventListener('input', () => setTimeout(() => { element.value = 'reverted'; }, 30)));
    const snapshot = await run(page, pageSnapshot, ['deferred']);
    const ref = refFor(snapshot, 'Entry');
    await insertIntoRef(page, ref, 'new text');
    await page.waitForTimeout(100);
    assert.deepEqual(await run(page, verifyFilledValue, [ref, 'new text']), { matches: false });
  } finally { await page.close(); }
});

test('fill verification normalizes textarea line endings and supports plain contenteditable text and empty BR', async () => {
  const page = await browser.newPage();
  try {
    for (const [html, expected] of [
      ['<textarea aria-label="Entry">old</textarea>', 'first\r\nsecond\rthird'],
      ['<div contenteditable="true" aria-label="Entry">old</div>', 'first\nsecond'],
      ['<div contenteditable="true" aria-label="Entry">old</div>', ''],
    ]) {
      await page.setContent(html);
      const snapshot = await run(page, pageSnapshot, ['multiline']);
      const ref = refFor(snapshot, 'Entry');
      await insertIntoRef(page, ref, expected);
      assert.deepEqual(await run(page, verifyFilledValue, [ref, expected]), { matches: true });
      if (!expected) assert.equal(await page.getByLabel('Entry').innerHTML(), '<br>');
    }
    await page.setContent('<div contenteditable="true" aria-label="Entry">exact </div>');
    const snapshot = await run(page, pageSnapshot, ['whitespace']);
    await page.getByLabel('Entry').focus();
    assert.deepEqual(await run(page, verifyFilledValue, [refFor(snapshot, 'Entry'), ' exact']), { matches: false });
  } finally { await page.close(); }
});

test('fill verification refuses sensitive, unfocused and detached fields', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<input aria-label="Entry" value="private fixture text"><input aria-label="Other"><input type="password" aria-label="Password" value="private fixture secret">');
    const snapshot = await run(page, pageSnapshot, ['guards']);
    const ref = refFor(snapshot, 'Entry');
    await page.getByLabel('Other').focus();
    assert.deepEqual(await run(page, verifyFilledValue, [ref, 'private fixture text']), { error: 'FOCUS_CHANGED' });
    await page.getByLabel('Password').focus();
    assert.deepEqual(await run(page, verifyFilledValue, [refFor(snapshot, 'Password'), 'private fixture secret']), { error: 'SENSITIVE_FIELD' });
    await page.getByLabel('Entry').evaluate((element) => element.remove());
    assert.deepEqual(await run(page, verifyFilledValue, [ref, 'private fixture text']), { error: 'STALE_REF' });
  } finally { await page.close(); }
});
