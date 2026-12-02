import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const launchctl = promisify(execFile);

export function serviceLabel(configHome: string): string {
  return 'org.chrome-mcp-bridge.' + createHash('sha256').update(configHome).digest('hex').slice(0, 12);
}

const xmlCharacter: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
};
const xml = (value: string) => value.replace(/[<>&"']/gu, (character) => xmlCharacter[character]);

export function launchAgentPlist(node: string, entrypoint: string, configHome: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key><string>${serviceLabel(configHome)}</string>
    <key>ProgramArguments</key>
    <array>
      <string>${xml(node)}</string>
      <string>${xml(entrypoint)}</string>
      <string>foreground</string>
    </array>
    <key>EnvironmentVariables</key>
    <dict>
      <key>CHROME_MCP_BRIDGE_HOME</key><string>${xml(configHome)}</string>
    </dict>
    <key>RunAtLoad</key><true/>
  </dict>
</plist>
`;
}

async function bootout(service: string): Promise<void> {
  try {
    await launchctl('/bin/launchctl', ['print', service], { timeout: 4_000 });
  } catch {
    return;
  }
  await launchctl('/bin/launchctl', ['bootout', service], { timeout: 6_000 });
}

export async function setLaunchAtLogin(enable: boolean, node: string, entrypoint: string, configHome: string): Promise<void> {
  if (process.platform !== 'darwin' || !process.getuid) {
    throw new Error('The login service option is available on macOS. Start the bridge manually on this system.');
  }
  const directory = join(homedir(), 'Library', 'LaunchAgents');
  const label = serviceLabel(configHome);
  const path = join(directory, label + '.plist');
  const domain = 'gui/' + process.getuid();
  const service = domain + '/' + label;

  if (!enable) {
    await bootout(service);
    rmSync(path, { force: true });
    return;
  }
  const hadPrevious = existsSync(path);
  const previous = hadPrevious ? readFileSync(path) : undefined;
  const temporary = path + '.' + process.pid + '.tmp';
  mkdirSync(directory, { recursive: true });
  const plist = launchAgentPlist(node, entrypoint, configHome);
  writeFileSync(temporary, plist, { flag: 'wx', mode: 0o600 });
  try {
    await bootout(service);
    renameSync(temporary, path);
    try {
      await launchctl('/bin/launchctl', ['bootstrap', domain, path], { timeout: 7_000 });
    } catch {
      if (previous) {
        writeFileSync(path, previous, { mode: 0o600 });
        await launchctl('/bin/launchctl', ['bootstrap', domain, path], { timeout: 7_000 }).catch(() => {});
      } else {
        rmSync(path, { force: true });
      }
      throw new Error('Could not register the login service. Run setup from a signed-in macOS desktop session.');
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}
