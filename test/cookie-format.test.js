// Pure-logic tests for cookie-format. Run: node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const format = require('../src/cookie-format.js');

// Full fidelity: export keeps all transferable + derived fields (hostOnly/session/storeId),
// and emits partitionKey when present; session cookies still omit expirationDate (see next test).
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

// Session cookies must not emit expirationDate.
test('cookiesToJson omits expirationDate for session cookies', () => {
  const json = format.cookiesToJson([{
    name: 'tmp', value: '1', domain: 'example.com', path: '/',
    secure: false, httpOnly: false, sameSite: 'no_restriction', session: true
  }]);
  assert.equal('expirationDate' in json[0], false);
});

// Partitioned (CHIPS) cookies: emit partitionKey verbatim when present so round-trip import can restore it.
test('cookiesToJson includes partitionKey when present', () => {
  const json = format.cookiesToJson([{
    name: 'p', value: '1', domain: 'example.com', path: '/',
    secure: true, httpOnly: false, sameSite: 'lax', session: true,
    partitionKey: { topLevelSite: 'https://example.com' }
  }]);
  assert.deepEqual(json[0].partitionKey, { topLevelSite: 'https://example.com' });
});

// Search matches on name or value, case-insensitively.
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

// An empty or whitespace-only query returns everything.
test('filterCookies with empty/whitespace query returns all', () => {
  const cookies = [{ name: 'a', value: '1' }, { name: 'b', value: '2' }];
  assert.equal(format.filterCookies(cookies, '').length, 2);
  assert.equal(format.filterCookies(cookies, '   ').length, 2);
});

// A valid JSON array parses successfully, returning ok:true and the cookies list.
test('parseImport reads a valid cookie array', () => {
  const text = JSON.stringify([{ name: 'a', value: '1', domain: 'example.com', path: '/' }]);
  const res = format.parseImport(text);
  assert.equal(res.ok, true);
  assert.equal(res.cookies.length, 1);
  assert.equal(res.cookies[0].name, 'a');
});

// Malformed JSON returns ok:false with an error message.
test('parseImport rejects invalid JSON', () => {
  const res = format.parseImport('{not json');
  assert.equal(res.ok, false);
  assert.match(res.error, /invalid|json/i);
});

// Valid JSON that isn't an array (e.g. an object) is rejected.
test('parseImport rejects JSON that is not an array of cookies', () => {
  const res = format.parseImport(JSON.stringify({ foo: 'bar' }));
  assert.equal(res.ok, false);
  assert.match(res.error, /^expected a json array/i);
});

// Entries missing the required name are skipped and counted in skipped.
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

// Full fidelity: keep hostOnly (decides whether domain is sent on write-back) and partitionKey
// (CHIPS identity); drop session (derived from expirationDate), storeId (tied to a specific
// profile, fails across profiles), and id (another tool's auto-increment primary key).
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

// toSetDetails builds the url from domain + path and preserves writable fields.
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

// __Host- prefix: omit domain, force path to /, and force secure to true.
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

// Key regression (edit->save duplicate bug): a domain cookie (hostOnly:false) must send domain
// on write-back even when domain has no leading dot -- otherwise set creates a host-only twin
// instead of overwriting the original. Rely on the authoritative hostOnly flag, not a leading-dot guess.
test('toSetDetails keeps domain for a domain cookie (hostOnly:false) even without leading dot', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: false, secure: true },
    'https://example.com/page'
  );
  assert.equal('domain' in d, true);
});

// Reverse regression: a host-only cookie (hostOnly:true) must omit domain so set overwrites the same host-only entry.
test('toSetDetails omits domain for a host-only cookie (hostOnly:true)', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: true, secure: true },
    'https://example.com/page'
  );
  assert.equal('domain' in d, false);
});

// Identity fields pass through: partition (CHIPS) and cookie store are part of a cookie's identity, so they must be threaded back on edit to avoid duplicates.
test('toSetDetails threads storeId and partitionKey when present', () => {
  const d = format.toSetDetails(
    { name: 'sid', value: 'v', domain: 'example.com', path: '/', hostOnly: true,
      storeId: '1', partitionKey: { topLevelSite: 'https://example.com' } },
    'https://example.com/page'
  );
  assert.equal(d.storeId, '1');
  assert.deepEqual(d.partitionKey, { topLevelSite: 'https://example.com' });
});

// datetime-local output looks like 'YYYY-MM-DDTHH:mm:ss' (zero-padded seconds), matching what the native picker accepts.
test('unixToDatetimeLocal formats as local YYYY-MM-DDTHH:mm:ss', () => {
  assert.match(format.unixToDatetimeLocal(1893456000), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
});

// Lossless round-trip (timezone-independent): unix seconds -> datetime-local -> unix seconds restores the original.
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
