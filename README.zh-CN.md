# Chrome MCP Bridge

[**下载 v0.2.1 一键安装包**](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.1/chrome-mcp-bridge-setup-0.2.1.zip) · [新手图文教程](docs/INSTALL.zh-CN.md) · [实测结果](#连接与使用实测) · [English](README.md)

让 Codex 或其他 MCP 客户端使用你指定的 Chrome 标签页。比如请它修改资料、滚动右侧面板找到「保存」，再核对新内容。它也可以读取网页、查看控制台消息和请求耗时。

![真实 Chrome 演示，修改项目名为 Moonrise，滚动设置面板，只保存一次并核对结果](docs/images/chrome-mcp-bridge.gif)

[用 MCP 实际操作 Chrome 录制](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/record-demo.mjs)。右侧是本地示例表单，左侧标注每一步调用的工具。为了方便阅读，调整了画面停留时间。

## 用 Codex 快速上手

准备好桌面版 Chrome 125 或更高版本、[Node.js 24 或更高版本](https://nodejs.org/en/download) 和 Codex。安装器会准备扩展文件并自动配置 Codex，修改已有配置前会先备份。

1. [下载安装包并解压](https://github.com/xiaokillua/chrome-mcp-bridge/releases/download/v0.2.1/chrome-mcp-bridge-setup-0.2.1.zip)。Windows 双击 **Install.cmd**，Mac 双击 **Install.command**。Linux 在解压目录运行 `sh Install.command`。也可以[复制一条命令安装](docs/INSTALL.zh-CN.md#1-安装并自动配置-codex)。
2. 在 Chrome 地址栏打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择安装器显示的文件夹。点拼图图标打开 **Chrome MCP Bridge**，粘贴私有配对信息，点击 **Pair browser**。[查看配对截图](docs/INSTALL.zh-CN.md#3-配对-chrome)
3. 看到 **Connected** 后，完全退出并重新打开 Codex，在新对话里试试这句话。

> 用 Chrome MCP Bridge 在新标签页打开 https://example.com 并告诉我页面标题。

收到 **Example Domain** 就表示连通了。AI 新开的标签页会自动分配给当前会话。要让它操作已打开的页面，请在扩展里选中会话和标签页，再点 **Assign selected tab**。同一个 Chrome 配置下的标签页仍共享登录状态。

[检查连接或重启](docs/INSTALL.zh-CN.md#检查连接或重启助手) · [从 v0.1.0 升级](docs/INSTALL.zh-CN.md#更新已有安装) · [Claude Code](docs/INSTALL.zh-CN.md#其他-ai-客户端) · [自托管](apps/gateway/README.md) · [全部下载](https://github.com/xiaokillua/chrome-mcp-bridge/releases/tag/v0.2.1)

## 实际用了多少 token？

在[这次 Reddit 实测](#chrome-里的-reddit-实时测试)中，同一个模型使用 Chrome MCP Bridge 完成任务用了 **91,314 tokens、18.23 秒**，Computer Use 用了 **132,337 tokens、31.22 秒**，Google Chrome DevTools MCP 用了 **161,250 tokens、23.99 秒**。此前的 [53.8% 降幅](#reddit-token-实测)只统计工具返回内容。

## 连接与使用实测

### v0.2.1 补丁实测

12 月 31 日的预览版内置 `ws` 8.23.4。候选包通过了[自动测试](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/52971288394)和 [Windows 11 ARM64、Windows Server 2025 x64、Ubuntu 24.04 x64 安装测试](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/52971288411)。在 Apple 芯片 Mac 上，Chrome 159 配对后重启助手成功重连，Codex 识别到 18 个工具并读到 **Example Domain**。另测从 v0.2.0 升级到 v0.2.1，配对信息和 Codex 设置都保留了。

### v0.2.0 安装实测

2026 年 12 月 15 日（马来西亚时间），用 Codex CLI 0.154.0 直接读取安装器生成的配置。四个环境都在助手重启后识别出 **18 个工具**，并在 Chrome 新标签页读到 **Example Domain**。

| 测试环境 | Google Chrome | Node.js | 结果 |
| --- | --- | --- | --- |
| macOS，Apple 芯片 | 158.0.8127.109 | 26.0.0 | 本机通过 |
| Windows 11 ARM64 | 158.0.8127.108 | 24.23.0 | [通过](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523008) |
| Windows Server 2025 x64 | 158.0.8127.108 | 24.23.0 | [通过](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523265) |
| Ubuntu 24.04 x64 | 158.0.8127.88 | 24.22.3 | [通过](https://github.com/xiaokillua/chrome-mcp-bridge/actions/runs/49370901153/job/151943523194) |

[安装测试](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/test-preview-install.mjs)把教程里的下载地址换成本地候选包，连续安装两次，清掉临时 npm 缓存后，再运行解压出的启动脚本。测试检查了原配置、备份、扩展文件一致性和重连。测试通过 Chrome 的测试接口选择扩展文件夹，在扩展弹窗中配对。桌面双击、系统弹窗确认和原生文件夹选择器仍需用户操作。

Mac 上还做了[旧版升级测试](https://github.com/xiaokillua/chrome-mcp-bridge/blob/main/scripts/test-upgrade.mjs)。从 v0.1.0 升级后，模拟扩展用原配对信息重连成功。原先的只读权限、其他 Codex 服务器配置都保留了，已禁用或格式有误的配置没有被覆盖。

<details>
<summary>展开查看 v0.1.0、Claude Code 和自托管网关的历史实测</summary>

以下为 v0.1.0 的历史测试。使用独立 Chrome 配置完成配对后，`doctor` 显示 `bridge: true`、`chrome: true`、`paused: false`。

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

</details>

## Chrome 里的 Reddit 实时测试

2026 年 12 月 31 日，用同一个模型 `gpt-6.3-astra` 和 `medium` 推理档位，分别在全新的 Codex 回合中实时打开 Reddit 首页，向下滚动 670 像素，再阅读[同一篇关于粤语使用者学普通话的帖子](https://www.reddit.com/r/ChineseLanguage/comments/1yaitsl/duolingo_to_learn_mandarin_as_a_cantonese_speaker/)。每轮要求用 100–180 个中文字给出首页标题、滚动后看到的一个话题、帖子摘要和评论中的两条建议。

| 工具 | 结果 | 整轮 tokens | 缓存输入 | 未缓存输入 | 输出 | 耗时 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chrome MCP Bridge v0.1.0 | 完成 | **91,314** | 83,261 | 7,678 | 375 | **18.23 秒** |
| Computer Use | 完成 | **132,337** | 112,127 | 19,665 | 545 | **31.22 秒** |
| [Google Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) v1.17.0 | 完成 | **161,250** | 117,226 | 43,648 | 376 | **23.99 秒** |

本次 Chrome MCP Bridge 比 Google Chrome DevTools MCP **少用 69,936 tokens（43.4%），快 5.76 秒（24.0%）**。相比 Computer Use，Bridge **少用 41,023 tokens（31.0%），快 12.99 秒（41.6%）**。

三组都从 0 滚到 670 像素，读到了指定帖子的正文和评论。Bridge 和 Computer Use 在信息流中看到了华语文能力测验（TOCFL）选级问题，Google 读到的是木地板不平整的问题。三组都找到了评论里用 Pimsleur 练口语的建议。

<details>
<summary>测量方法和重测记录</summary>

- Bridge 使用已配对的 v0.1.0，与 Computer Use 共用同一个 Chrome 用户配置。Google 使用独立配置。实时信息流、浏览器状态、输入长度、缓存命中和网络延迟都有差异。每组只有一轮有效结果，无法据此预测以后的节省比例或账单。
- 表中每轮模型都调用了 3 次工具。两组 MCP 由本地脚本把实际操作分成首页、滚动、帖子三步，自动返回实时结果。Bridge 先后使用两次视口快照和一次文档快照。Google 用 `evaluate_script` 滚动，并在每一步用 `take_snapshot` 读取页面。Computer Use 通过原生 Chrome 接口读取可访问性树和筛选后的文本。三组任务相同，操作说明按工具调整。
- Google 首次尝试遇到人机验证，未能读到帖子，调用 3 次，使用 80,956 tokens、16.52 秒。随后用同版本的 MCP 连接另一个能访问 Reddit 的临时 Chrome 配置，在新回合里从首页重新开始。
- Computer Use 首次尝试滚到了 12,777 像素，调用 5 次，使用 204,647 tokens、31.66 秒。随后改用视口内的坐标重测。表中各取一轮确认滚动 670 像素且完成任务的结果，数据文件保留两次未达标的尝试。
- [原始计数和任务说明](docs/benchmarks/reddit-2026-12-31.json)取自 Codex 整轮累计的 `turn_token_usage` 和 `task_complete.duration_ms`。总量包含缓存和未缓存输入、工具调用与返回、系统记录的推理和最终回答。计时包含等待工具的时间，不含环境准备。本次全部实时运行，与下方早期的工具返回内容统计、回放和双工具实测分开记录。

</details>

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

加载 `apps/extension/dist` 作为已解压扩展。运行 `pnpm package:preview` 生成一键安装包、CLI 包、扩展 ZIP 和校验值。v0.2.0 已通过 72 项回归测试和 Chrome 端到端测试，覆盖表单提交、长页面、断线恢复，以及在调试操作进行中撤销权限。Linux arm64 上从源码构建的网关也通过 11 项网关测试，并验证了容器重建后的授权恢复。[完整测试记录及复现命令](README.md#validation)

欢迎在 [GitHub Issues](https://github.com/xiaokillua/chrome-mcp-bridge/issues) 分享你用的浏览器、客户端和测试结果。如果对你的工作有帮助，可以给仓库点个 Star 关注更新。

如果这个项目对你有帮助，可以通过 [Ko-fi 一次性打赏](https://ko-fi.com/templatepilotco/?hidefeed=true&widget=true&embed=true)支持维护。

[MCP Registry](https://registry.modelcontextprotocol.io/?q=io.github.xiaokillua%2Fchrome-mcp-bridge) · [Glama](https://glama.ai/mcp/servers/xiaokillua/chrome-mcp-bridge) · MIT 许可。
