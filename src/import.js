// Import relay page logic (Linux only).
// Background: on Linux, Chromium destroys the extension popup as soon as it loses focus; the native file picker opened by
// "Choose file" inside the popup steals focus, so "picking a file makes the popup flash and close". This is an ordinary tab, and the file picker won't close it —
// here we read the file text and store it into chrome.storage.session, then the user returns to the popup and clicks Import to finish.
// The target domain / permission checks for the import all live in the popup (reusing the current tab + existing host permission), identical to non-Linux.

const PENDING_KEY = 'pendingImport';

const fileInput = document.getElementById('file');
const chooseBtn = document.getElementById('choose');
const closeBtn = document.getElementById('close');
const statusEl = document.getElementById('status');

// Apply the stored/system theme first, to avoid a glaring white page in dark mode.
(async () => { CE.theme.apply(await CE.theme.load()); })();

function showError(msg) {
  statusEl.className = 'error';
  statusEl.textContent = msg;
}

// Make the success message a prominent block: one line with a checkmark + file name, one line emphasizing the "next step" action. Full-width, wrapping, no truncation.
function showLoaded(fileName) {
  statusEl.className = 'done';
  statusEl.replaceChildren();
  const head = document.createElement('span');
  head.className = 'headline';
  head.textContent = `✓ Loaded “${fileName}”`;
  const action = document.createElement('span');
  action.className = 'action';
  action.textContent = 'Next: go back to the website tab you want to import into, click the OpenCookie toolbar icon, then press Import to finish.';
  statusEl.append(head, action);
}

// This page is opened by tabs.create, so there's no user gesture on load; an automatic input.click() would be blocked by the browser, so the button click provides the gesture.
chooseBtn.addEventListener('click', () => fileInput.click());
closeBtn.addEventListener('click', () => window.close());

fileInput.addEventListener('change', async () => {
  const file = fileInput.files && fileInput.files[0];
  fileInput.value = '';                 // Clear value so the same file can be re-selected and trigger change again
  if (!file) return;
  let text;
  try { text = await file.text(); }
  catch (e) { return showError('Could not read file.'); }
  try {
    await chrome.storage.session.set({ [PENDING_KEY]: { text, name: file.name, ts: Date.now() } });
  } catch (e) {
    return showError('Could not stage the file for import.');
  }
  showLoaded(file.name);
  closeBtn.hidden = false;
});
