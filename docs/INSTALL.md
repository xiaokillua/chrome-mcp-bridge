# Install Chrome MCP Bridge for Codex

[简体中文](INSTALL.zh-CN.md) · [Project overview](../README.md) · [Updating from v0.1.0](#update-an-existing-installation)

Use the downloadable installer or paste one command. Both prepare the Chrome extension, start the helper and configure Codex automatically. You confirm loading and pairing in Chrome.

**Before you start** · Use a desktop with Google Chrome 125 or newer, [Node.js 24 LTS or newer](https://nodejs.org/en/download) with npm, and [Codex](https://openai.com/codex/). Open Codex once and sign in. On Windows use the native Windows app or CLI with PowerShell. On Linux you can use [Codex CLI](https://learn.chatgpt.com/docs/codex/cli). [Using Claude Code or a web client?](#other-ai-clients)

## 1. Install and configure Codex

Choose **one** of the two methods below. Both install the same files.

**Download and open** · [Get the setup ZIP](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-setup-0.2.0.zip). Extract the whole ZIP first. Open **Chrome MCP Bridge Setup**, then double-click **Install.cmd** on Windows or **Install.command** on Mac. If your computer blocks the unsigned launcher, use the command below. On Linux use the command, or run `sh Install.command` from the extracted folder.

**Or paste one command** · Skip this if the installer already opened.

**Mac or Linux** · Open Terminal. On a Mac, press **Command + Space**, type **Terminal**, then press Enter. Paste the line below and press Enter.

```sh
npx --yes https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-0.2.0.tgz install
```

**Windows** · Open **PowerShell** from the Start menu. Paste this line and press Enter.

```powershell
npx.cmd --yes https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-0.2.0.tgz install
```

Wait for **Local helper running**. The terminal method may take a minute or two on Windows. Leave this window open. You will use the folder path and the private line starting with `{"port":` in the next steps. Do not share that line or a screenshot of this window.

The installer puts the helper in `~/.chrome-mcp-bridge-cli`, prepares an extension folder under your home directory and updates the Chrome MCP Bridge entry in `~/.codex/config.toml` (or `CODEX_HOME`). It saves a private `.bak` next to an existing file before changing it. Running it again with identical settings leaves that file alone.

## 2. Allow the extension in Chrome

1. Type `chrome://extensions` into the Chrome address bar and press Enter.
2. Turn on **Developer mode** at the top right, then click **Load unpacked**.
3. Choose the **extension** folder inside **Chrome MCP Bridge**. The terminal shows its full path under **Extension folder**. Keep this folder in place. The similar folder in Downloads is only a copy.

| System | How to find the folder in the chooser |
| --- | --- |
| Mac | Press **Command + Shift + G**, paste `~/Chrome MCP Bridge/extension`, press Enter, then click **Select** or **Open**. |
| Windows | In the address bar paste `%USERPROFILE%\Chrome MCP Bridge\extension`, press Enter, then click **Select Folder**. |
| Linux | Open **Home → Chrome MCP Bridge → extension**, then click **Open**. |

## 3. Pair Chrome

1. Copy the entire private line from the terminal, including the opening and closing braces.
2. Click the **puzzle-piece icon** in Chrome and choose **Chrome MCP Bridge**.
3. Paste into **Setup string**, click **Pair browser**, then wait for **Connected**.

<img src="images/pair-chrome.png" alt="Chrome MCP Bridge popup showing Setup string, Pair browser and Connected" width="440">

## 4. Try it

Quit Codex completely, reopen it and start a new chat. For the CLI, exit and run `codex` again. Paste this request.

> Use Chrome MCP Bridge to open https://example.com in a new Chrome tab and tell me the page title.

Expect a new Chrome tab and the answer **Example Domain**. To share an existing tab, ask Codex to open a Chrome MCP Bridge session, choose the session and tab in the extension, and click **Assign selected tab**.

## Check or restart the connection

Run these commands in Terminal on Mac or Linux, or PowerShell on Windows. Each box is a separate command. Start with **check**.

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" check
```

**Ready for local Codex** means the helper can see Chrome and the saved Codex settings match. Use the page test in Step 4 to confirm Codex can call the tools.

If the helper is stopped, run **restart**. This ends active bridge sessions. Wait a few seconds, run **check** again and reassign any existing tabs in a new session.

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" restart
```

For detailed status, run **doctor**. Look for `"bridge": true`, `"chrome": true` and `"paused": false`. Local use does not require a gateway.

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" doctor
```

## Common problems

| What you see | What to try |
| --- | --- |
| `node` or `npx` is missing | Install [Node.js](https://nodejs.org/en/download) with npm, reopen the terminal and run `node --version`. It should show v24 or later. On Windows use `npx.cmd`. |
| Chrome cannot find `manifest.json` | Choose the **extension** folder printed by the installer. Keep it in place. The copy in the downloaded **Chrome MCP Bridge Setup** folder is temporary. |
| **Pair browser** is dimmed or still **Offline** | Check the helper first. On first use, paste the whole private line, including both braces. If already paired, open the original Chrome profile. |
| **Connected** but no tools in Codex | Restart Codex and check its MCP server list with `/mcp` in the CLI. If **check** reports a configuration mismatch, rerun Step 1 under the same user account as Codex. |
| **Resume control** appears | Click it when you want to allow control again. Start a new session. |
| The installer reports invalid or disabled settings | Check `config.toml` for duplicate entries or syntax errors. Only enable a disabled server if you intend to grant access. Keep your existing file. |

[Report a problem](https://github.com/xiaokillua/chrome-mcp-bridge/issues/new) with the error and your operating system. Remove personal paths and credentials. Never attach setup output, configuration files or backups.

## Update an existing installation

**First installation?** Follow Steps 1–4 above. **Already paired?** Run the new installer in Step 1 using the original account. If it says **Existing pairing kept**, skip pairing.

1. **Upgrading from v0.1.0** · Copy the **contents** of `~/Chrome MCP Bridge/extension` into the folder originally loaded in Chrome, replacing its extension files. Keep `manifest.json` at the top level. Loading a second folder can change the extension ID and break pairing. If you already use the installer's folder, skip this copy.
2. Open `chrome://extensions` and click **Reload** on the existing Chrome MCP Bridge card. Restart Codex and repeat Step 4.
3. If you enabled automatic startup on macOS with the older helper, register the new helper using the login command below. For self-hosting, rebuild the gateway from the same version.

<details>
<summary>Restore a Codex backup</summary>

Quit Codex. In `~/.codex` (or your `CODEX_HOME` directory), keep a separate copy of the current `config.toml`. Copy the backup named `config.toml.chrome-mcp-bridge-….bak` from the installation you want to undo and name the copy `config.toml`. Reopen Codex. This restores the entire settings file, including other servers, to the time of the backup. Keep both copies private. A backup cannot restore revoked access.

</details>

## Other AI clients

<details>
<summary>Claude Code on your computer</summary>

For Claude Code alone, use the terminal command in Step 1 with `install --client claude-code` in place of `install`. This leaves Codex settings alone. Follow Steps 2–3 if Chrome has not been paired.

With Claude Code 2.1.327 or later, run this command outside a Claude Code session to add the bridge to your user profile.

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --client claude-code --json | node -p "JSON.stringify(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).claudeCode.mcpServers['chrome-mcp-bridge'])" | claude mcp add-json --scope user chrome-mcp-bridge -
```

Run `claude mcp list`, look for **Connected**, reopen Claude Code and repeat the test from Step 4. Use **doctor** for the browser connection. **check** also expects a Codex configuration. [Claude Code configuration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration)

</details>

**ChatGPT or Claude in a browser** requires a [self-hosted gateway](../apps/gateway/README.md) and an account supporting custom MCP connections. In gateway commands, replace the executable `chrome-mcp-bridge` with `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs"` if you used this installer.

## Advanced setup

<details>
<summary>Verify downloads, build from source or start at login</summary>

- Download `chrome-mcp-bridge-setup-0.2.0.zip`, `chrome-mcp-bridge-extension-0.2.0.zip`, `chrome-mcp-bridge-0.2.0.tgz` and `SHA256SUMS` from the [v0.2.0 release](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.2.0). From the download folder run `shasum -a 256 -c SHA256SUMS` on Mac or `sha256sum -c SHA256SUMS` on Linux. In PowerShell run `Get-FileHash .\chrome-mcp-bridge-*0.2.0.* -Algorithm SHA256 | Format-List Path,Hash` and compare each of the three hashes with `SHA256SUMS`.
- For a source build, use pnpm 11.25.0 and the system `zip` command. Run `pnpm install --frozen-lockfile` and `pnpm package:preview` in the repository root. Use `./release/chrome-mcp-bridge-0.2.0.tgz` in place of the download URL in Step 1.
- To launch the helper when you sign in on macOS, run `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --start-on-login`. To turn this off use `--disable-start-on-login` instead. Keep setup output private.

</details>

<details>
<summary>Manage and restore access</summary>

- To release one session's tabs, ask the AI to call `session_close` with that session's `sessionId`. The extension shows the first eight characters. The tabs stay open.
- **Revoke client access** ends every session for the selected client. **Revoke all access** removes all local client credentials and disables remote access. Revocations survive restarts.
- To authorize Codex again, use Step 1's terminal command ending in `install --client codex`, then reopen Codex. For Claude Code, repeat its setup above. For other clients use `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --client my-client` with your client ID. Save the new credentials privately in that client. The default scopes are `read,write,debug`. To narrow them, add `--scopes read` or `--scopes read,write` to a `setup --client` command.
- After revoking remote access **in the extension**, run `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --restore-remote` only if you intend to clear **all** remote client blocks. The extension must still allow the site's origin. Revocation in the gateway's `/admin` page requires fresh OAuth authorization in the AI client. If you revoked access in both places, complete both steps and open a new session.

</details>

If Chrome MCP Bridge helps you, you can [leave a one-time tip for maintenance](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true).
