# OpenCookie — Local Cookie Editor

A trustworthy, local-only cookie editor for Chrome (Manifest V3). View, edit, add,
delete, search, and import/export cookies for the current tab. Zero data upload —
everything stays in your browser.

## Install

**[➤ Install from the Chrome Web Store](https://chromewebstore.google.com/detail/oiidchgmgceclcobnphmglglbccmmeog)** — one click, auto-updating.

Prefer to build it yourself? See [Run from source](#run-from-source) below — it's
fully open source and auditable.

## Features
- View all cookies for the current tab with full attributes
- Add / edit / delete individual cookies
- Delete all cookies on the page (with confirmation)
- One-click copy of a cookie's value
- Live search / filter by name or value
- Import / export cookies as JSON or Netscape `cookies.txt` (works with curl, wget,
  yt-dlp), via copy, paste, or file — your browser chooses where downloads are saved
- Light / dark theme, remembered across sessions
- Minimal, user-granted permissions — nothing scary at install
- Zero data upload — everything stays local

## Run from source
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select this folder (the one with `manifest.json`)
4. Click the toolbar icon on any normal `http(s)` page

## Permissions
Minimal by design. The extension requests host access **only when you grant it**,
per-site or all-sites, from inside the popup. Nothing scary is requested at install.

## Run unit tests
Pure logic (`src/cookie-format.js`) is tested with Node's built-in runner:
```bash
node --test
```

## Privacy
See [PRIVACY.md](PRIVACY.md). No data ever leaves your browser — no server, no
analytics, no tracking.

## License
[MIT](LICENSE) — open source and auditable.
