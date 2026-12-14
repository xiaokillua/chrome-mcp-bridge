import assert from 'node:assert/strict';
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { codexConfigured, configureCodex } from '../dist/codex.js';

function profile(t) {
  const directory = mkdtempSync(join(tmpdir(), 'chrome codex 测试-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, path: join(directory, 'config.toml') };
}

const block = [
  '[mcp_servers.chrome-mcp-bridge]',
  'command = "C:\\\\Program Files\\\\node.exe"',
  'args = ["C:\\\\Users\\\\me #1\\\\cli.js","mcp"]',
  '[mcp_servers.chrome-mcp-bridge.env]',
  'CHROME_MCP_BRIDGE_HOME = "C:\\\\Users\\\\me #1\\\\.chrome-mcp-bridge"',
  'CHROME_MCP_CLIENT_TOKEN = "test-token"',
].join('\n');

function assertPrivate(path) {
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
}

test('installs into CODEX_HOME once and reads connection state without creating a missing profile', t => {
  const { directory } = profile(t);
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = join(directory, 'new');
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  });
  assert.equal(codexConfigured(block), false);
  assert.deepEqual(readdirSync(directory), []);
  const first = configureCodex(block);
  assert.equal(first.path, join(process.env.CODEX_HOME, 'config.toml'));
  assert.equal(first.changed, true);
  assert.equal(first.backup, undefined);
  assertPrivate(first.path);
  assert.equal(readFileSync(first.path, 'utf8'), block + '\n');
  assert.equal(codexConfigured(block), true);
  assert.deepEqual(configureCodex(block), { path: first.path, changed: false });
  assert.deepEqual(readdirSync(process.env.CODEX_HOME), ['config.toml']);
});

test('appends the bridge without reformatting other settings or treating multiline strings as real headers', t => {
  const { directory, path } = profile(t);
  const source = [
    '\uFEFF# Private profile',
    'model = "example"',
    'instructions = """',
    '[mcp_servers.chrome-mcp-bridge]',
    'command = "example"',
    '"""',
    '[mcp_servers.other]',
    'command = "other"',
    '[projects."~/work"]',
    "trust_level = 'trusted' # keep",
  ].join('\r\n');
  writeFileSync(path, source);
  const { backup } = configureCodex(block, directory);
  assert.equal(readFileSync(backup, 'utf8'), source);
  assertPrivate(backup);
  assertPrivate(path);
  assert.equal(readFileSync(path, 'utf8'), source + '\r\n\r\n' + block.replaceAll('\n', '\r\n') + '\r\n');
  assert.equal(codexConfigured(block, directory), true);
  assert.equal(configureCodex(block, directory).changed, false);
  assert.equal(readdirSync(directory).length, 2);
});

test('upgrades only the generated values while preserving per-server settings, inline comments and other env entries', t => {
  const { directory, path } = profile(t);
  const customized = block
    .replace('command = ', 'enabled = true\n  command  = ')
    .replace('args = ', 'startup_timeout_sec = 30\nargs = ')
    .replace('[mcp_servers.chrome-mcp-bridge.env]', ' [mcp_servers."chrome-mcp-bridge".env] # bridge')
    .replaceAll('"\n', '"  # preserved\n')
    + " # comment\nMY_OPTION = 'value'\n[mcp_servers.other]\ncommand = 'my-app'\n";
  const legacy = customized.replaceAll('me #1', 'previous #2').replace('node.exe', 'old.exe').replace('test-token', 'old-token');
  writeFileSync(path, legacy);
  assert.equal(codexConfigured(block, directory), false);
  const change = configureCodex(block, directory);
  assert.equal(change.changed, true);
  assert.equal(readFileSync(change.backup, 'utf8'), legacy);
  assert.equal(readFileSync(path, 'utf8'), customized);
  assert.equal(codexConfigured(block, directory), true);
  for (const field of ['node.exe', 'cli.js', '.chrome-mcp-bridge', 'test-token']) {
    assert.equal(codexConfigured(block.replace(field, 'other-value'), directory), false);
  }
  assert.equal(configureCodex(block, directory).changed, false);
  assert.equal(readdirSync(directory).length, 2);
});

test('refuses invalid, conflicting, disabled or ambiguous configurations without disclosing the input or changing any file', t => {
  const { directory, path } = profile(t);
  const fixtures = [
    'key = "private-key',
    block + '\n' + block,
    block.replace('command =', 'enabled = false\ncommand ='),
    block.replace('command =', 'url = "http://example.invalid"\ncommand ='),
    '[mcp_servers.chrome-mcp-bridge]\ncommand = "custom"',
    'mcp_servers = 4',
    'mcp_servers = {}',
    '[[mcp_servers.chrome-mcp-bridge]]',
    block.replace('args = [', 'args = [\n').replace('cli.js', 'other.js'),
    'notes = """\n[mcp_servers.chrome-mcp-bridge]\ncommand = "keep"\n"""\n' + block.replace('node.exe', 'old.exe'),
  ];
  for (const content of fixtures) {
    writeFileSync(path, content);
    assert.equal(codexConfigured(block, directory), false);
    assert.throws(() => configureCodex(block, directory), error => {
      assert.match(error.message, /config\.toml/u);
      assert.doesNotMatch(error.message, /private-key|test-token|custom|other\.js/u);
      return true;
    });
    assert.equal(readFileSync(path, 'utf8'), content);
    assert.deepEqual(readdirSync(directory), ['config.toml']);
  }
});

test('leaves linked files and a concurrent setup lock alone', t => {
  const { directory, path } = profile(t);
  const lock = path + '.chrome-mcp-bridge.lock';
  writeFileSync(lock, 'other setup');
  assert.throws(() => configureCodex(block, directory), /locked/u);
  assert.equal(readFileSync(lock, 'utf8'), 'other setup');
  rmSync(lock);
  const other = join(directory, 'linked.toml');
  writeFileSync(other, '# original');
  linkSync(other, path);
  assert.throws(() => configureCodex(block, directory), /regular/u);
  assert.equal(readFileSync(path, 'utf8'), '# original');
  assert.equal(readFileSync(other, 'utf8'), '# original');
});
