'use strict';

const updateAlarm = 'gemini-local-update';
const releaseAlarm = 'gemini-release-check';
const releaseKey = 'gqm:latest-release';
const releaseInterval = 24 * 60 * 60 * 1000;
const releaseEndpoint = 'https://api.github.com/repos/anchoringpoint/gemini-quota-monitor/releases/latest';
const badgeKey = 'gqm:badge-enabled';
const quotaPrefix = 'gqm:quota:';
const attachTasks = new Map();
let releaseCheck;
let updateTask;

function runNativeUpdate() {
  return new Promise((resolve) => {
    const port = chrome.runtime.connectNative('com.anchoringpoint.gemini_quota_monitor');
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError?.message || '';
      resolve(/not found|not registered|access.*forbidden/i.test(error) ? 'setup' : 'connection');
    });
    port.onMessage.addListener((reply) => {
      resolve(['current', 'updated', 'not-found', 'network', 'package', 'write'].includes(reply?.status) ? reply.status : 'connection');
      port.disconnect();
    });
    port.postMessage({ action: 'update' });
  }).catch(() => 'connection');
}

function requestUpdate() {
  if (updateTask) return updateTask;
  updateTask = (async () => {
    // A confirmed current version can be reported even when the local helper is unavailable.
    const latest = await fetchReleaseTag();
    if (latest && !newer(latest.slice(1), chrome.runtime.getManifest().version)) return 'current';
    return runNativeUpdate();
  })().finally(() => { updateTask = undefined; });
  return updateTask;
}

async function fetchReleaseTag() {
  try {
    const response = await fetch(releaseEndpoint, {
      mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return '';
    const { tag_name: tag } = await response.json();
    return typeof tag === 'string' && /^v\d{1,5}\.\d{1,5}\.\d{1,5}(?:\.\d{1,5})?$/.test(tag) ? tag : '';
  } catch { return ''; }
}

function checkLatestRelease() {
  if (releaseCheck) return releaseCheck;
  releaseCheck = (async () => {
    const stored = (await chrome.storage.local.get(releaseKey))[releaseKey] || {};
    const checkedAt = Date.now();
    if (Number.isFinite(stored.checkedAt) && checkedAt - stored.checkedAt < releaseInterval) return stored.tag || '';
    // Record attempts as well as successes, so failures and worker restarts do not cause retries.
    await chrome.storage.local.set({ [releaseKey]: { ...stored, checkedAt } });
    const tag = await fetchReleaseTag();
    if (!tag) return stored.tag || '';
    await chrome.storage.local.set({ [releaseKey]: { checkedAt, tag } });
    return tag;
  })().catch(() => '').finally(() => { releaseCheck = undefined; });
  return releaseCheck;
}

async function ensureReleaseAlarm() {
  if (!await chrome.alarms.get(releaseAlarm)) await chrome.alarms.create(releaseAlarm, { periodInMinutes: 24 * 60 });
}

async function ensureAlarm() {
  if ((await chrome.management.getSelf()).installType !== 'development') return;
  if (!await chrome.alarms.get(updateAlarm)) {
    await chrome.alarms.create(updateAlarm, { periodInMinutes: 1 });
  }
}

function versionParts(version) {
  if (!/^\d+(?:\.\d+){0,3}$/.test(version || '')) return null;
  return version.split('.').map(Number);
}

function newer(candidate, current) {
  const proposed = versionParts(candidate);
  const running = versionParts(current);
  if (!proposed || !running) return false;
  for (let i = 0; i < 4; i++) {
    const difference = (proposed[i] || 0) - (running[i] || 0);
    if (difference) return difference > 0;
  }
  return false;
}

async function readLocal(file) {
  const url = new URL(chrome.runtime.getURL(file));
  url.searchParams.set('check', String(Date.now()));
  const response = await fetch(url, { cache: 'no-store' });
  return response.ok ? response.json() : null;
}

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name === releaseAlarm) { await checkLatestRelease(); return; }
  if (name !== updateAlarm) return;
  try {
    const marker = await readLocal('local-update.json');
    if (!newer(marker?.version, chrome.runtime.getManifest().version)) return;
    const manifest = await readLocal('manifest.json');
    if (manifest?.version === marker.version) chrome.runtime.reload();
  } catch { /* The next alarm can retry a transient disk read. */ }
});

chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onInstalled.addListener(() => {
  void checkLatestRelease();
  void chrome.tabs.query({ url: 'https://gemini.google.com/*' }).then((tabs) => Promise.all(tabs.map((tab) => attachTab(tab.id)))).catch(() => {});
});
chrome.runtime.onStartup.addListener(ensureAlarm);
void ensureAlarm();
void ensureReleaseAlarm().catch(() => {});

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (request?.type === 'gqm:native-update' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html')) {
    requestUpdate().then(respond, () => respond('connection'));
    return true;
  }
  if (request?.type === 'gqm:release-status' && sender.url === chrome.runtime.getURL('popup.html')) {
    checkLatestRelease().then((tag) => respond(newer(tag.slice(1), chrome.runtime.getManifest().version) ? tag : ''));
    return true;
  }
  if (request?.type === 'gqm:attach' && sender.url === chrome.runtime.getURL('popup.html')) {
    attachTab(request.tabId).then(respond, () => respond(false));
    return true;
  }
  const tabId = sender.tab?.id;
  if (request?.type !== 'gqm:badge' || sender.id !== chrome.runtime.id || sender.frameId !== 0 || tabId === undefined ||
      !sender.url?.startsWith('https://gemini.google.com/')) return;
  void updateBadge(tabId, request).catch(() => {});
  void notifyWarning(request).catch(() => {});
});

async function updateBadge(tabId, { remaining, level }) {
  const enabled = (await chrome.storage.sync.get(badgeKey))[badgeKey] !== false;
  const valid = Number.isInteger(remaining) && remaining >= 0 && remaining <= 100;
  if (!enabled || !valid) {
    await chrome.action.setBadgeText({ tabId, text: '' });
    return;
  }
  const color = level === 'high' ? '#a52b2a' : level === 'near' ? '#875304' : '#4054be';
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text: `${remaining}%` });
}

function attachTab(tabId) {
  if (!Number.isInteger(tabId)) return Promise.resolve(false);
  if (attachTasks.has(tabId)) return attachTasks.get(tabId);
  const task = (async () => {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url?.startsWith('https://gemini.google.com/') || /^\/(?:u\/\d+\/)?usage\/?$/.test(new URL(tab.url).pathname)) return false;
    const message = { action: 'quota:state' };
    const version = chrome.runtime.getManifest().version;
    const ready = async (options) => (await chrome.tabs.sendMessage(tabId, message, options).catch(() => null))?.version === version;
    if (await ready({ frameId: 0 })) return true;
    const [check] = await chrome.scripting.executeScript({ target: { tabId }, func: () => {
      const host = document.getElementById('gemini-quota-monitor');
      return Boolean(host && !host.dataset.release);
    } });
    if (check?.result || !check?.documentId) return false;
    const target = { tabId, documentIds: [check.documentId] };
    await chrome.scripting.insertCSS({ target, files: ['content.css'] });
    await chrome.scripting.executeScript({ target, files: ['bridge.js'], world: 'MAIN' });
    await chrome.scripting.executeScript({ target, files: ['content.js'] });
    return ready({ documentId: check.documentId });
  })().catch(() => false).finally(() => attachTasks.delete(tabId));
  attachTasks.set(tabId, task);
  return task;
}

async function notifyWarning({ account, remaining, level }) {
  if (!/^\d+$/.test(account || '') || !Number.isInteger(remaining)) return;
  const settings = (await chrome.storage.sync.get('gqm:settings'))['gqm:settings'];
  if (!settings?.notifications || !await chrome.permissions.contains({ permissions: ['notifications'] })) return;
  const key = `gqm:notice:${account}`;
  const severity = level === 'high' ? 2 : level === 'near' ? 1 : 0;
  await navigator.locks.request(key, async () => {
    const previous = (await chrome.storage.session.get(key))[key] || 0;
    if (previous === severity) return;
    await chrome.storage.session.set({ [key]: severity });
    if (severity <= previous) return;
    await chrome.notifications.create(key, {
      type: 'basic', iconUrl: 'icons/128.png', title: 'Gemini 额度预警',
      message: severity === 2 ? '至少一项额度剩余不足 10%。' : '至少一项额度偏低，或按近期速度可能在重置前耗尽。',
    });
  });
}

chrome.runtime.onMessageExternal.addListener((request, sender, respond) => {
  if (!sender.id || request?.type !== 'gemini-usage:get') return;
  const hasAccount = request.account !== undefined;
  const account = String(request.account ?? '');
  if (hasAccount && !/^\d{1,5}$/.test(account)) return;
  const key = `${quotaPrefix}${account}`;
  chrome.storage.local.get(hasAccount ? key : null).then((records) => {
    if (hasAccount) {
      respond(records[key]?.public ?? null);
      return;
    }
    const snapshots = Object.entries(records).filter(([name]) => /^gqm:quota:\d+$/.test(name))
      .map(([, record]) => record.public).filter((data) => Number.isFinite(data?.timestamp));
    respond(snapshots.reduce((latest, data) => !latest || data.timestamp > latest.timestamp ? data : latest, null));
  }, () => respond(null));
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
});
