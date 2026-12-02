import assert from 'node:assert/strict';
import test from 'node:test';
import { redact, safeUrl } from '../src/redact.ts';

test('URL metadata excludes credentials, query parameters and fragments', () => {
  assert.equal(safeUrl('https://user:pass@example.com/account?token=private#secret'), 'https://example.com/account');
  assert.equal(redact('fetch https://example.com/api?token=private#secret failed'), 'fetch https://example.com/api failed');
});

test('common authorization and credential log formats are removed', () => {
  const examples = [
    'Authorization: Bearer abcdefghijklmnop',
    'password=supersecret',
    '{"access_token":"supersecret","password":"supersecret"}',
    "{'api_key': 'supersecret'}",
    'token: supersecret',
    'Cookie: session=supersecret',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcdefghijklmnop',
    'sk-proj-abcdefghijklmnopqrstuv',
  ];
  for (const value of examples) {
    const result = redact(value);
    assert.ok(result.includes('REDACTED'), value);
    assert.ok(!result.includes('supersecret'), value);
  }
});

test('diagnostic text is bounded and ordinary status messages stay readable', () => {
  assert.equal(redact('Rendered 12 rows in 30 ms'), 'Rendered 12 rows in 30 ms');
  assert.equal(redact('x'.repeat(100), 10), `${'x'.repeat(10)}…[truncated]`);
});
