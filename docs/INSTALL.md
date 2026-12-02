# Install Chrome MCP Bridge

[简体中文](INSTALL.zh-CN.md) · [Project overview](../README.md) · [Self-hosted gateway](../apps/gateway/README.md)

## 1. Get the extension and CLI

Use Chrome 125 or later and Node.js 24 LTS.

Download the extension ZIP, CLI tarball and `SHA256SUMS` from the [v0.1.0 preview release](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.1.0). In the download directory, check both files with `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux. Install the tarball with `npm install --global ./chrome-mcp-bridge-0.1.0.tgz`, then run `chrome-mcp-bridge setup`.

To build the artifacts yourself, run these commands from the project root. If pnpm is unavailable, install it with `npm install --global pnpm@11.25.0`.

```sh
pnpm install --frozen-lockfile
pnpm package:preview
```

The build writes both files to `release/` and uses the system `zip` command. Install the tarball from wherever you saved it. For a source build of v0.1.0, run this from the project root:

```sh
npm install --global ./release/chrome-mcp-bridge-0.1.0.tgz
chrome-mcp-bridge setup
```

Unzip the extension to a directory you can keep. In Chrome, open `chrome://extensions`, turn on **Developer mode**, and select **Load unpacked**. Pick the directory containing `manifest.json`.

## 2. Pair Chrome

Open **Chrome MCP Bridge** from Chrome’s Extensions menu. Paste the pairing JSON printed by setup into **Setup string** and select **Pair browser**. When the popup shows **Connected**, the local bridge can accept MCP calls.

The setup output contains credentials. Copy only the relevant configuration to your client’s private settings and keep it out of version control.

## 3. Configure your MCP client

### Codex

Merge the generated TOML into `~/.codex/config.toml`. Keep any existing settings and restart Codex. Run `codex mcp list` to see the configured server. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

### Claude Code

Merge the generated `mcpServers` entry into the top-level `mcpServers` object in your private `~/.claude.json`. Restart Claude Code and use `/mcp` to check the connection. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp)

### ChatGPT or Claude on the web

Follow the [self-hosted gateway guide](../apps/gateway/README.md). A compatible account must allow custom MCP connections. After connecting with OAuth, add the exact site origins you wish to share in the extension’s **Remote & developer permissions**. Keep Chrome and the local bridge running.

## 4. Run a first task

Try: “Use Chrome MCP Bridge to start a session, open https://example.com, and tell me the page title.”

To use a tab that was already open, first ask the AI to start a session. Select that session and tab in the extension, then click **Assign selected tab**. Each session label includes the first eight characters of its `sessionId` so you can distinguish sessions from the same client.

Run `chrome-mcp-bridge doctor` if the client cannot connect. If it reports that control is paused, select **Resume control** in Chrome. On macOS, add `--start-on-login` to setup if you want the bridge to start when you sign in.

## 5. Manage and restore access

To release one session’s tab assignments, ask the AI to call `session_close` with that session’s `sessionId`. The tabs stay open, other sessions continue, and the client can open a new session later.

**Revoke client access** in the extension revokes the selected client’s authorization in the local bridge and ends **all of that client’s sessions**. **Revoke all access** removes every local client credential and disables remote access. These settings persist across restarts.

For a local client, run `chrome-mcp-bridge setup --client codex`, `chrome-mcp-bridge setup --client claude-code`, or substitute your custom client ID. This restores only the named client. Replace its old MCP configuration with the newly generated credentials, restart that client, and open a fresh session. A restored client receives `read,write,debug` by default. Add `--scopes read` or `--scopes read,write` if it should have fewer capabilities.

For remote access revoked **in the extension**, run `chrome-mcp-bridge setup --restore-remote` on the paired computer. This enables remote access and clears **all remote-client blocks** in that bridge configuration, including earlier revocations. A client still needs a valid gateway OAuth grant and permission for the site’s origin in the extension. Open a fresh session after restoring access.

Revoking a client from the gateway’s `/admin` page removes that client’s OAuth grants instead. Reauthorize the connector in the AI client to restore those grants. If access was also revoked in the extension, its separate restoration step is still required.
