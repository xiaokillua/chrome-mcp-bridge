# 给 Codex 安装 Chrome MCP Bridge

[English](INSTALL.md) · [项目介绍](../README.zh-CN.md) · [从 v0.1.0 升级](#更新已有安装)

可以下载安装包，也可以复制一条命令。两种方式都会准备好扩展文件夹、启动本地助手、自动配置 Codex。你只需在 Chrome 里确认加载和配对。

**准备工作**　电脑上需要 Google Chrome 125 或更高版本、[Node.js 24 LTS 或更高版本](https://nodejs.org/en/download)（含 npm）和 [Codex](https://openai.com/codex/)。先打开一次 Codex 并登录。Windows 请用原生 Windows 环境和 PowerShell。Linux 可以用 [Codex CLI](https://learn.chatgpt.com/docs/codex/cli)。[使用 Claude Code 或网页版 AI？](#其他-ai-客户端)

## 1. 安装并自动配置 Codex

下面两种方法**任选一种**，安装的内容相同。

**下载后双击安装**　[点击下载一键安装包 ZIP](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-setup-0.2.0.zip)。请完整解压，再打开 **Chrome MCP Bridge Setup** 文件夹。Windows 双击 **Install.cmd**，Mac 双击 **Install.command**。如果系统拦下了未签名的启动脚本，请用下面的命令。Linux 可直接用下面的命令，或在解压目录运行 `sh Install.command`。

**或复制一条命令**　已经运行安装程序的用户请跳过下面的命令。

**Mac 或 Linux**　打开「终端」。Mac 上按 **Command + 空格**，输入「终端」并回车。复制下面这一行，粘贴后按回车。

```sh
npx --yes https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-0.2.0.tgz install
```

**Windows**　在开始菜单搜索并打开 **PowerShell**，复制下面这一行，粘贴后按回车。

```powershell
npx.cmd --yes https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.0/chrome-mcp-bridge-0.2.0.tgz install
```

Windows 终端安装可能要等一两分钟。等到出现 **Local helper running**，先别关窗口。接下来要用到扩展文件夹路径和以 `{"port":` 开头的一整行配对信息。请保密，不要把这一行或窗口截图发给别人。

助手装在 `~/.chrome-mcp-bridge-cli`，扩展放在用户主目录。安装器会更新 `~/.codex/config.toml`（或 `CODEX_HOME` 指定目录）中的 Chrome MCP Bridge 配置。修改已有配置前，会先在旁边保存一份私有的 `.bak` 备份。配置相同，重复安装不会再次改写该文件。

## 2. 让 Chrome 加载扩展

1. 在 Chrome 地址栏输入 `chrome://extensions`，然后按回车。
2. 打开右上角「开发者模式」，点击「加载已解压的扩展程序」。
3. 选中 **Chrome MCP Bridge** 里面的 **extension** 文件夹。终端里的 **Extension folder** 下方有完整路径。安装后请保留这个文件夹。

| 系统 | 怎么找到文件夹 |
| --- | --- |
| Mac | 在选择窗口按 **Command + Shift + G**，粘贴 `~/Chrome MCP Bridge/extension`，按回车，点击「选择」或「打开」。 |
| Windows | 在选择窗口的地址栏粘贴 `%USERPROFILE%\Chrome MCP Bridge\extension`，按回车，再点「选择文件夹」。 |
| Linux | 打开「主目录 → Chrome MCP Bridge → extension」，点击「打开」。 |

## 3. 配对 Chrome

1. 回到终端，复制以 `{"port":` 开头的那一整行，包括左右花括号。
2. 在 Chrome 右上角点击拼图图标，选择 **Chrome MCP Bridge**。
3. 粘贴到 **Setup string**，点击 **Pair browser**，等右上角显示绿色 **Connected**。

<img src="images/pair-chrome.png" alt="扩展中的配对输入框、Pair browser 按钮与 Connected 状态" width="440">

## 4. 试一下

完全退出 Codex 再打开，创建新对话。如果使用命令行，退出后重新运行 `codex`。复制下面这句话发给它。

> 用 Chrome MCP Bridge 在新标签页打开 https://example.com 并告诉我页面标题。

看到 Chrome 打开新标签页，Codex 回答 **Example Domain**，就表示连通了。要用已打开的标签页，先让 Codex 创建 Chrome MCP Bridge 会话，再在扩展里选中该会话和标签页，点击 **Assign selected tab**。

## 检查连接或重启助手

Mac 和 Linux 打开终端，Windows 打开 PowerShell。每个框里的命令都可以单独复制，先运行 **check**。

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" check
```

看到 **Ready for local Codex**，表示助手已连上 Chrome，Codex 的配置也匹配。再做一次第 4 步的网页测试，就能确认 Codex 可以调用这些工具。

如果助手已停止，运行 **restart**。重启会结束正在使用的会话。等几秒再运行 **check**，然后开启新会话，重新分配之前的标签页。

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" restart
```

想看详细状态，运行 **doctor**。正常情况下会看到 `"bridge": true`、`"chrome": true` 和 `"paused": false`。只在本机使用时，无需连接网关。

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" doctor
```

## 常见问题

| 看到的情况 | 怎么处理 |
| --- | --- |
| 找不到 `node` 或 `npx` | 安装包含 npm 的 [Node.js](https://nodejs.org/en/download)，重新打开终端，输入 `node --version`。应显示 v24 或更高版本。Windows 请用 `npx.cmd`。 |
| Chrome 提示找不到 `manifest.json` | 选择安装器显示的 **extension** 文件夹并保留它。下载包 **Chrome MCP Bridge Setup** 中的同名文件夹只是临时副本。 |
| **Pair browser** 按钮是灰色的，或一直显示 **Offline** | 先检查助手是否在运行。首次配对要复制完整的一行，包括两端的花括号。已配对的话，请打开当初配对的 Chrome 用户资料。 |
| 已显示 **Connected**，但 Codex 看不到工具 | 重启 Codex。在命令行版中可输入 `/mcp` 查看服务器列表。如果 **check** 提示配置不匹配，请用运行 Codex 的同一个电脑账户再做一次第 1 步。 |
| 显示 **Resume control** | 愿意恢复控制时点击它，然后开启新会话。 |
| 安装器提示配置有误或已禁用 | 检查 `config.toml` 是否有重复配置或语法错误。确认想要授权后，再启用已禁用的服务器。请保留原文件。 |

[反馈问题](https://github.com/xiaokillua/chrome-mcp-bridge/issues/new)时，请提供报错文字和操作系统，先删除个人路径和密钥。请勿上传配对信息、配置文件或备份。

## 更新已有安装

**第一次安装**请按上面的第 1 至 4 步操作。**已经配对**请用原来的电脑账户运行第 1 步的新版安装器。如果看到 **Existing pairing kept**，可以跳过配对。

1. **从 v0.1.0 升级**　把主目录下 `Chrome MCP Bridge/extension` **里面的文件和子文件夹**复制到当初在 Chrome 里加载的原文件夹中，覆盖同名扩展文件。确保最外层就能看到 `manifest.json`。加载另一个目录可能改变扩展 ID，导致原配对失效。如果原来用的就是安装器生成的目录，跳过复制。
2. 打开 `chrome://extensions`，在原来的 Chrome MCP Bridge 卡片上点击「重新加载」。重启 Codex，再做一次第 4 步的测试。
3. 如果旧版助手在 Mac 上设置过登录时自动启动，请用下方命令重新登记新版助手。自托管用户还应从同一版本的源码重新构建网关。

<details>
<summary>恢复 Codex 配置备份</summary>

完全退出 Codex。在 `~/.codex`（或 `CODEX_HOME` 指定的目录）里，先另存一份当前的 `config.toml`。找到想要撤销的那次安装留下的 `config.toml.chrome-mcp-bridge-….bak`，复制一份，用副本替换 `config.toml`，再打开 Codex。这样会把整个配置文件恢复到备份时的状态，包括其他服务器设置。请妥善保管这些文件。恢复备份无法重新授权已撤销的客户端。

</details>

## 其他 AI 客户端

<details>
<summary>电脑上的 Claude Code</summary>

如果只使用 Claude Code，在第 1 步的终端命令里将末尾的 `install` 换成 `install --client claude-code`。这样会保留 Codex 设置。Chrome 尚未配对时，请继续做第 2、3 步。

使用 Claude Code 2.1.327 或更高版本，在 Claude Code 对话外的终端或 PowerShell 里运行下面的命令，把服务添加到当前用户的配置中。

```sh
node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --client claude-code --json | node -p "JSON.stringify(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).claudeCode.mcpServers['chrome-mcp-bridge'])" | claude mcp add-json --scope user chrome-mcp-bridge -
```

运行 `claude mcp list`，确认显示 **Connected**，重新打开 Claude Code，试用第 4 步的测试语句。检查浏览器连接时用 **doctor**。**check** 还会检查 Codex 配置。[Claude Code 官方配置说明](https://code.claude.com/docs/en/mcp#add-mcp-servers-from-json-configuration)

</details>

**网页版 ChatGPT 或 Claude** 需要[自托管网关](../apps/gateway/README.md)，账号也要支持自定义 MCP 连接。如果使用本指南的安装器，请把网关说明里命令开头的 `chrome-mcp-bridge` 替换为 `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs"`。

## 进阶设置

<details>
<summary>校验下载、从源码构建或登录时自动启动</summary>

- 从 [v0.2.0 发布页](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.2.0)下载 `chrome-mcp-bridge-setup-0.2.0.zip`、`chrome-mcp-bridge-extension-0.2.0.zip`、`chrome-mcp-bridge-0.2.0.tgz` 和 `SHA256SUMS`。在下载目录中，Mac 运行 `shasum -a 256 -c SHA256SUMS`，Linux 运行 `sha256sum -c SHA256SUMS`。Windows 在 PowerShell 里运行 `Get-FileHash .\chrome-mcp-bridge-*0.2.0.* -Algorithm SHA256 | Format-List Path,Hash`，把三个文件的哈希值逐一与 `SHA256SUMS` 对照。
- 从源码构建需要 pnpm 11.25.0 和系统的 `zip` 命令。在仓库根目录依次执行 `pnpm install --frozen-lockfile` 和 `pnpm package:preview`。将第 1 步命令里的下载地址替换为 `./release/chrome-mcp-bridge-0.2.0.tgz` 就能安装本地构建的版本。
- Mac 登录时自动启动助手，可运行 `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --start-on-login`。要取消，把最后的选项改为 `--disable-start-on-login`。请勿分享命令输出。

</details>

<details>
<summary>管理和恢复访问权限</summary>

- 如果只想释放一个会话的标签页，让 AI 用该会话的 `sessionId` 调用 `session_close`。扩展会显示 ID 的前八位。标签页会保持打开。
- **Revoke client access** 会撤销选定客户端的授权，并结束它的全部会话。**Revoke all access** 会删除所有本地客户端凭证并停用远程访问。重启后仍然有效。
- 要重新授权 Codex，把第 1 步终端命令末尾的 `install` 换成 `install --client codex`，执行后重启 Codex。Claude Code 请按上面的专用步骤重新配置。其他客户端可运行 `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --client my-client`，将 `my-client` 换成客户端 ID，在客户端里妥善保存新凭证。默认权限为 `read,write,debug`。可在 `setup --client` 命令末尾追加 `--scopes read` 或 `--scopes read,write` 来限制权限。
- 如果曾在**扩展里**撤销远程访问，只有确定要清除**所有**远程客户端的阻止记录时，才运行 `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --restore-remote`。扩展仍需允许访问目标站点。如果在网关 `/admin` 页面撤销过授权，还需要在 AI 客户端重新完成 OAuth 授权。两处都撤销过，就要同时完成这两步，再开启新会话。

</details>

如果 Chrome MCP Bridge 帮到了你，可以[一次性打赏支持项目维护](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true)。
