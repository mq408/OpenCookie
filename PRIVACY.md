# Privacy Policy — OpenCookie (Local Cookie Editor)

_Last updated: 2026-06-07_

**Short version: this extension does not collect, transmit, or store your data
anywhere outside your own browser. There is no server. There is no analytics.
There is no tracking.**

## What the extension accesses

- **Cookies** for sites you explicitly grant access to, and only while you use
  the extension. Cookie data is read into the popup so you can view, edit, add,
  delete, and export it. It is never sent anywhere.
- **Local storage** (`chrome.storage.local`) is used solely to remember your
  light/dark theme preference. Nothing else is stored.

## What we do NOT do

- We do **not** send any data to any remote server.
- We do **not** include analytics, tracking, or advertising.
- We do **not** share data with third parties.
- We do **not** read or modify the content of the pages you visit.

## Permissions

- **`cookies`** + host permissions: required to read and write cookies. Host
  access is requested **at runtime, per site or all sites, only with your
  explicit click** — never silently at install time.
- **`activeTab`**: used only to read the current tab's URL, so the extension
  knows which site's cookies you are editing.
- **`storage`**: used only to save your theme preference.

The extension does **not** request the `downloads` permission. Exported files
are created entirely in the browser and saved through the browser's own download
flow.

## Data export

When you export cookies, the JSON is shown in the popup so you can copy it, or
saved to a file by your browser to a location you choose. The extension never
uploads it. Exported files contain your cookie data — treat them as sensitive
and store them securely.

## Contact

Questions or concerns? Open an issue on the project's repository.
