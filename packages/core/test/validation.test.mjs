import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BridgeError, parseToolCall } from '../dist/index.js';

const sessionId = '71dc37ed-96f3-4ff3-92af-8397206c64fa';
const tabId = 3;

test('a browser action is validated and identified as a mutation', () => {
  const args = { sessionId, tabId, ref: 'visible-input', text: 'fixture' };
  assert.deepEqual(parseToolCall('browser_fill', args), { args, scope: 'write', mutation: true });
});

test('rejects unexpected capability and undeclared fields at the broker boundary', () => {
  assert.throws(() => parseToolCall('debug_execute', {}), { code: 'unknown_tool' });
  assert.throws(() => parseToolCall('browser_snapshot', { sessionId, tabId, owner: 'fake' }),
    error => error instanceof BridgeError && error.code === 'invalid_arguments');
});

test('navigation accepts standard page URLs and rejects embedded credentials and privileged schemes', () => {
  assert.doesNotThrow(() => parseToolCall('browser_open', { sessionId, url: 'https://example.com/' }));
  for (const url of ['chrome://settings', 'file:///tmp/example', 'https://user:secret@example.com/']) {
    assert.throws(() => parseToolCall('browser_open', { sessionId, url }), { code: 'invalid_arguments' });
  }
});

test('native select and checkbox tools are writes and require typed inputs', () => {
  const ref = 'element-1';
  assert.deepEqual(
    parseToolCall('browser_select', { sessionId, tabId, ref, optionLabel: ' Kuala Lumpur ' }),
    { args: { sessionId, tabId, ref, optionLabel: 'Kuala Lumpur' }, scope: 'write', mutation: true },
  );
  assert.equal(parseToolCall('browser_set_checked', { sessionId, tabId, ref, checked: false }).mutation, true);
  assert.throws(() => parseToolCall('browser_set_checked', { sessionId, tabId, ref, checked: 'false' }),
    { code: 'invalid_arguments' });
});

test('wait accepts literal text and rejects combining it with a reference', () => {
  assert.equal(parseToolCall('browser_wait', { sessionId, tabId, text: 'Preferences updated' }).scope, 'read');
  assert.throws(() => parseToolCall('browser_wait', { sessionId, tabId, ref: 'element-1', text: 'Saved' }),
    { code: 'invalid_arguments' });
});

test('snapshots accept scope and control pagination while preserving previous defaults', () => {
  const tab = { sessionId, tabId };
  assert.deepEqual(parseToolCall('browser_snapshot', tab).args, tab);
  for (const scope of ['auto', 'viewport', 'document']) {
    const args = { ...tab, scope, mode: 'controls', controlOffset: 100, regionOffset: 8 };
    assert.deepEqual(parseToolCall('browser_snapshot', args), { args, scope: 'read', mutation: false });
  }
  for (const invalid of [{ scope: 'panel' }, { controlOffset: -1 }, { controlOffset: 0.5 }, { controlOffset: '100' }, { regionOffset: -1 }]) {
    assert.throws(() => parseToolCall('browser_snapshot', { ...tab, ...invalid }), { code: 'invalid_arguments' });
  }
});

test('vertical scrolling supports a document or an explicit region and enforces its pixel range', () => {
  for (const target of [{}, { ref: 'latest-snapshot:region:1' }]) {
    for (const deltaY of [-6000, 0, 6000]) {
      const args = { sessionId, tabId, deltaY, ...target };
      assert.deepEqual(parseToolCall('browser_scroll', args), { args, scope: 'write', mutation: true });
    }
  }
  for (const invalid of [{ deltaY: 6001 }, { deltaY: -6001 }, { deltaY: 1, ref: '' }]) {
    assert.throws(() => parseToolCall('browser_scroll', { sessionId, tabId, ...invalid }), { code: 'invalid_arguments' });
  }
});
