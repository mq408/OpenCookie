// Popup entry: orchestrates startup (theme -> active tab -> permission -> cookie render). All DOM elements collected into els.
const els = {};

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function isOperableUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function show(el, visible) { el.hidden = !visible; }

// List items have their own CSS ellipsis; this truncates names quoted in toast text — the two are independent.
function shortName(name) { return name.length > 24 ? name.slice(0, 24) + '…' : name; }

// Grey out (disable) the list tools in listless states rather than hide them, so the button row keeps a constant size; disabled also blocks clicks on an empty state.tab. Search still hides; Theme is untouched.
function disableListTools() {
  show(els.search, false);
  els.addCookie.disabled = true;
  els.exportBtn.disabled = true;
  els.importBtn.disabled = true;
  els.clearAll.disabled = true;
}

// (1) non-http(s) -> unsupported  (2) ungranted -> show grant buttons  (3) granted -> load and render cookies.
async function refreshForTab(tab) {
  if (!tab || !isOperableUrl(tab.url)) {
    show(els.permissionPrompt, false);
    disableListTools();
    els.content.innerHTML = '';
    els.status.textContent = 'This page does not support cookie editing.';
    return;
  }
  const granted = await CE.permissions.hasHostPermission(tab.url);
  if (!granted) {
    show(els.permissionPrompt, true);
    disableListTools();
    els.content.innerHTML = '';
    els.status.textContent = '';
    return;
  }
  show(els.permissionPrompt, false);
  await loadAndRender(tab);
}

// Single source of truth: search filtering and post-delete re-render both read from it, avoiding param passing everywhere.
let state = { tab: null, all: [] };

// Read live from browser -> store in state -> update status bar -> draw list.
async function loadAndRender(tab) {
  state.tab = tab;
  els.importText = null;   // Invalidate the import-panel textarea ref so a later file pick won't fill a detached old node
  try {
    state.all = await CE.cookies.getAllForUrl(tab.url);
  } catch (err) {
    els.content.innerHTML = '';
    els.status.textContent = `Failed to read cookies: ${err.message}`;
    els.status.className = 'error';
    return;
  }
  els.status.className = 'muted';
  els.status.textContent = `${state.all.length} cookie(s) · ${new URL(tab.url).hostname}`;
  // ＋/⭱import always available (add/import even at 0); ⭳export/🗑 greyed out (disabled) rather than hidden when there are none, keeping the row size constant; search hides when there are no cookies.
  const has = state.all.length > 0;
  els.addCookie.disabled = false;
  els.importBtn.disabled = false;
  els.exportBtn.disabled = !has;
  els.clearAll.disabled = !has;
  show(els.search, has);
  renderList();
}

function renderList() {
  const query = els.search.value;
  const filtered = CE.format.filterCookies(state.all, query);
  // Distinguish "no cookies on page" from "no search match"; no-match just states the fact, doesn't blame the query.
  const emptyMessage = state.all.length > 0
    ? 'No matching cookies.'
    : 'No cookies on this page.';
  CE.render.list(els.content, filtered, {
    onCopy: (c) => copyValue(c),
    onDelete: (c) => deleteCookie(c),
    onEdit: (c) => editCookie(c),
  }, emptyMessage);
}

// Copy empty values normally, but flag them in the toast so the user doesn't think the copy failed.
async function copyValue(cookie) {
  const value = cookie.value || '';
  try {
    await navigator.clipboard.writeText(value);
    flash(value === '' ? 'Copied (empty value)' : 'Copied value');
  } catch (e) {
    flash('Copy failed', true);
  }
}

// After delete, re-render from a live browser read so the UI matches real state (no local guesswork removal).
async function deleteCookie(cookie) {
  try { await CE.cookies.removeCookie(cookie); await loadAndRender(state.tab); flash(`Deleted "${shortName(cookie.name)}"`); }
  catch (e) { flash(`Delete failed: ${e.message}`, true); }
}

function editCookie(cookie) {
  disableListTools();
  CE.render.form(els.content, cookie, {
    title: 'Edit cookie',
    // Lock Domain (identity field — changing it = a different cookie); use ＋add to switch domains. Name/Path stay editable, with saveCookie removing the old one as a fallback.
    lockFields: ['domain'],
    // Carry back only identity fields from the original cookie (hostOnly/storeId/partitionKey — not in the form; without them set creates a duplicate);
    // everything else comes from the form — crucially, don't Object.assign(cookie, values) and merge the old expiration back, or switching to a session cookie won't take.
    onSubmit: (values, setError) => saveCookie(
      Object.assign(values, {
        hostOnly: cookie.hostOnly,
        storeId: cookie.storeId,
        partitionKey: cookie.partitionKey,
      }),
      setError, cookie),
    onCancel: () => loadAndRender(state.tab),
  });
}

function addCookie() {
  const host = (() => { try { return new URL(state.tab.url).hostname; } catch (e) { return ''; } })();
  disableListTools();
  CE.render.form(els.content, { domain: host, path: '/', sameSite: 'lax' }, {
    title: 'Add cookie',
    submitLabel: 'Add',
    onSubmit: (values, setError) => saveCookie(values, setError),
    onCancel: () => loadAndRender(state.tab),
  });
}

// Cookie identity triple: decides whether set overwrites or creates; changing any one makes it "a different cookie".
function cookieIdentity(c) {
  return `${c.name} ${(c.domain || '').replace(/^\./, '')} ${c.path || '/'}`;
}

// Save (shared by edit/add). prev = the pre-edit cookie (omitted on add). After a successful write, if identity changed, delete the old one — otherwise both coexist.
async function saveCookie(values, setError, prev) {
  if (values.expirationDate !== undefined) {
    // readForm turns an unparseable date string into NaN (typeof NaN==='number', so it'd be passed to set as a number) —
    // this isFinite check is the only gate stopping NaN; don't delete it as dead code.
    if (!Number.isFinite(values.expirationDate)) {
      return setError('Enter a valid expiration date and time, or check Session.');
    }
    // A past time makes the browser silently delete and return null, which cookies.js misreports as a prefix/domain rejection — so guard first.
    if (values.expirationDate * 1000 <= Date.now()) {
      return setError('Expiration is in the past — pick a future time.');
    }
  }
  const details = CE.format.toSetDetails(values, state.tab.url);
  let saved;
  try {
    saved = await CE.cookies.setCookie(details);
  } catch (err) {
    return setError(err.message);
  }
  // Delete the old entry only after a successful write (order ensures a failure loses no data); only when identity actually changed.
  if (prev && cookieIdentity(prev) !== cookieIdentity(values)) {
    try { await CE.cookies.removeCookie(prev); } catch (e) { /* Failing to delete the old entry isn't fatal — the new value is already written */ }
  }
  await loadAndRender(state.tab);
  // If the cookie returned by set isn't in the re-read, it was stored elsewhere (Domain/Path don't match this page) — still a success.
  const visible = state.all.some((c) => saved && cookieIdentity(c) === cookieIdentity(saved));
  if (visible) flash(`Saved "${shortName(values.name)}"`);
  else flash('Saved — not on this page');
}

async function clearAll() {
  if (!confirm('Delete ALL cookies on this page? This cannot be undone.')) return;
  try {
    const { total, failed } = await CE.cookies.removeAllForUrl(state.tab.url);
    await loadAndRender(state.tab);
    flash(failed ? `Deleted ${total - failed}/${total} (${failed} failed)` : `Deleted ${total} cookie(s)`,
      failed > 0);
  } catch (err) {
    flash(`Clear failed: ${err.message}`, true);
  }
}

// Entering the panel disables list tools (like the edit form); loadAndRender restores them on Close.
function openExportPanel() {
  disableListTools();
  const formats = CE.format.exportFormats;
  const buildText = (key) => formats.find((f) => f.key === key).build(state.all);
  CE.render.exportPanel(els.content, {
    formats: formats.map((f) => ({ key: f.key, label: f.label })),
    initialKey: formats[0].key,
    buildText,
    onCopy: async (text) => {
      try { await navigator.clipboard.writeText(text); flash(`Copied ${state.all.length} cookie(s)`); }
      catch (e) { flash('Copy failed', true); }
    },
    onDownload: (key, text) => downloadExport(text, key),
    onClose: () => loadAndRender(state.tab),
  });
}

// Download in the selected format's ext/mime. <a download> respects Chrome's "ask where to save before downloading" setting (no downloads permission needed).
// No "download started" toast: the user may cancel in the save dialog, success can't be reliably told, and the browser's download bar is feedback enough.
function downloadExport(text, key) {
  const fmt = CE.format.exportFormats.find((f) => f.key === key);
  const blob = new Blob([text], { type: fmt.mime });
  const url = URL.createObjectURL(blob);
  const host = (() => { try { return new URL(state.tab.url).hostname; } catch (e) { return 'cookies'; } })();
  const a = document.createElement('a');
  a.href = url;
  a.download = `cookies-${host}.${fmt.ext}`;
  a.click();
  URL.revokeObjectURL(url);
}

// The panel returns the textarea, stored in els.importText to fill after a file pick.
function openImportPanel(note) {
  disableListTools();
  els.importText = CE.render.importPanel(els.content, {
    onImport: runImport,
    onChooseFile: triggerImport,
    onCancel: () => loadAndRender(state.tab),
    note,   // Prominent hint passed when returning from the Linux relay page; undefined on a normal open
  });
}

// On parse failure, report and write nothing, keep the panel open; a single write failure is only counted, doesn't stop the rest.
async function runImport(text, setError) {
  const parsed = CE.format.parseImport(text);
  if (!parsed.ok) return setError(parsed.error);
  let ok = 0, failed = 0;
  for (const c of parsed.cookies) {
    try { await CE.cookies.setCookie(CE.format.toSetDetails(c, state.tab.url)); ok++; }
    catch (e) { failed++; }   // Single-cookie rejection (cross-domain / prefix rules etc.): count as failed, continue to the next
  }
  await loadAndRender(state.tab);
  const parts = [`Imported ${ok}`];
  if (failed) parts.push(`${failed} failed`);
  if (parsed.skipped) parts.push(`${parsed.skipped} skipped`);
  flash(parts.join(' · '), failed > 0);
}

// Linux: the native file picker makes the popup self-destruct (a Chromium quirk), so "Choose file" opens a separate tab (src/import.html) that stages the file text in storage.session;
// maybeResumePendingImport picks it up on the next popup open. Win/Mac keep the one-step flow (the popup survives the picker).
async function triggerImport() {
  let os;
  try { ({ os } = await chrome.runtime.getPlatformInfo()); } catch (e) { os = ''; }
  if (os === 'linux') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/import.html') });
    return;
  }
  els.importFile.click();
}

// Picking a file only fills the textarea (no direct import), so the user can review before clicking Import.
async function handleImportFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';            // Clear value so picking the same file again still fires change
  if (!file) return;
  let text;
  try { text = await file.text(); } catch (e) { return flash('Could not read file', true); }
  if (els.importText) els.importText.value = text;
}

// Text staged by the Linux relay page, pending import. Only when the current tab loaded successfully (state.tab === tab) do we open the panel pre-filled and clear the key;
// otherwise keep the key and prompt to switch to the target site and reopen, so the file content isn't dropped in the wrong context.
const PENDING_IMPORT_KEY = 'pendingImport';
async function maybeResumePendingImport(tab) {
  let pending;
  try { pending = (await chrome.storage.session.get(PENDING_IMPORT_KEY))[PENDING_IMPORT_KEY]; }
  catch (e) { return; }
  if (!pending || typeof pending.text !== 'string') return;
  const name = typeof pending.name === 'string' && pending.name ? pending.name : 'file';
  if (state.tab !== tab) {
    // Current tab isn't an importable page (still on the relay/chrome page, or ungranted): show a full-width wrapping hint, not a toast the bottom bar would truncate. Keep the key for the retry.
    const n = document.createElement('div');
    n.className = 'io-note info';
    n.textContent = 'A cookie file is loaded and ready. Open the website tab you want to import into (grant access if asked), then click the OpenCookie icon again to finish.';
    els.content.appendChild(n);
    return;
  }
  try { await chrome.storage.session.remove(PENDING_IMPORT_KEY); } catch (e) { /* Clear on retrieval; continue even if it fails */ }
  // Full-width in-panel io-note (wraps, no truncation), unlike a toast the bottom bar would truncate.
  openImportPanel(`✓ Loaded “${name}”. Review it below, then click Import.`);
  if (els.importText) els.importText.value = pending.text;
}

// Rebuild the icon node each time (SVG nodes can't be reused), replacing the old icon inside the button.
function setThemeIcon(mode) {
  // Replace only the svg, preserving the persistent <span class="lbl">Theme</span> (replaceChildren would wipe the label too).
  const icon = CE.render.themeIcon(mode);
  const existing = els.themeToggle.querySelector('svg');
  if (existing) existing.replaceWith(icon);
  else els.themeToggle.prepend(icon);
}

// Success stays 2s, error 4s; on back-to-back actions clear the previous timer so an old countdown doesn't cut a new toast short.
let toastTimer = null;
function flash(msg, isError) {
  if (toastTimer) clearTimeout(toastTimer);
  els.toast.textContent = msg;
  els.toast.className = isError ? 'show toast-error' : 'show';
  toastTimer = setTimeout(() => { els.toast.className = ''; toastTimer = null; }, isError ? 4000 : 2000);
}

async function init() {
  els.permissionPrompt = document.getElementById('permission-prompt');
  els.grantSite = document.getElementById('grant-site');
  els.grantAll = document.getElementById('grant-all');
  els.content = document.getElementById('content');
  els.status = document.getElementById('status');
  els.toast = document.getElementById('toast');
  els.search = document.getElementById('search');
  els.addCookie = document.getElementById('add-cookie');
  els.exportBtn = document.getElementById('export');
  els.importBtn = document.getElementById('import');
  els.importFile = document.getElementById('import-file');
  els.clearAll = document.getElementById('clear-all');
  // Toolbar icons use inline SVG. prepend (not append) so the icon comes before the label <span>, stacking as "icon above label".
  els.addCookie.prepend(CE.render.addIcon());
  els.exportBtn.prepend(CE.render.exportIcon());
  els.importBtn.prepend(CE.render.importIcon());
  els.clearAll.prepend(CE.render.trashIcon());
  els.themeToggle = document.getElementById('theme-toggle');

  // Apply the saved/system-default theme first (avoid flicker), then bind the toggle.
  const mode = await CE.theme.load();
  CE.theme.apply(mode);
  setThemeIcon(mode);
  els.themeToggle.addEventListener('click', async () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    await CE.theme.save(next);
    setThemeIcon(next);
  });

  els.search.addEventListener('input', renderList);
  els.addCookie.addEventListener('click', addCookie);
  els.clearAll.addEventListener('click', clearAll);
  els.exportBtn.addEventListener('click', openExportPanel);
  els.importBtn.addEventListener('click', () => openImportPanel());   // Wrap so the click event isn't passed as note
  els.importFile.addEventListener('change', handleImportFile);

  const tab = await getActiveTab();

  // The button click is a user gesture, so calling request is only valid here; re-render on grant, keep the prompt on deny.
  els.grantSite.addEventListener('click', async () => {
    if (await CE.permissions.requestHostPermission(tab.url)) refreshForTab(tab);
  });
  els.grantAll.addEventListener('click', async () => {
    if (await CE.permissions.requestAllSites()) refreshForTab(tab);
  });

  await refreshForTab(tab);

  // After refreshForTab: openImportPanel/runImport need state.tab (set in loadAndRender), so pre-fill/import only once the tab has loaded.
  await maybeResumePendingImport(tab);
}

document.addEventListener('DOMContentLoaded', init);
