<h1 align="center">⚡ Gemini Quota Monitor</h1>

<p align="center">在 Gemini 对话页右上角查看 5 小时和每周额度、重置倒计时及每轮模型消耗。</p>
<p align="center">A floating Gemini usage monitor for Chrome and Edge, with 5-hour and weekly quotas, reset countdowns, and per-turn model usage.</p>

<p align="center">
  <a href="https://github.com/anchoringpoint/gemini-quota-monitor/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/anchoringpoint/gemini-quota-monitor?label=Release&color=2f855a"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-3367d6">
  <img alt="Zero runtime dependencies" src="https://img.shields.io/badge/Zero_Dependencies-runtime-4b5563">
  <a href="LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-blue"></a>
</p>

## 安装 · Edge / Chrome

### 1. 下载发行 ZIP，解压到固定目录

1. 打开 [最新 Release](https://github.com/anchoringpoint/gemini-quota-monitor/releases/latest)，在 **Assets** 下下载 `gemini-quota-monitor-v版本号.zip`（例如 [gemini-quota-monitor-v1.4.1.zip](https://github.com/anchoringpoint/gemini-quota-monitor/releases/download/v1.4.1/gemini-quota-monitor-v1.4.1.zip)）。请跳过旁边的 **Source code (zip)** 和 **Source code (tar.gz)**。
2. 在 Windows 资源管理器中右键 ZIP，点 **全部解压缩**。解压到打算长期保留的目录，例如 `C:\Extensions\gemini-quota-monitor`。如果没有 C 盘写入权限，可以在「文档」里固定一个扩展目录。
3. 打开解压后的文件夹，确认这一层能直接看到 **`manifest.json`**。若解压工具多包了一层文件夹，就再进一层，找到 `manifest.json` 所在的位置。

![安装图解：下载 Assets 下的发行 ZIP，解压到固定目录，选择包含 manifest.json 的文件夹](docs/screenshots/install-guide.png)

### 2. 在浏览器里加载解压后的文件夹

**Microsoft Edge**

1. 开新标签页，在地址栏输入 `edge://extensions` 并按 Enter。
2. 打开页面上的 **开发人员模式 / Developer mode**，再点 **加载解压缩的扩展 / Load unpacked**。
3. 在弹出的窗口里打开 `C:\Extensions\gemini-quota-monitor`（或你实际解压的目录），点 **选择文件夹**。选择的是直接包含 `manifest.json` 的那一层。
4. 在扩展列表确认 **Gemini 用量限额悬浮监控** 已启用。

**Google Chrome**

1. 开新标签页，在地址栏输入 `chrome://extensions` 并按 Enter。
2. 打开右上角的 **开发者模式 / Developer mode**，再点 **加载已解压的扩展程序 / Load unpacked**。
3. 在弹出的窗口里打开 `C:\Extensions\gemini-quota-monitor`（或你实际解压的目录），点 **选择文件夹**。同样选直接包含 `manifest.json` 的那一层。
4. 在扩展列表确认 **Gemini 用量限额悬浮监控** 已启用。

### 3. 固定图标，刷新 Gemini

1. 点击浏览器右上角的拼图图标 **扩展程序**。Chrome 点击扩展旁的图钉，Edge 点击扩展旁的显示图标或菜单中的 **在工具栏中显示**。
2. 打开已登录的 [Gemini 聊天页](https://gemini.google.com/app)。如果已打开该页面，按 `Ctrl+R` 刷新一次。
3. 在聊天页查看用量胶囊。点击工具栏图标可打开设置，查看角标开关，或重置胶囊位置。

### 常见问题

| 现象 | 如何排查 |
| --- | --- |
| 清单文件缺失 / Manifest file is missing | 确认已解压发行 ZIP，选择 `manifest.json` 直接所在的目录。若误下载了源码包，可重新下载发行 ZIP。源码包需要选择其内的 `extension/` 文件夹。 |
| 重启浏览器后扩展停用 | 打开对应的扩展管理页，检查开发者模式和扩展开关，再确认原解压目录还在原位。若文件已移动，加载新位置内含 `manifest.json` 的文件夹。单位管理的设备可能有管理员策略限制，可查看浏览器提示。 |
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
3. **按模型估算还能发几轮。** 以「模型 × 思考强度」汇总单轮消耗和样本数。结果基于 Gemini 显示的取整读数，跨重置或重叠的回合可能跳过。
4. **Popup 集中控制。** 查看近 7 天观测记录、立即刷新、设置刷新间隔、控制角标和可选通知。浏览器同步开启时，偏好可跨设备使用。
5. **1.4.0 新增新对话默认档位。** 可选 Hydrogen、Carbon、Neon 或从页面识别的其他模型，并选低、中、高思考强度。默认留空；配置后只在首次加载或发起新对话时应用，之后可手动切档。

| 方案 | 安装 | 同步体验 |
| --- | --- | --- |
| 油猴脚本 | 先安装脚本管理器，再安装脚本 | 注入方式可能受站点 CSP 约束 |
| 后台开标签页方案 | 浏览器扩展 | 定时打开或刷新后台标签页 |
| Gemini Quota Monitor | 原生 Chrome / Edge MV3 扩展 | 在 Gemini 页内读取同源隐藏框架，读完或超时即移除 |

## 权限与隐私 · Privacy

| 权限或存储 | 用途 |
| --- | --- |
| `https://gemini.google.com/*` | 在 Gemini 页面显示胶囊，读取当前账号可见的官方用量页 |
| `declarativeNetRequestWithHostAccess` | 匹配由 Gemini 发起的 `/usage` 或 `/u/<编号>/usage` 子框架请求，移除该响应的 `X-Frame-Options` 和 `Content-Security-Policy` 嵌入限制头 |
| `alarms` | 定时检查 GitHub 公开发行版本。在开发者模式下也检查扩展目录里的本地更新标记 |
| `scripting` | 扩展更新后为已打开的 Gemini 标签页重新注入胶囊和 Popup 所需脚本 |
| `storage` | 本机按账号保存额度和观测记录，浏览器仅同步设置、胶囊位置和默认模型选择等偏好 |
| `notifications`（可选） | 用户开启后发送本机额度预警 |
| 同源 `localStorage` | 保留兼容旧版的本地缓存和采样记录，协同同源标签页同步 |

额度来自 Gemini 官方页面。扩展每 24 小时最多向 GitHub 公开 Release API 发出一次不带凭据的版本检查，结果缓存在本机。检查失败时仍可照常使用扩展。扩展不上传聊天、额度、采样或遥测，也不保存聊天正文、账号凭据或邮箱。跨设备偏好由浏览器自己的同步功能处理。

<details>
<summary>原地热更新 · In-place updates</summary>

用发行 ZIP 更新原加载目录可保留扩展 ID。脚本需要 Python 3.9+。

```bash
python scripts/install-update.py --zip gemini-quota-monitor-v1.4.1.zip --target "C:\Extensions\gemini-quota-monitor"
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

脚本生成浅色、深色和 1280×800 总览图，以及 [440×280 商店素材](docs/screenshots/chrome-promo-440x280.png)。推送与 `extension/manifest.json` 一致的 `v` 标签后，GitHub Actions 会校验版本并从 `extension/` 打包发行 ZIP，排除本地更新标记和系统元数据。手动运行工作流可单独验证包。

</details>

## 许可证

[MIT](LICENSE) · Copyright © 2026 anchoringpoint
