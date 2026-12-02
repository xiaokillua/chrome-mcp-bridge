import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { elementPoint, pageSnapshot } from '../src/page.ts';

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); });
const run = (page, fn, args = []) => page.evaluate(`(${fn.toString()})(${args.map(JSON.stringify).join(',')})`);
const names = (snapshot) => snapshot.elements.map((element) => element.name);

test('auto snapshots surface bottom controls while document scope pages controls in DOM order', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  try {
    await page.setContent(`${Array.from({ length: 130 }, (_, index) => `<button style="display:block;height:28px">Action ${index}</button>`).join('')}<p>Bottom summary ready</p><button id="save">Save bottom</button>`);
    const first = await run(page, pageSnapshot, ['page-one', 'controls', 'document']);
    assert.equal(first.elements.length, 100);
    assert.equal(first.nextControlOffset, 100);
    assert.deepEqual(names(first), Array.from({ length: 100 }, (_, index) => `Action ${index}`));
    const second = await run(page, pageSnapshot, ['page-two', 'controls', 'document', first.nextControlOffset]);
    assert.equal(second.elements.length, 31);
    assert.equal(second.nextControlOffset, undefined);
    assert.equal(names(second).at(-1), 'Save bottom');
    assert.equal((await run(page, elementPoint, [first.elements[0].ref, true])).error, 'STALE_REF');
    await page.locator('#save').scrollIntoViewIfNeeded();
    const auto = await run(page, pageSnapshot, ['at-bottom', 'full']);
    assert.ok(names(auto).includes('Save bottom'));
    assert.match(auto.text, /Bottom summary ready/);
    assert.doesNotMatch(auto.text, /Action 0\b/);
    const viewport = await run(page, pageSnapshot, ['viewport', 'controls', 'viewport']);
    assert.ok(names(viewport).includes('Save bottom'));
    assert.ok(!names(viewport).includes('Action 0'));
  } finally { await page.close(); }
});

test('nested panel snapshots exclude clipped content and track panel scrolling without exposing fields', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  try {
    await page.setContent('<div id="panel" aria-label="Main panel" style="height:180px;width:420px;overflow:auto"><p>Panel top marker</p><button>Top action</button><div style="height:700px"></div><p>Panel bottom marker</p><button>Bottom action</button></div><input value="private input fixture"><textarea>private textarea fixture</textarea><div contenteditable="true">private editor fixture</div><p hidden>Hidden fixture text</p>');
    const first = await run(page, pageSnapshot, ['panel-top', 'full', 'viewport']);
    assert.ok(names(first).includes('Top action'));
    assert.ok(!names(first).includes('Bottom action'));
    assert.match(first.text, /Panel top marker/);
    assert.doesNotMatch(first.text, /Panel bottom marker|private .* fixture|Hidden fixture/);
    const region = first.scrollRegions.find((item) => item.name === 'Main panel');
    assert.match(region.ref, /^panel-top:region:/);
    assert.equal(region.top, 0);
    assert.ok(region.maxScrollTop > 0);
    await page.locator('#panel').evaluate((element) => { element.scrollTop = element.scrollHeight; });
    assert.equal(await page.evaluate(() => scrollY), 0);
    const after = await run(page, pageSnapshot, ['panel-bottom', 'full']);
    assert.equal(after.textScope, 'viewport');
    assert.match(after.text, /Panel bottom marker/);
    assert.doesNotMatch(after.text, /Panel top marker|private .* fixture/);
    const visible = await run(page, pageSnapshot, ['panel-bottom-controls', 'controls', 'viewport']);
    assert.ok(names(visible).includes('Bottom action'));
    assert.ok(!names(visible).includes('Top action'));
  } finally { await page.close(); }
});

test('viewport intersection includes a partially visible control and excludes an ancestor-clipped region', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  try {
    await page.setContent('<div style="position:relative;overflow:hidden;width:400px;height:100px"><button style="position:absolute;top:80px;height:40px">Partial control</button><button style="position:absolute;top:140px;height:40px">Clipped control</button><div aria-label="Clipped region" style="position:absolute;top:220px;width:200px;height:100px;overflow:auto"><div style="height:500px">Clipped region text</div></div></div>');
    const snapshot = await run(page, pageSnapshot, ['clip', 'full', 'viewport']);
    assert.ok(names(snapshot).includes('Partial control'));
    assert.ok(!names(snapshot).includes('Clipped control'));
    assert.doesNotMatch(snapshot.text, /Clipped control|Clipped region text/);
    assert.ok(!(snapshot.scrollRegions ?? []).some((region) => region.name === 'Clipped region'));
  } finally { await page.close(); }
});

test('viewport reads useful footer text after more than 4000 preceding rendered nodes', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  try {
    await page.setContent(`${Array.from({ length: 5500 }, (_, index) => `<div style="height:20px">Historical row ${index}</div>`).join('')}<p>Footer summary available</p><button id="save">Save footer</button>`);
    await page.locator('#save').scrollIntoViewIfNeeded();
    for (const scope of ['auto', 'viewport']) {
      const snapshot = await run(page, pageSnapshot, [`footer-${scope}`, 'full', scope]);
      assert.match(snapshot.text, /Footer summary available/);
      assert.ok(names(snapshot).includes('Save footer'));
      assert.doesNotMatch(snapshot.text, /Historical row 0\b/);
    }
  } finally { await page.close(); }
});

test('viewport clips a giant text node instead of repeating its offscreen prefix', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  try {
    await page.setContent('<div id="long" style="white-space:pre-wrap;font:14px/22px monospace;width:450px"></div>');
    await page.locator('#long').evaluate((element) => { element.textContent = Array.from({ length: 1000 }, (_, index) => `Report line ${String(index).padStart(4, '0')} with visible content`).join('\n'); });
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const snapshot = await run(page, pageSnapshot, ['giant', 'full', 'viewport']);
    assert.match(snapshot.text, /Report line 0999/);
    assert.doesNotMatch(snapshot.text, /Report line 0000/);
    assert.ok(snapshot.text.length <= 12000);
  } finally { await page.close(); }
});

test('short controls snapshots omit empty paging and region metadata', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<p>Small page</p><input aria-label="Name"><button>Save</button>');
    const snapshot = await run(page, pageSnapshot, ['small', 'controls']);
    assert.deepEqual(names(snapshot), ['Name', 'Save']);
    assert.equal(snapshot.scope, undefined);
    assert.equal(snapshot.controlOffset, undefined);
    assert.equal(snapshot.nextControlOffset, undefined);
    assert.equal(snapshot.scrollRegions, undefined);
    assert.equal(snapshot.scrollRegionsTruncated, undefined);
    assert.equal(snapshot.truncated, false);
  } finally { await page.close(); }
});
