'use strict';
/* Nana's Corner Manager — dashboard frontend. Vanilla JS, no dependencies. */

var STATUSES = ['New', 'Confirmed', 'Completed', 'Declined'];
var ORDER_STATUSES = ['Needed', 'Ordered', 'Received'];
var TIME_OPTIONS = ['Morning', 'Afternoon', 'Evening'];

var state = {
  bookings: [],
  orders: [],
  blackouts: [],
  blackoutPush: null,
  calYear: null,
  calMonth: null, // 0-based
  selectedDate: null,
  listQuery: '',
  listStatus: '',
  listOffering: '',
  orderStatus: '',
  editingOrderId: null,
};

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function todayStr() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function prettyDate(iso) {
  if (!iso) return '—';
  var parts = iso.split('-');
  if (parts.length !== 3) return esc(iso);
  var d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
  return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

function money(n) {
  var v = Number(n || 0);
  return '$' + v.toFixed(2);
}

function toast(msg) {
  var old = document.querySelector('.toast');
  if (old) old.remove();
  var el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(function () { el.remove(); }, 3500);
}

function api(path, method, body) {
  var opts = { method: method || 'GET', headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(path, opts).then(function (res) {
    return res.json().then(function (data) {
      if (!res.ok) throw new Error((data && data.error) || ('Request failed (' + res.status + ')'));
      return data;
    });
  });
}

function loadData() {
  return Promise.all([
    api('/api/bookings').then(function (b) { state.bookings = b; }),
    api('/api/orders').then(function (o) { state.orders = o; }),
    api('/api/blackouts').then(setBlackouts),
  ]);
}

function setBlackouts(r) {
  state.blackouts = r.ranges || [];
  state.blackoutPush = r.push || null;
}

function blackoutFor(iso) {
  for (var i = 0; i < state.blackouts.length; i++) {
    var b = state.blackouts[i];
    if (iso >= b.start && iso <= b.end) return b;
  }
  return null;
}

function rangeLabel(b) {
  return b.start === b.end ? prettyDate(b.start) : prettyDate(b.start) + ' – ' + prettyDate(b.end);
}

function bookingById(id) {
  for (var i = 0; i < state.bookings.length; i++) {
    if (state.bookings[i].id === id) return state.bookings[i];
  }
  return null;
}

function orderById(id) {
  for (var i = 0; i < state.orders.length; i++) {
    if (state.orders[i].id === id) return state.orders[i];
  }
  return null;
}

function offeringOptions() {
  var seen = {};
  var out = [];
  state.bookings.forEach(function (b) {
    if (b.offering && !seen[b.offering]) { seen[b.offering] = true; out.push(b.offering); }
  });
  return out.sort();
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

function route() {
  var hash = location.hash || '#/';
  var parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  var app = document.getElementById('app');
  document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.remove('active'); });

  if (parts.length === 0) {
    setActive('calendar');
    renderCalendar(app);
  } else if (parts[0] === 'bookings' && parts[1] === 'new') {
    setActive('new');
    renderBookingForm(app, null);
  } else if (parts[0] === 'bookings') {
    setActive('bookings');
    renderBookings(app);
  } else if (parts[0] === 'booking' && parts[1]) {
    setActive('bookings');
    renderDetail(app, parts[1]);
  } else if (parts[0] === 'orders') {
    setActive('orders');
    renderOrders(app);
  } else {
    setActive('calendar');
    renderCalendar(app);
  }
  window.scrollTo(0, 0);
}

function setActive(name) {
  var a = document.querySelector('[data-nav="' + name + '"]');
  if (a) a.classList.add('active');
}

window.addEventListener('hashchange', route);

// ---------------------------------------------------------------------------
// Version and updates (desktop app only; the plain server has no window.ncmApp)
// ---------------------------------------------------------------------------

function setupUpdates() {
  var box = document.getElementById('app-version');
  if (!box || !window.ncmApp) return;
  var info = null;

  function draw(status) {
    if (!info) return;
    var s = status || { state: 'idle' };
    var text = 'Version ' + info.version;
    var showButton = info.updates;
    var buttonText = 'Check for updates';
    if (s.state === 'checking') { text += ' · Checking for updates…'; showButton = false; }
    else if (s.state === 'downloading') { text += ' · Downloading version ' + s.version + '… ' + (s.percent || 0) + '%'; showButton = false; }
    else if (s.state === 'installing') { text += ' · Installing version ' + s.version + '. The app will reopen in a moment.'; showButton = false; }
    else if (s.state === 'available') { text += ' · Version ' + s.version + ' is available'; buttonText = 'Update'; }
    else if (s.state === 'current') { text += ' · Up to date'; }
    else if (s.state === 'error') { text += ' · Update check failed'; buttonText = 'Try again'; }

    box.textContent = text + (showButton ? ' · ' : '');
    if (showButton) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn linklike';
      b.textContent = buttonText;
      b.addEventListener('click', function () { window.ncmApp.checkForUpdates(); });
      box.appendChild(b);
    }
    box.hidden = false;
  }

  window.ncmApp.info().then(function (i) {
    if (!i) return;
    info = i;
    return window.ncmApp.updateStatus().then(draw);
  }).catch(function () {});
  window.ncmApp.onUpdateStatus(draw);
}

setupUpdates();

// ---------------------------------------------------------------------------
// Calendar view
// ---------------------------------------------------------------------------

function renderCalendar(app) {
  var now = new Date();
  if (state.calYear === null) {
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
  }
  if (!state.selectedDate) state.selectedDate = todayStr();

  var y = state.calYear, m = state.calMonth;
  var monthName = new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  var firstDow = new Date(y, m, 1).getDay();
  var daysInMonth = new Date(y, m + 1, 0).getDate();
  var today = todayStr();

  var byDate = {};
  state.bookings.forEach(function (b) {
    if (!b.preferredDate) return;
    (byDate[b.preferredDate] = byDate[b.preferredDate] || []).push(b);
  });

  var cells = '';
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(function (d) {
    cells += '<div class="cal-dow">' + d + '</div>';
  });
  for (var i = 0; i < firstDow; i++) cells += '<div class="cal-day blank"></div>';
  for (var day = 1; day <= daysInMonth; day++) {
    var iso = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    var list = byDate[iso] || [];
    var cls = 'cal-day';
    if (iso === today) cls += ' today';
    if (iso === state.selectedDate) cls += ' selected';
    var off = blackoutFor(iso);
    if (off) cls += ' blackout';
    var dots = list.slice(0, 4).map(function (b) {
      return '<span class="dot ' + esc(b.status) + '" title="' + esc(b.status) + '"></span>';
    }).join('');
    var minis = list.slice(0, 2).map(function (b) {
      return '<span class="mini"><b>' + esc(b.name) + '</b> · ' + esc(b.offering || '') + '</span>';
    }).join('');
    if (list.length > 2) minis += '<span class="mini">+' + (list.length - 2) + ' more</span>';
    if (off) minis = '<span class="mini off">Unavailable</span>' + minis;
    cells += '<button type="button" class="' + cls + '" data-date="' + iso + '"' +
      (off ? ' title="Blackout' + (off.note ? ': ' + esc(off.note) : '') + '"' : '') + '>' +
      '<span class="num">' + day + '</span>' +
      '<span class="dots">' + dots + '</span>' + minis + '</button>';
  }

  var selected = byDate[state.selectedDate] || [];
  var selectedOff = blackoutFor(state.selectedDate);
  var dayHtml = '<div class="card"><h3>' + prettyDate(state.selectedDate) + '</h3>' +
    (selectedOff ? '<p class="blackout-note">Blackout date' + (selectedOff.note ? ': ' + esc(selectedOff.note) : '') +
      '. The website won\'t accept bookings for it.</p>' : '');
  if (!selected.length) {
    dayHtml += '<p class="muted">No bookings on this day.</p>' +
      '<a class="btn small" href="#/bookings/new">+ Add a booking</a>';
  } else {
    dayHtml += '<ul class="list">' + selected.map(function (b) {
      return '<li><span class="pill ' + esc(b.status) + '">' + esc(b.status) + '</span>' +
        '<span class="grow"><span class="title"><a href="#/booking/' + esc(b.id) + '">' + esc(b.name) + '</a></span><br>' +
        '<span class="muted small">' + esc(b.offering || '—') + ' · ' + esc(b.timeOfDay || '') +
        (b.people !== '' && b.people !== undefined ? ' · ' + esc(b.people) + ' people' : '') + '</span></span>' +
        '<a class="btn outline small" href="#/booking/' + esc(b.id) + '">Open</a></li>';
    }).join('') + '</ul>';
  }
  dayHtml += '</div>';

  app.innerHTML =
    '<div class="cal-head"><h2 class="hand" style="font-size:2rem">Calendar</h2>' +
    '<div class="cal-nav">' +
    '<button type="button" class="btn outline small" id="cal-prev">‹ Prev</button>' +
    '<button type="button" class="btn outline small" id="cal-today">Today</button>' +
    '<button type="button" class="btn outline small" id="cal-next">Next ›</button>' +
    '</div></div>' +
    '<div class="card"><h3 style="text-align:center">' + esc(monthName) + '</h3>' +
    '<div class="cal-grid">' + cells + '</div></div>' + dayHtml +
    '<div class="card" id="blackout-card"></div>';
  renderBlackoutCard(document.getElementById('blackout-card'), app);

  document.getElementById('cal-prev').addEventListener('click', function () {
    state.calMonth -= 1;
    if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
    renderCalendar(app);
  });
  document.getElementById('cal-next').addEventListener('click', function () {
    state.calMonth += 1;
    if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
    renderCalendar(app);
  });
  document.getElementById('cal-today').addEventListener('click', function () {
    var n = new Date();
    state.calYear = n.getFullYear();
    state.calMonth = n.getMonth();
    state.selectedDate = todayStr();
    renderCalendar(app);
  });
  app.querySelectorAll('.cal-day[data-date]').forEach(function (el) {
    el.addEventListener('click', function () {
      state.selectedDate = el.getAttribute('data-date');
      renderCalendar(app);
    });
  });
}

// ---------------------------------------------------------------------------
// Blackout dates (vacations, holidays)
// ---------------------------------------------------------------------------

function blackoutPushText(p) {
  if (!p) return { cls: '', text: '' };
  if (p.lastError) return { cls: 'error', text: 'Website not updated: ' + p.lastError };
  if (p.lastPush) return { cls: 'ok', text: 'Website updated ' + timeStr(p.lastPush) + '. Visitors can\'t request these dates.' };
  if (p.pending) return { cls: '', text: 'Updating the website…' };
  return { cls: '', text: '' };
}

function bookingsInRange(b) {
  return state.bookings.filter(function (x) {
    return x.status !== 'Declined' && x.preferredDate >= b.start && x.preferredDate <= b.end;
  }).length;
}

function renderBlackoutCard(card, app) {
  if (!card) return;
  var today = todayStr();
  var upcoming = state.blackouts.filter(function (b) { return b.end >= today; });
  var pastCount = state.blackouts.length - upcoming.length;
  var push = blackoutPushText(state.blackoutPush);

  card.innerHTML =
    '<h3>Blackout dates</h3>' +
    '<p class="muted small">Vacations, holidays, or any day you\'re not available. The website\'s booking form ' +
    'shows these dates as unavailable and won\'t accept requests for them. Notes stay on this computer.</p>' +
    (upcoming.length ? '<ul class="list">' + upcoming.map(function (b) {
      var clash = bookingsInRange(b);
      return '<li><span class="pill off">Off</span><span class="grow"><span class="title">' + esc(rangeLabel(b)) + '</span>' +
        (b.note ? '<br><span class="muted small">' + esc(b.note) + '</span>' : '') +
        (clash ? '<br><span class="small warn">' + clash + ' booking' + (clash === 1 ? '' : 's') +
          ' already on these dates.</span>' : '') +
        '</span><button type="button" class="btn outline small" data-remove="' + esc(b.id) + '">Remove</button></li>';
    }).join('') + '</ul>' : '<p class="empty">No upcoming blackout dates.</p>') +
    (pastCount ? '<p class="muted small">' + pastCount + ' past blackout' + (pastCount === 1 ? '' : 's') + ' hidden.</p>' : '') +
    '<form id="blackout-form" class="add-row blackout-form">' +
    '<div class="field"><label for="bo-start">From</label><input type="date" id="bo-start" required min="' + today + '" value="' +
      esc(state.selectedDate >= today ? state.selectedDate : today) + '"></div>' +
    '<div class="field"><label for="bo-end">To <span class="hint">(optional)</span></label><input type="date" id="bo-end" min="' + today + '"></div>' +
    '<div class="field grow"><label for="bo-note">Note <span class="hint">(private)</span></label><input id="bo-note" maxlength="200" placeholder="e.g. Family vacation"></div>' +
    '<button type="submit" class="btn">Add blackout</button></form>' +
    (push.text ? '<p class="status-msg ' + push.cls + '" id="bo-status">' + esc(push.text) +
      (state.blackoutPush && state.blackoutPush.lastError ? ' <button type="button" class="btn outline small" id="bo-retry">Try again</button>' : '') +
      '</p>' : '<p class="status-msg" id="bo-status"></p>');

  function done(r) { setBlackouts(r); renderCalendar(app); }
  function fail(e) {
    var el = document.getElementById('bo-status');
    el.textContent = e.message; el.className = 'status-msg error';
  }

  document.getElementById('bo-start').addEventListener('change', function (e) {
    document.getElementById('bo-end').min = e.target.value || today;
  });
  document.getElementById('blackout-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var start = document.getElementById('bo-start').value;
    var end = document.getElementById('bo-end').value || start;
    var el = document.getElementById('bo-status');
    el.textContent = 'Saving and updating the website…'; el.className = 'status-msg';
    api('/api/blackouts', 'POST', { start: start, end: end, note: document.getElementById('bo-note').value })
      .then(function (r) { done(r); toast('Blackout added: ' + rangeLabel({ start: start, end: end })); })
      .catch(fail);
  });
  card.querySelectorAll('[data-remove]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      api('/api/blackouts/' + encodeURIComponent(btn.getAttribute('data-remove')), 'DELETE')
        .then(function (r) { done(r); toast('Blackout removed'); })
        .catch(fail);
    });
  });
  var retry = document.getElementById('bo-retry');
  if (retry) retry.addEventListener('click', function () {
    api('/api/blackouts/push', 'POST').then(done).catch(fail);
  });
}

// ---------------------------------------------------------------------------
// Bookings list + import
// ---------------------------------------------------------------------------

function renderBookings(app) {
  var offerings = offeringOptions();
  var filtered = state.bookings.filter(function (b) {
    if (state.listStatus && b.status !== state.listStatus) return false;
    if (state.listOffering && b.offering !== state.listOffering) return false;
    if (state.listQuery) {
      var q = state.listQuery.toLowerCase();
      var hay = [b.name, b.email, b.phone, b.offering, b.notes].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  var rows = filtered.map(function (b) {
    return '<li><span class="pill ' + esc(b.status) + '">' + esc(b.status) + '</span>' +
      '<span class="grow"><span class="title"><a href="#/booking/' + esc(b.id) + '">' + esc(b.name) + '</a></span><br>' +
      '<span class="muted small">' + esc(b.offering || '—') + ' · ' + prettyDate(b.preferredDate) +
      (b.timeOfDay ? ' · ' + esc(b.timeOfDay) : '') +
      (b.people !== '' && b.people !== undefined ? ' · ' + esc(b.people) + ' people' : '') + '</span></span>' +
      '<a class="btn outline small" href="#/booking/' + esc(b.id) + '">Open</a></li>';
  }).join('');

  app.innerHTML =
    '<div class="cal-head"><h2 class="hand" style="font-size:2rem">Bookings</h2>' +
    '<a class="btn" href="#/bookings/new">+ New Booking</a></div>' +
    '<div class="card"><div class="toolbar">' +
    '<input type="search" id="f-q" placeholder="Search name, email, offering…" value="' + esc(state.listQuery) + '">' +
    '<select id="f-status"><option value="">All statuses</option>' +
    STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (state.listStatus === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('') + '</select>' +
    '<select id="f-offering"><option value="">All offerings</option>' +
    offerings.map(function (o) {
      return '<option value="' + esc(o) + '"' + (state.listOffering === o ? ' selected' : '') + '>' + esc(o) + '</option>';
    }).join('') + '</select></div>' +
    (filtered.length ? '<ul class="list">' + rows + '</ul>'
      : '<p class="empty">No bookings match. Try clearing the filters, or add your first booking.</p>') +
    '</div>' +
    '<div class="card" id="sync-card"><h3>Google Sheet sync</h3><p class="muted small">Checking…</p></div>' +
    '<div class="card"><h3>Import from CSV</h3>' +
    '<p class="muted small">Import bookings exported from the Google Sheet the website form writes to. ' +
    'Columns: Received, Status, Offering, Preferred date, Backup date, Time of day, People, Name, Email, Phone, Notes. ' +
    'Rows that match an existing booking by email + preferred date are skipped.</p>' +
    '<div class="add-row"><input type="file" id="csv-file" accept=".csv,text/csv">' +
    '<button type="button" class="btn" id="csv-import">Import CSV</button></div>' +
    '<p class="status-msg" id="csv-status"></p></div>';

  document.getElementById('f-q').addEventListener('input', function (e) {
    state.listQuery = e.target.value;
    renderBookings(app);
    var q = document.getElementById('f-q');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
  });
  document.getElementById('f-status').addEventListener('change', function (e) {
    state.listStatus = e.target.value;
    renderBookings(app);
  });
  document.getElementById('f-offering').addEventListener('change', function (e) {
    state.listOffering = e.target.value;
    renderBookings(app);
  });
  renderSyncCard(document.getElementById('sync-card'));
  document.getElementById('csv-import').addEventListener('click', function () {
    var file = document.getElementById('csv-file').files[0];
    var statusEl = document.getElementById('csv-status');
    if (!file) { statusEl.textContent = 'Choose a CSV file first.'; statusEl.className = 'status-msg error'; return; }
    var reader = new FileReader();
    reader.onload = function () {
      fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: reader.result })
        .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.data.error || 'Import failed');
          statusEl.textContent = 'Imported ' + r.data.imported + ' booking(s), skipped ' + r.data.skipped + '.' +
            (r.data.errors && r.data.errors.length ? ' Notes: ' + r.data.errors.join(' ') : '');
          statusEl.className = 'status-msg ok';
          loadData().then(function () { renderBookings(app); toast('Import done'); });
        })
        .catch(function (e) {
          statusEl.textContent = e.message;
          statusEl.className = 'status-msg error';
        });
    };
    reader.readAsText(file);
  });
}

// ---------------------------------------------------------------------------
// Google Sheet sync
// ---------------------------------------------------------------------------

function timeStr(iso) {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}

function syncSummary(s) {
  if (!s.configured) return { cls: 'error', text: 'Not set up yet. Open Settings below to connect your Google Sheet.' };
  if (s.running) return { cls: '', text: 'Checking for new bookings…' };
  if (s.lastError) return { cls: 'error', text: s.lastError + (s.lastSync ? ' (last try ' + timeStr(s.lastSync) + ')' : '') };
  if (!s.lastSync) return { cls: '', text: 'Connected. First check starting…' };
  var r = s.lastResult || { imported: 0, total: 0 };
  return {
    cls: 'ok',
    text: 'Connected. Last checked ' + timeStr(s.lastSync) + ': ' +
      (r.imported ? r.imported + ' new booking' + (r.imported === 1 ? '' : 's') + ' added' : 'nothing new') +
      ' (' + r.total + ' in the sheet). Checks every 5 minutes.',
  };
}

function renderSyncCard(card) {
  if (!card) return;
  api('/api/sync').then(function (s) {
    var sum = syncSummary(s);
    card.innerHTML =
      '<h3>Google Sheet sync</h3>' +
      '<p class="muted small">New bookings from the website\'s Google Sheet are added here automatically. ' +
      'It only adds new ones: bookings you\'ve already planned are never changed.</p>' +
      '<p class="status-msg ' + sum.cls + '" id="sync-status">' + esc(sum.text) + '</p>' +
      '<div class="add-row"><button type="button" class="btn" id="sync-now">Check now</button></div>' +
      '<details id="sync-settings"' + (s.configured ? '' : ' open') + '><summary>Settings</summary>' +
      '<div class="field"><label>Apps Script web app URL</label>' +
      '<input id="sync-endpoint" value="' + esc(s.endpoint) + '" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<div class="field"><label>Passcode</label>' +
      '<p class="muted small">This passcode must match <b>BOARD_KEY</b> in Apps Script (Project Settings → Script Properties). ' +
      (s.hasKey ? 'One is saved on this computer.' : 'None yet: make one, then copy it into Apps Script.') + '</p>' +
      '<div class="add-row">' +
      (s.hasKey ? '<button type="button" class="btn outline small" id="sync-copy">Copy passcode</button>' : '') +
      '<button type="button" class="btn outline small" id="sync-newkey">' + (s.hasKey ? 'Make a new passcode' : 'Make a passcode') + '</button>' +
      '</div>' +
      '<input id="sync-key" type="password" placeholder="…or paste an existing passcode here" autocomplete="off"></div>' +
      '<div class="add-row"><button type="button" class="btn" id="sync-save">Save and check</button></div>' +
      '</details>';

    function show(st) { renderSyncCard(card); afterSync(st); }
    function fail(e) {
      var el = document.getElementById('sync-status');
      if (el) { el.textContent = e.message; el.className = 'status-msg error'; }
    }

    document.getElementById('sync-now').addEventListener('click', function () {
      var el = document.getElementById('sync-status');
      el.textContent = 'Checking for new bookings…'; el.className = 'status-msg';
      api('/api/sync', 'POST').then(show).catch(fail);
    });
    var copy = document.getElementById('sync-copy');
    if (copy) copy.addEventListener('click', function () {
      api('/api/sync/key').then(function (r) {
        return navigator.clipboard.writeText(r.key);
      }).then(function () { toast('Passcode copied. Paste it into Apps Script as BOARD_KEY.'); }).catch(fail);
    });
    document.getElementById('sync-newkey').addEventListener('click', function () {
      if (s.hasKey && !window.confirm('Make a new passcode? You\'ll need to paste the new one into Apps Script too, or syncing stops.')) return;
      api('/api/sync/new-key', 'POST').then(function (r) {
        return navigator.clipboard.writeText(r.key).then(function () {
          toast('New passcode made and copied. Paste it into Apps Script as BOARD_KEY.');
        }, function () { toast('New passcode made. Use "Copy passcode" to copy it.'); });
      }).then(function () { renderSyncCard(card); }).catch(fail);
    });
    document.getElementById('sync-save').addEventListener('click', function () {
      var el = document.getElementById('sync-status');
      el.textContent = 'Saving and checking…'; el.className = 'status-msg';
      api('/api/sync/settings', 'PUT', {
        endpoint: document.getElementById('sync-endpoint').value.trim(),
        key: document.getElementById('sync-key').value,
      }).then(show).catch(fail);
    });
  }).catch(function () {
    card.innerHTML = '<h3>Google Sheet sync</h3><p class="status-msg error">Could not reach the app\'s server.</p>';
  });
}

// When a sync adds bookings, refresh the lists, but don't disturb a form
// someone is filling in.
var lastSeenSync; // undefined until the first status check
function afterSync(s) {
  if (!s) return;
  var first = lastSeenSync === undefined;
  if (!first && (!s.lastSync || s.lastSync === lastSeenSync)) return;
  lastSeenSync = s.lastSync || null;
  var added = s.lastResult && s.lastResult.imported;
  if (!added) return;
  loadData().then(function () {
    var hash = location.hash || '#/';
    if (hash === '#/' || hash === '#/bookings') route();
    if (!first) toast(added + ' new booking' + (added === 1 ? '' : 's') + ' from the website');
  });
}

setInterval(function () {
  api('/api/sync').then(function (s) {
    afterSync(s);
    var card = document.getElementById('sync-card');
    if (card && !card.contains(document.activeElement)) renderSyncCard(card);
  }).catch(function () { /* app server not reachable; try again later */ });
}, 60 * 1000);
api('/api/sync').then(afterSync).catch(function () {});

// ---------------------------------------------------------------------------
// Add / edit booking form
// ---------------------------------------------------------------------------

function bookingFormFields(b) {
  b = b || {};
  function val(name, value) { return 'name="' + name + '" value="' + esc(value === undefined ? '' : value) + '"'; }
  return '<div class="form-grid">' +
    '<div class="field"><label>Name *</label><input required ' + val('name', b.name) + '></div>' +
    '<div class="field"><label>Offering</label><input ' + val('offering', b.offering) + ' placeholder="e.g. Birthday Party"></div>' +
    '<div class="field"><label>Preferred date *</label><input type="date" required ' + val('preferredDate', b.preferredDate) + '></div>' +
    '<div class="field"><label>Backup date</label><input type="date" ' + val('backupDate', b.backupDate) + '></div>' +
    '<div class="field"><label>Time of day</label><select name="timeOfDay"><option value="">—</option>' +
    TIME_OPTIONS.map(function (t) {
      return '<option' + (b.timeOfDay === t ? ' selected' : '') + '>' + t + '</option>';
    }).join('') + '</select></div>' +
    '<div class="field"><label>People</label><input type="number" min="0" step="1" ' + val('people', b.people) + '></div>' +
    '<div class="field"><label>Email</label><input type="email" ' + val('email', b.email) + '></div>' +
    '<div class="field"><label>Phone</label><input type="tel" ' + val('phone', b.phone) + '></div>' +
    '<div class="field"><label>Status</label><select name="status">' +
    STATUSES.map(function (s) {
      return '<option' + ((b.status || 'New') === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('') + '</select></div>' +
    '<div class="field"><label>Received</label><input type="date" ' + val('received', b.received) + '></div>' +
    '<div class="field full"><label>Notes</label><textarea name="notes">' + esc(b.notes || '') + '</textarea></div>' +
    '</div>';
}

function formData(form) {
  var data = {};
  new FormData(form).forEach(function (value, key) { data[key] = value; });
  if (data.people !== undefined && data.people !== '') data.people = parseInt(data.people, 10);
  return data;
}

function renderBookingForm(app, existing) {
  var isNew = !existing;
  app.innerHTML = '<h2 class="hand" style="font-size:2rem">' + (isNew ? 'New Booking' : 'Edit Booking') + '</h2>' +
    '<div class="card"><form id="booking-form">' + bookingFormFields(existing) +
    '<div class="form-actions"><button type="submit" class="btn">' + (isNew ? 'Add booking' : 'Save changes') + '</button>' +
    (isNew ? '<a class="btn outline" href="#/bookings">Cancel</a>'
      : '<a class="btn outline" href="#/booking/' + esc(existing.id) + '">Cancel</a>') + '</div>' +
    '<p class="status-msg" id="form-status"></p></form></div>';

  document.getElementById('booking-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var statusEl = document.getElementById('form-status');
    var data = formData(e.target);
    var req = isNew
      ? api('/api/bookings', 'POST', data)
      : api('/api/bookings/' + existing.id, 'PUT', data);
    req.then(function (saved) {
      toast(isNew ? 'Booking added' : 'Booking saved');
      return loadData().then(function () { location.hash = '#/booking/' + saved.id; });
    }).catch(function (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'status-msg error';
    });
  });
}

// ---------------------------------------------------------------------------
// Booking detail (planning page)
// ---------------------------------------------------------------------------

function renderDetail(app, id) {
  var b = bookingById(id);
  if (!b) {
    app.innerHTML = '<p class="empty">Booking not found.</p><p style="text-align:center"><a class="btn" href="#/bookings">Back to bookings</a></p>';
    return;
  }
  var costs = b.costs || { estimated: 0, deposit: 0, paid: 0 };
  var balance = Number(costs.estimated || 0) - Number(costs.paid || 0);
  var linkedOrders = state.orders.filter(function (o) { return o.bookingId === b.id; });

  var checklist = (b.checklist || []).map(function (t) {
    return '<div class="check-row"><input type="checkbox" data-task="' + esc(t.id) + '"' + (t.done ? ' checked' : '') + '>' +
      '<span class="grow' + (t.done ? ' done' : '') + '">' + esc(t.text) + '</span>' +
      '<button type="button" class="icon-btn" data-del-task="' + esc(t.id) + '">Delete</button></div>';
  }).join('');

  var inventory = (b.inventory || []).map(function (it) {
    return '<div class="check-row"><input type="checkbox" data-inv="' + esc(it.id) + '"' + (it.done ? ' checked' : '') + '>' +
      '<span class="grow' + (it.done ? ' done' : '') + '">' + esc(it.item) + '</span>' +
      '<span class="qty">× ' + esc(it.quantity === '' || it.quantity === undefined ? '—' : it.quantity) + '</span>' +
      '<button type="button" class="icon-btn" data-del-inv="' + esc(it.id) + '">Delete</button></div>';
  }).join('');

  app.innerHTML =
    '<div class="detail-head"><div><h1 class="hand">' + esc(b.name) + '</h1>' +
    '<p class="muted">' + esc(b.offering || '—') + ' · ' + prettyDate(b.preferredDate) +
    (b.timeOfDay ? ' · ' + esc(b.timeOfDay) : '') + '</p></div>' +
    '<div><span class="pill ' + esc(b.status) + '" style="font-size:1rem;padding:0.35rem 1rem">' + esc(b.status) + '</span></div></div>' +
    '<div class="card"><div class="detail-head"><h2>Booking details</h2>' +
    '<button type="button" class="btn outline small" id="edit-toggle">Edit details</button></div>' +
    '<dl class="kv">' +
    '<div><dt>Preferred date</dt><dd>' + prettyDate(b.preferredDate) + '</dd></div>' +
    '<div><dt>Backup date</dt><dd>' + prettyDate(b.backupDate) + '</dd></div>' +
    '<div><dt>Time of day</dt><dd>' + esc(b.timeOfDay || '—') + '</dd></div>' +
    '<div><dt>People</dt><dd>' + esc(b.people === '' || b.people === undefined ? '—' : b.people) + '</dd></div>' +
    '<div><dt>Email</dt><dd>' + (b.email ? '<a href="mailto:' + esc(b.email) + '">' + esc(b.email) + '</a>' : '—') + '</dd></div>' +
    '<div><dt>Phone</dt><dd>' + (b.phone ? '<a href="tel:' + esc(b.phone) + '">' + esc(b.phone) + '</a>' : '—') + '</dd></div>' +
    '<div><dt>Received</dt><dd>' + prettyDate(b.received) + '</dd></div>' +
    '<div><dt>Status</dt><dd>' + esc(b.status) + '</dd></div>' +
    '</dl>' +
    (b.notes ? '<h3 style="margin-top:1rem">Notes from customer</h3><p>' + esc(b.notes).replace(/\n/g, '<br>') + '</p>' : '') +
    '<div id="edit-slot"></div></div>' +

    '<div class="grid-2">' +
    '<div class="card"><h2>Planning checklist</h2>' +
    (checklist || '<p class="muted">Nothing yet — add the first prep task below.</p>') +
    '<div class="add-row"><input id="new-task" type="text" placeholder="Add a prep task…" maxlength="500">' +
    '<button type="button" class="btn small" id="add-task">Add</button></div></div>' +

    '<div class="card"><h2>Inventory needed</h2>' +
    (inventory || '<p class="muted">Nothing listed yet.</p>') +
    '<div class="add-row"><input id="new-inv-item" type="text" placeholder="Item…" maxlength="300">' +
    '<input id="new-inv-qty" class="qty" type="number" min="0" step="1" placeholder="Qty">' +
    '<button type="button" class="btn small" id="add-inv">Add</button></div></div>' +
    '</div>' +

    '<div class="grid-2">' +
    '<div class="card"><h2>Costs</h2>' +
    '<div class="form-grid"><div class="field"><label>Estimated cost ($)</label>' +
    '<input type="number" min="0" step="0.01" id="cost-est" value="' + esc(costs.estimated || 0) + '"></div>' +
    '<div class="field"><label>Deposit ($)</label>' +
    '<input type="number" min="0" step="0.01" id="cost-dep" value="' + esc(costs.deposit || 0) + '"></div>' +
    '<div class="field"><label>Amount paid ($)</label>' +
    '<input type="number" min="0" step="0.01" id="cost-paid" value="' + esc(costs.paid || 0) + '"></div>' +
    '<div class="field"><label>Balance due</label>' +
    '<div class="balance' + (balance > 0 ? ' due' : '') + '">' + money(Math.max(balance, 0)) + '</div></div></div>' +
    '<div class="form-actions"><button type="button" class="btn small" id="save-costs">Save costs</button></div>' +
    '<p class="status-msg" id="costs-status"></p></div>' +

    '<div class="card"><h2>Orders for this booking</h2>' +
    (linkedOrders.length ? '<ul class="list">' + linkedOrders.map(function (o) {
      return '<li><span class="pill ' + esc(o.status) + '">' + esc(o.status) + '</span>' +
        '<span class="grow"><span class="title">' + esc(o.item) + '</span><br>' +
        '<span class="muted small">' + esc(o.vendor || '') + (o.dueDate ? ' · due ' + prettyDate(o.dueDate) : '') + '</span></span>' +
        '<a class="btn outline small" href="#/orders">Manage</a></li>';
    }).join('') + '</ul>' : '<p class="muted">No orders linked to this booking yet.</p>') +
    '<p><a class="btn outline small" href="#/orders">Go to Orders</a></p></div>' +
    '</div>' +

    '<div class="grid-2">' +
    '<div class="card"><h2>Vendor notes</h2>' +
    '<div class="field"><textarea id="vendor-notes" placeholder="Caterer, venue, rentals — contacts, times, anything the vendors need to know…">' + esc(b.vendorNotes || '') + '</textarea></div>' +
    '<div class="form-actions"><button type="button" class="btn small" id="save-vendor">Save vendor notes</button></div></div>' +
    '<div class="card"><h2>Internal notes</h2>' +
    '<div class="field"><textarea id="internal-notes" placeholder="Only your team sees this — reminders, follow-ups, things to double-check…">' + esc(b.internalNotes || '') + '</textarea></div>' +
    '<div class="form-actions"><button type="button" class="btn small" id="save-internal">Save internal notes</button></div></div>' +
    '</div>' +

    '<div class="card"><button type="button" class="btn danger" id="delete-booking">Delete this booking</button></div>';

  function refresh() { loadData().then(function () { renderDetail(app, id); }); }

  function saveFields(fields, okMsg) {
    return api('/api/bookings/' + id, 'PUT', fields)
      .then(function () { toast(okMsg || 'Saved'); refresh(); })
      .catch(function (e) { toast('Could not save: ' + e.message); });
  }

  document.getElementById('edit-toggle').addEventListener('click', function () {
    var slot = document.getElementById('edit-slot');
    slot.innerHTML = '<form id="edit-form" style="margin-top:1.2rem">' + bookingFormFields(b) +
      '<div class="form-actions"><button type="submit" class="btn">Save changes</button></div>' +
      '<p class="status-msg" id="edit-status"></p></form>';
    document.getElementById('edit-form').addEventListener('submit', function (e) {
      e.preventDefault();
      api('/api/bookings/' + id, 'PUT', formData(e.target))
        .then(function () { toast('Booking saved'); refresh(); })
        .catch(function (err) {
          var s = document.getElementById('edit-status');
          s.textContent = err.message;
          s.className = 'status-msg error';
        });
    });
  });

  app.querySelectorAll('[data-task]').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var list = (b.checklist || []).map(function (t) {
        return t.id === cb.getAttribute('data-task') ? Object.assign({}, t, { done: cb.checked }) : t;
      });
      saveFields({ checklist: list });
    });
  });
  app.querySelectorAll('[data-del-task]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var list = (b.checklist || []).filter(function (t) { return t.id !== btn.getAttribute('data-del-task'); });
      saveFields({ checklist: list }, 'Task deleted');
    });
  });
  document.getElementById('add-task').addEventListener('click', function () {
    var input = document.getElementById('new-task');
    var text = input.value.trim();
    if (!text) return;
    var list = (b.checklist || []).slice();
    list.push({ id: 't_' + Date.now().toString(36), text: text, done: false });
    saveFields({ checklist: list }, 'Task added');
  });

  app.querySelectorAll('[data-inv]').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var list = (b.inventory || []).map(function (it) {
        return it.id === cb.getAttribute('data-inv') ? Object.assign({}, it, { done: cb.checked }) : it;
      });
      saveFields({ inventory: list });
    });
  });
  app.querySelectorAll('[data-del-inv]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var list = (b.inventory || []).filter(function (it) { return it.id !== btn.getAttribute('data-del-inv'); });
      saveFields({ inventory: list }, 'Item removed');
    });
  });
  document.getElementById('add-inv').addEventListener('click', function () {
    var item = document.getElementById('new-inv-item').value.trim();
    var qtyRaw = document.getElementById('new-inv-qty').value;
    if (!item) return;
    var list = (b.inventory || []).slice();
    list.push({ id: 'i_' + Date.now().toString(36), item: item, quantity: qtyRaw === '' ? '' : parseInt(qtyRaw, 10), done: false });
    saveFields({ inventory: list }, 'Item added');
  });

  document.getElementById('save-costs').addEventListener('click', function () {
    var est = parseFloat(document.getElementById('cost-est').value);
    var dep = parseFloat(document.getElementById('cost-dep').value);
    var paid = parseFloat(document.getElementById('cost-paid').value);
    saveFields({ costs: {
      estimated: Number.isFinite(est) ? est : 0,
      deposit: Number.isFinite(dep) ? dep : 0,
      paid: Number.isFinite(paid) ? paid : 0,
    } }, 'Costs saved');
  });

  document.getElementById('save-vendor').addEventListener('click', function () {
    saveFields({ vendorNotes: document.getElementById('vendor-notes').value }, 'Vendor notes saved');
  });
  document.getElementById('save-internal').addEventListener('click', function () {
    saveFields({ internalNotes: document.getElementById('internal-notes').value }, 'Internal notes saved');
  });

  document.getElementById('delete-booking').addEventListener('click', function () {
    if (!window.confirm('Delete the booking for ' + b.name + '? This cannot be undone.')) return;
    api('/api/bookings/' + id, 'DELETE').then(function () {
      toast('Booking deleted');
      loadData().then(function () { location.hash = '#/bookings'; });
    }).catch(function (e) { toast('Could not delete: ' + e.message); });
  });
}

// ---------------------------------------------------------------------------
// Orders view
// ---------------------------------------------------------------------------

function orderFormFields(o) {
  o = o || {};
  var bookingOpts = '<option value="">— No booking —</option>' + state.bookings.map(function (b) {
    return '<option value="' + esc(b.id) + '"' + (o.bookingId === b.id ? ' selected' : '') + '>' +
      esc(b.name) + ' · ' + prettyDate(b.preferredDate) + '</option>';
  }).join('');
  return '<div class="form-grid">' +
    '<div class="field"><label>Item *</label><input required name="item" value="' + esc(o.item || '') + '" placeholder="e.g. 30 white folding chairs"></div>' +
    '<div class="field"><label>Vendor</label><input name="vendor" value="' + esc(o.vendor || '') + '" placeholder="e.g. Party Rentals Co."></div>' +
    '<div class="field"><label>Quantity</label><input type="number" min="0" step="1" name="quantity" value="' + esc(o.quantity === undefined ? '' : o.quantity) + '"></div>' +
    '<div class="field"><label>Cost ($)</label><input type="number" min="0" step="0.01" name="cost" value="' + esc(o.cost === undefined ? '' : o.cost) + '"></div>' +
    '<div class="field"><label>Status</label><select name="status">' +
    ORDER_STATUSES.map(function (s) {
      return '<option' + ((o.status || 'Needed') === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('') + '</select></div>' +
    '<div class="field"><label>Due date</label><input type="date" name="dueDate" value="' + esc(o.dueDate || '') + '"></div>' +
    '<div class="field full"><label>Linked booking</label><select name="bookingId">' + bookingOpts + '</select></div>' +
    '<div class="field full"><label>Notes</label><textarea name="notes">' + esc(o.notes || '') + '</textarea></div>' +
    '</div>';
}

function renderOrders(app) {
  var filtered = state.orders.filter(function (o) {
    return !state.orderStatus || o.status === state.orderStatus;
  });
  var editing = state.editingOrderId ? orderById(state.editingOrderId) : null;

  var rows = filtered.map(function (o) {
    var linked = o.bookingId ? bookingById(o.bookingId) : null;
    return '<tr><td><b>' + esc(o.item) + '</b>' +
      (o.notes ? '<br><span class="muted small">' + esc(o.notes) + '</span>' : '') + '</td>' +
      '<td>' + esc(o.vendor || '—') + '</td>' +
      '<td>' + esc(o.quantity === '' || o.quantity === undefined ? '—' : o.quantity) + '</td>' +
      '<td>' + money(o.cost || 0) + '</td>' +
      '<td><span class="pill ' + esc(o.status) + '">' + esc(o.status) + '</span></td>' +
      '<td>' + prettyDate(o.dueDate) + '</td>' +
      '<td>' + (linked ? '<a href="#/booking/' + esc(linked.id) + '">' + esc(linked.name) + '</a>' : '—') + '</td>' +
      '<td><button type="button" class="btn outline small" data-edit-order="' + esc(o.id) + '">Edit</button> ' +
      '<button type="button" class="icon-btn" data-del-order="' + esc(o.id) + '">Delete</button></td></tr>';
  }).join('');

  app.innerHTML =
    '<div class="cal-head"><h2 class="hand" style="font-size:2rem">Orders</h2></div>' +
    '<div class="card"><h3>' + (editing ? 'Edit order' : 'New order') + '</h3>' +
    '<form id="order-form">' + orderFormFields(editing) +
    '<div class="form-actions"><button type="submit" class="btn">' + (editing ? 'Save changes' : 'Add order') + '</button>' +
    (editing ? '<button type="button" class="btn outline" id="order-cancel">Cancel</button>' : '') + '</div>' +
    '<p class="status-msg" id="order-status"></p></form></div>' +
    '<div class="card"><div class="toolbar"><select id="f-order-status"><option value="">All statuses</option>' +
    ORDER_STATUSES.map(function (s) {
      return '<option' + (state.orderStatus === s ? ' selected' : '') + '>' + s + '</option>';
    }).join('') + '</select></div>' +
    (filtered.length ? '<div style="overflow-x:auto"><table class="data"><thead><tr>' +
      '<th>Item</th><th>Vendor</th><th>Qty</th><th>Cost</th><th>Status</th><th>Due</th><th>Booking</th><th></th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p class="empty">No orders yet. Add your first supply or vendor order above.</p>') +
    '</div>';

  document.getElementById('f-order-status').addEventListener('change', function (e) {
    state.orderStatus = e.target.value;
    renderOrders(app);
  });
  document.getElementById('order-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var data = formData(e.target);
    if (data.quantity !== undefined && data.quantity !== '') data.quantity = parseInt(data.quantity, 10);
    if (data.cost !== undefined && data.cost !== '') data.cost = parseFloat(data.cost);
    var statusEl = document.getElementById('order-status');
    var req = editing
      ? api('/api/orders/' + editing.id, 'PUT', data)
      : api('/api/orders', 'POST', data);
    req.then(function () {
      state.editingOrderId = null;
      toast(editing ? 'Order saved' : 'Order added');
      loadData().then(function () { renderOrders(app); });
    }).catch(function (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'status-msg error';
    });
  });
  var cancelBtn = document.getElementById('order-cancel');
  if (cancelBtn) cancelBtn.addEventListener('click', function () {
    state.editingOrderId = null;
    renderOrders(app);
  });
  app.querySelectorAll('[data-edit-order]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.editingOrderId = btn.getAttribute('data-edit-order');
      renderOrders(app);
      window.scrollTo(0, 0);
    });
  });
  app.querySelectorAll('[data-del-order]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var o = orderById(btn.getAttribute('data-del-order'));
      if (!o) return;
      if (!window.confirm('Delete the order for "' + o.item + '"?')) return;
      api('/api/orders/' + o.id, 'DELETE').then(function () {
        toast('Order deleted');
        loadData().then(function () { renderOrders(app); });
      }).catch(function (e) { toast('Could not delete: ' + e.message); });
    });
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

loadData().then(route).catch(function (e) {
  document.getElementById('app').innerHTML =
    '<p class="empty">Could not reach the server. Is it running? Try <code>node server.js</code> and refresh.</p>';
});
