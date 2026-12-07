# Chrome MCP Bridge

[一步一步安装](docs/INSTALL.zh-CN.md) · [English README](README.md) · [下载 v0.1.0 预览版](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.1.0) · [实时实测](#reddit-实时运行实测) · [英文自托管指南](apps/gateway/README.md) · [MCP Registry](https://registry.modelcontextprotocol.io/?q=io.github.xiaokillua%2Fchrome-mcp-bridge) · [Glama 收录](https://glama.ai/mcp/servers/xiaokillua/chrome-mcp-bridge)

让 Codex 或其他 MCP 客户端使用你分配的 Chrome 标签页。可以复用已有登录状态读取网页、滚动长页面或独立面板、填写表单，并查看控制台和请求耗时。

每个 AI 会话有自己的标签页。它们仍共享同一个 Chrome 配置文件的登录状态。

如果这个项目对你有帮助，可以通过 [Ko-fi 一次性打赏](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true)支持维护。

## 本机安装

从[一步一步安装](docs/INSTALL.zh-CN.md)开始。指南会告诉你下载哪个文件、在终端或 PowerShell 复制哪行命令，以及在 Chrome 点哪个按钮。

装好后，让 Codex 打开一个新标签页，看到它读出 **Example Domain** 就可以了。另有[其他 AI 客户端](docs/INSTALL.zh-CN.md#其他-ai-客户端)和[更新已有安装](docs/INSTALL.zh-CN.md#更新已有安装)的说明。

## 连接与使用实测

测试使用全新安装的 CLI、解压后的扩展和独立 Chrome 配置。配对后，`chrome-mcp-bridge doctor` 显示 `bridge: true`、`chrome: true`、`paused: false`。

| 连接方式 | 实际结果 |
| --- | --- |
| macOS 本地 Codex CLI 0.154.0 | Codex 的应用服务器识别出 18 个工具，打开标签页、填表、点击提交并读回确认页。测试服务器收到一次 POST，文字与填写内容一致。测试直接通过 Codex 调用工具，模型请求数为零。 |
| macOS 本地 Claude Code 2.1.334 | 使用安装向导生成的配置并配对 Chrome 后，`claude mcp list` 显示 **Connected**。这项验证覆盖客户端握手，网页操作另由 Codex 和 MCP SDK 实测。 |
| 自托管 HTTPS 网关 | 测试客户端完成 OAuth 授权，经本地程序建立的 WSS 连接，在 Chrome 中打开已允许的站点并读到页面。 |
| 网页版 ChatGPT、Claude | 已提供接入步骤，两个产品的真实账户连接和任务执行仍待验证。 |

首次使用可让 AI「开启一个会话，访问 https://example.com 并告诉我页面标题」。要操作已经打开的网页，先让 AI 开启会话，再到扩展弹窗分配该标签页。[中文安装与配对指南](docs/INSTALL.zh-CN.md)

### Windows 与 Ubuntu 全新安装实测

2026 年 12 月 2 日，在三台全新的 GitHub 托管虚拟机上，用 Node.js 24.22.3 和教程里的命令安装了公开的 v0.1.0 发布包。三台都与正式版 Google Chrome 配对成功，检查结果均为 `bridge: true`、`chrome: true` 和 `paused: false`。

| 测试环境 | Google Chrome | Codex CLI 0.154.0 实测结果 |
| --- | --- | --- |
| Windows 11（ARM64） | 158.0.8127.37 | 识别出 18 个工具，在新标签页读到 **Example Domain**。 |
| Windows Server 2025（x64） | 158.0.8127.89 | 识别出 18 个工具，在新标签页读到 **Example Domain**。 |
| Ubuntu 24.04（x64） | 158.0.8127.36 | 识别出 18 个工具，在新标签页读到 **Example Domain**。 |

自动化测试开启 Chrome「开发者模式」，用 Chrome 的测试接口选中解压后的文件夹，通过扩展弹窗配对，再将生成的设置写入全新的 Codex CLI 配置。测试直接调用浏览器工具，模型请求数为零。另一次桌面核对在 Windows 11 和 Ubuntu 上打开了原生文件夹选择器，托管桌面的自动化停在确认文件夹这一步。 [通过的安装测试](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/46895066105) · [原生选择器核对](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/46893967041)

## Reddit token 实测

在同一个 Chrome 标签页中，两种工具依次读到了 Reddit 首页、向下滚动 670 像素后出现的新帖子，以及同一篇帖子的正文和评论。

| 读取步骤 | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| Reddit 首页 | 2,109 | 5,410 |
| 首页向下滚动 670 像素 | 3,170 | 12,698 |
| 读取同一篇帖子的正文和评论 | 7,062 | 8,617 |
| **合计** | **12,341** | **26,725** |

Chrome MCP Bridge 前两步使用视口快照，帖子详情使用完整快照。Computer Use 首次返回完整的可访问性树，后续两次返回差异。用 `o200k_base` 统计实际返回的文本，Chrome MCP Bridge 在这次实测中**少用了 53.8% 的工具返回内容 token**。整轮聊天的用量和费用还取决于工具参数、历史上下文、推理和回答。

## Reddit 整轮 token 对比

在另一组回放实测中，Codex 记录 Chrome MCP Bridge 整轮使用 **59,143 tokens**，Computer Use 使用 **83,712 tokens**。Chrome MCP Bridge **少用 24,569 tokens，降幅为 29.3%**。

在同一个 Chrome 标签页采集两种工具对 Reddit 首页、向下滚动 670 像素后的页面和同一篇讨论帖的返回内容。随后由本地脚本将样本即时交给两个全新的 Codex 回合。两轮使用相同的提示、工具定义、`gpt-6-astra` 模型和 `medium` 推理档位。每轮都按顺序调用三次工具，共收到四次模型响应。两份回答都给出了首页标题、滚动后读到的一个话题，以及讨论帖评论中的两条建议。

| Codex 实际用量 | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| 输入 | 58,968 | 83,539 |
| ↳ 缓存输入 | 36,096 | 34,432 |
| ↳ 未缓存输入 | 22,872 | 49,107 |
| 输出 | 175 | 173 |
| ↳ 推理输出 | 0 | 0 |
| **整轮合计** | **59,143** | **83,712** |

数据来自 Codex 的 `thread/tokenUsage/updated`。总量包含输入和模型输出，计算了工具调用和最终回答。缓存输入已计入输入，推理输出已计入输出。浏览器样本来自真实网页，两次模型运行通过自动回放消除了人工转交等待。结果只覆盖这对回放，实时浏览器操作耗时和费用需另行测量。

## Reddit 实时运行实测

两边各在真实 Chrome 运行一次。Chrome MCP Bridge **整轮少用 65.8% 的 token，耗时缩短 21.04 秒（44.8%）**。

| Codex 实测指标 | Chrome MCP Bridge | Computer Use |
| --- | ---: | ---: |
| **整轮 tokens** | **120,875** | **353,330** |
| 缓存输入 | 98,944 | 298,752 |
| 未缓存输入 | 21,563 | 54,159 |
| 模型输出 | 368 | 419 |
| 模型发起的工具调用 | 3 | 6 |
| **整轮耗时** | **25.94 秒** | **46.99 秒** |

两轮使用同一个 Chrome 配置、`gpt-6-astra` 模型和 `medium` 推理档位，均实时打开 Reddit、滚动信息流、阅读同一篇讨论和评论。工具结果自动返回给模型。耗时从模型回合开始计到最终回答，包含工具等待。Chrome MCP Bridge 将导航和快照合并为三次调用，Computer Use 用了六次。两轮实时推荐和缓存命中也有差异，所以这组数字只适用于这一次对照。

## 网页版 ChatGPT 和 Claude

按[自托管说明](apps/gateway/README.md)启动 Docker 服务，为域名配置 HTTPS，再用设备凭证连接本地程序。在支持自定义 MCP 的账户中添加服务的 `/mcp` 地址，通过 OAuth 授权。最后在 Chrome 扩展中加入允许远程访问的站点来源。

网页 AI 使用时，Chrome 和本地程序都需保持运行。网页工具返回的内容会经过自托管服务。只授权你愿意传给 AI 服务商的站点和页面。项目提供这两个网页客户端的接入配置，实际账户可用性需要验证。

| 功能 | 操作 |
| --- | --- |
| 会话与标签页 | 新建会话、分配已有标签页、打开、导航、关闭 |
| 页面读取 | 精简正文和元素、截图、等待 |
| 页面操作 | 点击、填写、按键和滚动 |
| 调试 | 在启用的来源记录控制台、网络请求元数据和基础页面性能 |

如果只需要点击或填表，可在 `browser_snapshot` 设置 `mode: "controls"`，跳过正文并保留元素引用。见[英文 token 对比](docs/TOKEN-USE.md)。

Chrome 调试工具支持读取控制台与基本异常、查看网络请求路径与状态及耗时，以及读取导航和绘制指标。默认可调试 localhost；其他站点请在插件的 **Remote & developer permissions → Additional developer origins** 中加入完整来源。先调用 `debug_console` 或 `debug_network`，再复现问题。断点、任意 JavaScript 和完整请求内容请使用 Chrome DevTools。

遇到 `outcome_unknown`，请先检查网页实际状态，再决定是否重试。密码和验证码请手动填写。

## 滚动与表单提交

要找到长页面底部的「保存」或「下一页」，可以按以下顺序调用工具。

1. 用 `browser_snapshot` 读取控件，设置 `mode: "controls"`。当控件超过 100 个，默认快照会优先返回屏幕上可见的控件。设置 `scope: "viewport"` 可以只看当前可见区域。
2. 用 `browser_scroll` 的 `deltaY` 滚动整页，正数向下，负数向上。如果正文在独立面板里，从 `scrollRegions` 按名称或屏幕位置选中面板，把它的 `ref` 传给 `browser_scroll`。返回的 `movedBy` 是实际位移，`atBottom` 表示已到该区域目前的底部。可见面板超过 8 个时，把 `nextRegionOffset` 作为下一次快照的 `regionOffset` 继续读取。
3. 再取一次快照，用最新 `elements` 中的引用点击目标按钮。遇到异步加载，可等待目标文字出现后再取快照。有些列表滚到底后还会继续加载。

要按页面顺序列出所有已渲染的控件，使用 `scope: "document"`。每次最多返回 100 个，把结果中的 `nextControlOffset` 作为下一次的 `controlOffset` 即可继续。滚动或列表变化后，从零开始重新读取。完整模式的正文上限为 12,000 个字符。滚动工具适用于有原生滚动条的页面和面板。依靠滚轮手势缩放的画布、内嵌页面和 Shadow DOM 中的控件仍可能需要手动操作。

`browser_fill` 会核对普通字段的实际文字，成功时返回 `verified: true`。网页截断或拒绝输入、字段内容与请求不符时，会返回 `outcome_unknown`。核对通过后可以点击「保存」或「提交」。如果页面一直保留上一次的「已保存」提示，`browser_wait` 也会匹配到它。连续更新资料时，重新打开记录并核对这次修改的值更可靠。端到端测试还检查了服务器收到的 POST 内容。[英文测试结果](README.md#validation)

### Chrome 滚动实测

以下结果来自 Chrome for Testing 159.0.8154.6。测试使用临时浏览器配置，通过 MCP 调用扩展。可在源码目录运行 `pnpm build` 和 `pnpm test:browser` 复现。

| 测试场景 | 实测结果 |
| --- | --- |
| 131 个控件，最后一个是「保存」 | 按文档顺序分两次读到 100 和 31 个控件。整页向下滚动 5,168 像素后，默认快照找到「保存」。点击后，测试服务器收到一次表单 POST，浏览器显示保存确认页。 |
| 侧栏和正文分别滚动 | 侧栏覆盖原来的滚轮落点时，整页滚动 600 像素，两个面板都停在原位。指定正文面板滚动 1,344 像素后，快照找到「下一页」。点击后服务器收到一次 POST，页面显示「面板已翻页」。侧栏到底后再滚动，实际位移为零，正文和整页的位置均保持稳定。 |

另一个 Chrome 回归用例在页尾前放了 5,500 行内容。滚到页尾后，默认快照与当前视口快照都读到了摘要文字和保存按钮。

## 新标签页与断线

点击普通的新标签页链接后，插件可把新页交给当前会话。远程客户端还需得到最终站点的授权。网站脚本弹窗或复用已有窗口时，可能需要在扩展中手动分配。

如果一次写操作返回 `outcome_unknown`，先在 Chrome 检查页面。若扩展向本地桥接器报告写入结果不确定，桥接器会结束该会话并取消排队操作。要让 AI 继续，先新建会话，把原标签页分配给它，再判断是否需要重试。

任务结束时调用 `session_close`。如果直接退出本地客户端，闲置会话可能继续占用名额约一小时。所有客户端合计最多同时保留 32 个会话。

## 从源码运行

```sh
pnpm install --frozen-lockfile
pnpm build
node apps/bridge/dist/cli.js setup
```

加载 `apps/extension/dist` 作为已解压扩展。运行 `pnpm package:preview` 生成 CLI 安装包、扩展 ZIP 和校验值。已通过 66 项回归测试和 Chrome 端到端测试，覆盖表单提交、长页面、断线恢复，以及在调试操作进行中撤销权限。Linux arm64 上从源码构建的网关也通过 11 项网关测试，并验证了容器重建后的授权恢复。[完整测试记录及复现命令](README.md#validation)

欢迎在 [GitHub Issues](https://github.com/xiaokillua/chrome-mcp-bridge/issues) 分享你用的浏览器、客户端和测试结果。如果对你的工作有帮助，可以给仓库点个 Star 关注更新。

MIT 许可。
