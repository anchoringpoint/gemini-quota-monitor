'use strict';

const sync = document.getElementById('sync');
const refresh = document.getElementById('refresh');
const enabled = document.getElementById('enabled');
const afterSend = document.getElementById('after-send');
const interval = document.getElementById('interval');
const badge = document.getElementById('badge');
const notifications = document.getElementById('notifications');
const reset = document.getElementById('reset');
const copyInfo = document.getElementById('copy-info');
const diagnosticText = document.getElementById('diagnostic-text');
const chart = document.getElementById('chart');
const chartAccount = document.getElementById('chart-account');
const weeklyToday = document.getElementById('weekly-today');
const messageHistory = document.getElementById('message-history');
const messageLimit = document.getElementById('message-limit');
const messageOrder = document.getElementById('message-order');
const messageStatus = document.getElementById('message-status');
const messageItems = document.getElementById('message-items');
const messageLimitKey = 'gqm:message-limit';
const messageOrderKey = 'gqm:message-order';
const messageTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const messageCount = new Intl.NumberFormat('zh-CN');
const settingsKey = 'gqm:settings';
const badgeKey = 'gqm:badge-enabled';
const modelLockKey = 'gqm:model-lock';
const modelCatalogKey = 'gqm:model-catalog';
const defaultModel = document.getElementById('default-model');
const defaultEffort = document.getElementById('default-effort');
let tabId;
let state;

async function send(action) {
  if (!Number.isInteger(tabId)) return null;
  const response = await chrome.tabs.sendMessage(tabId, { action: `quota:${action}` }, { frameId: 0 }).catch(() => null);
  return response?.version === chrome.runtime.getManifest().version ? response : null;
}

function showState(next) {
  state = next;
  sync.textContent = next?.status || '请打开或刷新 Gemini 聊天页';
  refresh.disabled = !next;
}

function svgNode(tag, attributes = {}, label) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (label) node.textContent = label;
  return node;
}

async function drawChart() {
  const stored = await chrome.storage.local.get(null);
  const records = Object.entries(stored).filter(([key]) => /^gqm:quota:\d+$/.test(key));
  const selected = state?.account ? records.find(([key]) => key === `gqm:quota:${state.account}`)
    : records.sort(([, a], [, b]) => b.latest.timestamp - a.latest.timestamp)[0];
  const days = selected?.[1]?.days || {};
  chartAccount.textContent = selected ? `账号 ${selected[0].split(':').at(-1)}` : '';
  const points = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));
    return { label: `${date.getMonth() + 1}/${date.getDate()}`, value: days[+date] };
  });
  const today = points.at(-1).value;
  weeklyToday.textContent = !Number.isFinite(today) ? '今日暂无可比较的周额度读数'
    : today === 0 ? '今日周额度暂未跳变'
    : `今日观测累计 +${today} 个百分点`;
  const max = Math.max(1, ...points.map(({ value }) => Number.isFinite(value) ? value : 0));
  const summary = points.map(({ label, value }) => `${label} ${Number.isFinite(value) ? `${value} 个百分点` : '无记录'}`).join('，');
  const svg = svgNode('svg', { id: 'usage-chart', viewBox: '0 0 252 77', role: 'img', 'aria-label': summary });
  svg.append(svgNode('title', {}, summary));
  for (const [index, { label, value }] of points.entries()) {
    const x = 18 + index * 36;
    const known = Number.isFinite(value);
    const height = known ? Math.max(2, value / max * 46) : 1;
    const bar = svgNode('rect', { x: x - 8, y: 51 - height, width: 16, height, rx: 2, class: known ? 'chart-bar' : 'chart-missing' });
    bar.append(svgNode('title', {}, `${label} ${known ? `${value} 个百分点` : '无记录'}`));
    svg.append(bar, svgNode('text', { x, y: 67, 'text-anchor': 'middle' }, label));
  }
  chart.replaceChildren(svg);
}

async function drawRecentMessages() {
  if (!messageHistory.open) return;
  const account = state?.account;
  if (!account) {
    messageStatus.textContent = '打开 Gemini 对话页后查看当前账号的记录。';
    messageItems.replaceChildren();
    return;
  }
  const key = `gqm:message-log:${account}`;
  const records = (await chrome.storage.local.get(key))[key] || [];
  if (state?.account !== account || !messageHistory.open) return;
  const increment = (value, bound) => bound === 'full' ? '已满'
    : Number.isFinite(value) ? `${bound === 'lower' ? '≥ ' : ''}+${value} pp` : '—';
  const order = messageOrder.value;
  const recent = records.slice(-Number(messageLimit.value)).reverse();
  messageStatus.textContent = !recent.length ? '暂无记录。发送消息后会自动记录。'
    : order === 'weekly' && !recent.some(({ weekly }) => weekly > 0)
      ? '所选消息未观测到周额度上升。可查看上方的按日累计。'
      : '按所选最近消息排序。账户读数可能取整或延迟，pp 为百分点。';
  if (order !== 'latest') {
    const score = (record) => Number.isFinite(record[order]) ? record[order] : -1;
    recent.sort((a, b) => score(b) - score(a));
  }
  messageItems.replaceChildren(...recent.map((record) => {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = record.title || '未命名会话';
    const summary = document.createElement('div');
    summary.textContent = record.summary || '无可读文本';
    const usage = document.createElement('div');
    usage.className = 'muted';
    const weekly = record.weekly === 0 && !record.weeklyBound ? '未跳变' : increment(record.weekly, record.weeklyBound);
    usage.textContent = `5h ${increment(record.current, record.currentBound)} · 周 ${weekly}`;
    usage.title = 'pp 为百分点。≥ 表示额度触顶后的可见增量下限。— 表示无有效读数。';
    const detail = document.createElement('div');
    detail.className = 'muted';
    const time = Number.isFinite(record.sentAt) ? ` · ${messageTime.format(record.sentAt)}` : '';
    detail.textContent = `${record.model} · ${record.effort}${time}`;
    item.append(title, summary, usage, detail);
    const timing = [];
    if (Array.isArray(record.currentReading)) timing.push(`5h 已用 ${record.currentReading.join('% → ')}%`);
    if (Number.isFinite(record.windowTurn)) timing.push(`窗口内本机第 ${record.windowTurn} 轮`);
    if (Number.isFinite(record.currentResetAt) && Number.isFinite(record.sentAt)) {
      const minutes = Math.ceil((record.currentResetAt - record.sentAt) / 60000);
      timing.push(`发出时距重置 ${minutes} 分钟`);
    }
    if (Number.isFinite(record.sampleDelayMs)) timing.push(`回复后 ${Math.round(record.sampleDelayMs / 1000)} 秒取样`);
    if (timing.length) {
      const sample = document.createElement('div');
      sample.className = 'muted';
      sample.textContent = timing.join(' · ');
      item.append(sample);
    }
    const observations = [];
    if (record.switchFrom) observations.push(`切换首轮：${record.switchFrom} → ${record.model}${record.baselineBeforeSwitch ? '（基线早于切换）' : ''}`);
    if (Number.isFinite(record.previousChars)) {
      observations.push(`已载入 ${messageCount.format(record.previousTurns)} 轮 / ${messageCount.format(record.previousChars)} 字`);
    }
    if (Number.isFinite(record.promptChars)) observations.push(`本轮输入 ${messageCount.format(record.promptChars)} 字`);
    const status = {
      'no-baseline': '缺少发送前读数', overlap: '采样重叠，无法判断本轮增量',
      'no-reading': '跨重置或缺少读数', 'no-reply': '未确认回复结束',
    }[record.status];
    if (status) observations.push(status);
    if (observations.length) {
      const behavior = document.createElement('div');
      behavior.className = 'muted';
      behavior.textContent = observations.join(' · ');
      item.append(behavior);
    }
    return item;
  }));
}

messageHistory.addEventListener('toggle', () => { void drawRecentMessages(); });
messageLimit.addEventListener('change', () => {
  void chrome.storage.local.set({ [messageLimitKey]: messageLimit.value });
  void drawRecentMessages();
});
messageOrder.addEventListener('change', () => {
  void chrome.storage.local.set({ [messageOrderKey]: messageOrder.value });
  void drawRecentMessages();
});

async function showSettings() {
  const values = await chrome.storage.sync.get([settingsKey, badgeKey]);
  const prefs = values[settingsKey] || state || {};
  const allowed = await chrome.permissions.contains({ permissions: ['notifications'] });
  enabled.checked = prefs.enabled !== false;
  afterSend.checked = prefs.afterSend !== false;
  interval.value = String(prefs.minutes || 3);
  badge.checked = values[badgeKey] !== false;
  notifications.checked = prefs.notifications === true && allowed;
  for (const input of [enabled, badge, notifications, reset]) input.disabled = false;
  afterSend.disabled = interval.disabled = !enabled.checked;
}

async function setSetting(key, value) {
  const prefs = (await chrome.storage.sync.get(settingsKey))[settingsKey] || {};
  await chrome.storage.sync.set({ [settingsKey]: { ...prefs, [key]: value } });
  await showSettings();
}

async function initialize() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;
  let next = await send('state');
  if (!next && await chrome.runtime.sendMessage({ type: 'gqm:attach', tabId }).catch(() => false)) next = await send('state');
  showState(next);
  const values = await chrome.storage.local.get([messageLimitKey, messageOrderKey]);
  const limit = values[messageLimitKey];
  if (['10', '20', '30', '50'].includes(limit)) messageLimit.value = limit;
  const order = values[messageOrderKey];
  if (['current', 'weekly', 'latest'].includes(order)) messageOrder.value = order;
  void drawRecentMessages();
  await Promise.all([drawChart(), showSettings(), showModelDefaults()]);
}

async function showModelDefaults() {
  const [syncValues, localValues] = await Promise.all([chrome.storage.sync.get(modelLockKey), chrome.storage.local.get(modelCatalogKey)]);
  const model = syncValues[modelLockKey]?.model || '';
  const stored = localValues[modelCatalogKey];
  const choices = new Map();
  for (const name of ['Helium', 'Hydrogen', 'Carbon', 'Neon', ...(Array.isArray(stored) ? stored : []), model]) {
    if (typeof name === 'string' && name.trim() && name.length <= 64 && !choices.has(name.toLowerCase())) choices.set(name.toLowerCase(), name);
  }
  defaultModel.replaceChildren(...[['', '不锁定'], ...[...choices.values()].map((name) => [name, name])].map(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }));
  defaultModel.value = choices.get(model.toLowerCase()) || '';
  defaultEffort.value = model ? syncValues[modelLockKey]?.effort || '' : '';
  defaultModel.disabled = false;
  defaultEffort.disabled = !defaultModel.value;
}

function saveModelDefaults() {
  const model = defaultModel.value;
  defaultEffort.disabled = !model;
  if (!model) defaultEffort.value = '';
  void chrome.storage.sync.set({ [modelLockKey]: { model, effort: defaultEffort.value } });
}

defaultModel.addEventListener('change', saveModelDefaults);
defaultEffort.addEventListener('change', saveModelDefaults);

refresh.addEventListener('click', async () => {
  refresh.disabled = true;
  sync.textContent = '同步中…';
  showState(await send('refresh'));
});
enabled.addEventListener('change', () => { void setSetting('enabled', enabled.checked); });
afterSend.addEventListener('change', () => { void setSetting('afterSend', afterSend.checked); });
interval.addEventListener('change', () => { void setSetting('minutes', Number(interval.value)); });
badge.addEventListener('change', () => { void chrome.storage.sync.set({ [badgeKey]: badge.checked }); });
notifications.addEventListener('change', async () => {
  const allowed = notifications.checked && await chrome.permissions.request({ permissions: ['notifications'] }).catch(() => false);
  await setSetting('notifications', allowed);
});
reset.addEventListener('click', async () => {
  await chrome.storage.sync.set({ 'gqm:position': null });
  await send('reset-position');
  sync.textContent = '已重置胶囊位置';
});
copyInfo.addEventListener('click', async () => {
  const next = await send('state');
  const information = next?.diagnostic;
  const version = chrome.runtime.getManifest().version;
  const text = [`Gemini 用量监控 ${version}`, `同步诊断：${information?.reason || '此标签页未连接'}`,
    `默认档位：${next?.modelLockStatus || '无本页记录'}`, information?.structure || '无可用文本结构'].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    copyInfo.textContent = '已复制脱敏诊断';
    diagnosticText.hidden = true;
  } catch {
    diagnosticText.value = text;
    diagnosticText.hidden = false;
    diagnosticText.select();
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[modelCatalogKey] || area === 'sync' && changes[modelLockKey]) void showModelDefaults();
  if (area === 'local' && Object.keys(changes).some((key) => key.startsWith('gqm:quota:'))) void drawChart();
  if (area === 'local' && changes[`gqm:message-log:${state?.account}`]) void drawRecentMessages();
  if (area === 'sync') void showSettings();
});
void initialize().catch(() => showState(null));

document.getElementById('extension-version').textContent = `v${chrome.runtime.getManifest().version}`;
const updateButton = document.getElementById('run-update');
const updateStatus = document.getElementById('update-status');
void Promise.all([chrome.runtime.getPlatformInfo(), chrome.management.getSelf()]).then(([platform, extension]) => {
  document.getElementById('local-updater').hidden = platform.os !== 'win' || extension.installType !== 'development';
}).catch(() => {});

updateButton.addEventListener('click', async () => {
  updateButton.disabled = true;
  updateStatus.textContent = '正在检查并更新…';
  try {
    if (!await chrome.permissions.request({ permissions: ['nativeMessaging'] })) {
      updateStatus.textContent = '允许连接本地更新助手后即可使用。';
      return;
    }
    const status = await chrome.runtime.sendMessage({ type: 'gqm:native-update' });
    updateStatus.textContent = {
      current: '当前已是最新版。',
      updated: '已更新文件，扩展将在约 1 分钟内重载。',
      setup: '请先运行首次设置，注册本地更新助手。',
      'not-found': '未找到此扩展的已加载目录，请重新运行首次设置。',
      connection: '浏览器未收到本地更新助手的回复，请重新运行首次设置。',
      network: '本地助手无法连接 GitHub，请检查网络后重试。',
      package: '无法验证 GitHub 发行包，请从 Releases 查看当前版本。',
      write: '未能写入扩展文件，请检查目录权限或稍后重试。',
    }[status] || '更新失败，可稍后重试或从 Releases 手动更新。';
  } catch {
    updateStatus.textContent = '更新失败，可稍后重试或从 Releases 手动更新。';
  } finally {
    updateButton.disabled = false;
  }
});
void chrome.runtime.sendMessage({ type: 'gqm:release-status' }).then((tag) => {
  if (!tag) return;
  const notice = document.getElementById('release-notice');
  notice.textContent = `发现新版 ${tag} ↗`;
  notice.hidden = false;
}).catch(() => {});
