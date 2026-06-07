// Theme module: load/apply/persist light/dark. Needs chrome.storage + matchMedia + document; not testable under Node.
const theme = {
  // Use a stored 'light'/'dark' if present, else (including read failure) fall back to the system default.
  async load() {
    try {
      const stored = await chrome.storage.local.get('theme');
      const saved = stored.theme;
      return saved === 'light' || saved === 'dark' ? saved : theme.systemDefault();
    } catch (e) {
      return theme.systemDefault();
    }
  },

  // matchMedia may be absent; default to light when missing.
  systemDefault() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  },

  // Set data-theme on <html>; CSS keys its palette off it. No persistence.
  apply(mode) {
    document.documentElement.setAttribute('data-theme', mode);
  },

  // apply first (instant) then write storage async (a save failure is non-fatal).
  async save(mode) {
    theme.apply(mode);
    try {
      await chrome.storage.local.set({ theme: mode });
    } catch (e) { /* already applied this time; just won't be remembered next time */ }
  },
};

// Browser-only: expose as global CE.theme, no module.exports.
// Gotcha: load() reads stored.theme rather than destructuring `const { theme }` — destructuring would shadow this module's own `theme` object.
(function (root) {
  (root.CE = root.CE || {}).theme = theme;
})(typeof globalThis !== 'undefined' ? globalThis : this);
