import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = join(root, 'release');
const staging = await mkdtemp(join(tmpdir(), 'chrome-mcp-package-'));
const bridge = JSON.parse(await readFile(join(root, 'apps/bridge/package.json'), 'utf8'));
const core = JSON.parse(await readFile(join(root, 'packages/core/package.json'), 'utf8'));
const extension = join(root, 'apps/extension/dist');
const extensionZip = `chrome-mcp-bridge-extension-${bridge.version}.zip`;
const bundle = join(staging, 'cli.js');
const documentation = [
  'README.md', 'README.zh-CN.md', 'LICENSE',
  'docs/INSTALL.md', 'docs/INSTALL.zh-CN.md', 'docs/images/pair-chrome.png', 'docs/TOKEN-USE.md',
  'apps/gateway/README.md',
];

await mkdir(release, { recursive: true });
try {
  const dependencies = { ...bridge.dependencies, zod: core.dependencies.zod };
  delete dependencies['@chrome-mcp-bridge/core'];

  await build({
    entryPoints: [join(root, 'apps/bridge', bridge.bin['chrome-mcp-bridge'])],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: Object.keys(dependencies),
  });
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
    files: ['cli.js', ...documentation],
    dependencies,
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

  const checksums = await Promise.all([packed.filename, extensionZip].map(async name => {
    const digest = createHash('sha256').update(await readFile(join(release, name))).digest('hex');
    return `${digest}  ${name}`;
  }));
  await writeFile(join(release, 'SHA256SUMS'), checksums.join('\n') + '\n');
  console.log(`Preview packages: ${release}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
