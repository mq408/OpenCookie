// DOM rendering for the cookie list: turns data + callbacks into DOM, never touches chrome.*.
// Cookie names/values are untrusted: always use textContent (XSS-safe), never innerHTML. Depends on document, no unit tests.
const render = {
  // emptyMessage is set by the caller (distinguishes no cookies on page vs. no search match); the list itself doesn't know whether a search term exists.
  list(container, cookieArr, callbacks, emptyMessage = 'No cookies on this page.') {
    container.innerHTML = '';
    if (cookieArr.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = emptyMessage;
      container.appendChild(p);
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'cookie-list';
    for (const c of cookieArr) {
      ul.appendChild(render.row(c, callbacks));
    }
    container.appendChild(ul);
  },

  // One row: top = summary (▸ + name + truncated value + Copy/Edit/trash), bottom = click-to-expand read-only detail panel.
  row(cookie, callbacks) {
    const li = document.createElement('li');
    li.className = 'cookie-row';

    const summary = document.createElement('div');
    summary.className = 'cookie-summary';

    const caret = document.createElement('span');
    caret.className = 'cookie-caret';
    caret.textContent = '▸';

    const main = document.createElement('div');
    main.className = 'cookie-main';
    const name = document.createElement('span');
    name.className = 'cookie-name';
    name.textContent = cookie.name;
    const val = document.createElement('span');
    val.className = 'cookie-value muted';
    val.textContent = cookie.value.length > 60 ? cookie.value.slice(0, 60) + '…' : cookie.value;
    main.appendChild(name);
    main.appendChild(val);

    const actions = document.createElement('div');
    actions.className = 'cookie-actions';
    actions.appendChild(render.button('Copy', () => callbacks.onCopy(cookie)));
    actions.appendChild(render.button('Edit', () => callbacks.onEdit(cookie)));
    // Icon button has no text, so add title/aria-label.
    const del = render.button(render.trashIcon(), () => callbacks.onDelete(cookie), 'btn-icon btn-danger');
    del.title = 'Delete this cookie';
    del.setAttribute('aria-label', 'Delete this cookie');
    actions.appendChild(del);

    summary.appendChild(caret);
    summary.appendChild(main);
    summary.appendChild(actions);
    // Clicks in the actions area don't expand, so each button works on its own; clicking elsewhere toggles the detail panel.
    summary.addEventListener('click', (e) => {
      if (actions.contains(e.target)) return;
      li.classList.toggle('expanded');
    });

    li.appendChild(summary);
    li.appendChild(render.details(cookie));
    return li;
  },

  // Read-only detail panel: on expand, shows the full value + all attributes, view-only (editing still goes through the Edit form).
  details(cookie) {
    const wrap = document.createElement('div');
    wrap.className = 'cookie-detail';
    // Partition (CHIPS) is deliberately omitted: getAll doesn't pass partitionKey, so partitioned cookies are never read;
    // showing a perpetually empty Partition row would only confuse — partition support waits until we can actually read/write it.
    const rows = [
      ['Name', cookie.name],
      ['Value', cookie.value],
      ['Domain', cookie.domain],
      ['Path', cookie.path],
      ['Expires', render.formatExpiry(cookie)],
      ['Secure', cookie.secure ? 'Yes' : 'No'],
      ['HttpOnly', cookie.httpOnly ? 'Yes' : 'No'],
      ['SameSite', cookie.sameSite],
      ['HostOnly', cookie.hostOnly ? 'Yes' : 'No'],
      ['Session', cookie.session ? 'Yes' : 'No'],
      ['Store ID', cookie.storeId],
    ];
    for (const [label, value] of rows) {
      const r = document.createElement('div');
      r.className = 'detail-row';
      const l = document.createElement('span');
      l.className = 'detail-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'detail-val';
      // Missing value shows an empty string; textContent for XSS-safety (values/attributes are untrusted data).
      v.textContent = value !== undefined && value !== null ? String(value) : '';
      r.appendChild(l);
      r.appendChild(v);
      wrap.appendChild(r);
    }
    return wrap;
  },

  formatExpiry(cookie) {
    if (cookie.session === true || typeof cookie.expirationDate !== 'number') {
      return 'Session (until browser closes)';
    }
    return new Date(cookie.expirationDate * 1000).toLocaleString();
  },

  // label may be a string (text button) or a DOM node (icon button).
  button(label, onClick, extraClass) {
    const b = document.createElement('button');
    if (label instanceof Node) b.appendChild(label); else b.textContent = label;
    b.className = 'btn-mini' + (extraClass ? ' ' + extraClass : '');
    b.addEventListener('click', onClick);
    return b;
  },

  // Inline SVG icon shell (Feather style, 14×14). children is an array of [tag, attrs].
  // Returns a fresh node each time (one SVG node can't be mounted in two places); uses createElementNS, never innerHTML (XSS-safety convention).
  icon(children) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const shell = {
      viewBox: '0 0 24 24', width: '14', height: '14', fill: 'none',
      stroke: 'currentColor', 'stroke-width': '2',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    };
    for (const k in shell) svg.setAttribute(k, shell[k]);
    for (const [tag, attrs] of children) {
      const el = document.createElementNS(NS, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      svg.appendChild(el);
    }
    return svg;
  },

  // Export panel: read-only textarea + [Copy] [Download] [Close]. callbacks: { onCopy, onDownload, onClose }.
  exportPanel(container, jsonText, { onCopy, onDownload, onClose }) {
    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'io-panel';
    const ta = document.createElement('textarea');
    ta.className = 'io-text';
    ta.readOnly = true;
    ta.value = jsonText;
    wrap.appendChild(ta);
    const actions = document.createElement('div');
    actions.className = 'io-actions';
    actions.appendChild(render.button('Copy', onCopy));
    actions.appendChild(render.button('Download', onDownload));
    actions.appendChild(render.button('Close', onClose));
    wrap.appendChild(actions);
    container.appendChild(wrap);
  },

  // Import panel: editable textarea + [Import] [Choose file…] [Cancel] + inline error slot.
  // Choosing a file only fills the textarea; the user then clicks Import (file and text paths converge on the same button).
  // callbacks: { onImport(text, setError), onChooseFile, onCancel }. Returns the textarea so a chosen file can fill its value.
  importPanel(container, { onImport, onChooseFile, onCancel }) {
    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'io-panel';
    const ta = document.createElement('textarea');
    ta.className = 'io-text';
    ta.placeholder = 'Cookie JSON';
    wrap.appendChild(ta);
    // Filled on parse failure; the panel stays open so the user can fix it (reuses the form's .form-error:empty hide rule).
    const err = document.createElement('div');
    err.className = 'error form-error';
    const actions = document.createElement('div');
    actions.className = 'io-actions';
    actions.appendChild(render.button('Import', () => onImport(ta.value, (m) => { err.textContent = m; })));
    actions.appendChild(render.button('Choose file…', onChooseFile));
    actions.appendChild(render.button('Cancel', onCancel));
    wrap.appendChild(err);
    wrap.appendChild(actions);
    container.appendChild(wrap);
    return ta;
  },

  trashIcon() {
    return render.icon([
      ['polyline', { points: '3 6 5 6 21 6' }],
      ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
      ['line', { x1: '10', y1: '11', x2: '10', y2: '17' }],
      ['line', { x1: '14', y1: '11', x2: '14', y2: '17' }],
    ]);
  },

  addIcon() {
    return render.icon([
      ['line', { x1: '12', y1: '5', x2: '12', y2: '19' }],
      ['line', { x1: '5', y1: '12', x2: '19', y2: '12' }],
    ]);
  },

  exportIcon() {
    return render.icon([
      ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
      ['polyline', { points: '7 10 12 15 17 10' }],
      ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
    ]);
  },

  importIcon() {
    return render.icon([
      ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
      ['polyline', { points: '17 8 12 3 7 8' }],
      ['line', { x1: '12', y1: '3', x2: '12', y2: '15' }],
    ]);
  },

  // Icon reflects the current mode: 'dark' shows a moon, 'light' (including default) shows a sun.
  themeIcon(mode) {
    return render.icon(mode === 'dark'
      ? [
          ['path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }],
        ]
      : [
          ['circle', { cx: '12', cy: '12', r: '5' }],
          ['line', { x1: '12', y1: '1', x2: '12', y2: '3' }],
          ['line', { x1: '12', y1: '21', x2: '12', y2: '23' }],
          ['line', { x1: '4.22', y1: '4.22', x2: '5.64', y2: '5.64' }],
          ['line', { x1: '18.36', y1: '18.36', x2: '19.78', y2: '19.78' }],
          ['line', { x1: '1', y1: '12', x2: '3', y2: '12' }],
          ['line', { x1: '21', y1: '12', x2: '23', y2: '12' }],
          ['line', { x1: '4.22', y1: '19.78', x2: '5.64', y2: '18.36' }],
          ['line', { x1: '18.36', y1: '5.64', x2: '19.78', y2: '4.22' }],
        ]);
  },

  // Shared by Edit and Add. callbacks: onSubmit(formValues, setError) / onCancel().
  // lockFields: array of read-only field names (Edit locks ['domain'] — Domain is part of the identity, so changing it = a different cookie; to change domain, use Add).
  form(container, cookie, { onSubmit, onCancel, lockFields = [] }) {
    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'cookie-form';

    const fields = [
      ['name', 'Name', 'text'],
      ['value', 'Value', 'text'],
      ['domain', 'Domain', 'text'],
      ['path', 'Path', 'text'],
      // Whether it's a session cookie is controlled by the Session checkbox below.
      ['expirationDate', 'Expiration', 'datetime-local'],
    ];
    const inputs = {};
    for (const [key, label, type] of fields) {
      const row = document.createElement('label');
      row.className = 'form-row';
      const span = document.createElement('span');
      span.textContent = label;
      const input = document.createElement('input');
      input.type = type;
      if (type === 'datetime-local') {
        input.step = '1';   // Expose the seconds field; the browser may still omit :ss when the user doesn't touch seconds, which readForm tolerates.
        input.value = CE.format.unixToDatetimeLocal(cookie[key]);
      } else {
        input.value = cookie[key] !== undefined && cookie[key] !== null ? cookie[key] : '';
      }
      // Locked fields use readOnly (not disabled): greyed out and uneditable, but readForm can still read the value and write it back unchanged.
      if (lockFields.includes(key)) {
        input.readOnly = true;
        row.classList.add('form-row-locked');
      }
      inputs[key] = input;
      row.appendChild(span);
      row.appendChild(input);
      wrap.appendChild(row);
    }

    // Session toggle: checked = session cookie, greys out and disables Expiration. Initial state matches formatExpiry's logic:
    // cookie.session is true, or there's no valid expirationDate (including the Add form) → checked by default.
    const expInput = inputs.expirationDate;
    const sessionRow = document.createElement('label');
    sessionRow.className = 'form-check';
    const sessionBox = document.createElement('input');
    sessionBox.type = 'checkbox';
    sessionBox.checked = cookie.session === true || typeof cookie.expirationDate !== 'number';
    const sessionSpan = document.createElement('span');
    sessionSpan.textContent = 'Session';
    sessionRow.appendChild(sessionBox);
    sessionRow.appendChild(sessionSpan);
    const syncExp = () => {
      expInput.disabled = sessionBox.checked;
      expInput.closest('.form-row').classList.toggle('form-row-locked', sessionBox.checked);
      // Unchecking = wanting a persistent cookie; if Expiration is still empty, auto-fill it to "now + 1 day" (the user can change it),
      // so forgetting to fill it doesn't make readForm omit expirationDate and silently fall back to a session cookie. Only fills when empty, never overwrites a pre-filled edit value.
      if (!sessionBox.checked && expInput.value === '') {
        const tomorrow = Math.floor(Date.now() / 1000) + 86400;
        expInput.value = CE.format.unixToDatetimeLocal(tomorrow);
      }
    };
    sessionBox.addEventListener('change', syncExp);
    syncExp();   // sync once initially
    inputs.session = sessionBox;
    wrap.appendChild(sessionRow);

    const checks = [['secure', 'Secure'], ['httpOnly', 'HttpOnly']];
    for (const [key, label] of checks) {
      const row = document.createElement('label');
      row.className = 'form-check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!cookie[key];
      inputs[key] = input;
      const span = document.createElement('span');
      span.textContent = label;
      row.appendChild(input);
      row.appendChild(span);
      wrap.appendChild(row);
    }

    // sameSite is an enum, so use a dropdown rather than free input to avoid writing an invalid value the browser rejects.
    const ssRow = document.createElement('label');
    ssRow.className = 'form-row';
    const ssSpan = document.createElement('span');
    ssSpan.textContent = 'SameSite';
    const ss = document.createElement('select');
    for (const opt of ['no_restriction', 'lax', 'strict', 'unspecified']) {
      const o = document.createElement('option');
      o.value = opt; o.textContent = opt;
      if (cookie.sameSite === opt) o.selected = true;
      ss.appendChild(o);
    }
    inputs.sameSite = ss;
    ssRow.appendChild(ssSpan); ssRow.appendChild(ss);
    wrap.appendChild(ssRow);

    const err = document.createElement('div');
    err.className = 'error form-error';

    // The actions area sticks to the bottom edge of #content: error row on top, button row below, kept fixed and visible together,
    // so no matter how long the form gets you don't have to scroll down to see "why didn't it save" (the error scrolling out of view was a pain point in the previous version).
    const actions = document.createElement('div');
    actions.className = 'form-actions';
    actions.appendChild(err);
    const save = render.button('Save', () => {
      onSubmit(render.readForm(inputs), (message) => { err.textContent = message; });
    });
    const cancel = render.button('Cancel', onCancel);
    const buttons = document.createElement('div');
    buttons.className = 'form-buttons';
    buttons.appendChild(save); buttons.appendChild(cancel);
    actions.appendChild(buttons);
    wrap.appendChild(actions);

    container.appendChild(wrap);
  },

  // Empty path defaults to '/'; when Session is checked, expirationDate is not emitted.
  readForm(inputs) {
    const out = {
      name: inputs.name.value,
      value: inputs.value.value,
      domain: inputs.domain.value,
      path: inputs.path.value || '/',
      secure: inputs.secure.checked,
      httpOnly: inputs.httpOnly.checked,
      sameSite: inputs.sameSite.value,
    };
    if (!inputs.session.checked) {
      const exp = inputs.expirationDate.value;
      // Non-empty converts to unix seconds (an invalid string yields NaN, caught and reported by saveCookie); an empty string omits the field.
      if (exp !== '') out.expirationDate = CE.format.datetimeLocalToUnix(exp);
    }
    return out;
  },
};

// Browser-dependent: attaches to the global CE.render only, no module.exports.
(function (root) {
  (root.CE = root.CE || {}).render = render;
})(typeof globalThis !== 'undefined' ? globalThis : this);
