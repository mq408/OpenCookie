// Thin Promise wrapper over the callback-style chrome.cookies API; chrome.runtime.lastError -> reject.
// No caching — always read/write live so the UI reflects real state. Needs chrome.cookies; not testable under Node.
const cookies = {
  getAllForUrl(url) {
    return new Promise((resolve, reject) => {
      chrome.cookies.getAll({ url }, (result) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        resolve(result || []);
      });
    });
  },

  // cookie === null means the browser silently rejected the write (__Host-/__Secure- prefix or domain mismatch); surface it.
  setCookie(details) {
    return new Promise((resolve, reject) => {
      chrome.cookies.set(details, (cookie) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        if (!cookie) return reject(new Error('Cookie was rejected (check secure/domain/prefix rules).'));
        resolve(cookie);
      });
    });
  },

  // remove needs {url, name}; reconstruct url from cookie fields (secure -> https, strip leading dot from domain).
  removeCookie(cookie) {
    const scheme = cookie.secure ? 'https' : 'http';
    const host = (cookie.domain || '').replace(/^\./, '');
    const url = `${scheme}://${host}${cookie.path || '/'}`;
    return new Promise((resolve, reject) => {
      chrome.cookies.remove({ url, name: cookie.name }, (details) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        resolve(details);
      });
    });
  },

  // Delete each via allSettled so one failure doesn't abort the rest; return { total, failed }.
  async removeAllForUrl(url) {
    const all = await cookies.getAllForUrl(url);
    const results = await Promise.allSettled(all.map((c) => cookies.removeCookie(c)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    return { total: all.length, failed };
  },
};

// Browser-only: expose as global CE.cookies, no module.exports.
(function (root) {
  (root.CE = root.CE || {}).cookies = cookies;
})(typeof globalThis !== 'undefined' ? globalThis : this);
