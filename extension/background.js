'use strict';

const updateAlarm = 'gemini-local-update';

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
  if (name !== updateAlarm) return;
  try {
    const marker = await readLocal('local-update.json');
    if (!newer(marker?.version, chrome.runtime.getManifest().version)) return;
    const manifest = await readLocal('manifest.json');
    if (manifest?.version === marker.version) chrome.runtime.reload();
  } catch { /* The next alarm can retry a transient disk read. */ }
});

chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
void ensureAlarm();
