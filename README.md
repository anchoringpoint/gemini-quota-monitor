# Gemini 用量限额悬浮监控

零运行时依赖 · 纯原生 JS · 在聊天页查看 5 小时额度、每周额度和重置时间 · 自动同步无额外标签页

![浅色主题下的 Gemini 用量胶囊、两种额度进度条和下次重置时间](docs/screenshots/hero-light.png)

[深色主题预览](docs/screenshots/hero-dark.png) · [1280×800 商店截图](docs/screenshots/store-1280x800.png)

## 你可以做什么

- 用 `5h 28% · 23:37｜周 57%1天` 一眼查看两种额度。悬停胶囊可看进度条、精确重置时间和上次同步时间。
- 展开「每轮用量」查看每种模型和思考强度的平均消耗与采样轮数。`pp` 表示百分点。官方用量会取整或延迟更新，读数为 0 表示未观察到上涨。跨重置窗口或相互重叠的轮次可能跳过。
- 可以拖动胶囊、从扩展图标手动刷新、开关自动刷新或重置胶囊位置。自动刷新打开时会在回复结束后采样，并定时同步。浏览器休眠或挂起标签页时，同步可能延后。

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
python scripts/install-update.py --zip gemini-quota-monitor-v1.2.0.zip --target /path/to/loaded-extension
```

脚本会先校验并写入扩展文件，最后写入 `local-update.json`。支持此机制的版本约每分钟读取一次本地标记，确认磁盘版本更高且匹配后重载扩展。首次从 1.1.0 升级需手动重载一次。已打开的 Gemini 标签页需要刷新才能加载新版脚本。浏览器关闭、扩展停用或版本号相同时，自动重载不会触发。

## 权限与隐私

| 权限或本地数据 | 用途 |
| --- | --- |
| `https://gemini.google.com/*` | 在 Gemini 聊天页显示用量，读取当前账户可访问的官方用量页 |
| `declarativeNetRequestWithHostAccess` | 仅匹配由 Gemini 发起的 `/usage` 或 `/u/<编号>/usage` 子框架请求，移除命中响应的 `X-Frame-Options` 和 `Content-Security-Policy` 两个头 |
| `alarms` | 对以开发者模式加载的扩展定时检查本地更新标记，检查过程只读取扩展目录 |
| 同源 `localStorage` | 保存用量快照、重置时间、每轮用量估算、自动刷新设置和胶囊位置。快照和估算按 Gemini 账号槽位隔离，同账号标签页会同步更新 |

扩展读取页面显示的用量和当前模式标签。采样观察发送和生成状态，不保存聊天内容、账号凭据或邮箱。扩展不向第三方服务器发送用量、样本或遥测。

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
git tag v1.2.0
git push origin v1.2.0
```

GitHub Actions 会检查标签版本、JavaScript 和规则 JSON，只打包 `extension/` 下已跟踪的文件，并将 ZIP 附在对应 Release。Actions 页面也可手动运行同一工作流，只生成供检查的 ZIP 工件。
