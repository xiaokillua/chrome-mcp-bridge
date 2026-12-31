# Chrome MCP Bridge

[**Download the v0.2.1 installer**](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.1/chrome-mcp-bridge-setup-0.2.1.zip) · [Step-by-step guide](docs/INSTALL.md) · [Test results](#validation) · [简体中文](README.zh-CN.md)

Give Codex or another MCP client access to the Chrome tabs you choose. Ask it to update a field, scroll the right panel to find **Save**, and check that the new value appears. It can also read pages and inspect console messages and request timings.

![A real Chrome run changes the project name to Moonrise, scrolls the settings panel, saves once and reads the confirmation](docs/images/chrome-mcp-bridge.gif)

[Recorded with real MCP calls](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/record-demo.mjs) on a local example form in Chrome. The left column explains each call. The timing is adjusted for readability.

## Quick start with Codex

You need desktop Chrome 125+, [Node.js 24+](https://nodejs.org/en/download) and Codex. The local installer prepares the extension and configures Codex. It backs up existing settings before editing them.

1. [Download and extract the setup ZIP](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.1/chrome-mcp-bridge-setup-0.2.1.zip). Open **Install.cmd** on Windows or **Install.command** on Mac. On Linux, run `sh Install.command` in the extracted folder. Prefer the terminal? [Install with one command](docs/INSTALL.md#1-install-and-configure-codex).
2. In `chrome://extensions`, enable **Developer mode** and click **Load unpacked**. Select the folder printed by the installer. Open **Chrome MCP Bridge** from the puzzle icon, paste the private setup line and click **Pair browser**. [See the pairing screenshot](docs/INSTALL.md#3-pair-chrome).
3. When Chrome says **Connected**, restart Codex and try this in a new chat.

> Use Chrome MCP Bridge to open https://example.com in a new tab and tell me the page title.

Look for **Example Domain**. The bridge assigns new tabs to that session. For a tab you already have open, select the session and tab in the extension and click **Assign selected tab**. Tabs in the same Chrome profile share cookies and sign-in state.

[Check or restart](docs/INSTALL.md#check-or-restart-the-connection) · [Upgrade from v0.1.0](docs/INSTALL.md#update-an-existing-installation) · [Claude Code](docs/INSTALL.md#other-ai-clients) · [Self-hosting](apps/gateway/README.md) · [All downloads](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.2.1)

## How many tokens did it use?

In the [live Reddit test](#live-reddit-test-in-chrome), the same model finished the task with **91,314 tokens in 18.23 s** using Chrome MCP Bridge, **132,337 in 31.22 s** using Computer Use and **161,250 in 23.99 s** using Google Chrome DevTools MCP. The earlier [53.8% reduction](#reddit-token-comparison) covers tool responses alone.

## Connection and usage results

### v0.2.1 patch checks

The December 31 preview bundles `ws` 8.23.4. The candidate passed [CI](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/52971288394) and [installation checks on Windows 11 ARM64, Windows Server 2025 x64 and Ubuntu 24.04 x64](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/52971288411). On macOS ARM64, Chrome 159 paired and reconnected after restart. Codex found 18 tools and read **Example Domain**. A separate v0.2.0 to v0.2.1 upgrade preserved the pairing string and Codex settings.

### v0.2.0 installation checks

On December 15, 2026 (Malaysia time), Codex CLI 0.154.0 read the configuration written by the installer. All four environments found **18 tools** and read **Example Domain** from a new Chrome tab after a helper restart.

| System | Google Chrome | Node.js | Result |
| --- | --- | --- | --- |
| macOS on Apple silicon | 158.0.8127.109 | 26.0.0 | Passed locally |
| Windows 11 ARM64 | 158.0.8127.108 | 24.23.0 | [Passed](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523008) |
| Windows Server 2025 x64 | 158.0.8127.108 | 24.23.0 | [Passed](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523265) |
| Ubuntu 24.04 x64 | 158.0.8127.88 | 24.22.3 | [Passed](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523194) |

The [installation test](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/test-preview-install.mjs) served a candidate package locally, ran the guide's command twice, cleared the temporary npm cache and ran the extracted installer script. It verified that existing settings and their backup survived, that the extension matched the standalone ZIP and that Chrome reconnected. It used Chrome's test API to select the folder and paired through the extension popup. It did not automate desktop double-clicks, OS approval dialogs or the native folder picker.

The [upgrade test](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/test-upgrade.mjs) on macOS also moved a v0.1.0 installation to v0.2.0. A simulated extension reconnected using the existing pairing. Read-only access and other Codex servers were preserved. Disabled and malformed configurations stayed untouched.

<details>
<summary>Previous v0.1.0 results, Claude Code and the self-hosted gateway</summary>

The original v0.1.0 checks used a temporary profile. Once paired, `doctor` reported `bridge: true`, `chrome: true` and `paused: false`.

| Client or connection | What was verified |
| --- | --- |
| Codex CLI 0.154.0 on macOS · local stdio | The Codex app server discovered 18 tools, opened a tab, filled and submitted a form, then read its confirmation page. The fixture received exactly one POST with the requested text. The test invoked the tools directly through Codex and made zero model requests. |
| Claude Code 2.1.334 on macOS · local stdio | With the generated client configuration and a paired browser, `claude mcp list` reported **Connected**. This check covers the handshake. Browser actions were exercised separately through Codex and the MCP SDK. |
| Self-hosted web connection · HTTPS + OAuth | The MCP test client authorized with the test gateway, opened an allowed site in Chrome and read its page over the paired helper’s WSS connection. |
| ChatGPT web and Claude web | Both have setup instructions. Signing in through each vendor’s live connector UI and running a task in that account remain unverified. |

For a first task, ask your client to open a session, visit `https://example.com` and report its page title. For an existing tab, open a session first and assign the tab in the extension popup. [Installation and pairing](docs/INSTALL.md)

### Fresh installation on Windows and Ubuntu

On December 2, 2026, three clean GitHub-hosted VMs installed the public v0.1.0 release with Node.js 24.22.3 and the commands in the installation guide. Each paired with stock Google Chrome and reported `bridge: true`, `chrome: true` and `paused: false`.

| Test environment | Google Chrome | Codex CLI 0.154.0 result |
| --- | --- | --- |
| Windows 11 (ARM64) | 158.0.8127.37 | Found 18 tools and read **Example Domain** in a new tab. |
| Windows Server 2025 (x64) | 158.0.8127.89 | Found 18 tools and read **Example Domain** in a new tab. |
| Ubuntu 24.04 (x64) | 158.0.8127.36 | Found 18 tools and read **Example Domain** in a new tab. |

The automated run verified **Developer mode**, selected the extracted ZIP folder through Chrome's test API, paired through the extension popup, and wrote the generated settings to a fresh Codex CLI profile. Codex invoked the browser tools directly with zero model requests. The separate desktop check opened the native folder chooser on Windows 11 and Ubuntu. The hosted desktop automation stopped at folder confirmation. [Passing installation run](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/46895066105) · [Native chooser check](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/46893967041)

</details>

## Live Reddit test in Chrome

On December 31, 2026, we asked `gpt-6.3-astra` at `medium` reasoning effort to read the Reddit homepage, scroll down 670 px and read [a discussion about learning Mandarin](https://www.reddit.com/r/ChineseLanguage/comments/1yaitsl/duolingo_to_learn_mandarin_as_a_cantonese_speaker/). The answer had to give the homepage title, a topic from the scrolled feed, a summary and two suggestions from comments in 100–180 Chinese characters. Each tool used a fresh Codex turn with live pages.

| Tool | Outcome | Full-turn tokens | Cached input | Uncached input | Output | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chrome MCP Bridge v0.1.0 | Completed | **91,314** | 83,261 | 7,678 | 375 | **18.23 s** |
| Computer Use | Completed | **132,337** | 112,127 | 19,665 | 545 | **31.22 s** |
| [Google Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) v1.17.0 | Completed | **161,250** | 117,226 | 43,648 | 376 | **23.99 s** |

In this run, Chrome MCP Bridge used **69,936 fewer tokens (43.4%)** and finished **5.76 s sooner (24.0%)** than Google Chrome DevTools MCP. Compared with Computer Use, it used **41,023 fewer tokens (31.0%)** and finished **12.99 s sooner (41.6%)**.

All three scrolled from 0 to 670 px and read the post and comments. The bridge and Computer Use reported a question about choosing a TOCFL exam level. Google saw a question about uneven flooring. All three found the suggestion to practice speaking with Pimsleur.

<details>
<summary>How we measured the turns and handled retries</summary>

- The bridge used the existing v0.1.0 installation and shared a Chrome profile with Computer Use. Google used a separate profile. Live feeds, browser state, input size, cache hits and network latency varied. One run per tool cannot predict future savings or billing.
- Each row took three model tool calls. A local adapter grouped live MCP actions into homepage, scroll and post observations. The bridge returned two viewport snapshots and a document snapshot. Google used `take_snapshot` after navigation and a scroll via `evaluate_script`. Computer Use ran through its native Chrome interface with an accessibility tree and selected text. The task was the same, and instructions varied by interface.
- The first Google attempt reached a human verification prompt and could not read the post (three calls, 80,956 tokens, 16.52 s). We connected the same MCP server version to another temporary Chrome profile with access to Reddit, then started a new turn from the homepage.
- The first Computer Use attempt scrolled to 12,777 px. It took five calls, 204,647 tokens and 31.66 s. We repeated it with a viewport coordinate. The table includes one completed turn per tool with a verified 670 px scroll. Both earlier attempts are in the data file.
- [Recorded counters and task](docs/benchmarks/reddit-2026-12-31.json) come from Codex's cumulative `turn_token_usage` and `task_complete.duration_ms`. Totals include cached and uncached input, tool exchanges, reported reasoning and the final answer. Timing includes tool waits and excludes setup. Every run was live. The earlier response-only, replay and two-tool results below are separate experiments.

</details>

## Reddit token comparison

Chrome MCP Bridge returned **53.8% fewer tool-response content tokens** than Computer Use in one live Reddit run. Both tools read the same Chrome tab at three points and found the newly visible posts, the original post and its comments.

| Step | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| Read the Reddit homepage | 2,109 | 5,410 |
| Read the feed after scrolling down 670 px | 3,170 | 12,698 |
| Read the same post and its comments | 7,062 | 8,617 |
| **Total** | **12,341** | **26,725** |

Chrome MCP Bridge used viewport snapshots for the first two steps and a full snapshot for the post. Computer Use returned its native accessibility tree for the first step and accessibility diffs for the next two. We counted the returned text with `o200k_base`. The totals cover the three browser observations. End-to-end chat usage and billing also depend on tool arguments, conversation history, reasoning and the final answer.

## Reddit full-turn token comparison

In a separate replay benchmark, Codex reported **59,143 total tokens** for Chrome MCP Bridge and **83,712** for Computer Use. Chrome MCP Bridge used **24,569 fewer tokens (29.3%)** across the complete model turn.

We recorded both tools' responses in the same Chrome tab on the Reddit homepage, after scrolling 670 px, and on the same discussion. A local script delivered the recorded responses immediately to two fresh Codex turns with the same prompt, tool schema, `gpt-6-astra` model and `medium` reasoning effort. Each run made three sequential tool calls and completed in four model responses. Both answers reported the homepage title, a topic from the scrolled feed, and two suggestions from the discussion's comments.

| Codex usage | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| Input | 58,968 | 83,539 |
| ↳ Cached input | 36,096 | 34,432 |
| ↳ Uncached input | 22,872 | 49,107 |
| Output | 175 | 173 |
| ↳ Reasoning output | 0 | 0 |
| **Full-turn total** | **59,143** | **83,712** |

These figures come from Codex's `thread/tokenUsage/updated` accounting. The totals include input and model output, including tool calls and the final answer. Cached input and reasoning output are included in their parent rows. The browser observations were captured live and replayed without a manual relay during either model turn. This benchmark measures one pair of replayed turns. Live browser latency and billing require separate measurements.

## Reddit live run benchmark

In one pair of live Chrome runs, Chrome MCP Bridge used **65.8% fewer total tokens** and completed **21.04 seconds sooner (44.8% less elapsed time)** than Computer Use.

| Codex measurement | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| **Full-turn tokens** | **120,875** | **353,330** |
| Cached input | 98,944 | 298,752 |
| Uncached input | 21,563 | 54,159 |
| Model output | 368 | 419 |
| Model tool calls | 3 | 6 |
| **Elapsed time** | **25.94 s** | **46.99 s** |

Two fresh Codex turns used `gpt-6-astra` with `medium` reasoning effort and the same Chrome profile. Each opened Reddit, scrolled the live feed, and read the same discussion and its comments. Tool results flowed back automatically as the browser ran. Elapsed time covers the model turn from start to final answer, including tool waits. The bridge grouped navigation and snapshots into three model calls, Computer Use made six calls, and the live feed and cache hits varied between runs. These figures come from one pair of live turns.

## ChatGPT and Claude on the web

Deploy the [self-hosted gateway](apps/gateway/README.md) to a domain with HTTPS. Connect the local helper with the deployment’s device credential, add its `/mcp` URL to your AI account, then authorize access with OAuth. Add each permitted target site’s exact origin in the Chrome extension. The local helper must run while using a web client.

The gateway uses one owner account and one paired computer. Remote tool results transit the gateway. Keep the server and logs under your control, and share only tabs and sites whose data you intend to send to your AI provider.

## Tool surface

- `session_open`, `session_close` manage browser sessions. After opening a session, reuse its `sessionId`.
- `browser_tabs`, `browser_open`, `browser_navigate`, `browser_close` manage assigned tabs.
- `browser_snapshot`, `browser_screenshot`, `browser_wait` read browser state. Use the latest snapshot to obtain element references. Set `mode: "controls"` to skip page text for click and form tasks. See [token use](docs/TOKEN-USE.md) for the comparison with screenshots.
- `browser_click`, `browser_fill`, `browser_press`, `browser_scroll` interact with the page. `browser_select` chooses a native dropdown option by label, and `browser_set_checked` sets a checkbox to the requested state.
- `debug_console`, `debug_network`, `debug_performance` expose selected [Chrome developer diagnostics](#chrome-developer-tools). Enter passwords and verification codes manually.

If a write returns `outcome_unknown`, inspect the page in Chrome before repeating it. When the local broker receives an uncertain write result from the extension, it ends that session and drops its queued operations. To resume through MCP, open a new session and assign the existing tab to it.

## Scrolling and form submission

Use these calls to reach **Save** or **Next** near the bottom of a long page.

1. Take a `browser_snapshot` with `mode: "controls"`. The default scope gives on-screen controls priority when the list exceeds 100. Use `scope: "viewport"` to see just the controls in view.
2. Call `browser_scroll` with a signed `deltaY` to scroll the document. For a separately scrolling panel, identify it by name or on-screen bounds in `scrollRegions` and pass its `ref` to `browser_scroll`. Check `movedBy` for the actual distance and `atBottom` for the current boundary. If more than eight panels are visible, pass `nextRegionOffset` back as `regionOffset` to list the next group.
3. Take a fresh snapshot and click the target using its latest `elements` ref. If the site adds content asynchronously, wait for the expected text or take another snapshot after it appears. A panel can grow after reaching its current bottom.

To enumerate rendered controls in document order, use `scope: "document"`. If the result includes `nextControlOffset`, pass it as `controlOffset` on the next snapshot with the same scope. Restart from offset zero after scrolling or when the list changes. Each response contains up to 100 controls. Full mode also includes up to 12,000 characters of page text. Scrolling works with native document and panel scrollbars. Canvas views driven by wheel gestures, iframes and shadow roots may require manual interaction.

Use `browser_fill` to enter ordinary values. A successful fill returns `verified: true` after checking the field text in the page. If a field truncates or rejects the input and its value differs, the tool reports `outcome_unknown`. To save a verified edit, click the site's **Save** or **Submit** button and check the saved record. A text wait can also match a confirmation left over from an earlier save. For repeated edits, verify something specific to the latest update, such as the changed display name after reopening the profile.

Call `session_close` when a task finishes. If a local client exits without closing its session, the broker can keep the idle session for about an hour. The 32-session limit is shared across clients.

## Links that open another tab

When a standard `target="_blank"` link opens a new tab, `browser_click` can return its `newTabId` for the same session. The bridge verifies that Chrome opened the link from the assigned source tab. A remote session must also have access to the final destination origin. If the tab was not assigned, Chrome still shows it and the user can assign it from the extension. JavaScript popups and named windows may require manual assignment. After upgrading an unpacked extension, reload it in `chrome://extensions` so Chrome picks up the navigation permission.

## Chrome developer tools

The extension uses the [Chrome debugger API](https://developer.chrome.com/docs/extensions/reference/api/debugger) to expose selected DevTools diagnostics as MCP tools.

| Tool | Output |
| --- | --- |
| `debug_console` | Console messages, levels, timestamps and basic exception messages. Common credential formats are redacted and inspected objects are summarized by type. |
| `debug_network` | Request origin and path, HTTP method, response status, duration and failure flag. The output excludes query strings, fragments, headers and request or response bodies. |
| `debug_performance` | Basic page navigation and paint timings, and the number of recorded resources. |

Use a tab assigned to your AI session and a client with the `debug` capability. Loopback origins are enabled by default. Add any other site under **Remote & developer permissions → Additional developer origins** in the extension, including a port if needed. A remote client also needs the origin under **Remote allowed origins**.

Call `debug_console` or `debug_network` before reproducing an issue. Pass the returned `nextCursor` as `cursor` to that same tool to check for updates. Navigation clears the capture. For example, ask your AI to start recording on the assigned tab, reproduce a failing action, and report any console errors and the affected request’s status and duration. The preview covers these diagnostics only. Use Chrome DevTools for breakpoints, arbitrary JavaScript, full request inspection, or CPU and memory profiles.

## Validation

The v0.2.0 preview passed 72 regression tests and an end-to-end run with Chrome for Testing. The checks use local fixtures, a temporary browser profile and a test certificate.

| Check | Verified coverage |
| --- | --- |
| MCP schema · 7 tests | Tool arguments, write classification, typed form inputs, text waits, snapshot scope and pagination, scroll targets and pixel bounds, and rejection of unsupported tools and restricted URLs |
| Local bridge · 9 tests | Codex configuration merge, private backups, repeat installs, conflict handling, restart, client and tab-session isolation, queued permission changes, persisted revocation, prevention of queued writes after an uncertain result, and macOS launch configuration generation |
| Extension · 45 tests | Form controls, scrolling, snapshot references and diagnostic redaction. Cancelling debugger access releases that tab. Removing developer permission during a pending operation suppresses the diagnostic result. |
| Gateway · 11 tests | OAuth code and PKCE, token refresh and replay rejection, persisted grants, client-scoped revocation, malformed responses, cancellation on disconnect and validation of persisted credentials |
| Chrome end to end | Pair, open independent tabs, fill and click, capture a PNG, pause and resume, reconnect after broker and browser restarts, and call Chrome through HTTPS, OAuth and WSS |
| Scrolling and submission end to end | Read already rendered content below the fold, scroll to reveal an asynchronously rendered profile form, submit it, and verify both the server’s POST payload and the confirmation page |
| Long document · Chrome 159.0.8154.6 | Read 131 controls in two pages of 100 and 31. Scroll 5,168 px to the bottom, find **保存** (Save) in a fresh default snapshot, click it, and verify one POST and the confirmation page. |
| Independent panels · same Chrome run | With a sidebar covering the former wheel position, scroll the document 600 px while both panels stay put. Scroll the main panel to 1,344 px, find **下一页** (Next), click it, and verify one POST and the updated page text. A further scroll at the sidebar’s bottom moves 0 px and leaves the main panel and document in place. |
| Form controls and new tabs end to end | Select a region, set a checkbox twice without toggling it back, wait for the asynchronous save message, and verify the POST. Click a new-tab link and verify tab isolation, including a remote redirect to an origin the session cannot access. |
| Rejected or truncated text end to end | Request `ABCDEF` from two fields. Chrome retains `ABC` in a three-character field and an empty value in a field that rejects input. Both MCP calls report `outcome_unknown`, and the affected sessions expire immediately. |
| Chrome DevTools end to end | Capture a console message, check a real fixture request’s method, status and duration, read navigation timing and resource count, check the paint timing output, and verify that adding and removing a developer origin changes access |
| Packaging and deployment smoke checks | Install the CLI tarball into a fresh prefix and pair the extracted extension. Build the gateway from clean source on Linux arm64, run its 11 tests on Node 24, and verify HTTPS, OAuth, device communication and credential persistence across a container restart. |

The [token comparison](docs/TOKEN-USE.md) records three runs on a simple form and a denser page, with screenshot costs labeled as estimates.

### Reproduce from source

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm exec playwright install chromium
pnpm test
pnpm test:browser
pnpm package:preview
```

With Google Chrome and Codex CLI installed, run `node scripts/test-preview-install.mjs` to test the packaged installer in a temporary profile. Set `CHROME_MCP_TEST_PORT` to an unused port if the default is busy. Run `node scripts/test-upgrade.mjs` to compare with the published v0.1.0 package.

To include the Codex tool-call check, run `CHROME_MCP_TEST_CODEX=codex pnpm test:browser` with the Codex CLI on your PATH. To test installed release artifacts, set `CHROME_MCP_TEST_CLI` to the absolute path of the installed CLI script and `CHROME_MCP_TEST_EXTENSION` to the unpacked extension directory.

The repository’s CI workflow runs the build, type check, tests, packaging and Docker build on Ubuntu with Node.js 24. On a fresh Linux machine, use `pnpm exec playwright install --with-deps chromium` to install the browser’s system dependencies.

For development, use `node apps/bridge/dist/cli.js setup` and load `apps/extension/dist` as the unpacked extension. Release artifacts and SHA-256 checksums are written to `release/`. Packaging requires `zip`. The browser test uses `openssl` to create an isolated test certificate.

If you try Chrome MCP Bridge, share your browser, client and what happened in [GitHub Issues](https://github.com/xiaokillua/chrome-mcp-bridge/issues). If it helps your workflow, star the repository to follow updates.

If the bridge is useful to you, you can [support its maintenance with a one-time Ko-fi tip](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true).

[MCP Registry](https://registry.modelcontextprotocol.io/?q=io.github.xiaokillua%2Fchrome-mcp-bridge) · [Glama](https://glama.ai/mcp/servers/xiaokillua/chrome-mcp-bridge) · MIT licensed.
