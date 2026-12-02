import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launchAgentPlist, serviceLabel } from '../dist/login.js';

test('macOS login service uses an isolated label and XML escapes local paths', () => {
  const config = '/Users/test/A&B';
  const xml = launchAgentPlist('/path with spaces/node', '/project/<cli>.js', config);
  assert.match(xml, /<string>\/path with spaces\/node<\/string>/u);
  assert.match(xml, /<string>\/project\/&lt;cli&gt;\.js<\/string>/u);
  assert.match(xml, /<string>\/Users\/test\/A&amp;B<\/string>/u);
  assert.ok(xml.includes(serviceLabel(config)));
  assert.notEqual(serviceLabel(config), serviceLabel('/tmp/profile'));
});
