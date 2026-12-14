import { createHash, randomUUID } from 'node:crypto';
import { cpSync, lstatSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const installedCli = join(homedir(), '.chrome-mcp-bridge-cli', 'bridge.mjs');
export const extensionFolder = join(homedir(), 'Chrome MCP Bridge', 'extension');
const marker = '// Chrome MCP Bridge standalone release';

// Keep the installation independent of npm's disposable npx cache. Never replace
// a pre-existing user directory, or discard edits made to the installed files.
function digest(path: string): string {
  const hash = createHash('sha256');
  function visit(file: string, relative: string) {
    const stat = lstatSync(file);
    if (stat.isFile()) {
      hash.update(JSON.stringify([relative, stat.size])).update(readFileSync(file));
    } else if (stat.isDirectory()) {
      for (const entry of readdirSync(file).sort()) {
        if (entry !== '.DS_Store') visit(join(file, entry), relative + '/' + entry);
      }
    } else {
      throw new Error(`Unexpected link or special file at ${file}. Move it aside before installing.`);
    }
  }
  visit(path, '');
  return hash.digest('hex');
}

function exists(path: string) {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function installRelease<T>(source: string, configure: (updated: boolean) => T): T {
  const folder = dirname(installedCli);
  const from = join(dirname(source), 'extension');
  if (!exists(join(from, 'manifest.json')) || !readFileSync(source, 'utf8').slice(0, 400).includes(marker)) {
    throw new Error('Run install from the downloaded release using the npx command in the installation guide.');
  }
  for (const path of [folder, dirname(extensionFolder)]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    if (!lstatSync(path).isDirectory()) throw new Error(`Choose a regular installation directory at ${path}.`);
  }
  const lockPath = join(folder, 'install.lock');
  let lock;
  try { lock = openSync(lockPath, 'wx', 0o600); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error('Another installation is running. Wait for it to finish before trying again.');
  }
  const receipt = join(folder, 'installed.json');
  const rollback: (() => void)[] = [];
  const cleanup: string[] = [];
  const obsolete: string[] = [];
  const suffix = '.' + randomUUID();
  function replace(target: string, staged: string) {
    const previous = target + suffix + '.old';
    if (exists(target)) {
      renameSync(target, previous);
      rollback.push(() => renameSync(previous, target));
      obsolete.push(previous);
    }
    renameSync(staged, target);
    rollback.push(() => rmSync(target, { recursive: true, force: true }));
  }
  try {
    const saved: Record<string, string> = exists(receipt) ? JSON.parse(readFileSync(receipt, 'utf8')) : {};
    const next: Record<string, string> = {};
    let updated = false;
    for (const [name, input, target] of [
      ['helper', source, installedCli],
      ['extension', from, extensionFolder],
      ['notices', join(dirname(source), 'NOTICES.txt'), join(folder, 'NOTICES.txt')],
    ]) {
      next[name] = digest(input);
      if (exists(target)) {
        const current = digest(target);
        if (current === next[name]) continue;
        if (current !== saved[name]) {
          throw new Error(`Found different files at ${target}. Move your copy aside before installing. No files were overwritten.`);
        }
      }
      const staged = target + suffix + '.new';
      cleanup.push(staged);
      cpSync(input, staged, { recursive: true, force: false, errorOnExist: true });
      replace(target, staged);
      updated = true;
    }
    if (updated || !exists(receipt)) {
      const staged = receipt + suffix + '.new';
      cleanup.push(staged);
      writeFileSync(staged, JSON.stringify(next) + '\n', { mode: 0o600, flag: 'wx' });
      replace(receipt, staged);
    }
    const result = configure(updated);
    cleanup.push(...obsolete);
    return result;
  } catch (error) {
    // Keep old files for recovery if the OS itself refuses a rollback.
    for (const undo of rollback.reverse()) undo();
    throw error;
  } finally {
    closeSync(lock);
    rmSync(lockPath, { force: true });
    for (const path of cleanup) rmSync(path, { recursive: true, force: true });
  }
}
