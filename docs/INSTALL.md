# Install Chrome MCP Bridge

[简体中文](INSTALL.zh-CN.md) · [Project overview](../README.md)

This guide takes you from downloading the extension to opening your first page with Codex on your computer. The extension sits in Chrome. A small helper runs on the same computer and connects Chrome to your AI app.

**Before you start**

- Use Google Chrome 125 or later on a computer. To check your version, type `chrome://settings/help` in the Chrome address bar and press Enter.
- Install [Node.js 24 LTS](https://nodejs.org/en/download). Select **24.x LTS** and the installer for your Mac or Windows PC. On Linux, select **Linux** and **nvm** on the download page and follow the commands shown there. Your distribution may ship an older version of Node.js.
- Sign in to [Codex on your computer](https://openai.com/codex/). On Linux, you can [install and sign in to Codex CLI](https://learn.chatgpt.com/docs/codex/cli) from the terminal. For Claude Code or a web-only client, see [Other AI clients](#other-ai-clients).

## 1. Add the extension to Chrome

1. [Download the Chrome extension ZIP](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-extension-0.1.0.zip). Locate it in **Downloads** and extract it.
   - **Mac** Double-click the ZIP in Finder.
   - **Windows** Right-click the ZIP in File Explorer, choose **Extract All**, then click **Extract**.
   - **Linux** Open the ZIP in your archive manager, choose **Extract**, and select a new folder for the extension.

   Keep the extracted folder somewhere you can find it again.
2. Type `chrome://extensions` in the Chrome address bar and press Enter.
3. Turn on **Developer mode** at the top right and click **Load unpacked**.
4. Choose the extracted **folder** that contains `manifest.json`. A card named **Chrome MCP Bridge** should appear.

## 2. Install and start the helper

Open **Terminal** on Mac or Linux, or **PowerShell** on Windows. On Mac, press **Command + Space** and search for Terminal. On Windows, search for PowerShell in the Start menu.

Run `node --version` first. If it prints v24 or later, continue. If the command is missing or the version is older, follow the Node.js installation instructions above and open a new terminal window.

Choose the block for your computer. Paste **one line at a time**, press Enter, and wait for it to finish before pasting the next line.

**Mac or Linux**

```sh
npm install --prefix "$HOME/.chrome-mcp-bridge-cli" "https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-0.1.0.tgz"
node "$HOME/.chrome-mcp-bridge-cli/node_modules/chrome-mcp-bridge/cli.js" setup --client codex
```

**Windows (PowerShell)**

```powershell
npm.cmd install --prefix "$HOME\.chrome-mcp-bridge-cli" "https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-0.1.0.tgz"
node "$HOME\.chrome-mcp-bridge-cli\node_modules\chrome-mcp-bridge\cli.js" setup --client codex
```

On Windows, allow a couple of minutes for these commands. Wait for the PowerShell prompt to return before pasting the next line.

The first command installs the helper in your home folder. The second starts it and prints a pairing line and a Codex configuration block. Leave this window open so you can copy both. Keep that output private because it contains access keys.

## 3. Pair Chrome with the helper

1. In the terminal, find the line directly below **Load the Chrome extension, open its popup and paste this pairing JSON:**. Copy that one line, including the opening `{` and closing `}`.
2. In Chrome, click the **puzzle-piece icon** next to the address bar and choose **Chrome MCP Bridge**.
3. Under **Connect this browser**, paste the line into **Setup string**, then click **Pair browser**. Wait for **Connected** at the top right.

<img src="images/pair-chrome.png" alt="Chrome MCP Bridge popup showing the Setup string field, Pair browser button, and the green Connected status" width="440">

## 4. Connect Codex

1. Open Codex once so it can initialize its settings. Keep the terminal with the setup output open. Use a second terminal window for the commands below, especially if you are opening Nano on Linux.

   **Mac**

   ```sh
   mkdir -p "$HOME/.codex"
   touch "$HOME/.codex/config.toml"
   open -e "$HOME/.codex/config.toml"
   ```

   **Windows (PowerShell)**

   In the desktop app, confirm that **Settings → Agent environment** is set to **Windows native**. For Codex CLI, start it from PowerShell. [Codex on Windows](https://learn.chatgpt.com/docs/app/windows#windows-subsystem-for-linux-wsl)

   ```powershell
   New-Item -ItemType Directory -Path "$HOME\.codex" -Force | Out-Null
   if (-not (Test-Path -LiteralPath "$HOME\.codex\config.toml")) { New-Item -ItemType File -Path "$HOME\.codex\config.toml" | Out-Null }
   notepad.exe "$HOME\.codex\config.toml"
   ```

   This creates a blank file only if needed and opens it in Notepad. Save with **Ctrl + S** after pasting the configuration.

   **Linux**

   ```sh
   mkdir -p "$HOME/.codex"
   touch "$HOME/.codex/config.toml"
   nano "$HOME/.codex/config.toml"
   ```

   After pasting the configuration in Nano, press **Ctrl + O**, **Enter**, then **Ctrl + X**. If Nano is unavailable, open the same file in your preferred plain-text editor.

2. In the original terminal window, find **Codex configuration:**. Copy from the line `[mcp_servers.chrome-mcp-bridge]` through the line that begins `CHROME_MCP_CLIENT_TOKEN`.
3. Add a blank line at the bottom of `config.toml` and paste that block. If the file already has a Chrome MCP Bridge block, replace that block so it appears only once. Save the file as `config.toml`.
4. Quit and reopen Codex. Start a new chat. If you use Codex from a terminal, exit and run `codex` again. [Official Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

## 5. Try your first page

Paste this into the new Codex chat.

> Use Chrome MCP Bridge to open https://example.com in a new Chrome tab and tell me the page title.

You should see a new tab in Chrome and get the title **Example Domain** in Codex. The bridge assigns newly opened tabs to the AI automatically. To share a tab you already have open, ask the AI to open a Chrome MCP Bridge session, then pick the session and tab in the extension and click **Assign selected tab**.

If Chrome MCP Bridge is useful to you, you can [leave a one-time tip to support maintenance](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true).

## Common problems

| What you see | What to try |
| --- | --- |
| Chrome says `manifest.json` is missing | Extract the ZIP, then select the folder that directly contains `manifest.json`. |
| The extension popup is hard to find | Open the puzzle-piece menu in Chrome and look for **Chrome MCP Bridge**. Pin it to keep it on the toolbar. |
| **Pair browser** is dimmed or the popup stays **Offline** | Check that Step 2 finished and paste the whole `{…}` line from Step 3. After restarting your computer, use the same `node` command from Step 2 with `start` in place of `setup --client codex`. |
| The popup shows **Connected**, but Codex has no Chrome MCP Bridge tools | Check that you saved your personal `config.toml` with the complete block from Step 4. Quit and relaunch Codex. Type `/mcp` to check the server list. |
| The popup shows **Resume control** | Click it and try your task in a fresh session. |

For a connection check, run your `node` command from Step 2 with `doctor` in place of `setup --client codex`. Look for `"bridge": true`, `"chrome": true`, and `"paused": false`. `"gateway": false` is normal for a local connection. If you report a problem, share the error message and leave out any tokens. [Open a GitHub issue](https://github.com/xiaokillua/chrome-mcp-bridge/issues/new)

## Other AI clients

<details>
<summary>Claude Code on your computer</summary>

Follow Steps 1–3. In Step 2 use `setup --client claude-code` in place of `setup --client codex`. For Step 4, run the following in Terminal or PowerShell outside a Claude Code session. It installs the generated settings in your user profile. Use Claude Code 2.1.327 or later.

```sh
node "$HOME/.chrome-mcp-bridge-cli/node_modules/chrome-mcp-bridge/cli.js" setup --client claude-code --json | node -p "JSON.stringify(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).claudeCode.mcpServers['chrome-mcp-bridge'])" | claude mcp add-json --scope user chrome-mcp-bridge -
```

Run `claude mcp list` and look for `chrome-mcp-bridge` with the status **Connected**. Reopen Claude Code and use the same test prompt from Step 5. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration)

</details>

**ChatGPT or Claude in a browser** requires a self-hosted gateway and an account that supports custom MCP connections. [Self-hosted setup](../apps/gateway/README.md)

## Advanced setup

### Update an existing installation

Install the helper and extension from the same release. If you followed this guide, rerun the first command in Step 2 with the new helper download URL. For a global installation, install the new CLI tarball the same way you installed the old one. Update the files in the existing extension folder, then open `chrome://extensions` and click **Reload** on the Chrome MCP Bridge card. Run the helper command from Step 2 with `stop`, then with `start`, in place of `setup --client codex`. For a global installation, use `chrome-mcp-bridge stop` and `chrome-mcp-bridge start`. Restart your AI client to refresh its tools. For self-hosting, also rebuild the gateway from the same source version.

<details>
<summary>Verify downloads, build from source, or start the helper on login</summary>

- Download the two packages and `SHA256SUMS` from the [v0.1.0 preview release](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.1.0). In the download folder, run `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux to verify both files.
- To build the packages, use pnpm 11.25.0 and the system `zip` command. Run `pnpm install --frozen-lockfile` and `pnpm package:preview` from the repository root. The packages are written to `release/`. In Step 2, use `./release/chrome-mcp-bridge-0.1.0.tgz` in place of the URL when running from the repository root.
- On macOS, add `--start-on-login` to the setup command if you want the helper to start automatically when you sign in. Add `--disable-start-on-login` to remove that login setting.

</details>

<details>
<summary>Manage and restore access</summary>

To release one session’s tab assignments, ask the AI to call `session_close` with that session’s `sessionId`. The extension shows the first eight characters of the ID in its session picker. The tabs stay open and other sessions continue.

**Revoke client access** removes authorization for the selected client and ends all of that client’s sessions. **Revoke all access** removes every local client credential and disables remote access. Both persist across restarts.

To restore a local client, run the setup command from Step 2 with `--client codex`, `--client claude-code`, or your custom client ID. Use the newly generated credentials in that client, restart it, then start a fresh session. The default capabilities are `read,write,debug`. Add `--scopes read` or `--scopes read,write` to narrow them.

If remote access was revoked **in the extension**, run the helper with `setup --restore-remote`. This enables remote access and clears all remote-client blocks. Each client still needs a valid gateway OAuth grant, and the extension needs to allow the site's origin. Start a new session after restoring access.

Revoking a client on the gateway’s `/admin` page removes that client’s OAuth grants. Reauthorize the connector in the AI client to restore them. If the client was also revoked in the extension, follow both restoration steps.

</details>
