(() => {
  'use strict';

  const usagePath = /^\/(?:u\/([0-9]+)\/)?usage\/?$/;
  function runtimeId() {
    try { return globalThis.chrome?.runtime?.id; } catch { return undefined; }
  }
  const extensionId = runtimeId();
  if (!extensionId || self !== top || usagePath.test(location.pathname)) return;
  const version = chrome.runtime.getManifest().version;
  const existingRoots = document.querySelectorAll('#gemini-quota-monitor, #gemini-usage-pill-root');
  for (const existing of existingRoots) {
    if (existing.id === 'gemini-quota-monitor' && !existing.dataset.release) return;
    if (!existing.dispatchEvent(new CustomEvent('gqm:probe', { cancelable: true, detail: version }))) return;
    existing.dispatchEvent(new Event('gqm:dispose'));
    existing.remove();
  }

  const settingsKey = 'gemini_quota_settings_v1';
  const positionKey = 'gemini_quota_pos_v3';
  const minute = 60000;
  const day = 1440 * minute;
  const turnHistoryLimit = 500;
  const switchHistoryLimit = 30;
  const messageHistoryLimit = 50;
  const quotaPrefix = 'gqm:quota:';
  const syncSettingsKey = 'gqm:settings';
  const syncPositionKey = 'gqm:position';
  const badgeKey = 'gqm:badge-enabled';
  const modelLockKey = 'gqm:model-lock';
  const modelCatalogKey = 'gqm:model-catalog';
  const lifecycle = new AbortController();
  const listener = { signal: lifecycle.signal };
  function alive() {
    if (lifecycle.signal.aborted) return false;
    if (runtimeId() === extensionId) return true;
    dispose();
    return false;
  }

  function guarded(callback) {
    return (...args) => { if (alive()) return callback(...args); };
  }

  function listen(target, event, callback, options) {
    target?.addEventListener(event, guarded(callback), { ...listener, ...options });
  }

  function pause(ms) {
    return new Promise((resolve) => {
      const signal = lifecycle.signal;
      if (signal.aborted) { resolve(); return; }
      const timer = setTimeout(() => { alive(); finish(); }, ms);
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish, { once: true });
    });
  }
  const intervals = [1, 3, 5, 10];

  const editorSelector = 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], input-area-v2 textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label]';
  const sendSelector = 'button.send-button, button[data-test-id="send-button"], button[aria-label="Send message" i], button[aria-label="发送消息"], button[aria-label="傳送訊息"], button[aria-label="发送"], button[aria-label="Send" i]';
  const stopSelector = 'button.stop-button, input-area-v2 button.stop, button[data-test-id="stop-button"], button[data-test-id="stop-response-button"], button[aria-label^="Stop response" i], button[aria-label^="Stop generating" i], button[aria-label^="停止回答"], button[aria-label^="停止生成"], button[aria-label^="停止回覆"], button[aria-label^="停止回复"], button[aria-label^="停止回應"]';
  const querySelector = 'user-query, [data-turn="user"], [data-message-author="user"]';
  const replySelector = 'model-response, [data-turn="model"], [data-message-author="assistant"]';
  const completedSelector = '.response-footer.complete, button[aria-label="Good response" i], button[aria-label="Bad response" i], button[aria-label="好的回答"], button[aria-label="不好的回答"], button[aria-label="不错的回答"]';
  const modelSelector = 'bard-mode-switcher button, model-switcher button, button[data-test-id*="model-picker"], button[data-test-id*="model-switcher"], button[data-test-id*="mode-switcher"], button[aria-label*="mode selector" i], button[aria-label*="模式选择器"], button[aria-label*="模式選擇器"]';
  const effortSelector = 'thinking-level-switcher button, button[data-test-id*="thinking-level"], button[data-test-id*="thinking-effort"], button[aria-label*="thinking level" i], button[aria-label*="思考强度"], button[aria-label*="思考程度"], button[aria-label*="思考等级"], button[aria-label*="思考层级"]';
  const chatPath = /^\/(?:u\/\d+\/)?app(?:\/[^/]+)?\/?$/;
  const freshChatPath = /^\/(?:u\/\d+\/)?app\/?$/;
  const pickerMenu = '[role="menu"], [role="listbox"], .mat-mdc-menu-panel, .cdk-overlay-pane:has(.mat-mdc-menu-item, [role^="menuitem"]), [data-test-id*="model-menu"], [data-test-id*="thinking-menu"]';
  const menuOption = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], mat-option, .mat-mdc-menu-item, [data-model-name], button';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
  }

  function accountOf(url) {
    const id = url.pathname.match(/^\/u\/([0-9]+)(?:\/|$)/)?.[1] ?? url.searchParams.get('authuser');
    return /^\d+$/.test(id || '') ? id.replace(/^0+(?=\d)/, '') : '0';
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
      quotaKey: `${quotaPrefix}${account}`,
      historyKey: `gemini_quota_samples_v1${suffix}`,
      messageLogKey: `gqm:message-log:${account}`,
      activityKey: `gemini_quota_activity_v1${suffix}`,
    };
  }

  function settings(stored = read(settingsKey)) {
    return { enabled: stored?.enabled !== false, afterSend: stored?.afterSend !== false, notifications: stored?.notifications === true, minutes: intervals.includes(stored?.minutes) ? stored.minutes : 3 };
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

  function publicQuota(data) {
    if (!validSnapshot(data)) return null;
    const timestamp = data.timestamp;
    return Object.freeze({
      currentUsed: percentage(data.currentPct), weeklyUsed: percentage(data.weeklyPct),
      currentResetAt: resetTime(data.currentReset, timestamp, true)?.getTime() ?? null,
      weeklyResetAt: resetTime(data.weeklyReset, timestamp)?.getTime() ?? null,
      timestamp,
    });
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
    const versioned = text.match(/(?:Gemini\s*)?(\d+(?:\.\d+)?\s+(?:Helium|Hydrogen|Neon|Carbon|Flash(?:[- ]Lite)?|Pro))\b/i);
    if (versioned) return versioned[1];
    const match = text.match(/\b(Helium|Hydrogen|Neon|Carbon|Flash[- ]Lite|Flash|Pro|Fast|Thinking|Auto)\b|自动(?:选择)?|自動(?:選擇)?|快速(?:模式)?|思考(?:模式)?/i);
    if (!match) return '';
    return { fast: '快速', thinking: '思考', auto: '自动', '自動': '自动', '自動選擇': '自动', '自动选择': '自动', '快速模式': '快速', '思考模式': '思考' }[match[0].toLowerCase()] || match[0];
  }

  function effortName(text) {
    const match = text.match(/\b(Minimal|Low|Medium|High|Standard|Extended|Deep)\b|(?:低|中|高)(?:强度|強度|档|檔)?|标准|標準|扩展|延伸|深度/i);
    if (!match) return '';
    const names = { minimal: '最低', low: '低', medium: '中', high: '高', standard: '标准', extended: '扩展', deep: '深度', '標準': '标准', '延伸': '扩展' };
    return names[match[0].toLowerCase()] || match[0][0];
  }

  function controlEffort(control) {
    const level = controlLabel(control).match(/(?:^|[\s:：·(（])((?:低|中|高)(?:强度|強度|档|檔)?|最低|标准|標準|扩展|延伸|深度|Minimal|Low|Medium|High|Standard|Extended|Deep)(?=$|[\s·)）])/i)?.[1];
    return level === '最低' ? level : effortName(level || '');
  }

  let chosenEffort;

  function modelControl(editor) {
    const composer = editor?.closest('input-area-v2, input-area, .input-area-container, .input-area, form');
    const fallback = composer && [...composer.querySelectorAll('button[aria-haspopup="menu"], button[aria-haspopup="true"]')]
      .find((button) => button.getClientRects().length && modelName(controlLabel(button)));
    return visible(modelSelector) || fallback;
  }

  function effortControl() {
    return [...document.querySelectorAll(effortSelector)]
      .find((button) => !button.closest(pickerMenu) && button.getClientRects().length && getComputedStyle(button).visibility === 'visible');
  }

  function configuration(editor, { observedOnly = false } = {}) {
    const control = modelControl(editor);
    const label = controlLabel(control);
    const model = modelName(label) || optionModel(control) || catalog.find((name) => label.toLowerCase().includes(name.toLowerCase())) || '未识别';
    const explicitEffort = controlEffort(effortControl()) || controlEffort(control);
    const remembered = chosenEffort?.model === modelKey(model) && chosenEffort.path === location.pathname ? chosenEffort.effort : '';
    const liveEffort = model === '自动' || model === '未识别' ? '' : selectedMenuEffort();
    if (liveEffort) chosenEffort = { model: modelKey(model), effort: liveEffort, path: location.pathname };
    const observedEffort = liveEffort || explicitEffort;
    const effort = model === '自动' ? '自动' : observedEffort || (!observedOnly && remembered) || '未识别';
    return { model, effort };
  }

  let modelLock = { model: '', effort: '' };
  let modelRun = 0;
  let modelLockStatus = '等待新对话';
  let catalog = [];
  let catalogReady = false;
  let chatUrl = location.pathname;

  function lockSettings(value) {
    return { model: typeof value?.model === 'string' ? value.model.trim().slice(0, 64) : '',
      effort: ['低', '中', '高'].includes(value?.effort) ? value.effort : '' };
  }

  function modelKey(label) {
    return label.trim().toLowerCase().replace(/^(?:gemini\s+)?\d+(?:\.\d+)?\s+(?=helium$|hydrogen$|neon$|carbon$)/, '');
  }

  function optionModel(node) {
    if (!node) return '';
    const explicit = node.getAttribute('data-model-name') || node.querySelector('[data-model-name]')?.getAttribute('data-model-name');
    const label = (explicit || node.getAttribute('aria-label') || node.innerText || '').trim();
    const line = label.split('\n')[0].trim().replace(/\s+(?:·\s*)?(?:低|中|高|low|medium|high)$/i, '');
    if (!line) return '';
    return modelName(line) || (explicit && explicit.length <= 64 ? explicit : /^Gemini [A-Za-z0-9][A-Za-z0-9 .+-]{1,50}$/.test(line) ? line : modelName(node.innerText || label));
  }

  function optionEffort(node) {
    for (const label of [node.querySelector('gem-menu-item-content .label')?.textContent || '',
      node.getAttribute('aria-label') || '', ...(node.innerText || '').split('\n')]) {
      const line = label.trim().replace(/^(?:[✓✔]|check(?:_small|_circle)?\b|done\b)\s*/i, '')
        .replace(/^(?:思考(?:等级|等級|级别|級別|强度|強度|层级|層級|程度)|Thinking (?:level|effort))\s*[:：]?\s*/i, '');
      const level = line.match(/^(?:低|中|高)(?=$|[\s·（(：:]|强度|強度|档|檔|快速|深度适中|超级详尽)|^(?:Low|Medium|High)(?=$|[\s·(:])/i)?.[0];
      if (level) return effortName(level);
    }
    return '';
  }

  function selectedMenuEffort(menus = defaultPickerMenus()) {
    const choices = optionsIn(menus).filter(optionEffort);
    if (new Set(choices.map(optionEffort)).size < 2) return '';
    const checked = choices.filter((option) => option.hasAttribute('aria-checked'));
    const selected = checked.length ? checked.filter((option) => option.getAttribute('aria-checked') === 'true') :
      choices.filter((option) => option.matches('[aria-selected="true"], [data-selected="true"], .mdc-list-item--selected') ||
      [...option.querySelectorAll('mat-icon, [data-mat-icon-name]')].some((icon) => icon.getClientRects().length &&
        getComputedStyle(icon).visibility === 'visible' &&
        /^(?:check(?:_small|_circle)?|done|[✓✔])$/i.test(icon.getAttribute('data-mat-icon-name') || icon.textContent.trim())));
    const levels = new Set(selected.map(optionEffort));
    return levels.size === 1 ? levels.values().next().value : '';
  }

  function visibleMenus() {
    return [...document.querySelectorAll(pickerMenu)].filter((node) => !node.closest('gem-menu[data-visible="false"]') &&
      node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
  }

  function ownedMenus(control) {
    const ids = (control?.getAttribute('aria-controls') || control?.getAttribute('aria-owns') || '').split(/\s+/).filter(Boolean);
    return visibleMenus().filter((node) => ids.includes(node.id));
  }

  function defaultPickerMenus() {
    const menus = [...ownedMenus(modelControl(visible(editorSelector))), ...ownedMenus(effortControl())];
    return [...menus, ...ownedMenus(thinkingTrigger(menus))];
  }

  function optionsIn(menus) {
    const candidates = menus.flatMap((node) => [...node.querySelectorAll(menuOption)]);
    return [...new Set(candidates)].filter((node) => !node.disabled && node.getAttribute('aria-disabled') !== 'true' &&
      !node.closest('gem-menu[data-visible="false"]') &&
      node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
  }

  function rememberModels(names) {
    if (!catalogReady || !alive()) return;
    const next = [...new Map([...catalog, ...names.filter(Boolean)].map((name) => [modelKey(name), name])).values()].slice(0, 40);
    if (next.join('\n') === catalog.join('\n')) return;
    catalog = next;
    void chrome.storage.local.set({ [modelCatalogKey]: next }).catch(() => {});
  }

  async function waitForModel(check, active, attempts = 7) {
    for (let poll = 0; poll < attempts && active(); poll++) {
      const result = check();
      if (result) return result;
      await pause(100);
    }
    return null;
  }

  async function openPicker(control, active, ready) {
    if (!control || !active()) return [];
    const previous = visibleMenus();
    const menus = () => {
      const owned = ownedMenus(control);
      if (owned.length || control.hasAttribute('aria-controls') || control.hasAttribute('aria-owns')) return owned;
      return visibleMenus().filter((node) => !previous.includes(node));
    };
    if (!menus().length && control.getAttribute('aria-expanded') !== 'true') control.click();
    return (await waitForModel(() => {
      const current = menus();
      return ready(current) ? current : null;
    }, active)) || menus();
  }

  function thinkingTrigger(menus) {
    return optionsIn(menus).find((node) => node.matches('gem-menu-item[value="thinking_level"]') ||
      /^(?:思考(?:等级|等級|级别|級別|强度|強度|层级|層級|程度)|Thinking (?:level|effort))(?:\s|[:：]|$)/i.test(controlLabel(node)));
  }

  async function openThinkingMenu(trigger, menus, active, ready) {
    const previous = visibleMenus();
    const choices = () => {
      if (trigger.hasAttribute('aria-controls') || trigger.hasAttribute('aria-owns')) return ownedMenus(trigger);
      return visibleMenus().filter((menu) => menus.includes(menu) || !previous.includes(menu));
    };
    const loaded = () => ready(choices());
    const clickFirst = trigger.matches('gem-menu-item[aria-haspopup="true"]');
    const hover = () => trigger.dispatchEvent(new MouseEvent('mouseenter', { view: window }));
    if (!ownedMenus(trigger).length && trigger.getAttribute('aria-expanded') !== 'true') {
      if (clickFirst) trigger.click();
      else hover();
    }
    if (await waitForModel(loaded, active, 12)) return choices();
    if (!active() || !trigger.isConnected || trigger.getAttribute('aria-expanded') === 'true' ||
      optionsIn(choices()).some(optionEffort)) return [];
    if (clickFirst) hover();
    else trigger.click();
    return await waitForModel(loaded, active) ? choices() : [];
  }

  function requestModelLock() {
    const initialPath = location.pathname;
    if (!modelLock.model || !chatPath.test(initialPath)) return;
    const run = ++modelRun;
    const target = modelLock;
    modelLockStatus = '等待模型菜单';
    const active = () => alive() && run === modelRun && initialPath === location.pathname;
    const editor = () => visible(editorSelector);
    const targetModel = modelKey(target.model);
    const matchesTargetModel = (model) => model === targetModel || (targetModel === 'hydrogen' && model === 'helium');
    const matchesModel = () => matchesTargetModel(modelKey(configuration(editor()).model));
    const matches = () => {
      const selected = configuration(editor(), { observedOnly: true });
      return matchesTargetModel(modelKey(selected.model)) && (!target.effort || selected.effort === target.effort);
    };
    const modelOption = (menus) => {
      const options = optionsIn(menus);
      return options.find((node) => modelKey(optionModel(node)) === targetModel) ||
        options.find((node) => matchesTargetModel(modelKey(optionModel(node))));
    };
    const effortOption = (menus) => optionsIn(menus).find((node) => optionEffort(node) === target.effort);
    const attempt = async () => {
      const picker = await waitForModel(() => modelControl(editor()), active);
      if (!picker || !active() || visible(stopSelector) || picker.getAttribute('aria-expanded') === 'true' ||
        effortControl()?.getAttribute('aria-expanded') === 'true') return false;
      if (matches()) {
        modelLockStatus = target.effort ? `已确认：${target.effort}` : '已确认默认模型';
        return true;
      }
      if (!matchesModel()) {
        const menus = await openPicker(picker, active, modelOption);
        if (!active()) return;
        rememberModels(optionsIn(menus).map(optionModel));
        const model = modelOption(menus);
        if (!model) {
          if (picker.getAttribute('aria-expanded') === 'true') picker.click();
          return false;
        }
        model.click();
        const changed = await waitForModel(() => matchesModel() || effortOption(defaultPickerMenus()), active);
        if (!changed || !active()) return;
        if (!target.effort && picker.getAttribute('aria-expanded') === 'true' &&
          ownedMenus(picker).some((menu) => optionsIn([menu]).some(optionEffort))) picker.click();
      }
      if (!active()) return false;
      if (!target.effort || matches()) {
        if (!matchesModel()) return false;
        modelLockStatus = target.effort ? `已确认：${target.effort}` : '已确认默认模型';
        return true;
      }
      const ready = (menus) => effortOption(menus) || thinkingTrigger(menus);
      let menus = defaultPickerMenus();
      if (menus.length) {
        menus = (await waitForModel(() => {
          const current = defaultPickerMenus();
          return ready(current) ? current : null;
        }, active)) || visibleMenus();
      }
      const control = effortControl() || modelControl(editor());
      if (!menus.length) menus = await openPicker(control, active, ready);
      if (!active()) return;
      if (!effortOption(menus) && !optionsIn(menus).some(optionEffort)) {
        const trigger = thinkingTrigger(menus) || modelOption(menus);
        if (trigger) menus = await openThinkingMenu(trigger, menus, active, effortOption);
      }
      const choice = effortOption(menus);
      if (!active()) return;
      if (!choice) {
        modelLockStatus = '未找到目标思考档位';
        if (control?.getAttribute('aria-expanded') === 'true') control.click();
        return false;
      }
      if (selectedMenuEffort(menus) !== target.effort) {
        (choice.querySelector('gem-menu-item-content .label') || choice).click();
      }
      await pause(450);
      if (!active()) return false;
      let confirmed = matches();
      if (!confirmed && active()) {
        // Gemini can close the menu without showing the level on the composer button.
        const currentControl = effortControl() || modelControl(editor());
        const reopened = await openPicker(currentControl, active, ready);
        if (active()) {
          const trigger = thinkingTrigger(reopened);
          const choices = !effortOption(reopened) && trigger ? await openThinkingMenu(trigger, reopened, active, effortOption) : reopened;
          confirmed = active() && matchesModel() && selectedMenuEffort(choices) === target.effort;
          if (active() && currentControl?.getAttribute('aria-expanded') === 'true') currentControl.click();
        }
      }
      if (active() && control?.getAttribute('aria-expanded') === 'true') control.click();
      if (confirmed && active()) {
        chosenEffort = { model: modelKey(configuration(editor()).model), effort: target.effort, path: initialPath };
      }
      modelLockStatus = confirmed ? `已确认：${target.effort}` : 'Gemini 未确认目标思考档位';
      return confirmed;
    };
    void (async () => {
      await pause(650);
      let reconciled = false;
      for (let retry = 0; retry < 3 && active(); retry++) {
        const applied = await attempt();
        if (!active() || retry === 2) return;
        if (!applied) {
          await pause(400);
          continue;
        }
        if (reconciled || !target.effort) return;
        reconciled = true;
        const verifiedControl = modelControl(editor());
        await pause(1500);
        if (!active()) return;
        const currentControl = modelControl(editor());
        const explicitEffort = controlEffort(effortControl()) || controlEffort(currentControl);
        if (currentControl === verifiedControl && matchesModel() && explicitEffort === target.effort) return;
        if (currentControl !== verifiedControl || explicitEffort && explicitEffort !== target.effort) chosenEffort = null;
      }
    })().catch(() => { /* A replaced or unsupported Gemini menu can be left to the user. */ });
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

  async function storeQuota(scope, data) {
    if (!alive()) return;
    try {
      const key = scope.quotaKey;
      const stored = (await chrome.storage.local.get(key))[key];
      if (!alive()) return;
      const previous = stored?.latest;
      if (validSnapshot(previous) && previous.timestamp >= data.timestamp) return;
      const recent = (stored?.recent || []).filter((item) => validSnapshot(item) && data.timestamp - item.timestamp < 6 * 60 * minute);
      if (!recent.length || data.timestamp - recent.at(-1).timestamp >= 5 * minute) recent.push(data);

      const date = new Date(data.timestamp);
      date.setHours(0, 0, 0, 0);
      const startOfDay = +date;
      date.setDate(date.getDate() - 6);
      const days = Object.fromEntries(Object.entries(stored?.days || {}).filter(([key]) => Number(key) >= +date));
      const delta = validSnapshot(previous) ? measuredDelta(previous, data, 'weekly') : null;
      if (delta !== null) days[startOfDay] = Math.round(((days[startOfDay] || 0) + delta) * 100) / 100;
      await chrome.storage.local.set({ [key]: { latest: data, public: publicQuota(data), recent, days } });
    } catch { /* A local snapshot still works when extension storage is unavailable. */ }
  }

  function warning(data, prefix, amount, reset) {
    if (amount === null) return 'normal';
    const left = 100 - amount;
    if (left < 10) return 'high';
    if (left < 20) return 'near';
    if (!reset || reset <= Date.now()) return 'normal';
    const recent = quotaRecords.get(account.account)?.recent || [];
    const before = recent.find((item) => data.timestamp - item.timestamp >= 10 * minute && data.timestamp - item.timestamp <= 90 * minute && measuredDelta(item, data, prefix) !== null);
    if (!before) return 'normal';
    const delta = measuredDelta(before, data, prefix);
    const rate = delta / (data.timestamp - before.timestamp);
    return delta >= 2 && rate * (reset - Date.now()) > left ? 'near' : 'normal';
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
      let structure = '';
      let hasText = false;

      function finish(data, message) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        clearInterval(poll);
        signal.removeEventListener('abort', abort);
        frame.remove();
        const diagnostic = { reason: data ? '已匹配额度' : message, structure };
        if (data) resolve({ data: { ...data, timestamp: Date.now() }, diagnostic });
        else reject(Object.assign(new Error(message), { diagnostic }));
      }

      function abort() { finish(null, '同步已取消'); }

      const poll = setInterval(guarded(() => {
        const doc = frame.contentDocument;
        if (!doc?.body || doc.URL === 'about:blank') return;
        const url = new URL(doc.URL);
        if (url.origin !== location.origin || !usagePath.test(url.pathname) || accountOf(url) !== account.account) return;
        const body = doc.body;
        const text = body.innerText || body.textContent || '';
        hasText ||= Boolean(text.trim());
        structure = diagnosticStructure(text);
        const data = parseQuota(text);
        if (!data) return;
        partial = { ...partial, ...data };
        firstReading ??= Date.now();
        if ((partial.currentPct && partial.weeklyPct && partial.currentReset && partial.weeklyReset) || Date.now() - firstReading >= 750) {
          finish(partial);
        }
      }), 250);
      const timeout = setTimeout(guarded(() => finish(partial, hasText ? '已加载，用量字段未匹配' : '用量页加载超时或无法访问')), 9000);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      else document.body.append(frame);
    });
  }

  function diagnosticStructure(text) {
    return text.split(/\r?\n/).filter((line) => /用量|额度|限额|重[置設]|使用|usage|limit|reset|used/i.test(line))
      .slice(0, 12).map((line) => line.trim()
        .replace(/https?:\/\/\S+/gi, '[链接]')
        .replace(/\S+[@＠]\S+/giu, '[邮箱]')
        .replace(/\p{N}+/gu, '#')
        .slice(0, 100)).join('\n');
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  const host = element('div');
  host.id = 'gemini-quota-monitor';
  host.dataset.release = version;
  const pill = element('button', 'gqm-pill');
  pill.type = 'button';
  pill.setAttribute('aria-label', 'Gemini 用量，点击刷新');
  const pillValues = element('span', 'gqm-values', '用量…');
  const pillModel = element('span', 'gqm-model');
  pillModel.hidden = true;
  pill.append(pillValues, pillModel);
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
    heading.append(element('span', '', name), pct);
    row.append(heading, progress, reset);
    panel.append(row);
    return { prefix, pct, reset, progress };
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
  const switchLog = element('section', 'gqm-switch-log');
  const switchState = element('div', 'gqm-sample-state');
  const switchList = element('ol', '');
  switchLog.append(element('strong', '', '切换后首轮'), switchState, switchList);
  const tableScroll = element('div', 'gqm-table-scroll');
  const table = element('table');
  table.hidden = true;
  const tableHead = element('thead');
  const tableBody = element('tbody');
  const headers = element('tr');
  for (const name of ['模型 · 思考', '平均 / 轮', '样本']) {
    const th = element('th', '', name);
    th.scope = 'col';
    headers.append(th);
  }
  tableHead.append(headers);
  table.append(tableHead, tableBody);
  tableScroll.append(table);
  stats.append(element('summary', '', '每轮用量'), sampleState, tableScroll, switchLog);
  panel.append(actions, stats);
  detail.append(panel);
  host.append(pill, detail);

  const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dateClock = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const quotaRecords = new Map();
  const accounts = element('nav', 'gqm-accounts');
  accounts.setAttribute('aria-label', '切换 Gemini 账号');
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
  let lastTurnModel;
  let pendingModelSwitch;
  function clearTurn() {
    if (turn?.timer) clearTimeout(turn.timer);
    turn = null;
  }
  let diagnostic = { reason: '尚无本次页面的同步记录', structure: '' };
  let published;
  let syncPosition;
  let lastBadge;
  let modelFrame = 0;

  function renderAccounts() {
    const ids = [...quotaRecords.keys()].sort((a, b) => Number(a) - Number(b));
    if (ids.length < 2) {
      accounts.remove();
      return;
    }
    const links = ids.map((id) => {
      const link = element('a', '', `账号 ${id}`);
      link.href = `/u/${id}/app`;
      if (id === account.account) link.setAttribute('aria-current', 'page');
      return link;
    });
    accounts.replaceChildren(...links);
    if (!accounts.isConnected) panel.append(accounts);
  }

  function updateModel() {
    modelFrame = 0;
    if (!alive()) return;
    const editor = visible(editorSelector);
    const { model, effort } = configuration(editor);
    const picker = modelControl(editor);
    if (picker && catalogReady) {
      const menus = [...new Set([...ownedMenus(picker), ...visibleMenus().filter((node) => node.matches('[data-test-id*="model-menu"]'))])];
      rememberModels([optionModel(picker), ...optionsIn(menus).map(optionModel)]);
    }
    const label = model === '未识别' ? '' : effort === '未识别' || effort === model ? model : `${model} · ${effort}`;
    if (pillModel.textContent !== label) pillModel.textContent = label;
    pillModel.hidden = fallback || !label;
    pill.setAttribute('aria-label', fallback ? '查看额度，在新标签打开' : `${pillValues.textContent}${label ? `，${label}` : ''}，点击刷新`);
    if (!drag) restorePosition();
  }

  function notifyBadge(amount, level) {
    const remaining = amount === null || host.hidden ? null : Math.ceil(100 - amount);
    const key = `${account.account}:${remaining}:${level}`;
    if (key === lastBadge || !alive()) return;
    lastBadge = key;
    chrome.runtime.sendMessage({ type: 'gqm:badge', account: account.account, remaining, level }).catch(() => { lastBadge = undefined; });
  }

  function renderStats() {
    const stored = read(account.historyKey);
    const samples = Array.isArray(stored) ? stored.filter((sample) => typeof sample?.model === 'string' && typeof sample.effort === 'string') : [];
    const groups = Map.groupBy(samples.slice(-turnHistoryLimit), ({ model, effort }) => `${model} · ${effort}`);
    const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
    function average(group, field) {
      const values = group.map((sample) => sample[field]).filter(Number.isFinite);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    }
    const quota = (label, value) => {
      const text = value === null ? '—' : label === '周' && value === 0 ? '未跳变' : `${format.format(value)}%`;
      return element('span', 'gqm-average', `${label} ${text}`);
    };
    const rows = [];
    for (const [label, group] of [...groups].sort(([left], [right]) => left.localeCompare(right, 'zh'))) {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      const current = average(group, 'current');
      const weekly = average(group, 'weekly');
      const estimates = [['current', current], ['weekly', weekly]].flatMap(([field, rate]) => {
        const used = !fallback ? percentage(latest?.[`${field}Pct`]) : null;
        return rate > 0 && used !== null ? [Math.floor((100 - used) / rate)] : [];
      });
      const cost = element('td', '');
      cost.append(quota('5h', current), quota('周', weekly));
      cost.title = '每轮平均观测增量，单位为百分点。周额度未跳变表示页面显示值未变化。';
      if (estimates.length) cost.append(element('small', 'gqm-estimate', `约剩 ${Math.min(...estimates)} 轮`));
      row.append(cost);
      row.append(element('td', '', String(group.length)));
      rows.push(row);
    }
    tableBody.replaceChildren(...rows);
    table.hidden = !rows.length;
    const switches = samples.filter((sample) => sample.switchFrom).slice(-switchHistoryLimit).reverse();
    const increment = (value) => Number.isFinite(value) ? `+${format.format(value)} 个百分点` : '—';
    const mode = (name) => name === '自动' ? '自动模式' : name;
    switchList.replaceChildren(...switches.map((sample) => {
      const item = element('li', '');
      const model = `${mode(sample.switchFrom)} → ${mode(sample.model)}`;
      const timing = sample.baselineBeforeSwitch ? ' · 基线早于切换' : '';
      item.append(element('span', '', model),
        element('small', '', `5h ${increment(sample.current)} · 周 ${sample.weekly === 0 ? '未跳变' : increment(sample.weekly)}${timing}`));
      if (Number.isFinite(sample.previousTurns)) {
        const chars = Number.isFinite(sample.previousChars) ? ` · ${format.format(sample.previousChars)} 字符` : '';
        item.append(element('small', '', `已载入 ${sample.previousTurns} 轮${chars}`));
      }
      const note = '上下文以页面中已加载的历史文本为准，字符数不含空白。';
      item.title = Number.isFinite(sample.sampledAt) ? `${dateClock.format(sample.sampledAt)} · ${note}` : note;
      return item;
    }));
    switchState.hidden = switches.length > 0;
    switchList.hidden = !switches.length;
    switchState.textContent = !preferences.enabled || !preferences.afterSend
      ? '开启自动刷新和发消息后同步即可采样。'
      : '暂无有效记录。在同一对话切换模型后发送一条消息，回复完成后记录首轮增量。';
    sampleState.textContent = sampleMessage || (rows.length ? '平均消耗以百分点计 · 剩余轮数按较紧额度估算' : '发送消息后自动采样。');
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
    const saved = syncPosition === undefined ? read(positionKey) : syncPosition;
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
    if (!alive()) return;
    const data = !fallback && validSnapshot(latest) ? latest : null;
    const stamp = data ? `${account.account}:${data.timestamp}` : '';
    if (stamp !== published) {
      published = stamp;
      window.dispatchEvent(new CustomEvent('gemini-usage-updated', { detail: publicQuota(data) }));
    }
    const current = data && resetTime(data.currentReset, data.timestamp, true);
    const weekly = data && resetTime(data.weeklyReset, data.timestamp);
    const minutesLeft = current ? (current - Date.now()) / minute : null;
    const currentLabel = minutesLeft === null ? '' : minutesLeft <= 0 ? '待同步'
      : minutesLeft < 60 ? `${Math.max(1, Math.floor(minutesLeft))}min`
      : `${Number((minutesLeft / 60).toFixed(1))}h`;
    const weeklyLabel = shortCountdown(weekly);
    if (data) {
      const currentPct = percentage(data.currentPct) === null ? '—' : data.currentPct;
      const weeklyPct = percentage(data.weeklyPct) === null ? '—' : data.weeklyPct;
      pillValues.textContent = `5h ${currentPct}${currentLabel ? ` · ${currentLabel}` : ''}｜周 ${weeklyPct}${weeklyLabel ? ` · ${weeklyLabel}` : ''}`;
    } else pillValues.textContent = fallback ? '查看额度 ↗' : '用量…';
    usageLink.href = account.usageUrl;
    let level = 'normal';
    for (const { prefix, pct, reset, progress } of rows) {
      const value = data?.[`${prefix}Pct`];
      const amount = percentage(value);
      const target = prefix === 'current' ? current : weekly;
      const left = countdown(target);
      pct.textContent = amount === null ? '—' : value;
      progress.hidden = amount === null;
      progress.value = amount ?? 0;
      const rowLevel = warning(data, prefix, amount, target);
      progress.dataset.level = rowLevel;
      if (rowLevel === 'high' || (rowLevel === 'near' && level === 'normal')) level = rowLevel;
      const rawReset = data?.[`${prefix}Reset`];
      const label = target ? dateClock.format(target) : typeof rawReset === 'string' ? rawReset : '';
      const daysLeft = target && (target - Date.now()) / day;
      const budget = prefix === 'weekly' && daysLeft > 0 && amount !== null
        ? `日均可用 ${((100 - amount) / daysLeft).toFixed(1)}%`
        : left && !left.startsWith('已到') ? `剩 ${left}` : left;
      reset.textContent = `${label ? `${label} 重置` : '重置待定'}${budget ? ` · ${budget}` : ''}`;
    }
    pill.dataset.level = level;
    if (!modelFrame) modelFrame = requestAnimationFrame(updateModel);
    notifyBadge(percentage(data?.currentPct) ?? percentage(data?.weeklyPct), level);
    syncTime.textContent = refreshing ? '同步中…' : fallback ? '暂未读取到用量' : data ? `同步于 ${clock.format(data.timestamp)}` : '等待同步';
    status.disabled = Boolean(refreshing);
    if (stats.open) renderStats();
  }

  function refresh() {
    if (!alive() || refreshing || !host.isConnected || host.hidden) return refreshing?.result;
    const scope = account;
    const controller = new AbortController();
    requestStarted = Date.now();
    const started = requestStarted;
    const activity = read(scope.activityKey);
    const load = async () => {
      if (!alive() || controller.signal.aborted) return null;
      const cached = read(scope.cacheKey);
      if (validSnapshot(cached) && cached.timestamp >= started && read(scope.activityKey) === activity) return cached;
      const { data, diagnostic: trace } = await fetchUsage(scope, controller.signal);
      if (!alive() || controller.signal.aborted) return null;
      if (scope === account) diagnostic = trace;
      save(scope.cacheKey, data);
      await storeQuota(scope, data);
      return data;
    };
    const result = navigator.locks.request(scope.cacheKey, { signal: controller.signal }, load).then((data) => {
      if (!alive() || scope !== account || !data || controller.signal.aborted) return null;
      latest = data;
      fallback = false;
      if (activity === read(scope.activityKey)) baseline = { snapshot: data, activity, started };
      return data;
    }).catch((error) => {
      if (alive() && scope === account && !controller.signal.aborted) {
        diagnostic = error.diagnostic || { reason: '同步异常', structure: '' };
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
  listen(pill, 'pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const rect = host.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top, left: rect.left, top: rect.top };
    moved = false;
    pill.setPointerCapture(event.pointerId);
  });
  listen(pill, 'pointermove', (event) => {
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
      savePosition({ right: innerWidth - rect.right, top: rect.top });
    }
  }
  listen(pill, 'pointerup', endDrag);
  listen(pill, 'pointercancel', endDrag);
  listen(pill, 'click', (event) => {
    if (!moved || event.detail === 0) {
      if (fallback) window.open(account.usageUrl, '_blank', 'noopener,noreferrer');
      else refresh();
    }
    moved = false;
  });
  listen(status, 'click', refresh);
  listen(stats, 'toggle', renderStats);
  listen(host, 'pointerenter', alignDetail);
  listen(host, 'focusin', alignDetail);
  const resizeObserver = new ResizeObserver(guarded(alignDetail));
  resizeObserver.observe(detail);
  listen(window, 'resize', restorePosition);

  function applyTheme() {
    const tokens = [document.documentElement, document.body].flatMap((node) => [node?.dataset.theme, node?.dataset.colorScheme, node?.className]).join(' ');
    let theme = tokens.match(/(?:^|\s)(?:theme-)?(light|dark)(?:-theme|-mode)?(?=\s|$)/i)?.[1].toLowerCase();
    if (!theme) {
      for (const surface of [document.body, document.documentElement]) {
        if (!surface) continue;
        const [r, g, b, a] = getComputedStyle(surface).backgroundColor.match(/[\d.]+/g)?.map(Number) || [];
        if (Number.isFinite(b) && (a ?? 1) > 0.9) {
          const linear = (channel) => channel <= 10.31475 ? channel / 3294.6 : ((channel / 255 + 0.055) / 1.055) ** 2.4;
          theme = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) < 0.22 ? 'dark' : 'light';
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
    latest = freshest(read(next.cacheKey), quotaRecords.get(next.account)?.latest);
    baseline = null;
    fallback = false;
    clearTurn();
    sampleMessage = '';
    diagnostic = { reason: '账号已切换，等待同步', structure: '' };
    chosenEffort = null;
    lastTurnModel = pendingModelSwitch = null;
    requestStarted = 0;
    render();
    renderAccounts();
    if (stats.open) renderStats();
    if (!host.hidden && preferences.enabled) refresh();
  }

  function schedulePolling() {
    clearInterval(pollTimer);
    if (!preferences.enabled) return;
    pollTimer = setInterval(guarded(pollIfDue), preferences.minutes * minute);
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
    if (!preferences.enabled || !preferences.afterSend || host.hidden || !event.target.closest?.(editorSelector) || turn || observedGeneration) return;
    if (!baseline || Date.now() - baseline.snapshot.timestamp > minute || baseline.activity !== read(account.activityKey)) {
      refresh();
    }
  }

  function trackableModel(model) {
    return Boolean(model && model !== '未识别');
  }

  function loadedContextSize() {
    const messages = `${querySelector}, ${replySelector}`;
    const ignored = 'button, [role="button"], textarea, [contenteditable], [hidden], [aria-hidden="true"], script, style, svg, mat-icon, .response-footer';
    let previousTurns = 0;
    let previousChars = 0;
    for (const message of document.querySelectorAll(messages)) {
      if (message.parentElement?.closest(messages) || message.closest('#gemini-quota-monitor, [hidden], [aria-hidden="true"]')) continue;
      if (message.matches(querySelector)) previousTurns++;
      const text = document.createTreeWalker(message, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return node.matches(ignored) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      });
      while (text.nextNode()) {
        previousChars += countTextCharacters(text.currentNode.data);
      }
    }
    return { previousTurns, previousChars };
  }

  function excerpt(value, limit) {
    const characters = [...(value || '').replace(/\s+/g, ' ').trim().slice(0, limit * 2)];
    return characters.length <= limit ? characters.join('') : characters.slice(0, limit - 1).join('') + '…';
  }

  function countTextCharacters(text) {
    let size = 0;
    for (const character of (text || '').replace(/\s/g, '')) size++;
    return size;
  }

  function chatTitle() {
    const path = location.pathname.replace(/\/$/, '');
    const link = [...document.querySelectorAll('a[href*="/app/"]')].find((node) =>
      node.origin === location.origin && node.pathname.replace(/\/$/, '') === path && !node.closest('#gemini-quota-monitor'));
    const listing = link?.querySelector('.conversation-title, [data-test-id="conversation-title"]');
    const title = listing?.textContent || link?.getAttribute('title') || link?.textContent || document.title;
    return /^(?:Google\s+)?Gemini$/i.test(title.trim()) ? '' : excerpt(title, 80);
  }

  function recordRecentMessage(scope, candidate, delta) {
    const key = scope.messageLogKey;
    return navigator.locks.request(key, async () => {
      if (!alive()) return;
      const stored = (await chrome.storage.local.get(key))[key];
      if (!alive()) return;
      const records = Array.isArray(stored) ? stored : [];
      if (delta) {
        const row = records.find(({ id }) => id === candidate.token);
        if (!row) return;
        Object.assign(row, delta);
      } else {
        const before = candidate.before;
        const reset = before && resetTime(before.currentReset, before.timestamp, true);
        const currentResetAt = reset && +reset > candidate.sentAt ? +reset : null;
        const previous = currentResetAt && records.findLast((record) => record.currentResetAt === currentResetAt);
        const windowTurn = currentResetAt ? (previous?.windowTurn || 0) + 1 : null;
        records.push({
          id: candidate.token, sentAt: candidate.sentAt, title: candidate.title, summary: candidate.summary,
          ...candidate.configuration, current: null, weekly: null,
          ...candidate.contextSize, promptChars: candidate.promptChars,
          switchFrom: candidate.switchFrom, baselineBeforeSwitch: candidate.baselineBeforeSwitch,
          currentResetAt, windowTurn,
          status: candidate.before ? 'pending' : 'no-baseline',
        });
      }
      await chrome.storage.local.set({ [key]: records.slice(-messageHistoryLimit) });
    }).catch(() => { /* Quota samples can still be recorded if local storage is full. */ });
  }

  function startTurn(editor) {
    syncAccount();
    if (!preferences.enabled || !preferences.afterSend || host.hidden) return;
    if (observedGeneration || turn?.started && !turn.finished) return;
    const overlapping = Boolean(turn?.finished);
    if (overlapping) void recordRecentMessage(account, turn, { status: 'overlap' });
    if (turn?.timer) clearTimeout(turn.timer);
    const configurationAtSend = configuration(editor);
    const path = location.pathname;
    const selection = pendingModelSwitch?.path === path ? pendingModelSwitch : null;
    const previousModel = lastTurnModel?.path === path ? lastTurnModel.model
      : selection?.from;
    const switched = trackableModel(previousModel) && trackableModel(configurationAtSend.model) &&
      modelKey(previousModel) !== modelKey(configurationAtSend.model);
    const prompt = editor?.value || editor?.innerText;
    const candidate = {
      path,
      configuration: configurationAtSend,
      summary: excerpt(prompt, 80),
      promptChars: countTextCharacters(prompt),
      title: chatTitle(),
      switchFrom: switched ? previousModel : '',
      contextSize: loadedContextSize(),
      baselineBeforeSwitch: Boolean(selection && baseline?.started < selection.at),
      before: !overlapping && baseline?.activity === read(account.activityKey) && Date.now() - baseline?.snapshot.timestamp <= 90_000 ? baseline.snapshot : null,
      activity: read(account.activityKey),
      lastQuery: lastTurnElement(querySelector),
      lastReply: lastTurnElement(replySelector),
    };
    turn = candidate;
    message('已检测到发送操作，正在等待 Gemini 确认…');
    candidate.timer = setTimeout(guarded(() => {
      if (turn === candidate && !candidate.started) {
        clearTurn();
        message('未确认到对话发送，已请求刷新额度。');
        refresh();
      }
    }), 12000);
  }

  function lastTurnElement(selector) {
    const nodes = document.querySelectorAll(selector);
    return nodes[nodes.length - 1];
  }

  async function finishTurn(candidate) {
    const scope = account;
    const active = () => alive() && turn === candidate && scope === account && candidate.token === read(scope.activityKey);
    await pause(5000);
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
          const change = candidate.switchFrom ? {
            switchFrom: candidate.switchFrom, ...candidate.contextSize,
            sampledAt: after.timestamp, baselineBeforeSwitch: candidate.baselineBeforeSwitch,
          } : {};
          samples.push({ ...candidate.configuration, current, weekly, ...change });
          const recent = samples.slice(-turnHistoryLimit);
          const earlierSwitchesToKeep = switchHistoryLimit - recent.filter((sample) => sample?.switchFrom).length;
          const earlierSwitches = earlierSwitchesToKeep > 0
            ? samples.slice(0, -turnHistoryLimit).filter((sample) => sample?.switchFrom).slice(-earlierSwitchesToKeep)
            : [];
          save(scope.historyKey, [...earlierSwitches, ...recent]);
          const title = location.pathname === candidate.path && chatTitle();
          const measurement = (field, value) => {
            const beforePct = percentage(candidate.before[`${field}Pct`]);
            const afterPct = percentage(after[`${field}Pct`]);
            return {
              [field]: beforePct === 100 ? null : value,
              [`${field}Bound`]: beforePct === 100 ? 'full' : afterPct === 100 && value > 0 ? 'lower' : '',
              [`${field}Reading`]: value === null ? null : [beforePct, afterPct],
            };
          };
          void recordRecentMessage(scope, candidate, {
            ...measurement('current', current), ...measurement('weekly', weekly),
            sampleDelayMs: Math.max(0, after.timestamp - candidate.finishedAt),
            status: 'measured', ...(title && { title }),
          });
          clearTurn();
          message('');
        });
        return;
      }
      if (attempt < 2) await pause(8000);
    }
    void recordRecentMessage(scope, candidate, { status: 'no-reading' });
    message('这轮遇到重置或读数不全，已跳过。');
  }

  function observeTurn() {
    const generating = Boolean(visible(stopSelector));
    const wasGenerating = observedGeneration;
    observedGeneration = generating;
    if (!preferences.enabled || !preferences.afterSend || host.hidden) return;
    const candidate = turn;
    const reply = candidate && lastTurnElement(replySelector);
    const newReply = reply && reply !== candidate.lastReply ? reply : null;
    const query = candidate && lastTurnElement(querySelector);
    const newQuery = query && query !== candidate.lastQuery;
    const generationStarted = generating && !wasGenerating;
    if ((!candidate || candidate.finished) && generationStarted) {
      lastTurnModel = pendingModelSwitch = null;
      save(account.activityKey, crypto.randomUUID());
      clearTurn();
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
      candidate.sentAt = Date.now();
      if (newQuery && !candidate.summary) {
        const prompt = query.innerText;
        candidate.summary = excerpt(prompt, 80);
        candidate.promptChars = countTextCharacters(prompt);
      }
      candidate.title ||= chatTitle();
      const overlapping = candidate.activity !== previousActivity;
      if (overlapping) candidate.before = null;
      void recordRecentMessage(account, candidate);
      if (overlapping) void recordRecentMessage(account, candidate, { status: 'overlap' });
      lastTurnModel = { path: candidate.path, model: candidate.configuration.model };
      pendingModelSwitch = null;
      message(candidate.before ? '正在采样，等待回复结束…' : candidate.switchFrom
        ? '切换后首轮缺少发送前读数，无法比较。'
        : '本轮缺少发送前读数，回复后将刷新额度。');
      candidate.timer = setTimeout(guarded(() => {
        if (turn !== candidate || candidate.finished) return;
        void recordRecentMessage(account, candidate, { status: 'no-reply' });
        clearTurn();
        message('未确认回复结束，本轮已跳过。');
        refresh();
      }), 10 * minute);
    }
    if (!candidate.started || generating || !(wasGenerating || (newReply && visible(completedSelector, newReply)))) return;
    clearTimeout(candidate.timer);
    candidate.finished = true;
    candidate.finishedAt = Date.now();
    if (!candidate.before) {
      clearTurn();
      refresh();
      return;
    }
    message('回复已结束，正在同步额度…');
    void finishTurn(candidate).finally(() => { if (turn === candidate) clearTurn(); });
  }

  listen(document, 'focusin', prepare);
  listen(document, 'input', prepare);
  listen(document, 'keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing || event.repeat) return;
    const editor = event.target.closest?.(editorSelector);
    if (editor) {
      if (event.isTrusted) modelRun++;
      startTurn(editor);
    }
  }, { capture: true });
  listen(document, 'click', (event) => {
    const control = event.target.closest?.('a, button, [role="button"]');
    const actionLabel = control && (control.getAttribute('aria-label') || control.innerText || '').trim();
    const newChat = /^(?:Gemini\s*[–—-]\s*)?(?:发起新对话|开始新对话|新对话|新建对话|新增對話|開始新對話|New chat|Start a new chat)(?:\s*[（(].*[）)])?$/i.test(actionLabel || '') ||
      control?.matches('[data-test-id="new-chat-button"], [data-test-id="new-conversation-button"]');
    if (event.isTrusted && newChat && freshChatPath.test(location.pathname)) {
      requestModelLock();
    }
    const button = event.target.closest?.(sendSelector);
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
      if (event.isTrusted) modelRun++;
      startTurn(visible(editorSelector));
    }
    const option = event.target.closest?.(menuOption);
    if (!option?.closest(pickerMenu) || option.matches('[aria-haspopup="true"], [aria-haspopup="menu"], [aria-haspopup="listbox"]')) return;
    const label = controlLabel(option);
    const isEffort = option.matches('[data-test-id*="thinking-"]') || /^(?:低|中|高|标准|標準|扩展|延伸|深度|Low|Medium|High|Standard|Extended|Deep)(?:\s|$|强度|強度)/i.test(label);
    const effort = optionEffort(option) || (isEffort && effortName(label));
    if (effort && event.isTrusted) {
      const model = configuration(visible(editorSelector)).model;
      chosenEffort = { model: modelKey(model), effort, path: location.pathname };
    } else {
      const target = optionModel(option);
      if (!target) return;
      const path = location.pathname;
      if (event.isTrusted && preferences.enabled && preferences.afterSend && chatPath.test(path) && !freshChatPath.test(path) &&
        !option.disabled && option.getAttribute('aria-disabled') !== 'true') {
        const from = configuration(visible(editorSelector)).model;
        if (trackableModel(from) && modelKey(from) !== modelKey(target)) {
          const origin = pendingModelSwitch?.path === path ? pendingModelSwitch.from : from;
          const selection = { path, from: origin, at: Date.now() };
          pendingModelSwitch = selection;
          void pause(180).then(guarded(() => {
            if (pendingModelSwitch === selection && !turn && !observedGeneration && location.pathname === path) refresh();
          }));
        }
      }
      chosenEffort = null;
    }
  }, { capture: true });
  function interactsWithPicker(target) {
    const control = modelControl(visible(editorSelector));
    return control?.contains(target) || effortControl()?.contains(target) ||
      defaultPickerMenus().some((menu) => menu.contains(target));
  }
  listen(document, 'pointerdown', (event) => {
    if (!event.isTrusted || !interactsWithPicker(event.target)) return;
    modelRun++;
    modelLockStatus = '已交由手动选择';
  }, { capture: true });
  listen(document, 'keydown', (event) => {
    if (event.isTrusted && (event.key === 'Escape' || interactsWithPicker(event.target))) modelRun++;
  }, { capture: true });
  function applySettings(next) {
    preferences = next;
    if (!preferences.enabled || !preferences.afterSend) {
      clearTurn();
      sampleMessage = '';
      if (stats.open) renderStats();
    }
    schedulePolling();
  }

  function popupState() {
    return { ...preferences, version, account: account.account, status: syncTime.textContent, diagnostic,
      modelLockStatus: modelLock.model ? modelLockStatus : '未启用' };
  }

  function savePosition(value) {
    syncPosition = value;
    save(positionKey, value);
    void chrome.storage.sync.set({ [syncPositionKey]: value }).catch(() => {});
  }

  const onMessage = guarded((request, sender, respond) => {
    if (sender.id !== extensionId || !request?.action?.startsWith('quota:')) return;
    syncAccount();
    if (request.action === 'quota:refresh') {
      Promise.resolve(refresh()).then(guarded(() => respond(popupState())));
      return true;
    }
    if (request.action === 'quota:settings') {
      const next = {
        ...preferences,
        enabled: typeof request.enabled === 'boolean' ? request.enabled : preferences.enabled,
        afterSend: typeof request.afterSend === 'boolean' ? request.afterSend : preferences.afterSend,
        minutes: intervals.includes(request.minutes) ? request.minutes : preferences.minutes,
      };
      save(settingsKey, next);
      void chrome.storage.sync.set({ [syncSettingsKey]: next }).catch(() => {});
      applySettings(next);
      if (next.enabled && !validSnapshot(latest)) refresh();
    }
    if (request.action === 'quota:reset-position') {
      savePosition(null);
      restorePosition();
    }
    respond(popupState());
  });
  const runtimeMessages = chrome.runtime.onMessage;
  runtimeMessages.addListener(onMessage);

  listen(window, 'storage', (event) => {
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
      void recordRecentMessage(account, turn, { status: 'overlap' });
      clearTurn();
      message('检测到另一标签页发送，本轮已跳过。');
    }
  });

  function freshest(left, right) {
    if (!validSnapshot(right)) return left;
    return !validSnapshot(left) || right.timestamp > left.timestamp ? right : left;
  }

  function applyQuotaRecord(key, record) {
    const id = key.match(/^gqm:quota:(\d+)$/)?.[1];
    if (!id) return false;
    if (validSnapshot(record?.latest)) {
      const existing = quotaRecords.get(id);
      if (!existing || record.latest.timestamp >= existing.latest.timestamp) quotaRecords.set(id, record);
      if (id === account.account && (!validSnapshot(latest) || record.latest.timestamp > latest.timestamp)) {
        latest = record.latest;
        fallback = false;
      }
    } else quotaRecords.delete(id);
    return true;
  }

  const onStorage = guarded((changes, area) => {
    if (area === 'sync') {
      if (changes[modelLockKey]) {
        modelLock = lockSettings(changes[modelLockKey].newValue);
        modelRun++;
        if (freshChatPath.test(location.pathname)) requestModelLock();
      }
      if (changes[syncSettingsKey]) applySettings(settings(changes[syncSettingsKey].newValue || {}));
      if (changes[syncPositionKey]) {
        syncPosition = changes[syncPositionKey].newValue ?? null;
        restorePosition();
      }
      if (changes[badgeKey] || changes[syncSettingsKey]) {
        lastBadge = undefined;
        render();
      }
      return;
    }
    if (area !== 'local') return;
    if (Array.isArray(changes[modelCatalogKey]?.newValue)) catalog = changes[modelCatalogKey].newValue;
    let changed = false;
    for (const [key, { newValue }] of Object.entries(changes)) changed = applyQuotaRecord(key, newValue) || changed;
    if (changed) renderAccounts();
    if (changed) render();
  });
  const storageChanges = chrome.storage.onChanged;
  storageChanges.addListener(onStorage);

  async function loadPreferences() {
    try {
      const values = await chrome.storage.sync.get([syncSettingsKey, syncPositionKey, modelLockKey]);
      if (!alive()) return;
      modelLock = lockSettings(values[modelLockKey]);
      if (values[syncSettingsKey]) applySettings(settings(values[syncSettingsKey]));
      else if (read(settingsKey)) void chrome.storage.sync.set({ [syncSettingsKey]: preferences }).catch(() => {});
      if (Object.hasOwn(values, syncPositionKey)) syncPosition = values[syncPositionKey];
      else {
        const saved = read(positionKey);
        if (Number.isFinite(saved?.right) && Number.isFinite(saved?.top)) savePosition(saved);
      }
      restorePosition();
    } catch { /* On-device preferences can be used while sync is unavailable. */ }
  }

  async function loadQuotaRecords() {
    try {
      const stored = await chrome.storage.local.get(null);
      if (!alive()) return;
      catalog = Array.isArray(stored[modelCatalogKey]) ? stored[modelCatalogKey] : [];
      catalogReady = true;
      for (const [key, record] of Object.entries(stored)) applyQuotaRecord(key, record);
      renderAccounts();
      render();
    } catch { /* The host cache can render without extension storage. */ }
  }
  const colorScheme = matchMedia('(prefers-color-scheme: dark)');
  function trackChatNavigation() {
    const path = location.pathname;
    if (path === chatUrl) return;
    if (turn?.path === chatUrl) {
      if (freshChatPath.test(chatUrl) && chatPath.test(path) && !freshChatPath.test(path)) {
        turn.path = path;
        if (lastTurnModel?.path === chatUrl) lastTurnModel.path = path;
      } else {
        clearTurn();
      }
    }
    pendingModelSwitch = null;
    chatUrl = path;
    modelRun++;
    if (freshChatPath.test(path)) requestModelLock();
  }

  const observer = new MutationObserver(guarded((records) => {
    if (!host.isConnected && document.body) document.body.append(host);
    if (records.some(({ target }) => target === document.body || target === document.documentElement)) applyTheme();
    if (records.every(({ target }) => host.contains(target) || target instanceof HTMLIFrameElement)) return;
    syncAccount();
    trackChatNavigation();
    observeTurn();
    if (!modelFrame) modelFrame = requestAnimationFrame(updateModel);
  }));
  listen(window, 'popstate', syncAccount);
  listen(globalThis.navigation, 'currententrychange', syncAccount);
  listen(globalThis.navigation, 'currententrychange', trackChatNavigation);
  listen(window, 'popstate', trackChatNavigation);
  listen(window, 'pageshow', regainVisibility);
  listen(window, 'pagehide', () => refreshing?.controller.abort());
  listen(document, 'visibilitychange', regainVisibility);
  listen(colorScheme, 'change', applyTheme);
  const clockTimer = setInterval(guarded(() => { if (!document.hidden) { syncAccount(); render(); } }), minute);
  const contextTimer = setInterval(alive, 1000);
  listen(host, 'gqm:probe', (event) => { if (event.detail === version) event.preventDefault(); });
  host.addEventListener('gqm:dispose', dispose, { ...listener, once: true });
  function dispose() {
    if (lifecycle.signal.aborted) return;
    lifecycle.abort();
    try { runtimeMessages.removeListener(onMessage); } catch { /* The extension context may already be detached. */ }
    try { storageChanges.removeListener(onStorage); } catch { /* The extension context may already be detached. */ }
    observer.disconnect();
    resizeObserver.disconnect();
    refreshing?.controller.abort();
    clearTurn();
    clearInterval(clockTimer);
    clearInterval(contextTimer);
    clearInterval(pollTimer);
    cancelAnimationFrame(modelFrame);
    host.remove();
  }

  document.body.append(host);
  applyTheme();
  render();
  void loadQuotaRecords();
  void loadPreferences().then(guarded(() => {
    if (!document.documentElement.hasAttribute('data-gqm-model-default') || freshChatPath.test(location.pathname)) {
      document.documentElement.setAttribute('data-gqm-model-default', '');
      requestModelLock();
    }
    if (preferences.enabled) refresh();
    schedulePolling();
  }));
  observer.observe(document.documentElement, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-label', 'aria-checked', 'aria-selected', 'data-selected', 'data-theme', 'data-color-scheme', 'style'],
  });
})();
