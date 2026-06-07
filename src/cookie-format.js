// Pure logic core: no chrome.* dependency, testable directly under Node via `node --test`.

const format = {
  // cookie → full array compatible with common cookie tools (for export): all fields preserved.
  // Session cookies omit expirationDate; partitionKey is output only when present.
  cookiesToJson(cookies) {
    return cookies.map((c) => {
      const out = {
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        secure: !!c.secure,
        httpOnly: !!c.httpOnly,
        sameSite: c.sameSite,
        hostOnly: !!c.hostOnly,
        session: !!c.session,
        storeId: c.storeId,
      };
      if (!c.session && typeof c.expirationDate === 'number') {
        out.expirationDate = c.expirationDate;
      }
      if (c.partitionKey !== undefined) out.partitionKey = c.partitionKey;
      return out;
    });
  },

  // Case-insensitive substring match on name/value. Empty query returns all (a copy).
  filterCookies(cookies, query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return cookies.slice();
    return cookies.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.value || '').toLowerCase().includes(q)
    );
  },

  // Lenient parse of import JSON: success {ok,cookies,skipped}, failure {ok:false,error}.
  parseImport(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'Invalid JSON.' };
    }
    if (!Array.isArray(data)) {
      return { ok: false, error: 'Expected a JSON array.' };
    }
    // Whitelist: hostOnly lets toSetDetails decide whether to send domain; partitionKey is CHIPS identity.
    // Excludes session (derived), storeId (bound to a specific profile, breaks cross-profile import), id (other tools' primary key).
    const WRITABLE = ['name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'expirationDate', 'hostOnly', 'partitionKey'];
    const cookies = [];
    let skipped = 0;
    for (const entry of data) {
      // Entries without a usable name can't be written back; skip and count them.
      if (!entry || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '') {
        skipped++;
        continue;
      }
      const clean = {};
      for (const key of WRITABLE) {
        if (entry[key] !== undefined) clean[key] = entry[key];
      }
      cookies.push(clean);
    }
    return { ok: true, cookies, skipped };
  },

  // unix seconds → datetime-local string (local timezone); non-finite numbers return ''.
  // Number.isFinite does no implicit coercion, so it already rejects undefined/null/string/NaN/Infinity.
  unixToDatetimeLocal(sec) {
    if (!Number.isFinite(sec)) return '';
    const d = new Date(sec * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  },

  // datetime-local string (local timezone) → integer unix seconds; unparseable returns NaN (caught and reported by saveCookie).
  datetimeLocalToUnix(str) {
    const ms = new Date(str).getTime();   // no timezone suffix → parsed as local time
    return Number.isNaN(ms) ? NaN : Math.floor(ms / 1000);
  },

  // cookie → chrome.cookies.set params. set() only takes a url (built from domain+path),
  // and enforces __Host-/__Secure- prefix rules—if unmet, the browser silently refuses the write.
  toSetDetails(cookie, pageUrl) {
    const isHost = typeof cookie.name === 'string' && cookie.name.startsWith('__Host-');
    const isSecurePrefix = typeof cookie.name === 'string' && cookie.name.startsWith('__Secure-');
    const path = isHost ? '/' : (cookie.path || '/'); // __Host- requires path=/

    // Scheme comes from the current page; host prefers the cookie's own domain, falling back to the page hostname.
    let scheme = 'https';
    try { scheme = new URL(pageUrl).protocol.replace(':', '') || 'https'; } catch (e) { /* keep https */ }
    const bareDomain = (cookie.domain || '').replace(/^\./, '');
    let host = bareDomain;
    if (!host) {
      try { host = new URL(pageUrl).hostname; } catch (e) { host = ''; }
    }
    const url = `${scheme}://${host}${path}`;

    const details = {
      url,
      name: cookie.name,
      value: cookie.value !== undefined ? cookie.value : '',
      path,
      secure: isHost || isSecurePrefix ? true : !!cookie.secure, // both prefixes force secure
      httpOnly: !!cookie.httpOnly,
    };
    if (cookie.sameSite !== undefined) details.sameSite = cookie.sameSite;
    if (typeof cookie.expirationDate === 'number') details.expirationDate = cookie.expirationDate;

    // Whether domain is sent is part of the cookie's identity; getting it wrong makes set() create a new cookie instead of overwriting (root cause of the edit→save duplicate bug).
    // The authoritative signal is the hostOnly flag (always returned by getAll); only when it's missing (e.g. importing a file exported by another tool) do we fall back to the leading-dot heuristic.
    // __Host- always forces host-only, taking top priority.
    if (!isHost && typeof cookie.domain === 'string' && cookie.domain !== '') {
      let wantDomain;
      if (cookie.hostOnly === true) wantDomain = false;
      else if (cookie.hostOnly === false) wantDomain = true;
      else wantDomain = cookie.domain.startsWith('.');
      if (wantDomain) details.domain = cookie.domain;
    }

    // store/partition (CHIPS) are also part of the identity; carry them back verbatim on edit to avoid writing a separate cookie.
    if (cookie.storeId !== undefined) details.storeId = cookie.storeId;
    if (cookie.partitionKey !== undefined) details.partitionKey = cookie.partitionKey;
    return details;
  },
};

// Dual-environment export: Node tests use module.exports; the browser attaches global CE.format.
(function (root) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = format;
  } else {
    (root.CE = root.CE || {}).format = format;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
