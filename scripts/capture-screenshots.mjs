import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const playwrightModule = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(playwrightModule ? pathToFileURL(playwrightModule).href : 'playwright');
const extension = fileURLToPath(new URL('../extension/', import.meta.url));
const screenshots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const origin = 'https://gemini.google.com';
const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function resetIn(minutes) {
  const reset = new Date(Date.now() + minutes * 60_000);
  return `${reset.getMonth() + 1}月${reset.getDate()}日 ${time.format(reset)}`;
}

const usage = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body>
  <h2>当前用量</h2><p>已使用 34%</p><p>重置时间：${resetIn(247)}</p>
  <h2>每周限额</h2><p>已使用 58%</p><p>重置时间：${resetIn(1567)}</p>
</body></html>`;

function mockPage(theme, store = false, promo = false) {
  return `<!doctype html><html lang="zh-CN" data-theme="${theme}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Gemini 用量监控 · 演示</title>
    <style>
      * { box-sizing: border-box; }
      :root { --base:#f8f9fd; --surface:#fff; --text:#22283a; --muted:#606c85; --line:#e1e6f1;
        color:var(--text); font:16px/1.55 "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif; }
      :root[data-theme=dark] { --base:#161820; --surface:#20232e; --text:#eef0f7; --muted:#a3acc2; --line:#32384a; }
      body { margin:0; min-height:100vh; background:var(--base); }
      header { height:58px; padding:0 28px; display:flex; align-items:center; justify-content:space-between;
        border-bottom:1px solid var(--line); background:var(--surface); }
      header strong { font-size:16px; letter-spacing:.025em; }
      .avatar { display:grid; place-items:center; width:30px; height:30px; border-radius:50%; background:#4659ba; color:#fff; font-size:13px; }
      main.chat { max-width:690px; margin:107px auto 0; padding:0 36px; }
      .chat h1 { margin:0 0 20px; font-size:34px; letter-spacing:-.04em; font-weight:650; }
      .chat p { color:var(--muted); margin:0 0 32px; font-size:16px; }
      .composer { border:1px solid var(--line); border-radius:18px; background:var(--surface); padding:18px 18px 13px; color:var(--muted); }
      .controls { display:flex; margin-top:23px; justify-content:space-between; align-items:center; font-size:13px; }
      .mode { color:var(--text); border:1px solid var(--line); background:var(--surface); border-radius:20px; padding:3px 10px; font:inherit; }
      body.store { background: radial-gradient(ellipse at 20% 35%, #e3e9ff 0, #ebefff 36%, #f8f9ff 68%); }
      .store #gemini-quota-monitor { top:228px; right:650px; z-index:1; transform:scale(2.05); transform-origin:top right; }
      .store #gemini-quota-monitor .gqm-detail { left:auto !important; right:0; top:100% !important; bottom:auto !important; padding:7px 0 0 !important; }
      .store .gqm-panel { box-shadow:0 8px 30px #283c8522; }
      .poster { width:1280px; min-height:800px; display:grid; grid-template-columns:56% 44%; align-items:center; }
      .poster-copy { grid-column:2; padding:0 83px 0 31px; }
      .poster h1 { margin:0 0 32px; font-size:52px; line-height:1.14; letter-spacing:-.065em; }
      .poster ul { list-style:none; padding:0; margin:0; color:#384576; font-size:24px; line-height:2.05; font-weight:620; }
      .poster li::before { content:'✓'; margin-right:11px; color:#4055bc; }
      .poster small { color:#52617e; display:block; margin-top:25px; font-size:14px; }
      .promo #gemini-quota-monitor { top:156px; right:auto; left:50%; transform:translateX(-50%) scale(1.4); transform-origin:center; }
      .promo-copy { margin:0; padding-top:53px; text-align:center; font-size:36px; letter-spacing:-.05em; }
      .promo .tagline { margin:4px 0 0; text-align:center; color:#465581; }
    </style></head>
    <body class="${store ? 'store' : promo ? 'store promo' : ''}">
    ${promo ? `<h1 class="promo-copy">Gemini 用量监控</h1><p class="tagline">两种额度与重置时间</p>` : store ? `<main class="poster"><div class="poster-copy"><h1>Gemini 用量<br>随时看</h1>
      <ul><li>5 小时与每周额度</li><li>重置时间精确到分钟</li><li>按模型估算每轮用量</li></ul>
      <small>界面演示 · 模拟配额</small></div></main>` : `<header><strong>Gemini 聊天演示</strong><span class="avatar">G</span></header>
      <main class="chat"><h1>今天想做什么？</h1><p>在聊天页右上角查看用量和下次重置时间。</p>
      <div class="composer">写下你想了解的问题…<div class="controls"><span>＋</span><button class="mode" aria-label="打开模式选择器，当前模式为 Hydrogen 中">Hydrogen · 中</button></div></div></main>`}
    </body></html>`;
}

const jobs = [
  { name: 'hero-light', theme: 'light', width: 920, height: 440, scale: 2 },
  { name: 'hero-dark', theme: 'dark', width: 920, height: 440, scale: 2 },
  { name: 'store-1280x800', theme: 'light', width: 1280, height: 800, scale: 1, store: true },
  { name: 'chrome-promo-440x280', theme: 'light', width: 440, height: 280, scale: 1, promo: true },
];

await mkdir(screenshots, { recursive: true });
for (const job of jobs) {
  const profile = await mkdtemp(join(tmpdir(), 'gemini-quota-screenshots-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
      viewport: { width: job.width, height: job.height },
      deviceScaleFactor: job.scale,
    });
    const page = context.pages()[0];
    await page.emulateMedia({ colorScheme: job.theme, reducedMotion: 'reduce' });
    await page.route(`${origin}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (!['/app', '/usage'].includes(url.pathname)) return route.abort();
      return route.fulfill({
        body: url.pathname === '/usage' ? usage : mockPage(job.theme, job.store, job.promo),
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "require-trusted-types-for 'script'; trusted-types 'none'" },
      });
    });
    await page.goto(`${origin}/app`);
    const pill = page.locator('#gemini-quota-monitor .gqm-pill');
    await pill.filter({ hasText: '周 58% · 1天' }).waitFor();
    await page.locator('.gqm-sync').filter({ hasText: '同步于' }).waitFor({ state: 'attached' });
    if (!job.promo) {
      await pill.hover();
      await page.locator('.gqm-panel').waitFor({ state: 'visible' });
    }
    await page.screenshot({ path: join(screenshots, `${job.name}.png`), animations: 'disabled' });
    console.log(`Captured ${job.name}.png`);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}
