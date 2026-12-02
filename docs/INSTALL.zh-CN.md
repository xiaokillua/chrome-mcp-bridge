# 安装 Chrome MCP Bridge

[English installation guide](INSTALL.md) · [项目概览](../README.zh-CN.md)

需要 Chrome 125 或更新版本，以及 Node.js 24 LTS。

1. 从 [v0.1.0 预览版发布页](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.1.0)下载扩展 ZIP、CLI 安装包和 `SHA256SUMS`。在下载目录运行 `shasum -a 256 -c SHA256SUMS`（macOS）或 `sha256sum -c SHA256SUMS`（Linux）即可校验两个文件。也可从源码运行 `pnpm install --frozen-lockfile` 和 `pnpm package:preview`，产物在 `release/`。
2. 在安装包所在目录执行 `npm install --global ./chrome-mcp-bridge-0.1.0.tgz`，接着运行 `chrome-mcp-bridge setup`。
3. 解压扩展 ZIP。打开 `chrome://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。
4. 打开 Chrome 工具栏中的 **Chrome MCP Bridge**，把向导输出的配对 JSON 粘贴到 **Setup string**，点击 **Pair browser**。看到 **Connected** 即表示已连接。
5. 将生成的配置合并到对应客户端的私人设置中。Codex 使用 `~/.codex/config.toml`，Claude Code 使用 `~/.claude.json` 顶层的 `mcpServers`。重启客户端后试着让 AI 用 Chrome MCP Bridge 打开 `https://example.com` 并读取标题。

连接失败时运行 `chrome-mcp-bridge doctor`。如果控制已暂停，在扩展中点击 **Resume control**。配置中含凭证，请勿提交到 Git。

网页版 ChatGPT 与 Claude 的配置请参考[英文自托管指南](../apps/gateway/README.md)。

## 管理与恢复访问权限

扩展中的会话名称会显示 `sessionId` 的前八位，方便区分同一个客户端的多个会话。若只想释放一个会话的标签页分配，让 AI 使用该 `sessionId` 调用 `session_close`。标签页保持打开，其他会话继续工作，客户端以后仍可创建新会话。

**Revoke client access** 会持久撤销所选客户端在本地程序中的授权，并结束**该客户端的所有会话**。**Revoke all access** 会删除所有本地客户端凭证并停用远程访问。这些设置在重启后继续生效。

恢复本地客户端时，运行 `chrome-mcp-bridge setup --client codex`、`chrome-mcp-bridge setup --client claude-code`，或替换为自己的客户端 ID。只会恢复指定客户端。用新生成的凭证替换它的旧 MCP 配置，重启该客户端，再创建新会话。恢复时默认授予 `read,write,debug`。需要限制能力时，追加 `--scopes read` 或 `--scopes read,write`。

若是在**扩展中**撤销远程访问，在配对电脑上运行 `chrome-mcp-bridge setup --restore-remote`。该命令会启用远程访问，并清空此本地程序配置中的**全部远程客户端拒绝记录**，包括更早的撤销记录。每个客户端仍需持有有效的网关 OAuth 授权，扩展也需要允许访问目标站点。恢复后需要创建新会话。

网关 `/admin` 页面撤销的是该客户端的 OAuth 授权，需要在 AI 客户端重新授权连接器。若同时在扩展中撤销过访问，还需执行上述独立恢复步骤。
