<h1 align="center">⚡ Gemini Quota Monitor</h1>

<p align="center">在 Gemini 对话页右上角查看 5 小时和每周额度、重置倒计时及每轮模型消耗。</p>
<p align="center">A floating Gemini usage monitor for Chrome and Edge, with 5-hour and weekly quotas, reset countdowns, and per-turn model usage.</p>

## 核心方案对比

| 比较维度 | Gemini Quota Monitor | 油猴脚本方案 | 定时打开后台标签页方案 |
| --- | --- | --- | --- |
| 刷新方式 | MV3 declarativeNetRequest 配合同源隐藏框架，读完即移除，不新开标签页 | 隐藏框架和跨域接口取决于脚本与权限 | 依靠后台标签页加载官方页面 |
| 周期和重置 | 在对话页显示官方 5 小时和每周（7 天）额度及重置倒计时 | 取决于脚本能否解析官方读数 | 取决于采样周期与页面读数 |
| Trusted Types | 用 DOM API 创建元素并读文本，可在 Gemini 的策略下运行 | 取决于 DOM 注入方式 | 取决于读取脚本及页面的实现 |
| 依赖 | 原生 MV3 扩展，零 npm 运行时依赖 | 需要脚本管理器 | 取决于标签页调度与依赖 |

<p align="center">
  <a href="https://github.com/anchoringpoint/gemini-quota-monitor/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/anchoringpoint/gemini-quota-monitor?label=Release&color=2f855a"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-3367d6">
  <img alt="Zero runtime dependencies" src="https://img.shields.io/badge/Zero_Dependencies-runtime-4b5563">
  <a href="LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-blue"></a>
</p>

## 安装 · Edge / Chrome

### 推荐安装：开启开发者模式后拖入 ZIP

1. 打开 [最新 Release](https://github.com/anchoringpoint/gemini-quota-monitor/releases/latest)，在 **Assets** 下下载 `gemini-quota-monitor-v*.zip`（例如 `gemini-quota-monitor-v1.4.2.zip`）。**请勿拖入 Source code (zip) 或 Source code (tar.gz) 源码包。**
2. 在 Edge 地址栏输入 `edge://extensions`，打开 **开发人员模式**。在 Chrome 地址栏输入 `chrome://extensions`，打开右上角的 **开发者模式**。务必先打开这个开关，再拖文件。
3. 在资源管理器或访达中找到下载的发行 ZIP，直接把整个 ZIP 拖到扩展管理页面的空白区域。有安装提示时按提示确认，再检查 **Gemini 用量限额悬浮监控** 是否出现在列表中并已启用。
4. 如果拖入后无法安装，按下面的备用方式手动加载。

### 备用安装：解压并加载文件夹

1. 在文件管理器中解压发行 ZIP，放进以后不会移动的固定目录，例如 `C:\Extensions\gemini-quota-monitor`，也可以用「文档」下的文件夹。
2. 打开解压后的文件夹，找到直接包含 **`manifest.json`** 的那一层。
3. 在 Edge 打开 `edge://extensions`，开启 **开发人员模式**，点 **加载解压缩的扩展**。在 Chrome 打开 `chrome://extensions`，开启 **开发者模式**，点 **加载已解压的扩展程序**。
4. 在文件选择窗口中选中包含 `manifest.json` 的文件夹，点 **选择文件夹**，确认扩展已启用。

![安装图解：下载 Assets 下的发行 ZIP，解压到固定目录，选择包含 manifest.json 的文件夹](docs/screenshots/install-guide.png)

### 固定图标，刷新 Gemini

1. 点击浏览器右上角的拼图图标 **扩展程序**。Chrome 点击扩展旁的图钉，Edge 点击扩展旁的显示图标或菜单中的 **在工具栏中显示**。
2. 打开已登录的 [Gemini 聊天页](https://gemini.google.com/app)。如果已打开该页面，按 `Ctrl+R` 刷新一次。
3. 在聊天页查看用量胶囊。点击工具栏图标可打开设置，查看角标开关，或重置胶囊位置。

### 常见问题

| 现象 | 如何排查 |
| --- | --- |
| 清单文件缺失 / Manifest file is missing | 确认下载的是发行 ZIP。若使用备用安装方式，解压后选择直接包含 `manifest.json` 的文件夹。 |
| 重启浏览器后扩展停用 | 打开对应的扩展管理页，检查开发者模式和扩展开关。手动加载过的文件夹应保留在原位，若已移动可重新加载。单位管理的设备可能有管理员策略限制，可查看浏览器提示。 |
| 胶囊显示「查看额度 ↗」 | 点击胶囊打开当前账号的官方用量页。先确认 Gemini 已登录且官方页面能显示额度，再回聊天页用 Popup 点 **立即刷新**。若持续出现，可在 Popup 底部复制脱敏诊断信息，再填写[故障反馈表单](https://github.com/anchoringpoint/gemini-quota-monitor/issues/new?template=bug_report.yml)。 |

## 界面预览 · Screenshots

<p align="center">
  <img src="docs/screenshots/hero-light.png" width="49%" alt="Light mode preview with Gemini quota and reset countdown">
  <img src="docs/screenshots/hero-dark.png" width="49%" alt="Dark mode preview with Gemini quota and reset countdown">
</p>

<p align="center"><img src="docs/screenshots/store-1280x800.png" width="88%" alt="1280 × 800 extension overview"></p>

## 五个核心功能

1. **对话页常驻额度。** 一眼看到 5 小时与本周使用比例、距重置的时间和当前模型。悬停查看精确重置时间、周额度日均预算和预警。
2. **原页静默更新。** 用量在同源隐藏框架中读取；支持按账号保存快照、在同账号标签页间同步，以及在多个已识别账号间切换。
3. **按模型估算还能发几轮。** 以「模型 × 思考强度」汇总单轮消耗和样本数。「切换后首轮」保留最近 30 条，显示 5 小时及每周额度增量、发送前页面已载入的历史轮数和非空白字符数。字符数仅在本机计算并保存数字。读数以百分点计，基线早于切换时会注明，跨重置或重叠的回合可能跳过。
4. **Popup 集中控制。** 查看近 7 天的周额度按日累计，以及最近 10、20、30 或 50 条消息。可按 5 小时或每周额度增量排序，对照会话、模型、思考强度、切换标记、已载入的历史和本轮输入长度。新样本会附带 5h 前后读数、窗口内本机记录的轮次和回复结束到取样的时间。取整、延迟及其他设备的使用都可能影响单轮读数。
5. **1.4.0 新增新对话默认档位。** 可选 Hydrogen、Carbon、Neon 或从页面识别的其他模型，并选低、中、高思考强度。默认留空；配置后只在首次加载或发起新对话时应用，之后可手动切档。


## 权限与隐私 · Privacy

| 权限或存储 | 用途 |
| --- | --- |
| `https://gemini.google.com/*` | 在 Gemini 页面显示胶囊，读取当前账号可见的官方用量页 |
| `declarativeNetRequestWithHostAccess` | 匹配由 Gemini 发起的 `/usage` 或 `/u/<编号>/usage` 子框架请求，移除该响应的 `X-Frame-Options` 和 `Content-Security-Policy` 嵌入限制头 |
| `alarms` | 定时检查 GitHub 公开发行版本。在开发者模式下也检查扩展目录里的本地更新标记 |
| `scripting` | 扩展更新后为已打开的 Gemini 标签页重新注入胶囊和 Popup 所需脚本 |
| `storage` | 本机按账号保存额度和观测记录，浏览器仅同步设置、胶囊位置和默认模型选择等偏好 |
| `notifications`（可选） | 用户开启后发送本机额度预警 |
| `nativeMessaging`（可选） | 在 Windows 点击「一键更新」时连接已注册的本地更新助手 |
| 同源 `localStorage` | 保留兼容旧版的本地缓存和采样记录，协同同源标签页同步 |

额度来自 Gemini 官方页面。扩展每 24 小时最多向 GitHub 公开 Release API 发出一次不带凭据的自动版本检查。手动点击「一键更新」时也会查询版本。自动检查结果缓存在本机，检查失败时仍可照常使用扩展。最近消息用量为每个账号保留最多 50 条会话标题和消息开头（各最多 80 字符），仅在本机的扩展存储和 Popup 使用。发布者不会收到这些记录、聊天内容、额度或遥测。跨设备偏好由浏览器自己的同步功能处理。

<a id="browser-updates"></a>
<details>
<summary>如何更新版本 · In-place updates</summary>

**Windows 一键更新。** 在 v1.4.2 或更新的发行 ZIP 解压目录运行一次 `python auto-update.py --enable-browser-updates`。如果从源码安装，在仓库根目录运行 `python scripts/auto-update.py --enable-browser-updates`。然后打开扩展菜单，点击「一键更新」，首次点击时允许连接本地更新助手。

注册写入当前 Windows 用户的 Native Messaging 设置，无需管理员权限。助手仅接受已识别的本项目扩展发起的更新请求，下载来自本项目 GitHub Releases 的发行包。如果后来换了加载目录或在另一浏览器安装，可重新运行注册命令。要取消注册，执行同一脚本加 `--disable-browser-updates`。

在带有更新脚本的发行 ZIP 解压目录运行 `python auto-update.py`。也可以在本仓库根目录运行 `python scripts/auto-update.py`。需要 Python 3.9+，无需安装第三方库或填写扩展路径。

脚本只读扫描 Edge 和 Chrome 的 `Secure Preferences` 与 `Preferences`，自动找到已加载的本项目目录，从 GitHub 下载较新的发行 ZIP 并原地更新，保留扩展 ID 和设置。已经装了同版或更新版本时会跳过。

如果已下载发行 ZIP，也可以手动指定加载目录：

```bash
python scripts/install-update.py --zip gemini-quota-monitor-v1.4.2.zip --target "C:\Extensions\gemini-quota-monitor"
```

安装器最后写入 `local-update.json`。浏览器运行且扩展启用时，支持热更新的版本约每分钟检查一次。首次从 1.1.0 升级时需要手动重载扩展，从 1.2.x 首次接管旧胶囊时需要刷新对应的 Gemini 标签页。之后的受支持版本会尝试直接接回已打开的页面。

</details>

<details>
<summary>本地事件总线 API 与诊断 · Local API</summary>

Gemini 页面内可监听 `gemini-usage-updated` 或读取 `window.__GEMINI_USAGE_DATA__`。公开快照包含 `currentUsed`、`weeklyUsed`、`currentResetAt`、`weeklyResetAt`、`timestamp`，百分比为数值，时间为 Unix 毫秒，未知值为 `null`。

其他已安装扩展可发送 `chrome.runtime.sendMessage(extensionId, { type: 'gemini-usage:get', account: '0' })`。省略 `account` 获取最近缓存的快照。此接口仅供读取额度。

Popup 底部的「复制诊断信息」把版本、同步结果与遮盖链接、邮箱、数字后的额度页面结构写入本机剪贴板。

</details>

<details>
<summary>开发、出图与发布 · Development</summary>

`extension/` 可直接加载。下面的 Playwright 开发依赖只用于生成预览图。

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/capture-screenshots.mjs
```

脚本生成浅色、深色和 1280×800 总览图，以及 [440×280 商店素材](docs/screenshots/chrome-promo-440x280.png)。推送与 `extension/manifest.json` 一致的 `v` 标签后，GitHub Actions 会从 `extension/` 打包发行 ZIP，将 `auto-update.py` 放在 ZIP 根目录，并排除本地更新标记和系统元数据。手动运行工作流可单独验证包。

</details>

## 许可证

[MIT](LICENSE) · Copyright © 2026 anchoringpoint

## 常见问题 (FAQ)

### 如何实时查看 Gemini 每周剩余次数和重置时间？

在已登录的 Gemini 网页安装扩展后，胶囊会显示官方用量页提供的 5 小时及每周额度比例和重置倒计时。可手动刷新；剩余轮数按样本估算，实际限额以 Google 为准。

### Gemini 额度监控刷新时会不会弹出标签页？

常规读取使用 Gemini 页面内的同源隐藏框架，结束后移除。点击查看官方用量页时会由用户主动打开对应页面。

### 可以查看多个 Google 账号的用量吗？

扩展分别缓存已识别账号的快照。可切换已读取的账号，官方用量页无法读取时可先检查该账号是否登录。

## 相关 AI 工具

四款工具可独立使用，也可以搭配使用。把视频字幕送给 AI，按需组合提示词、查看 Gemini 额度，最后把 AI 输出整理成 Obsidian 笔记。

| 阶段 | 工具 | 用途 | 安装 |
| --- | --- | --- | --- |
| 1 · 提取字幕 | [VideoCaptioner-Links](https://github.com/anchoringpoint/VideoCaptioner-Links) | 将 B 站或 YouTube 视频变成可复制、可导出的字幕 | [GitHub 发行 ZIP](https://github.com/anchoringpoint/VideoCaptioner-Links/releases/latest) |
| 2 · 组装提示词 | [ai-prompt-atom-combiner](https://github.com/anchoringpoint/ai-prompt-atom-combiner) | 在 AI 网页里组合归纳、语言与输出格式规则 | [Greasy Fork](https://greasyfork.org/zh-CN/scripts/609589) |
| 3 · 查看额度 | [gemini-quota-monitor](https://github.com/anchoringpoint/gemini-quota-monitor) | 在 Gemini 对话页查看额度和重置倒计时 | [GitHub 发行 ZIP](https://github.com/anchoringpoint/gemini-quota-monitor/releases/latest) |
| 4 · 整理笔记 | [Paste AI Notes into Obsidian](https://github.com/anchoringpoint/Paste-AI-Notes-into-Obsidian-Markdown-Cleanup-Hotkey) | 用 Windows 热键清理复制的 AI 答案，再粘贴到 Obsidian | [一键安装 ZIP](https://github.com/anchoringpoint/Paste-AI-Notes-into-Obsidian-Markdown-Cleanup-Hotkey/archive/refs/heads/main.zip) |
