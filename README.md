# Gemini 用量限额悬浮监控

零运行时依赖 · 纯原生 JS · 在聊天页查看 5 小时额度、每周额度和重置时间 · 支持按模型估算剩余对话轮数

![浅色主题下的 Gemini 用量胶囊、两种额度进度条和下次重置时间](docs/screenshots/hero-light.png)

![深色主题下的 Gemini 用量胶囊](docs/screenshots/hero-dark.png)

[1280×800 商店截图](docs/screenshots/store-1280x800.png)

## 你可以做什么

- 用 `5h 34% · 23:37｜周 58% · 1天` 查看两种额度和当前选中的模型。悬停胶囊可看进度条、精确重置时间和每周额度的日均可用量。剩余不足 20% 或近期速度可能提前耗尽时显示琥珀色，不足 10% 时显示珊瑚红。
- 展开「每轮用量」查看各模型和思考强度的平均消耗、样本数以及估算的剩余轮数。估算采用可观测额度中更紧的一项。0 代表未观察到上涨。跨重置窗口或相互重叠的轮次可能跳过。
- Popup 提供近 7 天的每周额度变化图、刷新设置、角标开关、可选系统通知和胶囊位置重置。图表把额度变化计入观测到变化的日期，缺测天显示为无记录。
- 同账号标签页会同步读数。识别到两个以上账号时，胶囊详情显示账号切换入口。浏览器挂起标签页时，定时同步可能延后。

## 读取用量的方式

| 方式 | 依赖 | 刷新方式 |
| --- | --- | --- |
| 用户脚本 | 脚本管理器 | 依赖脚本的注入和页面访问方式，可能受站点 CSP 约束 |
| 后台标签页方案 | 浏览器扩展 | 定时打开或刷新一个浏览器标签页 |
| 本扩展 | Chrome 或 Edge | 在 Gemini 页内读取同源隐藏框架，读完或超时即移除 |

读不到数字时，胶囊会显示「查看额度 ↗」。点击它可打开当前账号的官方用量页，也可以用详情卡上的按钮重试。

## 安装

**扩展商店**在 Chrome Web Store 和 Microsoft Edge Add-ons 上架后，这里会提供官方安装链接。

**手动安装**从 [GitHub Releases](https://github.com/anchoringpoint/gemini-quota-monitor/releases) 下载 ZIP 后解压。直接从源码安装时，可以选择仓库里的 `extension/` 文件夹。

1. 打开 `chrome://extensions` 或 `edge://extensions`，开启开发者模式。
2. 点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
3. 打开或刷新已登录的 Gemini 聊天页。

### 原地更新

用发行 ZIP 更新原来的加载目录，沿用原扩展 ID。下面的脚本需要 Python 3.9+。

```bash
python scripts/install-update.py --zip gemini-quota-monitor-v1.3.0.zip --target /path/to/loaded-extension
```

脚本先校验并写入扩展文件，最后写入 `local-update.json`。开发者模式下扩展约每分钟读取一次标记，确认磁盘版本更高且匹配后重载。首次从 1.1.0 升级需在扩展管理页重载。首次从 1.2.x 升级时，带旧胶囊的 Gemini 标签页需要刷新一次。此后的版本会尝试直接重新连接已打开的 Gemini 页，保留页面输入和对话。浏览器关闭、扩展停用或版本号相同时，自动重载不会触发。

## 权限与隐私

| 权限或本地数据 | 用途 |
| --- | --- |
| `https://gemini.google.com/*` | 在 Gemini 聊天页显示用量，读取当前账户可访问的官方用量页 |
| `declarativeNetRequestWithHostAccess` | 仅匹配由 Gemini 发起的 `/usage` 或 `/u/<编号>/usage` 子框架请求，移除命中响应的 `X-Frame-Options` 和 `Content-Security-Policy` 两个头 |
| `alarms` | 对以开发者模式加载的扩展定时检查本地更新标记，检查过程只读取扩展目录 |
| `scripting` | 扩展更新后在已打开的 Gemini 标签页接回胶囊和 Popup，无需重载对话页 |
| `storage` | `chrome.storage.local` 保存各账号的用量和每日变化。`chrome.storage.sync` 只同步位置、轮询和开关，需浏览器账号开启同步 |
| `notifications`（可选） | 开启预警通知时才申请，用于发送本机的额度预警 |
| 同源 `localStorage` | 保留兼容旧版的本地缓存、采样记录与同标签页来源同步 |

扩展读取页面显示的用量和当前模式标签。采样观察发送和生成状态，不保存聊天内容、账号凭据或邮箱。扩展不向自己的服务器或第三方服务器上传用量、样本或遥测。浏览器只漫游已列出的配置。

## 本地接口与诊断

同一个 Gemini 页面内的脚本可监听 `gemini-usage-updated`，或读取 `window.__GEMINI_USAGE_DATA__`。公开快照包含 `currentUsed`、`weeklyUsed`、`currentResetAt`、`weeklyResetAt` 和 `timestamp`，百分比为数值，时间为 Unix 毫秒。字段未知时为 `null`。页面脚本的事件不能写入扩展自己的缓存。

其他已安装扩展可用 `chrome.runtime.sendMessage(extensionId, { type: 'gemini-usage:get', account: '0' })` 读取同一格式。省略 `account` 时返回最近缓存的用量。普通网页不具有此扩展间消息入口。

Popup 底部的「复制诊断信息」仅写入剪贴板。它包含扩展版本、同步结果和少量与额度有关的文本行，链接、邮箱和数字会被遮盖。公开粘贴前可先检查剪贴板内容。

## 开发和发布

`extension/` 可以直接加载，扩展本身无需构建。宣传图使用独立的 Playwright 开发依赖，模拟用量数据由脚本在本地提供。

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/capture-screenshots.mjs
```

脚本在 `docs/screenshots/` 生成浅色和深色预览、适用于两商店的 1280×800 截图，以及 [Chrome 440×280 小宣传图](docs/screenshots/chrome-promo-440x280.png)。Chrome 商店所需的 128×128 图标位于 `extension/icons/128.png`。 [Chrome 素材规范](https://developer.chrome.com/docs/webstore/images) · [Edge 提交说明](https://learn.microsoft.com/microsoft-edge/extensions/publish/publish-extension)

发布时，更新 `extension/manifest.json` 的版本并提交，然后推送同版本的 `v` 标签。

```bash
git tag v1.3.0
git push origin v1.3.0
```

GitHub Actions 会检查标签版本、JavaScript 和规则 JSON，只打包 `extension/` 下的发布文件，排除 `local-update.json` 和 `.DS_Store`，并将 ZIP 附在对应 Release。Actions 页面也可手动运行同一工作流，只生成供检查的 ZIP 工件。
