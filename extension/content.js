(() => {
  'use strict';

  const usagePath = /^\/(?:u\/([0-9]+)\/)?usage\/?$/;
  if (self !== top || usagePath.test(location.pathname) || document.getElementById('gemini-quota-monitor')) return;

  const settingsKey = 'gemini_quota_settings_v1';
  const positionKey = 'gemini_quota_pos_v3';
  const minute = 60000;
  const intervals = [1, 3, 5, 10];

  const editorSelector = 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], input-area-v2 textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label]';
  const sendSelector = 'button.send-button, button[data-test-id="send-button"], button[aria-label="Send message" i], button[aria-label="发送消息"], button[aria-label="傳送訊息"], button[aria-label="发送"], button[aria-label="Send" i]';
  const stopSelector = 'button.stop-button, input-area-v2 button.stop, button[data-test-id="stop-button"], button[data-test-id="stop-response-button"], button[aria-label^="Stop response" i], button[aria-label^="Stop generating" i], button[aria-label^="停止回答"], button[aria-label^="停止生成"], button[aria-label^="停止回覆"], button[aria-label^="停止回复"], button[aria-label^="停止回應"]';
  const querySelector = 'user-query, [data-turn="user"], [data-message-author="user"]';
  const replySelector = 'model-response, [data-turn="model"], [data-message-author="assistant"]';
  const completedSelector = '.response-footer.complete, button[aria-label="Good response" i], button[aria-label="Bad response" i], button[aria-label="好的回答"], button[aria-label="不好的回答"], button[aria-label="不错的回答"]';
  const modelSelector = 'bard-mode-switcher button, model-switcher button, button[data-test-id*="model-picker"], button[data-test-id*="model-switcher"], button[data-test-id*="mode-switcher"], button[aria-label*="mode selector" i], button[aria-label*="模式选择器"], button[aria-label*="模式選擇器"]';
  const effortSelector = 'thinking-level-switcher button, button[data-test-id*="thinking-level"], button[data-test-id*="thinking-effort"], button[aria-label*="thinking level" i], button[aria-label*="思考强度"], button[aria-label*="思考程度"], button[aria-label*="思考等级"], button[aria-label*="思考层级"]';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
  }

  function accountOf(url) {
    const id = url.pathname.match(/^\/u\/([0-9]+)(?:\/|$)/)?.[1] ?? url.searchParams.get('authuser');
    return /^\d+$/.test(id || '') ? String(Number(id)) : '0';
  }

  function accountState(url) {
    const account = accountOf(url);
    const scopedPath = account !== '0' || /^\/u\/0(?:\/|$)/.test(url.pathname);
    const usageUrl = new URL(scopedPath ? `/u/${account}/usage` : '/usage', url.origin).href;
    const suffix = account === '0' ? '' : `_u${account}`;
    return {
      account,
      usageUrl,
      cacheKey: `gemini_quota_cache_v3${suffix}`,
      historyKey: `gemini_quota_samples_v1${suffix}`,
      activityKey: `gemini_quota_activity_v1${suffix}`,
    };
  }

  function settings() {
    const stored = read(settingsKey);
    return { enabled: stored?.enabled !== false, minutes: intervals.includes(stored?.minutes) ? stored.minutes : 3 };
  }

  function percentage(value) {
    const match = typeof value === 'string' && value.match(/^(\d+(?:[.,]\d+)?)%$/);
    if (!match) return null;
    const amount = Number(match[1].replace(',', '.'));
    return amount <= 100 ? amount : null;
  }

  function validSnapshot(data) {
    return Number.isFinite(data?.timestamp) && (percentage(data.currentPct) !== null || percentage(data.weeklyPct) !== null);
  }

  function parseQuota(text) {
    text = text.normalize('NFKC');
    const sections = [...text.matchAll(/(?:当前|目前)(?:使用量|用量)|每[周週](?:限[额額]|用量)|Current usage|Weekly (?:limit|usage)/gi)];
    const data = {};
    for (const [index, heading] of sections.entries()) {
      const body = text.slice(heading.index + heading[0].length, sections[index + 1]?.index);
      const percentage = body.match(/已使用\s*(\d+(?:[.,]\d+)?)\s*[%％]|(\d+(?:[.,]\d+)?)\s*%\s*used/i);
      if (!percentage) continue;
      const reset = body.match(/(?:重[置設][时時][间間]|Reset time|Resets?(?: on| at)?)\s*[：:]?\s*([^\r\n]+)/i);
      const prefix = /每|weekly/i.test(heading[0]) ? 'weekly' : 'current';
      const value = `${percentage[1] || percentage[2]}%`;
      if (Number(value.slice(0, -1).replace(',', '.')) > 100) continue;
      data[`${prefix}Pct`] = value;
      data[`${prefix}Reset`] = reset?.[1].trim() || '';
    }
    return data.currentPct || data.weeklyPct ? data : null;
  }

  function resetTime(text, reference, allowClockOnly = false) {
    if (typeof text !== 'string') return null;
    const normalized = text.normalize('NFKC');
    const date = normalized.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    const relativeDay = normalized.match(/今天|明天|今日|明日|today|tomorrow/i);
    const time = normalized.match(/(?:(上午|下午)\s*)?(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
    if (!time || (!date && !relativeDay && !allowClockOnly)) return null;

    const referenceDate = new Date(reference);
    const [, period, hourText, minuteText, meridiem] = time;
    let hour = Number(hourText);
    const minutes = Number(minuteText);
    if (hour > 23 || minutes > 59) return null;
    if (period || meridiem) {
      if (hour < 1 || hour > 12) return null;
      hour = hour % 12 + (/下午|PM/i.test(period || meridiem) ? 12 : 0);
    }
    if (!date) {
      const tomorrow = /明|tomorrow/i.test(relativeDay?.[0] || '');
      referenceDate.setDate(referenceDate.getDate() + Number(tomorrow));
      referenceDate.setHours(hour, minutes, 0, 0);
      if (!relativeDay && referenceDate - reference < -12 * 60 * minute) {
        referenceDate.setDate(referenceDate.getDate() + 1);
      }
      if (!relativeDay && referenceDate - reference > 12 * 60 * minute) {
        referenceDate.setDate(referenceDate.getDate() - 1);
      }
      return referenceDate;
    }
    const [, explicitYear, monthText, dayText] = date;
    const month = Number(monthText) - 1;
    const day = Number(dayText);
    const year = Number(explicitYear || referenceDate.getFullYear());
    const target = new Date(year, month, day, hour, minutes);
    if (target.getMonth() !== month || target.getDate() !== day) return null;
    if (!explicitYear && target - referenceDate < -180 * 1440 * minute) target.setFullYear(year + 1);
    if (!explicitYear && target - referenceDate > 180 * 1440 * minute) target.setFullYear(year - 1);
    return target;
  }

  function countdown(target, now = Date.now()) {
    if (!target) return '';
    if (target <= now) return '已到重置时间，等待同步';
    const remaining = Math.ceil((target - now) / minute);
    const days = Math.floor(remaining / 1440);
    const hours = Math.floor(remaining / 60) % 24;
    const minutes = remaining % 60;
    return [days && `${days} 天`, hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(' ');
  }

  function shortCountdown(target) {
    if (!target) return '';
    const remaining = Math.ceil((target - Date.now()) / minute);
    if (remaining <= 0) return '待同步';
    if (remaining >= 1440) return `${Math.floor(remaining / 1440)}天`;
    if (remaining >= 60) return `${Math.floor(remaining / 60)}小时`;
    return `${remaining}分`;
  }

  function visible(selector, scope = document) {
    return [...scope.querySelectorAll(selector)].find((element) => element.getClientRects().length &&
      getComputedStyle(element).visibility === 'visible');
  }

  function controlLabel(control) {
    return [control?.innerText, control?.getAttribute('aria-label'), control?.getAttribute('title')]
      .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  function modelName(text) {
    const versioned = text.match(/(?:Gemini\s*)?(\d+(?:\.\d+)?\s+(?:Hydrogen|Neon|Carbon|Flash(?:[- ]Lite)?|Pro))\b/i);
    if (versioned) return versioned[1];
    const match = text.match(/\b(Hydrogen|Neon|Carbon|Flash[- ]Lite|Flash|Pro|Fast|Thinking|Auto)\b|自动(?:选择)?|自動(?:選擇)?|快速(?:模式)?|思考(?:模式)?/i);
    if (!match) return '';
    return { fast: '快速', thinking: '思考', auto: '自动', '自動': '自动', '自動選擇': '自动', '自动选择': '自动', '快速模式': '快速', '思考模式': '思考' }[match[0].toLowerCase()] || match[0];
  }

  function effortName(text) {
    const match = text.match(/\b(Minimal|Low|Medium|High|Standard|Extended|Deep)\b|(?:低|中|高)(?:强度|強度|档|檔)?|标准|標準|扩展|延伸|深度/i);
    if (!match) return '';
    const names = { minimal: '最低', low: '低', medium: '中', high: '高', standard: '标准', extended: '扩展', deep: '深度', '標準': '标准', '延伸': '扩展' };
    return names[match[0].toLowerCase()] || match[0][0];
  }

  let chosenEffort;

  function configuration(editor) {
    const composer = editor?.closest('input-area-v2, input-area, .input-area-container, .input-area, form');
    const fallback = composer && [...composer.querySelectorAll('button[aria-haspopup="menu"], button[aria-haspopup="true"]')]
      .find((button) => button.getClientRects().length && modelName(controlLabel(button)));
    const control = visible(modelSelector) || fallback;
    const label = controlLabel(control);
    const model = modelName(label) || '未识别';
    const explicitEffort = effortName(controlLabel(visible(effortSelector))) || effortName(label);
    const remembered = chosenEffort?.model === model && chosenEffort.path === location.pathname ? chosenEffort.effort : '';
    const effort = model === '自动' ? '自动' : explicitEffort || remembered || '未识别';
    return { model, effort };
  }

  function measuredDelta(before, after, prefix) {
    const pct = `${prefix}Pct`;
    const reset = `${prefix}Reset`;
    const first = percentage(before[pct]);
    const last = percentage(after[pct]);
    if (first === null || last === null || last < first) return null;
    const previousReset = resetTime(before[reset], before.timestamp, prefix === 'current');
    const nextReset = resetTime(after[reset], after.timestamp, prefix === 'current');
    if (previousReset && nextReset && +previousReset !== +nextReset) return null;
    if (previousReset && previousReset <= after.timestamp) return null;
    if ((!previousReset || !nextReset) && (before[reset] || '') !== (after[reset] || '') && (first !== 0 || before[reset])) return null;
    return Math.round((last - first) * 100) / 100;
  }

  function fetchUsage(account, signal) {
    return new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.src = account.usageUrl;
      frame.title = 'Gemini 用量同步';
      frame.tabIndex = -1;
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;visibility:hidden;pointer-events:none;border:0';
      let partial;
      let firstReading;
      let finished = false;

      function finish(data, message) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        clearInterval(poll);
        signal.removeEventListener('abort', abort);
        frame.remove();
        if (data) resolve({ ...data, timestamp: Date.now() });
        else reject(new Error(message));
      }

      function abort() { finish(null, '同步已取消'); }

      const poll = setInterval(() => {
        const doc = frame.contentDocument;
        if (!doc?.body || doc.URL === 'about:blank') return;
        const url = new URL(doc.URL);
        if (url.origin !== location.origin || !usagePath.test(url.pathname) || accountOf(url) !== account.account) return;
        const body = doc.body;
        const data = body && parseQuota(body.innerText || body.textContent);
        if (!data) return;
        partial = { ...partial, ...data };
        firstReading ??= Date.now();
        if ((partial.currentPct && partial.weeklyPct && partial.currentReset && partial.weeklyReset) || Date.now() - firstReading >= 750) {
          finish(partial);
        }
      }, 250);
      const timeout = setTimeout(() => finish(partial, '暂未读取到用量'), 9000);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      else document.body.append(frame);
    });
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  const host = element('div');
  host.id = 'gemini-quota-monitor';
  const pill = element('button', 'gqm-pill', '用量…');
  pill.type = 'button';
  pill.setAttribute('aria-label', 'Gemini 用量，点击刷新');
  const detail = element('div', 'gqm-detail');
  const panel = element('div', 'gqm-panel');
  const rows = [['current', '5h'], ['weekly', '周']].map(([prefix, name]) => {
    const row = element('div', 'gqm-row');
    const heading = element('div', 'gqm-heading');
    const pct = element('strong', '', '—');
    const reset = element('span', 'gqm-reset', '待定');
    const progress = element('progress', 'gqm-progress');
    progress.max = 100;
    progress.hidden = true;
    progress.setAttribute('aria-label', name + '额度');
    const remaining = element('div', 'gqm-remaining');
    heading.append(element('span', '', name), pct);
    row.append(heading, reset, progress, remaining);
    panel.append(row);
    return { prefix, pct, reset, remaining, progress };
  });

  const actions = element('div', 'gqm-actions');
  const syncTime = element('span', 'gqm-sync', '等待同步');
  syncTime.setAttribute('aria-live', 'polite');
  const status = element('button', 'gqm-refresh');
  status.type = 'button';
  status.setAttribute('aria-label', '立即刷新');
  status.title = '立即刷新';
  const svgNS = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(svgNS, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const arrow = document.createElementNS(svgNS, 'path');
  arrow.setAttribute('d', 'M20 7v5h-5M4 17v-5h5m10.6 0a7.6 7.6 0 0 0-13-5.4M4.4 12a7.6 7.6 0 0 0 13 5.4');
  icon.append(arrow);
  status.append(icon);
  const usageLink = element('a', 'gqm-link', '用量页 ↗');
  usageLink.target = '_blank';
  usageLink.rel = 'noopener noreferrer';
  actions.append(syncTime, status, usageLink);

  const stats = element('details', 'gqm-stats');
  const sampleState = element('div', 'gqm-sample-state');
  const tableScroll = element('div', 'gqm-table-scroll');
  const table = element('table');
  table.hidden = true;
  const tableHead = element('thead');
  const tableBody = element('tbody');
  const headers = element('tr');
  for (const name of ['模型 · 思考', '5h 均值', '周均值', '轮']) {
    const th = element('th', '', name);
    th.scope = 'col';
    headers.append(th);
  }
  tableHead.append(headers);
  table.append(tableHead, tableBody);
  tableScroll.append(table);
  stats.append(element('summary', '', '每轮用量'), sampleState, tableScroll);
  panel.append(actions, stats);
  detail.append(panel);
  host.append(pill, detail);

  const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dateClock = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let account = accountState(new URL(location.href));
  let latest = read(account.cacheKey);
  let preferences = settings();
  let baseline;
  let refreshing;
  let requestStarted = 0;
  let sampleMessage = '';
  let fallback = false;
  let pollTimer;
  let turn;

  function renderStats() {
    const stored = read(account.historyKey);
    const samples = Array.isArray(stored) ? stored.filter((sample) => typeof sample?.model === 'string' && typeof sample.effort === 'string') : [];
    const groups = Map.groupBy(samples, ({ model, effort }) => `${model} · ${effort}`);
    const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
    function average(group, field, cell) {
      const values = group.map((sample) => sample[field]).filter(Number.isFinite);
      if (!values.length) return '—';
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      cell.title = `${values.length} 轮，范围 ${format.format(Math.min(...values))}–${format.format(Math.max(...values))} 个百分点`;
      return `${format.format(mean)} pp`;
    }
    const rows = [];
    for (const [label, group] of [...groups].sort(([left], [right]) => left.localeCompare(right, 'zh'))) {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const field of ['current', 'weekly']) {
        const cell = document.createElement('td');
        cell.textContent = average(group, field, cell);
        row.append(cell);
      }
      row.append(element('td', '', String(group.length)));
      rows.push(row);
    }
    tableBody.replaceChildren(...rows);
    table.hidden = !rows.length;
    sampleState.textContent = sampleMessage || (rows.length ? 'pp = 百分点 · 0 表示未观察到上涨' : '发送消息后自动采样。');
    alignDetail();
  }

  function position(right, top) {
    host.style.right = `${Math.max(8, Math.min(innerWidth - pill.offsetWidth - 8, right))}px`;
    host.style.top = `${Math.max(8, Math.min(innerHeight - pill.offsetHeight - 8, top))}px`;
    alignDetail();
  }

  function restorePosition() {
    host.style.removeProperty('right');
    host.style.removeProperty('top');
    const saved = read(positionKey);
    if (Number.isFinite(saved?.right) && Number.isFinite(saved?.top)) position(saved.right, saved.top);
    else if (Number.isFinite(saved?.left) && Number.isFinite(saved?.top)) {
      position(innerWidth - saved.left - pill.offsetWidth, saved.top);
      save(positionKey, { right: parseFloat(host.style.right), top: parseFloat(host.style.top) });
    } else alignDetail();
  }

  function alignDetail() {
    const rect = host.getBoundingClientRect();
    const width = detail.offsetWidth || 198;
    const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8));
    detail.style.left = `${left - rect.left}px`;
    const height = detail.offsetHeight || 130;
    const above = rect.bottom > innerHeight - height && rect.top > innerHeight - rect.bottom;
    detail.style.top = above ? 'auto' : '100%';
    detail.style.bottom = above ? '100%' : 'auto';
    detail.style.paddingTop = above ? '0' : '7px';
    detail.style.paddingBottom = above ? '7px' : '0';
  }

  function render() {
    const data = !fallback && validSnapshot(latest) ? latest : null;
    const current = data && resetTime(data.currentReset, data.timestamp, true);
    const weekly = data && resetTime(data.weeklyReset, data.timestamp);
    const currentLabel = current ? clock.format(current) : '';
    const weeklyLabel = shortCountdown(weekly);
    if (data) {
      const currentPct = percentage(data.currentPct) === null ? '—' : data.currentPct;
      const weeklyPct = percentage(data.weeklyPct) === null ? '—' : data.weeklyPct;
      pill.textContent = `5h ${currentPct}${currentLabel ? ` · ${currentLabel}` : ''}｜周 ${weeklyPct}${weeklyLabel}`;
    } else pill.textContent = fallback ? '查看额度 ↗' : '用量…';
    pill.setAttribute('aria-label', fallback ? '查看额度，在新标签打开' : 'Gemini 用量，点击刷新');
    usageLink.href = account.usageUrl;
    for (const { prefix, pct, reset, remaining, progress } of rows) {
      const value = data?.[`${prefix}Pct`];
      const amount = percentage(value);
      const target = prefix === 'current' ? current : weekly;
      const left = countdown(target);
      pct.textContent = amount === null ? '—' : value;
      progress.hidden = amount === null;
      progress.value = amount ?? 0;
      progress.dataset.level = amount >= 90 ? 'high' : amount >= 70 ? 'near' : 'normal';
      const rawReset = data?.[`${prefix}Reset`];
      const label = target ? dateClock.format(target) : typeof rawReset === 'string' ? rawReset : '';
      reset.textContent = label ? `${label} 重置` : '重置待定';
      remaining.textContent = left.startsWith('已到') || !left ? left : `剩余 ${left}`;
    }
    if (!drag) restorePosition();
    syncTime.textContent = refreshing ? '同步中…' : fallback ? '暂未读取到用量' : data ? `同步于 ${clock.format(data.timestamp)}` : '等待同步';
    status.disabled = Boolean(refreshing);
  }

  function refresh() {
    if (refreshing || !host.isConnected || host.hidden) return refreshing?.result;
    const scope = account;
    const controller = new AbortController();
    requestStarted = Date.now();
    const started = requestStarted;
    const activity = read(scope.activityKey);
    const load = async () => {
      if (controller.signal.aborted) return null;
      const cached = read(scope.cacheKey);
      if (validSnapshot(cached) && cached.timestamp >= started && read(scope.activityKey) === activity) return cached;
      const data = await fetchUsage(scope, controller.signal);
      save(scope.cacheKey, data);
      return data;
    };
    const result = navigator.locks.request(scope.cacheKey, { signal: controller.signal }, load).then((data) => {
      if (scope !== account || !data || controller.signal.aborted) return null;
      latest = data;
      fallback = false;
      if (activity === read(scope.activityKey)) baseline = { snapshot: data, activity };
      return data;
    }).catch(() => {
      if (scope === account && !controller.signal.aborted) {
        baseline = null;
        fallback = true;
      }
      return null;
    }).finally(() => {
      if (refreshing?.result !== result) return;
      refreshing = null;
      render();
    });
    refreshing = { controller, result };
    render();
    return result;
  }

  let drag;
  let moved = false;
  pill.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = host.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top, left: rect.left, top: rect.top };
    moved = false;
    pill.setPointerCapture(event.pointerId);
  });
  pill.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const left = event.clientX - drag.x;
    const top = event.clientY - drag.y;
    if (!moved && Math.hypot(left - drag.left, top - drag.top) < 5) return;
    moved = true;
    position(innerWidth - left - pill.offsetWidth, top);
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    if (moved) {
      const rect = host.getBoundingClientRect();
      save(positionKey, { right: innerWidth - rect.right, top: rect.top });
    }
  }
  pill.addEventListener('pointerup', endDrag);
  pill.addEventListener('pointercancel', endDrag);
  pill.addEventListener('click', (event) => {
    if (!moved || event.detail === 0) {
      if (fallback) window.open(account.usageUrl, '_blank', 'noopener,noreferrer');
      else refresh();
    }
    moved = false;
  });
  status.addEventListener('click', refresh);
  stats.addEventListener('toggle', renderStats);
  host.addEventListener('pointerenter', alignDetail);
  host.addEventListener('focusin', alignDetail);
  new ResizeObserver(alignDetail).observe(detail);
  addEventListener('resize', restorePosition);

  function applyTheme() {
    const tokens = [document.documentElement.dataset.theme, document.body?.dataset.theme, document.documentElement.className, document.body?.className].join(' ');
    let theme = tokens.match(/(?:^|\s)(?:theme-)?(light|dark)(?:-theme|\s|$)/i)?.[1].toLowerCase();
    if (!theme) {
      for (const surface of [document.body, document.documentElement]) {
        if (!surface) continue;
        const [r, g, b, a] = getComputedStyle(surface).backgroundColor.match(/[\d.]+/g)?.map(Number) || [];
        if (Number.isFinite(b) && (a ?? 1) > 0.9) {
          theme = 0.213 * r + 0.715 * g + 0.072 * b < 130 ? 'dark' : 'light';
          break;
        }
      }
    }
    if (theme) host.dataset.theme = theme;
    else delete host.dataset.theme;
  }

  function syncAccount() {
    const next = accountState(new URL(location.href));
    const isUsagePage = usagePath.test(location.pathname);
    if (host.hidden === isUsagePage && account.usageUrl === next.usageUrl) return;
    host.hidden = isUsagePage;
    refreshing?.controller.abort();
    refreshing = null;
    account = next;
    latest = read(next.cacheKey);
    baseline = null;
    fallback = false;
    turn = null;
    sampleMessage = '';
    chosenEffort = null;
    requestStarted = 0;
    render();
    if (stats.open) renderStats();
    if (!host.hidden && preferences.enabled) refresh();
  }

  function schedulePolling() {
    clearInterval(pollTimer);
    if (!preferences.enabled) return;
    pollTimer = setInterval(pollIfDue, preferences.minutes * minute);
  }

  function pollIfDue() {
    syncAccount();
    const lastSync = Math.max(requestStarted, latest?.timestamp || 0);
    if (preferences.enabled && !turn && !observedGeneration && Date.now() - lastSync >= preferences.minutes * minute) refresh();
  }

  const regainVisibility = () => {
    if (document.hidden) return;
    syncAccount();
    render();
    pollIfDue();
  };

  let observedGeneration = Boolean(visible(stopSelector));

  function message(text) {
    sampleMessage = text;
    if (stats.open) renderStats();
  }

  function prepare(event) {
    if (!preferences.enabled || host.hidden || !event.target.closest?.(editorSelector) || turn || observedGeneration) return;
    if (!baseline || Date.now() - baseline.snapshot.timestamp > minute || baseline.activity !== read(account.activityKey)) {
      refresh();
    }
  }

  function startTurn(editor) {
    syncAccount();
    if (!preferences.enabled || host.hidden) return;
    if (observedGeneration || turn?.started && !turn.finished) return;
    const overlapping = Boolean(turn?.finished);
    if (turn?.timer) clearTimeout(turn.timer);
    const candidate = {
      configuration: configuration(editor),
      before: !overlapping && baseline?.activity === read(account.activityKey) && Date.now() - baseline?.snapshot.timestamp <= 90_000 ? baseline.snapshot : null,
      activity: read(account.activityKey),
      lastQuery: lastTurnElement(querySelector),
      lastReply: lastTurnElement(replySelector),
    };
    turn = candidate;
    message('已检测到发送操作，正在等待 Gemini 确认…');
    candidate.timer = setTimeout(() => {
      if (turn === candidate && !candidate.started) {
        turn = null;
        message('未确认到对话发送，已请求刷新额度。');
        refresh();
      }
    }, 12000);
  }

  function lastTurnElement(selector) {
    const nodes = document.querySelectorAll(selector);
    return nodes[nodes.length - 1];
  }

  async function finishTurn(candidate) {
    const scope = account;
    const active = () => turn === candidate && scope === account && candidate.token === read(scope.activityKey);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!active()) return;
      if (refreshing) await refreshing.result;
      if (!active()) return;
      const after = await refresh();
      if (!active()) return;
      const current = after ? measuredDelta(candidate.before, after, 'current') : null;
      const weekly = after ? measuredDelta(candidate.before, after, 'weekly') : null;
      if ((current > 0 || weekly > 0) || (attempt === 2 && (current !== null || weekly !== null))) {
        await navigator.locks.request(scope.historyKey, () => {
          if (!active()) return;
          const stored = read(scope.historyKey);
          const samples = Array.isArray(stored) ? stored : [];
          samples.push({ ...candidate.configuration, current, weekly });
          save(scope.historyKey, samples.slice(-500));
          turn = null;
          message('');
        });
        return;
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 8000));
    }
    message('这轮遇到重置或读数不全，已跳过。');
  }

  function observeTurn() {
    const generating = Boolean(visible(stopSelector));
    const wasGenerating = observedGeneration;
    observedGeneration = generating;
    if (!preferences.enabled || host.hidden) return;
    const candidate = turn;
    const reply = candidate && lastTurnElement(replySelector);
    const newReply = reply && reply !== candidate.lastReply ? reply : null;
    const query = candidate && lastTurnElement(querySelector);
    const newQuery = query && query !== candidate.lastQuery;
    const generationStarted = generating && !wasGenerating;
    if ((!candidate || candidate.finished) && generationStarted) {
      save(account.activityKey, crypto.randomUUID());
      turn = null;
      return;
    }
    if (!candidate || candidate.finished) return;
    if (!candidate.started && (generationStarted || newQuery || newReply)) {
      const previousActivity = read(account.activityKey);
      const token = crypto.randomUUID();
      save(account.activityKey, token);
      clearTimeout(candidate.timer);
      candidate.started = true;
      candidate.token = token;
      if (candidate.activity !== previousActivity) candidate.before = null;
      message(candidate.before ? '正在采样，等待回复结束…' : '本轮缺少发送前读数，回复后将刷新额度。');
      candidate.timer = setTimeout(() => {
        if (turn !== candidate || candidate.finished) return;
        turn = null;
        message('未确认回复结束，本轮已跳过。');
        refresh();
      }, 10 * minute);
    }
    if (!candidate.started || generating || !(wasGenerating || (newReply && visible(completedSelector, newReply)))) return;
    clearTimeout(candidate.timer);
    candidate.finished = true;
    if (!candidate.before) {
      turn = null;
      refresh();
      return;
    }
    message('回复已结束，正在同步额度…');
    void finishTurn(candidate).finally(() => { if (turn === candidate) turn = null; });
  }

  document.addEventListener('focusin', prepare);
  document.addEventListener('input', prepare);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing || event.repeat) return;
    const editor = event.target.closest?.(editorSelector);
    if (editor) startTurn(editor);
  }, true);
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.(sendSelector);
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
      startTurn(visible(editorSelector));
    }
    const option = event.target.closest?.('[role="menuitemradio"], [role="option"], [role="menuitem"], [data-test-id*="thinking-level"], [data-test-id*="thinking-effort"]');
    if (!option || option.matches('button[aria-haspopup]')) return;
    const label = controlLabel(option);
    const isEffort = option.matches('[data-test-id*="thinking-"]') || /^(?:低|中|高|标准|標準|扩展|延伸|深度|Low|Medium|High|Standard|Extended|Deep)(?:\s|$|强度|強度)/i.test(label);
    const effort = isEffort && effortName(label);
    if (effort) {
      const model = configuration(visible(editorSelector)).model;
      chosenEffort = { model, effort, path: location.pathname };
    } else if (modelName(label)) {
      chosenEffort = null;
    }
  }, true);
  function applySettings(next) {
    preferences = next;
    if (!preferences.enabled) {
      turn = null;
      sampleMessage = '';
      if (stats.open) renderStats();
    }
    schedulePolling();
  }

  function popupState() {
    return { ...preferences, status: syncTime.textContent };
  }

  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !request?.action?.startsWith('quota:')) return;
    syncAccount();
    if (request.action === 'quota:refresh') {
      Promise.resolve(refresh()).then(() => respond(popupState()));
      return true;
    }
    if (request.action === 'quota:settings') {
      const next = {
        enabled: typeof request.enabled === 'boolean' ? request.enabled : preferences.enabled,
        minutes: intervals.includes(request.minutes) ? request.minutes : preferences.minutes,
      };
      save(settingsKey, next);
      applySettings(next);
      if (next.enabled && !validSnapshot(latest)) refresh();
    }
    if (request.action === 'quota:reset-position') {
      save(positionKey, null);
      restorePosition();
    }
    respond(popupState());
  });

  addEventListener('storage', (event) => {
    if (event.key === account.cacheKey) {
      const incoming = read(account.cacheKey);
      if (validSnapshot(incoming) && incoming.timestamp >= (latest?.timestamp || 0)) {
        latest = incoming;
        fallback = false;
        render();
      }
    }
    if (event.key === positionKey) restorePosition();
    if (event.key === settingsKey) applySettings(settings());
    if (event.key === account.historyKey && stats.open) renderStats();
    if (event.key === account.activityKey && turn?.started && event.newValue !== JSON.stringify(turn.token)) {
      turn = null;
      message('检测到另一标签页发送，本轮已跳过。');
    }
  });
  const colorScheme = matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver((records) => {
    if (!host.isConnected && document.body) document.body.append(host);
    if (records.some(({ target }) => target === document.body || target === document.documentElement)) applyTheme();
    if (records.every(({ target }) => host.contains(target) || target instanceof HTMLIFrameElement)) return;
    syncAccount();
    observeTurn();
  });
  addEventListener('popstate', syncAccount);
  globalThis.navigation?.addEventListener('currententrychange', syncAccount);
  addEventListener('pageshow', regainVisibility);
  addEventListener('pagehide', () => refreshing?.controller.abort());
  document.addEventListener('visibilitychange', regainVisibility);
  colorScheme.addEventListener('change', applyTheme);
  setInterval(() => { if (!document.hidden) { syncAccount(); render(); } }, minute);

  document.body.append(host);
  applyTheme();
  render();
  if (preferences.enabled) refresh();
  schedulePolling();
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-label', 'data-theme'] });
})();
