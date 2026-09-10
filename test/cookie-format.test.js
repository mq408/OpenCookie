// cookie-format pure-logic tests. Run: node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const format = require('../src/cookie-format.js');

// Full fidelity: export should preserve all transferable + derived fields (hostOnly/session/storeId),
// and output partitionKey when present; session cookies still omit expirationDate (see the next test).
test('cookiesToJson maps chrome cookie objects to a cross-tool compatible array', () => {
  const chromeCookies = [{
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: true, sameSite: 'lax',
    expirationDate: 1893456000, hostOnly: false, session: false, storeId: '0'
  }];
  const json = format.cookiesToJson(chromeCookies);
  assert.equal(Array.isArray(json), true);
  assert.deepEqual(json[0], {
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: true, sameSite: 'lax',
    hostOnly: false, session: false, storeId: '0', expirationDate: 1893456000
  });
});

// Session cookies should not output expirationDate.
test('cookiesToJson omits expirationDate for session cookies', () => {
  const json = format.cookiesToJson([{
    name: 'tmp', value: '1', domain: 'example.com', path: '/',
    secure: false, httpOnly: false, sameSite: 'no_restriction', session: true
  }]);
  assert.equal('expirationDate' in json[0], false);
});

// Partitioned (CHIPS) cookie: partitionKey should be output verbatim when present, so a round-trip import can restore it.
test('cookiesToJson includes partitionKey when present', () => {
  const json = format.cookiesToJson([{
    name: 'p', value: '1', domain: 'example.com', path: '/',
    secure: true, httpOnly: false, sameSite: 'lax', session: true,
    partitionKey: { topLevelSite: 'https://example.com' }
  }]);
  assert.deepEqual(json[0].partitionKey, { topLevelSite: 'https://example.com' });
});

// Search matches by name or value, case-insensitively.
test('filterCookies matches name or value, case-insensitive', () => {
  const cookies = [
    { name: 'sessionId', value: 'XYZ' },
    { name: 'theme', value: 'dark' },
    { name: 'lang', value: 'EN' },
  ];
  assert.deepEqual(format.filterCookies(cookies, 'session').map(c => c.name), ['sessionId']);
  assert.deepEqual(format.filterCookies(cookies, 'DARK').map(c => c.name), ['theme']);
  assert.deepEqual(format.filterCookies(cookies, 'en').map(c => c.name), ['lang']);
});

// An empty/whitespace-only query should return all.
test('filterCookies with empty/whitespace query returns all', () => {
  const cookies = [{ name: 'a', value: '1' }, { name: 'b', value: '2' }];
  assert.equal(format.filterCookies(cookies, '').length, 2);
  assert.equal(format.filterCookies(cookies, '   ').length, 2);
});

// A valid JSON array should parse successfully, returning ok:true and a cookies list.
test('parseImport reads a valid cookie array', () => {
  const text = JSON.stringify([{ name: 'a', value: '1', domain: 'example.com', path: '/' }]);
  const res = format.parseImport(text);
  assert.equal(res.ok, true);
  assert.equal(res.cookies.length, 1);
  assert.equal(res.cookies[0].name, 'a');
});

// A JSON syntax error should return ok:false with an error message.
test('parseImport rejects invalid JSON', () => {
  const res = format.parseImport('{not json');
  assert.equal(res.ok, false);
  assert.match(res.error, /invalid|json/i);
});

// Valid JSON that isn't an array (e.g. an object) should be rejected.
test('parseImport rejects JSON that is not an array of cookies', () => {
  const res = format.parseImport(JSON.stringify({ foo: 'bar' }));
  assert.equal(res.ok, false);
  assert.match(res.error, /^expected a json array/i);
});

// Entries missing name should be skipped and counted in skipped.
test('parseImport skips entries missing required name', () => {
  const text = JSON.stringify([
    { name: 'good', value: '1', domain: 'example.com', path: '/' },
    { value: 'nameless', domain: 'example.com', path: '/' },
  ]);
  const res = format.parseImport(text);
  assert.equal(res.ok, true);
  assert.equal(res.cookies.length, 1);
  assert.equal(res.skipped, 1);
});

// Full fidelity: hostOnly (decides whether to write back with domain) and partitionKey (CHIPS identity) should be kept;
// session (derived, decided by expirationDate), storeId (bound to a specific profile, prone to failure across profiles),
// and id (other tools' auto-increment primary key) are still stripped.
test('parseImport keeps hostOnly/partitionKey but drops session/storeId/id', () => {
  const text = JSON.stringify([{
    name: 'a', value: '1', domain: 'example.com', path: '/',
    hostOnly: true, partitionKey: { topLevelSite: 'https://example.com' },
    session: false, storeId: '0', id: 5
  }]);
  const res = format.parseImport(text);
  assert.equal(res.ok, true);
  const c = res.cookies[0];
  assert.equal(c.hostOnly, true);
  assert.deepEqual(c.partitionKey, { topLevelSite: 'https://example.com' });
  assert.equal('session' in c, false);
  assert.equal('storeId' in c, false);
  assert.equal('id' in c, false);
});

// toSetDetails should build the url from domain+path and keep the writable fields.
test('toSetDetails builds url from domain + path and keeps writable fields', () => {
  const d = format.toSetDetails(
    { name: 'a', value: '1', domain: '.example.com', path: '/app', secure: true,
      httpOnly: true, sameSite: 'lax', expirationDate: 1893456000 },
    'https://example.com/page'
  );
  assert.equal(d.name, 'a');
  assert.equal(d.value, '1');
  assert.equal(d.url, 'https://example.com/app');
  assert.equal(d.secure, true);
  assert.equal(d.httpOnly, true);
  assert.equal(d.sameSite, 'lax');
  assert.equal(d.expirationDate, 1893456000);
  // domain is NOT passed when host-only desired; here leading dot -> domain cookie
  assert.equal(d.domain, '.example.com');
});

// __Host- prefix: must omit domain, force path to /, and force secure to true.
test('toSetDetails for __Host- prefix omits domain and forces path=/ and secure', () => {
  const d = format.toSetDetails(
    { name: '__Host-sid', value: 'x', domain: 'example.com', path: '/sub', secure: false },
    'https://example.com/page'
  );
  assert.equal('domain' in d, false);
  assert.equal(d.path, '/');
  assert.equal(d.secure, true);
});

// __Secure- prefix: force secure to true.
test('toSetDetails for __Secure- prefix forces secure=true', () => {
  const d = format.toSetDetails(
    { name: '__Secure-x', value: 'y', domain: '.example.com', path: '/', secure: false },
    'https://example.com/'
  );
  assert.equal(d.secure, true);
});

// Key regression (the edit→save duplicate bug): a domain cookie (hostOnly:false) must be written back with domain
// even when the domain has no leading dot — otherwise set creates a host-only twin instead of overwriting the original.
// Use the authoritative hostOnly flag, not the "leading dot" guess.
test('toSetDetails keeps domain for a domain cookie (hostOnly:false) even without leading dot', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: false, secure: true },
    'https://example.com/page'
  );
  assert.equal('domain' in d, true);
});

// Reverse regression: a host-only cookie (hostOnly:true) must omit domain, so set overwrites the same host-only cookie.
test('toSetDetails omits domain for a host-only cookie (hostOnly:true)', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: true, secure: true },
    'https://example.com/page'
  );
  assert.equal('domain' in d, false);
});

// Identity field pass-through: partition (CHIPS)/cookie store are also part of the identity, and must be carried back on edit to avoid duplicates.
test('toSetDetails threads storeId and partitionKey when present', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: true,
      storeId: '1', partitionKey: { topLevelSite: 'https://example.com' } },
    'https://example.com/page'
  );
  assert.equal(d.storeId, '1');
  assert.deepEqual(d.partitionKey, { topLevelSite: 'https://example.com' });
});

// datetime-local outputs in the form 'YYYY-MM-DDTHH:mm:ss' (with zero-padded seconds), matching the format the native picker accepts.
test('unixToDatetimeLocal formats as local YYYY-MM-DDTHH:mm:ss', () => {
  assert.match(format.unixToDatetimeLocal(1893456000), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
});

// Lossless round-trip (timezone-independent): unix seconds → datetime-local → unix seconds should restore the original.
test('datetimeLocalToUnix round-trips unixToDatetimeLocal losslessly', () => {
  const sec = 1893456789;
  assert.equal(format.datetimeLocalToUnix(format.unixToDatetimeLocal(sec)), sec);
});

// Edge cases: a non-numeric expiration pre-fills as an empty string; an unparseable date string returns NaN (caught and reported by saveCookie).
test('datetime conversions handle missing/invalid input', () => {
  assert.equal(format.unixToDatetimeLocal(NaN), '');
  assert.equal(format.unixToDatetimeLocal(undefined), '');
  assert.equal(Number.isNaN(format.datetimeLocalToUnix('not a date')), true);
});

// Format table: ordered [json, netscape], each item's build produces the corresponding format string.
test('exportFormats includes ordered json and netscape builders', () => {
  assert.deepEqual(format.exportFormats.map((f) => f.key), ['json', 'netscape']);
  const cookies = [{
    name: 'a', value: '1', domain: 'example.com', path: '/',
    secure: false, session: true,
  }];
  const json = format.exportFormats.find((f) => f.key === 'json').build(cookies);
  assert.equal(JSON.parse(json)[0].name, 'a');
  const net = format.exportFormats.find((f) => f.key === 'netscape').build(cookies);
  assert.match(net, /# Netscape HTTP Cookie File/);
  const jsonFmt = format.exportFormats.find((f) => f.key === 'json');
  assert.equal(jsonFmt.ext, 'json');
  assert.equal(jsonFmt.mime, 'application/json');
});

// Netscape export: 7 tab-separated columns + a header comment. A leading dot → include-subdomains TRUE.
test('cookiesToNetscape emits a tab-separated line with the Netscape header', () => {
  const txt = format.cookiesToNetscape([{
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: false, session: false, expirationDate: 1893456000,
  }]);
  assert.match(txt, /^# Netscape HTTP Cookie File/);
  const line = txt.trim().split('\n').pop();
  assert.deepEqual(line.split('\t'),
    ['.example.com', 'TRUE', '/', 'TRUE', '1893456000', 'sid', 'abc']);
});

// httpOnly rows prefix the domain column with #HttpOnly_ (curl/yt-dlp convention).
test('cookiesToNetscape prefixes #HttpOnly_ on httpOnly cookies', () => {
  const txt = format.cookiesToNetscape([{
    name: 'a', value: '1', domain: 'example.com', path: '/',
    secure: false, httpOnly: true, session: false, expirationDate: 1893456000,
  }]);
  const line = txt.trim().split('\n').pop();
  assert.equal(line.split('\t')[0], '#HttpOnly_example.com');
});

// No leading dot → FALSE; not secure → FALSE; session cookie → expiration column is 0.
test('cookiesToNetscape writes 0 expiration and FALSE flags for a host-only session cookie', () => {
  const txt = format.cookiesToNetscape([{
    name: 't', value: '1', domain: 'example.com', path: '/',
    secure: false, httpOnly: false, session: true,
  }]);
  const cols = txt.trim().split('\n').pop().split('\t');
  assert.equal(cols[1], 'FALSE');
  assert.equal(cols[3], 'FALSE');
  assert.equal(cols[4], '0');
});

// Netscape import: a standard data line → a cookie object.
test('parseNetscape parses a standard cookies.txt data line', () => {
  const txt = '# Netscape HTTP Cookie File\n\n.example.com\tTRUE\t/\tTRUE\t1893456000\tsid\tabc\n';
  const res = format.parseNetscape(txt);
  assert.equal(res.ok, true);
  assert.equal(res.cookies.length, 1);
  assert.deepEqual(res.cookies[0], {
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: false, expirationDate: 1893456000,
  });
});

// The #HttpOnly_ prefix is a data line, not a comment: strip the prefix, mark httpOnly; expiration 0 → session (not output).
test('parseNetscape reads #HttpOnly_ prefix as an httpOnly cookie, not a comment', () => {
  const res = format.parseNetscape('#HttpOnly_example.com\tFALSE\t/\tFALSE\t0\tsess\tv\n');
  assert.equal(res.cookies.length, 1);
  assert.equal(res.cookies[0].domain, 'example.com');
  assert.equal(res.cookies[0].httpOnly, true);
  assert.equal('expirationDate' in res.cookies[0], false);
});

// Comments/blank lines are ignored; rows with too few columns count as skipped; no valid rows at all → ok:false.
test('parseNetscape skips comments/blank lines and counts malformed rows', () => {
  const res = format.parseNetscape('# a comment\n\nexample.com\tFALSE\t/\n');
  assert.equal(res.ok, false);
  const res2 = format.parseNetscape(
    '# c\nexample.com\tFALSE\t/\tFALSE\t0\tn\tv\nbad\trow\n');
  assert.equal(res2.ok, true);
  assert.equal(res2.cookies.length, 1);
  assert.equal(res2.skipped, 1);
});

// parseImport dispatch: non-JSON text → parseNetscape.
test('parseImport dispatches Netscape text to parseNetscape', () => {
  const txt = '# Netscape HTTP Cookie File\nexample.com\tFALSE\t/\tFALSE\t0\tn\tv\n';
  const res = format.parseImport(txt);
  assert.equal(res.ok, true);
  assert.equal(res.cookies[0].name, 'n');
});

// parseImport still recognizes JSON arrays, still reports Invalid JSON. for bad JSON, and Nothing to import. for an empty string.
test('parseImport still handles JSON arrays, bad JSON, and empty input', () => {
  assert.equal(format.parseImport('[]').ok, true);
  assert.equal(format.parseImport('{not json').ok, false);
  assert.match(format.parseImport('{not json').error, /invalid json/i);
  assert.equal(format.parseImport('').ok, false);
  assert.match(format.parseImport('').error, /nothing to import/i);
});

// Full round-trip: feeding cookiesToNetscape's output back into parseImport yields an equivalent cookie.
test('Netscape export/import round-trips', () => {
  const original = [{
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: true, session: false, expirationDate: 1893456000,
  }];
  const res = format.parseImport(format.cookiesToNetscape(original));
  assert.equal(res.ok, true);
  assert.deepEqual(res.cookies[0], {
    name: 'sid', value: 'abc', domain: '.example.com', path: '/',
    secure: true, httpOnly: true, expirationDate: 1893456000,
  });
});
