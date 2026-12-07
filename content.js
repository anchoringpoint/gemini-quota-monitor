(() => {
  'use strict';

  if (self !== top || /^\/usage\/?$/.test(location.pathname)) return;

  const usageUrl = 'https://gemini.google.com/usage';
  const cacheKey = 'gemini_quota_cache_v3';
  const positionKey = 'gemini_quota_pos_v3';
  const historyKey = 'gemini_quota_samples_v1';
  const activityKey = 'gemini_quota_activity_v1';
  const refreshInterval = 180000;
  const minute = 60000;

  const editorSelector = 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], input-area-v2 textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label]';
  const sendSelector = 'button.send-button, button[data-test-id="send-button"], button[aria-label="Send message" i], button[aria-label="发送消息"], button[aria-label="傳送訊息"], button[aria-label="发送"], button[aria-label="Send" i]';
  const stopSelector = 'button.stop-button, button[data-test-id="stop-button"], button[data-test-id="stop-response-button"], button[aria-label^="Stop response" i], button[aria-label^="Stop generating" i], button[aria-label^="停止生成"], button[aria-label^="停止回覆"], button[aria-label^="停止回复"]';
  const modelSelector = 'bard-mode-switcher button, model-switcher button, button[data-test-id*="model-picker"], button[data-test-id*="model-switcher"], button[data-test-id*="mode-switcher"], button[aria-label*="mode selector" i], button[aria-label*="模式选择器"], button[aria-label*="模式選擇器"]';
  const effortSelector = 'thinking-level-switcher button, button[data-test-id*="thinking-level"], button[data-test-id*="thinking-effort"], button[aria-label*="thinking level" i], button[aria-label*="思考强度"], button[aria-label*="思考程度"], button[aria-label*="思考等级"], button[aria-label*="思考层级"]';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
  }

  function parseQuota(text) {
    const sections = [...text.matchAll(/当前用量|目前用量|每[周週]限[额額]|Current usage|Weekly limit/gi)];
    const data = {};
    for (const [index, heading] of sections.entries()) {
      const body = text.slice(heading.index + heading[0].length, sections[index + 1]?.index);
      const percentage = body.match(/已使用\s*(\d+(?:[.,]\d+)?)\s*[%％]|(\d+(?:[.,]\d+)?)\s*%\s*used/i);
      if (!percentage) continue;
      const reset = body.match(/(?:重[置設][时時][间間]|Reset time|Resets?(?: on| at)?)\s*[：:]?\s*([^\r\n]+)/i);
      const prefix = /每|weekly/i.test(heading[0]) ? 'weekly' : 'current';
      data[`${prefix}Pct`] = `${percentage[1] || percentage[2]}%`;
      data[`${prefix}Reset`] = reset?.[1].trim() || '';
    }
    return data.currentPct || data.weeklyPct ? data : null;
  }

  function resetTime(text, reference, allowClockOnly = false) {
    const normalized = (text || '').normalize('NFKC');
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
    const first = parseFloat(before[pct]?.replace(',', '.'));
    const last = parseFloat(after[pct]?.replace(',', '.'));
    if (!Number.isFinite(first) || !Number.isFinite(last) || first > 100 || last > 100 || last < first) return null;
    const previousReset = resetTime(before[reset], before.timestamp, prefix === 'current');
    const nextReset = resetTime(after[reset], after.timestamp, prefix === 'current');
    if (previousReset && nextReset && +previousReset !== +nextReset) return null;
    if (previousReset && previousReset <= after.timestamp) return null;
    if ((!previousReset || !nextReset) && (before[reset] || '') !== (after[reset] || '') && (first !== 0 || before[reset])) return null;
    return Math.round((last - first) * 100) / 100;
  }

  function fetchUsage() {
    return new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.src = usageUrl;
      frame.title = 'Gemini 用量同步';
      frame.tabIndex = -1;
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;visibility:hidden;pointer-events:none;border:0';
      let partial;

      function finish(data, message) {
        clearTimeout(timeout);
        clearInterval(poll);
        frame.remove();
        if (data) resolve({ ...data, timestamp: Date.now() });
        else reject(new Error(message));
      }

      const poll = setInterval(() => {
        const body = frame.contentDocument?.body;
        const data = body && parseQuota(body.innerText || body.textContent);
        if (!data) return;
        partial = { ...partial, ...data };
        if (partial.currentPct && partial.weeklyPct && partial.currentReset && partial.weeklyReset) {
          finish(partial);
        }
      }, 500);
      const timeout = setTimeout(() => finish(partial, '无法读取用量，请确认已登录且官方用量页可用'), 15000);
      document.body.append(frame);
    });
  }

  const host = document.createElement('div');
  host.id = 'gemini-quota-monitor';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host { all: initial; position: fixed; top: 14px; right: clamp(12px, 12vw, 140px);
      z-index: 99999; color: #e8eaed; font: 12px/1.5 "Google Sans", "Segoe UI", sans-serif;
      max-width: calc(100vw - 16px); user-select: none; }
    button, a { font: inherit; color: inherit; }
    #pill { padding: 4px 9px; border-radius: 999px; cursor: grab; touch-action: none; max-width: 100%; white-space: nowrap; }
    #pill:active { cursor: grabbing; }
    #pill, #panel { background: #202124; border: 1px solid #585b60; box-shadow: 0 4px 16px #0005; }
    #detail { position: absolute; right: 0; top: 100%; padding-top: 7px;
      min-width: min(198px, calc(100vw - 16px)); max-width: calc(100vw - 16px); width: max-content; display: none; }
    :host(:hover) #detail, :host(:focus-within) #detail { display: block; }
    #panel { padding: 8px 10px; border-radius: 10px; }
    .row { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; }
    .row + .row { margin-top: 4px; }
    .heading { display: flex; justify-content: space-between; gap: 5px; font-weight: 600; }
    .reset { color: #bdc1c6; }
    .remaining { color: #fdd663; grid-column: 2; font-size: 11px; }
    .actions { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
    #status { background: none; border: 0; padding: 0; text-align: left; color: #8ab4f8; cursor: pointer; }
    #status[data-error] { color: #f28b82; }
    a { color: #bdc1c6; }
    details { margin-top: 6px; }
    summary { cursor: pointer; color: #8ab4f8; }
    #sample-state { color: #bdc1c6; font-size: 11px; max-width: 240px; margin: 4px 0; }
    .table-scroll { max-height: 180px; overflow: auto; }
    table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
    th, td { border-top: 1px solid #414448; padding: 3px 4px; text-align: right; }
    th:first-child { text-align: left; }
  `);
  shadow.adoptedStyleSheets = [style];
  shadow.innerHTML = `
    <button id="pill" type="button" aria-label="Gemini 用量，点击刷新">用量…</button>
    <div id="detail"><div id="panel">
      <div class="row">
        <div class="heading"><span>5h</span><span id="current-pct">—</span></div>
        <div id="current-reset" class="reset">待定</div>
        <div id="current-left" class="remaining"></div>
      </div>
      <div class="row">
        <div class="heading"><span>周</span><span id="weekly-pct">—</span></div>
        <div id="weekly-reset" class="reset">待定</div>
        <div id="weekly-left" class="remaining"></div>
      </div>
      <div class="actions"><button id="status" type="button" aria-live="polite">刷新</button>
        <a href="${usageUrl}" target="_blank" rel="noopener noreferrer">用量页 ↗</a></div>
      <details id="stats"><summary>每轮用量</summary>
        <div id="sample-state"></div>
        <div class="table-scroll"><table hidden><thead><tr>
          <th scope="col">模型 · 思考</th><th scope="col">5h 均值</th><th scope="col">周均值</th><th scope="col">轮</th>
        </tr></thead><tbody></tbody></table></div>
      </details>
    </div></div>`;

  const pill = shadow.getElementById('pill');
  const detail = shadow.getElementById('detail');
  const status = shadow.getElementById('status');
  const stats = shadow.getElementById('stats');
  const table = stats.querySelector('table');
  const sampleState = shadow.getElementById('sample-state');
  const rows = ['current', 'weekly'].map((prefix) => ({
    prefix,
    pct: shadow.getElementById(`${prefix}-pct`),
    reset: shadow.getElementById(`${prefix}-reset`),
    remaining: shadow.getElementById(`${prefix}-left`),
  }));
  const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dateClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let latest = read(cacheKey);
  let baseline;
  let refreshing;
  let requestStarted = 0;
  let sampleMessage = '';

  function renderStats() {
    const samples = read(historyKey) || [];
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
        const cell = row.insertCell();
        cell.textContent = average(group, field, cell);
      }
      row.insertCell().textContent = group.length;
      rows.push(row);
    }
    table.tBodies[0].replaceChildren(...rows);
    table.hidden = !rows.length;
    sampleState.textContent = sampleMessage || (rows.length ? 'pp = 百分点 · 0 表示未观察到上涨' : '发送消息后自动采样。');
    alignDetail();
  }

  function position(left, top) {
    host.style.right = 'auto';
    host.style.left = `${Math.max(8, Math.min(innerWidth - pill.offsetWidth - 8, left))}px`;
    host.style.top = `${Math.max(8, Math.min(innerHeight - pill.offsetHeight - 8, top))}px`;
    alignDetail();
  }

  function alignDetail() {
    const rect = host.getBoundingClientRect();
    const width = detail.offsetWidth || 198;
    const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8));
    detail.style.left = `${left - rect.left}px`;
    const height = detail.offsetHeight || 130;
    const above = rect.bottom > innerHeight - height && rect.top > height;
    detail.style.top = above ? 'auto' : '100%';
    detail.style.bottom = above ? '100%' : 'auto';
    detail.style.paddingTop = above ? '0' : '7px';
    detail.style.paddingBottom = above ? '7px' : '0';
  }

  function render() {
    if (!latest) return;
    const current = resetTime(latest.currentReset, latest.timestamp, true);
    const weekly = resetTime(latest.weeklyReset, latest.timestamp);
    const currentLabel = current ? clock.format(current) : '';
    const weeklyLabel = shortCountdown(weekly);
    pill.textContent = `5h ${latest.currentPct || '—'}${currentLabel ? ` · ${currentLabel}` : ''}｜周 ${latest.weeklyPct || '—'}${weeklyLabel}`;
    for (const { prefix, pct, reset, remaining } of rows) {
      const value = latest[`${prefix}Pct`];
      const amount = parseFloat(value?.replace(',', '.'));
      const target = prefix === 'current' ? current : weekly;
      const left = countdown(target);
      pct.textContent = value || '—';
      pct.style.color = amount >= 90 ? '#f28b82' : amount >= 70 ? '#fdd663' : value ? '#81c995' : '#bdc1c6';
      const label = target ? dateClock.format(target) : latest[`${prefix}Reset`];
      reset.textContent = label || '待定';
      remaining.textContent = left.startsWith('已到') || !left ? left : `剩余 ${left}`;
    }
    const rect = host.getBoundingClientRect();
    if (host.style.left) position(rect.left, rect.top);
    else alignDetail();
  }

  function refresh() {
    if (refreshing || !host.isConnected) return refreshing;
    requestStarted = Date.now();
    const activity = read(activityKey);
    status.removeAttribute('data-error');
    status.textContent = '同步中…';
    refreshing = fetchUsage().then((data) => {
      latest = data;
      if (activity === read(activityKey)) baseline = { snapshot: data, activity };
      save(cacheKey, data);
      render();
      status.textContent = `↻ ${clock.format(data.timestamp)}`;
      status.title = '点击刷新';
      return data;
    }).catch((error) => {
      if (!latest) pill.textContent = '用量不可用 ↻';
      status.setAttribute('data-error', '');
      status.textContent = '重试';
      status.title = error.message;
      return null;
    }).finally(() => { refreshing = null; });
    return refreshing;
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
    position(left, top);
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    if (moved) {
      const { left, top } = host.getBoundingClientRect();
      save(positionKey, { left, top });
    }
  }
  pill.addEventListener('pointerup', endDrag);
  pill.addEventListener('pointercancel', endDrag);
  pill.addEventListener('click', (event) => {
    if (!moved || event.detail === 0) refresh();
    moved = false;
  });
  status.addEventListener('click', refresh);
  stats.addEventListener('toggle', renderStats);
  host.addEventListener('pointerenter', alignDetail);
  host.addEventListener('focusin', alignDetail);
  new ResizeObserver(alignDetail).observe(detail);
  addEventListener('resize', () => {
    const { left, top } = host.getBoundingClientRect();
    if (host.style.left) position(left, top);
    else alignDetail();
  });

  document.body.append(host);
  const saved = read(positionKey);
  if (Number.isFinite(saved?.left) && Number.isFinite(saved?.top)) position(saved.left, saved.top);
  render();
  refresh();

  const regainVisibility = () => {
    if (document.hidden) return;
    render();
    if (Date.now() - requestStarted >= refreshInterval) refresh();
  };
  setInterval(regainVisibility, minute);
  document.addEventListener('visibilitychange', regainVisibility);

  let turn;
  let observedGeneration = Boolean(visible(stopSelector));

  function message(text) {
    sampleMessage = text;
    if (stats.open) renderStats();
  }

  function prepare(event) {
    if (!event.target.closest?.(editorSelector) || turn || observedGeneration) return;
    if (!baseline || Date.now() - baseline.snapshot.timestamp > minute || baseline.activity !== read(activityKey)) {
      refresh();
    }
  }

  function startTurn(editor) {
    if (observedGeneration || turn?.started && !turn.finished) return;
    const overlapping = Boolean(turn?.finished);
    if (turn?.timer) clearTimeout(turn.timer);
    const candidate = {
      configuration: configuration(editor),
      before: !overlapping && baseline?.activity === read(activityKey) && Date.now() - baseline?.snapshot.timestamp <= 90_000 ? baseline.snapshot : null,
    };
    turn = candidate;
    candidate.timer = setTimeout(() => {
      if (turn === candidate && !candidate.started) {
        turn = null;
        refresh();
      }
    }, 4000);
  }

  async function finishTurn(candidate) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    for (let attempt = 0; attempt < 3; attempt++) {
      if (turn !== candidate || candidate.token !== read(activityKey)) return;
      if (refreshing) await refreshing;
      if (turn !== candidate || candidate.token !== read(activityKey)) return;
      const after = await refresh();
      if (turn !== candidate || candidate.token !== read(activityKey)) return;
      const current = after && measuredDelta(candidate.before, after, 'current');
      const weekly = after && measuredDelta(candidate.before, after, 'weekly');
      if ((current > 0 || weekly > 0) || (attempt === 2 && (current !== null || weekly !== null))) {
        await navigator.locks.request(historyKey, () => {
          if (turn !== candidate || candidate.token !== read(activityKey)) return;
          const samples = read(historyKey) || [];
          samples.push({ ...candidate.configuration, current, weekly });
          save(historyKey, samples.slice(-500));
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
    if (generating === observedGeneration) return;
    observedGeneration = generating;
    if (generating) {
      const previousActivity = read(activityKey);
      const token = crypto.randomUUID();
      save(activityKey, token);
      if (!turn || turn.finished) {
        turn = null;
        return;
      }
      clearTimeout(turn.timer);
      turn.started = true;
      turn.token = token;
      if (!turn.before || baseline?.activity !== previousActivity) turn.before = null;
      message(turn.before ? '正在采样…' : '本轮缺少发送前读数，等待下一轮。');
      return;
    }
    const candidate = turn;
    if (!candidate?.started || candidate.finished) return;
    candidate.finished = true;
    if (!candidate.before) {
      turn = null;
      refresh();
      return;
    }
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
  addEventListener('storage', (event) => {
    if (event.key === historyKey && stats.open) renderStats();
    if (event.key === activityKey && turn?.started && event.newValue !== JSON.stringify(turn.token)) {
      turn = null;
      message('检测到另一标签页发送，本轮已跳过。');
    }
  });
  const observer = new MutationObserver(() => {
    if (!host.isConnected && document.body) document.body.append(host);
    observeTurn();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-label', 'style'] });
})();
