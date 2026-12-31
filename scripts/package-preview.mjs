import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = join(root, 'release');
const staging = await mkdtemp(join(tmpdir(), 'chrome-mcp-package-'));
const bridge = JSON.parse(await readFile(join(root, 'apps/bridge/package.json'), 'utf8'));
const extension = join(root, 'apps/extension/dist');
const extensionZip = `chrome-mcp-bridge-extension-${bridge.version}.zip`;
const bundle = join(staging, 'cli.js');
const documentation = [
  'README.md', 'README.zh-CN.md', 'LICENSE',
  'docs/INSTALL.md', 'docs/INSTALL.zh-CN.md', 'docs/images/pair-chrome.png', 'docs/images/chrome-mcp-bridge.gif', 'docs/TOKEN-USE.md',
  'apps/gateway/README.md', 'docs/benchmarks/reddit-2026-12-31.json',
];

await mkdir(release, { recursive: true });
try {
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  if (manifest.version !== bridge.version) throw new Error('Build the matching extension before packaging.');
  // An npx cache can disappear at any time. Ship one copyable helper with
  // built-in dependencies and use the same extension for both install paths.
  const built = await build({
    absWorkingDir: root,
    entryPoints: [join(root, 'apps/bridge', bridge.bin['chrome-mcp-bridge'])],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    banner: { js: `// Chrome MCP Bridge standalone release ${bridge.version}
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);` },
    define: { 'process.env.WS_NO_BUFFER_UTIL': 'true', 'process.env.WS_NO_UTF_8_VALIDATE': 'true' },
    metafile: true,
  });
  const modules = new Set();
  for (const input of Object.keys(built.metafile.inputs)) {
    const match = input.match(/^(.+node_modules\/(?:@[^/]+\/)?[^/]+)\//u);
    if (match) modules.add(match[1]);
  }
  const notices = [await readFile(join(root, 'LICENSE'), 'utf8')];
  for (const path of [...modules].sort()) {
    const { name, version } = JSON.parse(await readFile(join(root, path, 'package.json'), 'utf8'));
    notices.push(name + ' ' + version, await readFile(join(root, path, 'LICENSE'), 'utf8'));
  }
  await writeFile(join(staging, 'NOTICES.txt'), notices.join('\n\n'));
  await cp(extension, join(staging, 'extension'), { recursive: true });
  await copyFile(join(root, 'LICENSE'), join(staging, 'extension/LICENSE'));
  await chmod(bundle, 0o755);
  await writeFile(join(staging, 'package.json'), JSON.stringify({
    name: 'chrome-mcp-bridge',
    version: bridge.version,
    description: 'Local Chrome bridge for MCP clients',
    repository: { type: 'git', url: 'https://github.com/xiaokillua/chrome-mcp-bridge.git' },
    license: 'MIT',
    type: 'module',
    bin: { 'chrome-mcp-bridge': 'cli.js' },
    engines: bridge.engines,
    files: ['cli.js', 'extension', 'NOTICES.txt', ...documentation],
  }, null, 2));
  await Promise.all(documentation.map(async name => {
    const destination = join(staging, name);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, name), destination);
  }));

  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', release], {
    cwd: staging, encoding: 'utf8',
  }));
  const zipPath = join(release, extensionZip);
  await rm(zipPath, { force: true });
  const entries = await readdir(extension);
  execFileSync('zip', ['-q', '-X', '-r', zipPath, ...entries], { cwd: extension });
  execFileSync('zip', ['-q', '-X', zipPath, 'LICENSE'], { cwd: root });

  // The downloadable launcher ZIP works offline once Node is installed.
  const setupZip = `chrome-mcp-bridge-setup-${bridge.version}.zip`;
  const setup = join(staging, 'Chrome MCP Bridge Setup');
  await cp(join(root, 'scripts/launchers'), setup, { recursive: true });
  await chmod(join(setup, 'Install.command'), 0o755);
  const cmd = join(setup, 'Install.cmd');
  await writeFile(cmd, (await readFile(cmd, 'utf8')).replace(/\r?\n/g, '\r\n'));
  await copyFile(bundle, join(setup, 'cli.mjs'));
  await copyFile(join(staging, 'NOTICES.txt'), join(setup, 'NOTICES.txt'));
  await cp(join(staging, 'extension'), join(setup, 'extension'), { recursive: true });
  await rm(join(release, setupZip), { force: true });
  execFileSync('zip', ['-q', '-X', '-r', join(release, setupZip), 'Chrome MCP Bridge Setup'], { cwd: staging });

  const checksums = await Promise.all([packed.filename, extensionZip, setupZip].map(async name => {
    const digest = createHash('sha256').update(await readFile(join(release, name))).digest('hex');
    return `${digest}  ${name}`;
  }));
  await writeFile(join(release, 'SHA256SUMS'), checksums.join('\n') + '\n');
  console.log(`Preview packages: ${release}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
