'use strict';

const sync = document.getElementById('sync');
const refresh = document.getElementById('refresh');
const enabled = document.getElementById('enabled');
const interval = document.getElementById('interval');
const reset = document.getElementById('reset');

async function send(action, values = {}) {
  for (const control of [refresh, enabled, interval, reset]) control.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const state = await chrome.tabs.sendMessage(tab.id, { action: `quota:${action}`, ...values }, { frameId: 0 });
    if (!state) throw new Error('Gemini tab unavailable');
    sync.textContent = state.status;
    enabled.checked = state.enabled;
    interval.value = String(state.minutes);
    refresh.disabled = enabled.disabled = reset.disabled = false;
    interval.disabled = !state.enabled;
  } catch {
    sync.textContent = '请打开或刷新 Gemini 聊天页';
  }
}

refresh.addEventListener('click', () => { sync.textContent = '同步中…'; void send('refresh'); });
enabled.addEventListener('change', () => { void send('settings', { enabled: enabled.checked }); });
interval.addEventListener('change', () => { void send('settings', { minutes: Number(interval.value) }); });
reset.addEventListener('click', () => { void send('reset-position'); });
void send('state');
