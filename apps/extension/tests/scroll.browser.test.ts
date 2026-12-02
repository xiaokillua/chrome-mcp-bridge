import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { elementPoint, pageSnapshot } from '../src/page.ts';
import { scrollVertical } from '../src/scroll.ts';

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chromium', headless: true }); });
after(async () => { await browser?.close(); });

const run = (page, fn, args = []) => page.evaluate(`(${fn.toString()})(${args.map(arg => JSON.stringify(arg)).join(',')})`);
const scroll = (page, ...args) => run(page, scrollVertical, args);
const fixture = `<!doctype html><style>
  html, aside, main { scroll-behavior: smooth; }
  body { margin: 0; height: 15000px; }
  aside, main { position: fixed; top: 80px; width: 180px; height: 200px; overflow-y: auto; }
  #sidebar { left: 20px; }
  #main { left: 230px; }
  .filler { height: 700px; }
</style>
<aside id="sidebar" aria-label="Sidebar"><button>Action</button><div class="filler"></div></aside>
<main id="main" aria-label="Main panel"><div class="filler"></div></main>`;

const regions = async (page, nonce = 'regions') => (await run(page, pageSnapshot, [nonce, 'controls'])).scrollRegions;
const readPositions = (page) => page.evaluate(() => [
  scrollY, document.querySelector('#sidebar').scrollTop, document.querySelector('#main').scrollTop,
]);

test('document scrolling is instant, honors both 6000px deltas, and leaves fixed panels alone', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(fixture);
    assert.deepEqual(await scroll(page, 6000), {
      deltaY: 6000, before: 0, after: 6000, movedBy: 6000, atTop: false, atBottom: false, target: 'document',
    });
    assert.deepEqual(await readPositions(page), [6000, 0, 0]);
    assert.deepEqual(await scroll(page, -6000), {
      deltaY: -6000, before: 6000, after: 0, movedBy: -6000, atTop: true, atBottom: false, target: 'document',
    });
    assert.deepEqual(await readPositions(page), [0, 0, 0]);
    await page.setContent('<!doctype html><p>Short page.</p>');
    assert.deepEqual(await scroll(page, 500), {
      deltaY: 500, before: 0, after: 0, movedBy: 0, atTop: true, atBottom: true, target: 'document',
    });
  } finally { await page.close(); }
});

test('an explicit panel reports actual movement, does not chain at either boundary, and retains its reference after scrolling', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(fixture);
    const sidebar = (await regions(page)).find(({ name }) => name === 'Sidebar');
    assert.ok(sidebar);
    const extent = await page.locator('#sidebar').evaluate(el => el.scrollHeight - el.clientHeight);
    assert.deepEqual(await scroll(page, 125, sidebar.ref), {
      deltaY: 125, before: 0, after: 125, movedBy: 125, atTop: false, atBottom: false, target: 'region',
    });
    assert.deepEqual(await scroll(page, 6000, sidebar.ref), {
      deltaY: 6000, before: 125, after: extent, movedBy: extent - 125, atTop: false, atBottom: true, target: 'region',
    });
    assert.equal((await scroll(page, 6000, sidebar.ref)).movedBy, 0);
    assert.deepEqual(await readPositions(page), [0, extent, 0]);
    assert.deepEqual(await scroll(page, -6000, sidebar.ref), {
      deltaY: -6000, before: extent, after: 0, movedBy: -extent, atTop: true, atBottom: false, target: 'region',
    });
    assert.equal((await scroll(page, -6000, sidebar.ref)).movedBy, 0);
    assert.deepEqual(await readPositions(page), [0, 0, 0]);
  } finally { await page.close(); }
});

test('ordinary element refs, old snapshots, renamed regions and panels hidden after a snapshot cannot scroll the document', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(fixture);
    const old = await run(page, pageSnapshot, ['before', 'controls']);
    const current = await run(page, pageSnapshot, ['after', 'controls']);
    const sidebar = current.scrollRegions.find(({ name }) => name === 'Sidebar');
    const main = current.scrollRegions.find(({ name }) => name === 'Main panel');
    assert.ok(sidebar && main);
    assert.equal((await scroll(page, 125, current.elements[0].ref)).error, 'STALE_REF');
    assert.equal((await scroll(page, 125, old.scrollRegions[0].ref)).error, 'STALE_REF');
    await page.locator('#main').evaluate(el => el.setAttribute('aria-label', 'New role'));
    assert.equal((await scroll(page, 125, main.ref)).error, 'STALE_REF');
    await page.locator('#sidebar').evaluate(el => { el.style.visibility = 'hidden'; });
    assert.equal((await scroll(page, 125, sidebar.ref)).error, 'SCROLL_REGION_UNAVAILABLE');
    await page.locator('#sidebar').evaluate(el => el.remove());
    assert.equal((await scroll(page, 125, sidebar.ref)).error, 'STALE_REF');
    assert.deepEqual(await page.evaluate(() => [scrollY, document.querySelector('#main').scrollTop]), [0, 0]);
  } finally { await page.close(); }
});

test('column-reverse panels report physical top and bottom using their signed scrollTop', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(fixture);
    await page.locator('#main').evaluate(el => {
      el.style.display = 'flex';
      el.style.flexDirection = 'column-reverse';
      el.firstElementChild.style.flex = '0 0 700px';
    });
    const main = (await regions(page)).find(({ name }) => name === 'Main panel');
    assert.ok(main);
    assert.deepEqual(await scroll(page, -6000, main.ref), {
      deltaY: -6000, before: 0, after: -500, movedBy: -500, atTop: true, atBottom: false, target: 'region',
    });
    assert.deepEqual(await scroll(page, 6000, main.ref), {
      deltaY: 6000, before: -500, after: 0, movedBy: 500, atTop: false, atBottom: true, target: 'region',
    });
    await page.locator('#main').evaluate(el => { el.style.writingMode = 'vertical-rl'; });
    const vertical = (await regions(page, 'vertical-writing')).find(({ name }) => name === 'Main panel');
    assert.ok(vertical);
    assert.equal(vertical.minScrollTop, undefined);
    assert.equal(vertical.maxScrollTop, 500);
    assert.equal((await scroll(page, 6000, vertical.ref)).after, vertical.maxScrollTop);
  } finally { await page.close(); }
});

test('a nested panel stops scrolling when an ancestor clips it from view', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(`<!doctype html><style>
      #outer { position:absolute; top:200px; width:300px; height:200px; overflow:auto; }
      #inner { width:100px; height:100px; overflow:auto; }
    </style><div id="outer"><div id="inner" aria-label="Nested panel"><div style="height:500px"></div></div><div style="height:1000px"></div></div>`);
    const inner = (await regions(page)).find(({ name }) => name === 'Nested panel');
    assert.ok(inner);
    const bottom = await scroll(page, 6000, inner.ref);
    assert.equal(bottom.atBottom, true);
    assert.equal((await scroll(page, 100, inner.ref)).movedBy, 0);
    assert.equal(await page.locator('#outer').evaluate(el => el.scrollTop), 0);

    const remainsInViewport = await page.locator('#outer').evaluate(outer => {
      outer.scrollTop = 150;
      return outer.firstElementChild.getBoundingClientRect().bottom > 0;
    });
    assert.equal(remainsInViewport, true);
    assert.equal((await scroll(page, -100, inner.ref)).error, 'SCROLL_REGION_UNAVAILABLE');
    assert.equal(await page.locator('#inner').evaluate(el => el.scrollTop), bottom.after);
    assert.equal(await page.locator('#outer').evaluate(el => el.scrollTop), 150);
  } finally { await page.close(); }
});

test('a clickable scroll container retains distinct usable references for both operations', async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(`<!doctype html><div role="button" aria-label="Activity" tabindex="0"
      style="width:180px;height:150px;overflow:auto"><div style="height:700px"></div></div>`);
    await page.getByRole('button', { name: 'Activity' }).evaluate(element => {
      element.addEventListener('click', () => element.setAttribute('data-clicked', 'yes'));
    });
    const snapshot = await run(page, pageSnapshot, ['dual-role', 'controls']);
    const control = snapshot.elements.find(({ name }) => name === 'Activity');
    const region = snapshot.scrollRegions.find(({ name }) => name === 'Activity');
    assert.ok(control && region);
    assert.notEqual(control.ref, region.ref);
    assert.equal((await scroll(page, 200, region.ref)).movedBy, 200);
    const point = await run(page, elementPoint, [control.ref, true]);
    assert.equal(point.error, undefined);
    await page.mouse.click(point.x, point.y);
    assert.equal(await page.getByRole('button', { name: 'Activity' }).getAttribute('data-clicked'), 'yes');
    assert.equal((await scroll(page, -200, region.ref)).movedBy, -200);
  } finally { await page.close(); }
});
