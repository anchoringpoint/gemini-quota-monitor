(() => {
  'use strict';
  if (Object.hasOwn(window, '__GEMINI_USAGE_DATA__')) return;
  let snapshot = null;
  Object.defineProperty(window, '__GEMINI_USAGE_DATA__', { get: () => snapshot });
  window.addEventListener('gemini-usage-updated', ({ detail }) => {
    if (!detail || !Number.isFinite(detail.timestamp)) {
      snapshot = null;
      return;
    }
    const number = (value) => Number.isFinite(value) ? value : null;
    snapshot = Object.freeze({
      currentUsed: number(detail.currentUsed), weeklyUsed: number(detail.weeklyUsed),
      currentResetAt: number(detail.currentResetAt), weeklyResetAt: number(detail.weeklyResetAt),
      timestamp: detail.timestamp,
    });
  });
})();
