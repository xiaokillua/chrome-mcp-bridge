# 给 Codex 安装 Chrome MCP Bridge

[English](INSTALL.md) · [项目介绍](../README.zh-CN.md) · [从 v0.1.0 升级](#更新已有安装)

复制一条命令，就能安装本地助手、准备好扩展文件夹、自动写入 Codex 配置。然后在 Chrome 里确认加载、配对即可。不用自己解压 ZIP，也不用编辑配置文件。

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

等到出现 **Local helper running**，先别关窗口。接下来要用到扩展文件夹路径和以 `{"port":` 开头的一整行配对信息。请保密，不要把这一行或窗口截图发给别人。

命令会运行本项目在 GitHub 发布的安装包。助手装在 `~/.chrome-mcp-bridge-cli`，扩展放在用户主目录。安装器会更新 `~/.codex/config.toml`（或 `CODEX_HOME` 指定目录）中的 Chrome MCP Bridge 配置。修改已有配置前，会先在旁边保存一份私有的 `.bak` 备份。配置相同，重复安装不会再次改写该文件。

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
