// Permissions module: request optional_host_permissions on demand at runtime (user gesture), so install shows no scary prompt.
// Needs chrome.permissions; not testable under Node.
//
// Key: chrome.cookies.getAll filters by a cookie's own domain, not the query URL.
// On www.baidu.com, baidu cookies live on the parent domain .baidu.com (resolved URL https://baidu.com/);
// granting only www.baidu.com misses them, so request the whole group "current host + each parent domain". Scheme uses *:// to cover non-secure http.

// Small public-suffix list (not the full PSL): the parent-domain walk stops when it hits a public suffix,
// otherwise it would emit useless patterns like com.hk / co.uk that hold no cookies and clutter the grant dialog.
// Single-label gTLDs are naturally excluded by stopping at 2 labels.
const PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'co.jp', 'co.kr', 'co.in', 'co.za', 'co.nz',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'com.hk', 'com.tw', 'com.au', 'com.br',
  'com.mx', 'com.sg', 'com.my', 'com.tr',
]);

const permissions = {
  // URL -> ['current host', 'each parent domain', ...]. Drop the leftmost label each step; stop at a bare single-label TLD or a public suffix.
  // IP/localhost/single-label aren't split; invalid URL returns [].
  hostPatterns(url) {
    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch (e) {
      return [];
    }
    if (!hostname) return [];

    const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
    const labels = hostname.split('.');
    if (isIp || labels.length < 2) return [`*://${hostname}/*`];

    const patterns = [];
    for (let i = 0; i < labels.length; i++) {
      const rest = labels.slice(i);
      if (rest.length < 2) break;                  // bare single-label TLD: stop
      const candidate = rest.join('.');
      if (PUBLIC_SUFFIXES.has(candidate)) break;   // equals a public suffix: stop
      patterns.push(`*://${candidate}/*`);
    }
    return patterns;
  },

  // True only if the browser holds the whole origins group (an all-sites *://*/* grant covers any subset). No prompt, no gesture needed.
  async hasHostPermission(url) {
    const origins = permissions.hostPatterns(url);
    if (origins.length === 0) return false;
    try {
      return await chrome.permissions.contains({ origins });
    } catch (e) {
      return false;
    }
  },

  // Request this-site permission (the whole group: current host + each parent domain). Must be called from a button click handler (needs a user gesture).
  async requestHostPermission(url) {
    const origins = permissions.hostPatterns(url);
    if (origins.length === 0) return false;
    return chrome.permissions.request({ origins });
  },

  // All-sites permission, for "Grant for all sites". Also needs a user gesture.
  async requestAllSites() {
    return chrome.permissions.request({ origins: ['*://*/*'] });
  },
};

// Browser-only: expose as global CE.permissions, no module.exports.
(function (root) {
  (root.CE = root.CE || {}).permissions = permissions;
})(typeof globalThis !== 'undefined' ? globalThis : this);
