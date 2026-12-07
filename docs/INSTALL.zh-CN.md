# 安装 Chrome MCP Bridge

[English installation guide](INSTALL.md) · [项目首页](../README.zh-CN.md)

这份指南会带你装好 Chrome 扩展，让电脑上的 Codex 打开第一个网页。扩展装在 Chrome 里，另一个小程序在同一台电脑上运行，负责把 Chrome 和 AI 接起来。

**开始前**

- 使用电脑上的 Google Chrome 125 或更新版本。在 Chrome 地址栏输入 `chrome://settings/help`，按回车查看版本。
- 安装 [Node.js 24 LTS](https://nodejs.org/zh-cn/download)。在版本菜单选 **24.x LTS**，再下载对应 Mac 或 Windows 的安装程序。Linux 用户在下载页面选择 **Linux** 和 **nvm**，按页面给出的命令安装。Linux 发行版默认提供的 Node.js 版本可能较旧。
- 在电脑上登录 [Codex](https://openai.com/codex/)。Linux 用户可以在终端[安装并登录 Codex CLI](https://learn.chatgpt.com/docs/codex/cli)。如果你用 Claude Code，或者只在网页上使用 ChatGPT 或 Claude，先看[其他 AI 客户端](#其他-ai-客户端)。

## 1. 把扩展装进 Chrome

1. [点击下载 Chrome 扩展 ZIP](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-extension-0.1.0.zip)，在「下载」文件夹找到 ZIP 并解压。
   - **Mac** 在「访达」里双击 ZIP。
   - **Windows** 在「文件资源管理器」里右键点击 ZIP，选择「全部解压缩」，再点「提取」。
   - **Linux** 用归档管理器打开 ZIP，点击「解压」，并给扩展新建一个文件夹。

   把解压后的文件夹保存在以后找得到的位置。
2. 在 Chrome **地址栏**输入 `chrome://extensions`，按回车。
3. 打开右上角的「开发者模式」（**Developer mode**），点击「加载已解压的扩展程序」（**Load unpacked**）。
4. 选中能直接看到 `manifest.json` 的那个**文件夹**。页面上出现 **Chrome MCP Bridge** 卡片，说明扩展已加载。

## 2. 安装并启动电脑上的连接程序

Mac 按 **Command + 空格**，搜索并打开「终端」。Windows 在开始菜单搜索并打开 **PowerShell**。Linux 打开系统的终端应用。

先在终端输入 `node --version`，按回车。看到 v24 或更新版本就可以继续。如果找不到命令，或者版本低于 v24，按上面的说明安装 Node.js 后重新打开终端窗口。

找到对应系统的这一组命令。**一次复制一行**到终端，按回车，等它运行完再复制下一行。

**Mac 或 Linux**

```sh
npm install --prefix "$HOME/.chrome-mcp-bridge-cli" "https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-0.1.0.tgz"
node "$HOME/.chrome-mcp-bridge-cli/node_modules/chrome-mcp-bridge/cli.js" setup --client codex
```

**Windows（PowerShell）**

```powershell
npm.cmd install --prefix "$HOME\.chrome-mcp-bridge-cli" "https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.1.0/chrome-mcp-bridge-0.1.0.tgz"
node "$HOME\.chrome-mcp-bridge-cli\node_modules\chrome-mcp-bridge\cli.js" setup --client codex
```

Windows 上这两条命令可能要等一两分钟。看到 PowerShell 重新出现可以输入命令的提示符，再粘贴下一行。

第一行把程序装到你的用户目录。第二行启动它，然后显示一行 Chrome 配对信息和一段 Codex 配置。先保留窗口，接下来要分别复制这两段。里面有访问密钥，请只在自己的电脑上使用。

## 3. 在 Chrome 扩展里配对

1. 在终端找到 **Load the Chrome extension, open its popup and paste this pairing JSON:**。复制它**下面的那一整行**，包括开头的 `{` 和结尾的 `}`。
2. 回到 Chrome，点击地址栏旁的**拼图图标**，选择 **Chrome MCP Bridge**。
3. 在 **Connect this browser** 区域，把刚复制的一行粘贴进 **Setup string**，点击 **Pair browser**。等右上角显示 **Connected**，Chrome 就连上了。

<img src="images/pair-chrome.png" alt="Chrome MCP Bridge 实际弹窗，标有 Setup string 输入框、Pair browser 按钮和绿色 Connected 状态" width="440">

## 4. 让 Codex 使用这个连接

1. 先打开一次 Codex，让它初始化设置。保留显示安装结果的终端窗口，再打开第二个终端窗口执行下面的命令。Linux 上的 Nano 会占用第二个窗口，这样还能从第一个窗口复制配置。

   **Mac**

   ```sh
   mkdir -p "$HOME/.codex"
   touch "$HOME/.codex/config.toml"
   open -e "$HOME/.codex/config.toml"
   ```

   **Windows（PowerShell）**

   如果你用桌面版，请在 **Settings → Agent environment** 确认选的是 **Windows native**（Windows 原生）。如果你用 Codex CLI，请从 PowerShell 启动。 [Codex 官方 Windows 说明](https://learn.chatgpt.com/docs/app/windows#windows-subsystem-for-linux-wsl)

   ```powershell
   New-Item -ItemType Directory -Path "$HOME\.codex" -Force | Out-Null
   if (-not (Test-Path -LiteralPath "$HOME\.codex\config.toml")) { New-Item -ItemType File -Path "$HOME\.codex\config.toml" | Out-Null }
   notepad.exe "$HOME\.codex\config.toml"
   ```

   这几行会在文件缺失时创建空文件，再用记事本打开。粘贴配置后按 **Ctrl + S** 保存即可。

   **Linux**

   ```sh
   mkdir -p "$HOME/.codex"
   touch "$HOME/.codex/config.toml"
   nano "$HOME/.codex/config.toml"
   ```

   在 Nano 里粘贴配置后，依次按 **Ctrl + O**、**回车**、**Ctrl + X** 保存并退出。如果没有 Nano，可以用自己常用的纯文本编辑器打开同一个文件。

2. 回到刚才的终端窗口，找到 **Codex configuration:**。从 `[mcp_servers.chrome-mcp-bridge]` 那行开始，一直复制到以 `CHROME_MCP_CLIENT_TOKEN` 开头的那行。
3. 在 `config.toml` 的最底下留一个空行，再粘贴这一整段。如果文件里已有 Chrome MCP Bridge 配置，就替换那一整段，保留一份。保存文件，文件名是 `config.toml`。
4. 完全退出 Codex，再重新打开并新建对话。如果你在终端使用 Codex，退出后重新运行 `codex`。 [Codex 官方设置说明](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

## 5. 打开第一个网页

把这句话发到新的 Codex 对话里。

> 请用 Chrome MCP Bridge 在 Chrome 的新标签页打开 https://example.com，并告诉我网页标题。

如果 Chrome 里出现新标签页，Codex 回答 **Example Domain**，就安装成功了。AI 新开的标签页会自动分配给它。如果想让 AI 读取你已经打开的网页，先请它开启 Chrome MCP Bridge 会话，再到扩展里选中会话和标签页，点击 **Assign selected tab**。

如果 Chrome MCP Bridge 帮到了你，可以[一次性打赏支持项目维护](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true)。

## 常见问题

| 看到的情况 | 怎么处理 |
| --- | --- |
| Chrome 提示找不到 `manifest.json` | 先解压 ZIP，再选择直接包含 `manifest.json` 的文件夹。 |
| 找不到扩展弹窗 | 点击 Chrome 地址栏旁的拼图图标，找 **Chrome MCP Bridge**。点击旁边的图钉可以把它固定在工具栏。 |
| **Pair browser** 按钮是灰色的，或者状态一直显示 **Offline** | 确认第 2 步已执行完，再复制第 3 步包括 `{…}` 的那一整行。如果是重启电脑后遇到这个问题，用第 2 步同一条 `node` 命令，把末尾的 `setup --client codex` 换成 `start`。 |
| Chrome 已显示 **Connected**，但 Codex 里看不到工具 | 确认第 4 步的整段配置已保存到个人的 `config.toml`，然后完全退出并重新打开 Codex。输入 `/mcp` 可以看 Codex 的连接列表。 |
| 扩展里显示 **Resume control** | 点击它解除暂停，再开启一个新会话试一次。 |

要检查连接，用第 2 步同一条 `node` 命令，把末尾的 `setup --client codex` 换成 `doctor`。看到 `"bridge": true`、`"chrome": true` 和 `"paused": false` 就表示本机连接正常。只在本机使用时，`"gateway": false` 是正常的。反馈问题时可以附上报错文字，请先去掉访问密钥。 [提交 GitHub 问题](https://github.com/xiaokillua/chrome-mcp-bridge/issues/new)

## 其他 AI 客户端

<details>
<summary>电脑上的 Claude Code</summary>

先照做第 1 至 3 步，第 2 步把 `setup --client codex` 换成 `setup --client claude-code`。第 4 步改为在终端或 PowerShell 里运行下面这条命令，它会把配置添加到你的 Claude Code 用户设置。请在 Claude Code 对话外执行，并使用 2.1.327 或更新版本。

```sh
node "$HOME/.chrome-mcp-bridge-cli/node_modules/chrome-mcp-bridge/cli.js" setup --client claude-code --json | node -p "JSON.stringify(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).claudeCode.mcpServers['chrome-mcp-bridge'])" | claude mcp add-json --scope user chrome-mcp-bridge -
```

运行 `claude mcp list`，确认 `chrome-mcp-bridge` 显示 **Connected**。重新打开 Claude Code，用第 5 步的那句话试一次。 [Claude Code 官方配置说明](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration)

</details>

**网页版 ChatGPT 或 Claude** 需要自己部署一个网关，账户也要支持自定义 MCP 连接。 [英文自托管说明](../apps/gateway/README.md)

## 进阶设置

### 更新已有安装

安装同一版本的连接程序和扩展。如果之前按本指南安装，用新版本的下载地址重新运行第 2 步的第一条命令。如果之前是全局安装，用原来的方式安装新版 CLI 包。更新原扩展文件夹里的文件，再打开 `chrome://extensions`，在 Chrome MCP Bridge 卡片上点击「重新加载」。用第 2 步的命令，将末尾的 `setup --client codex` 分别换成 `stop` 和 `start`，依次运行。全局安装则运行 `chrome-mcp-bridge stop` 和 `chrome-mcp-bridge start`。重启 AI 客户端刷新工具。使用自托管网关时，也要从同一版本的源码重新构建网关。

<details>
<summary>验证下载、从源码构建或开机自动运行</summary>

- 在 [v0.1.0 预览版发布页](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.1.0)下载两个安装包和 `SHA256SUMS`。在下载目录运行 `shasum -a 256 -c SHA256SUMS`（Mac）或 `sha256sum -c SHA256SUMS`（Linux），可以校验文件。
- 从源码构建需要 pnpm 11.25.0 和系统的 `zip` 命令。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm package:preview`，文件会写入 `release/`。在仓库根目录执行第 2 步时，可用 `./release/chrome-mcp-bridge-0.1.0.tgz` 代替下载地址。
- Mac 用户可在 `setup` 命令末尾追加 `--start-on-login`，让连接程序在登录时自动启动。追加 `--disable-start-on-login` 可以移除这个设置。

</details>

<details>
<summary>管理与恢复访问权限</summary>

若只想释放一个会话的标签页，让 AI 使用该 `sessionId` 调用 `session_close`。扩展会在会话名称中显示 ID 的前八位。标签页保持打开，其他会话可以继续使用。

**Revoke client access** 会撤销所选客户端的授权，并结束该客户端的所有会话。**Revoke all access** 会删除所有本地客户端凭证并停用远程访问。这些操作重启后仍生效。

恢复本地客户端时，运行第 2 步的 `setup` 命令，指定 `--client codex`、`--client claude-code` 或自己的客户端 ID。把新生成的凭证更新到对应客户端，重启客户端，再开一个新会话。默认授予 `read,write,debug`。需要限制能力时，可追加 `--scopes read` 或 `--scopes read,write`。

如果是在**扩展中**撤销了远程访问，在配对电脑上运行 `setup --restore-remote`。它会启用远程访问并清空全部远程客户端拒绝记录。客户端仍需有效的网关 OAuth 授权，扩展也需要允许访问目标站点。恢复后请开启新会话。

网关 `/admin` 页面撤销的是该客户端的 OAuth 授权，需要在 AI 客户端重新授权连接器。如果扩展中也撤销过访问，请同时完成上面的恢复步骤。

</details>
