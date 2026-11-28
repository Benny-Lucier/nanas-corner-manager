'use strict';
/**
 * Nana's Corner Manager — local dashboard server.
 *
 * Zero external dependencies: Node.js built-ins only (http, fs, path).
 * Data lives in data/bookings.json and data/orders.json.
 *
 * Run:  node server.js        (or PORT=4000 node server.js)
 * Then: open http://localhost:3000
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
// Only this computer can open the dashboard, unless HOST is set: HOST=0.0.0.0
// lets other devices on your network in (there is no login, so home Wi-Fi only).
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
// The desktop app keeps data in Documents (see electron/main.js); `node server.js` uses ./data.
const DATA_DIR = process.env.NCM_DATA_DIR || path.join(ROOT, 'data');
const BOOKINGS_FILE = path.join(DATA_DIR, 'bookings.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const BLACKOUTS_FILE = path.join(DATA_DIR, 'blackouts.json');

const BOOKING_STATUSES = ['New', 'Confirmed', 'Completed', 'Declined'];
const ORDER_STATUSES = ['Needed', 'Ordered', 'Received'];

const MAX_JSON_BODY = 1024 * 1024; // 1 MB
const MAX_CSV_BODY = 5 * 1024 * 1024; // 5 MB

// ---------------------------------------------------------------------------
// Data store (JSON files, atomic writes)
// ---------------------------------------------------------------------------

function ensureDataFiles() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) { /* ignore */ }
  for (const file of [BOOKINGS_FILE, ORDERS_FILE, BLACKOUTS_FILE]) {
    if (!fs.existsSync(file)) {
      try { fs.writeFileSync(file, '[]\n', 'utf8'); } catch (_) { /* ignore */ }
    }
  }
}

function loadCollection(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

/** Atomic write: write a temp file in the same directory, then rename. */
function saveCollection(file, items) {
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function newId(prefix) {
  return prefix + '_' + Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8);
}

function uniqueId(prefix, items) {
  let id = newId(prefix);
  let guard = 0;
  while (items.some((x) => x.id === id) && guard < 10) {
    id = newId(prefix);
    guard += 1;
  }
  return id;
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function isValidDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isValidEmail(s) {
  return typeof s === 'string' && /^\S+@\S+\.\S+$/.test(s);
}

function asCleanString(v, maxLen) {
  if (v === undefined || v === null) return '';
  const s = String(v).trim();
  return s.slice(0, maxLen || 2000);
}

function asNonNegativeNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function asNonNegativeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Normalize a date from the sheet/CSV into YYYY-MM-DD, or '' if unknown. */
function normalizeDate(value) {
  if (value === undefined || value === null) return '';
  const s = String(value).trim();
  if (!s) return '';
  if (isValidDateString(s)) return s;
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const iso = mdy[3] + '-' + mdy[1].padStart(2, '0') + '-' + mdy[2].padStart(2, '0');
    return isValidDateString(iso) ? iso : '';
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    const iso = y + '-' + m + '-' + d;
    return isValidDateString(iso) ? iso : '';
  }
  return '';
}

function validateBookingFields(body, isCreate) {
  const errors = [];
  const out = {};

  if (body.status !== undefined) {
    if (!BOOKING_STATUSES.includes(body.status)) {
      errors.push('status must be one of: ' + BOOKING_STATUSES.join(', '));
    } else {
      out.status = body.status;
    }
  }
  if (body.offering !== undefined) out.offering = asCleanString(body.offering, 200);
  if (body.preferredDate !== undefined) {
    const d = normalizeDate(body.preferredDate);
    if (!d && String(body.preferredDate || '').trim() !== '') {
      errors.push('preferredDate is not a valid date');
    } else {
      out.preferredDate = d;
    }
  }
  if (body.backupDate !== undefined) {
    const d = normalizeDate(body.backupDate);
    if (!d && String(body.backupDate || '').trim() !== '') {
      errors.push('backupDate is not a valid date');
    } else {
      out.backupDate = d;
    }
  }
  if (body.timeOfDay !== undefined) out.timeOfDay = asCleanString(body.timeOfDay, 100);
  if (body.people !== undefined) {
    if (body.people === '' || body.people === null) {
      out.people = '';
    } else {
      const n = asNonNegativeInt(body.people);
      if (n === null) errors.push('people must be a whole number of 0 or more');
      else out.people = n;
    }
  }
  if (body.name !== undefined) out.name = asCleanString(body.name, 200);
  if (body.email !== undefined) {
    const e = asCleanString(body.email, 200);
    if (e !== '' && !isValidEmail(e)) errors.push('email does not look valid');
    else out.email = e;
  }
  if (body.phone !== undefined) out.phone = asCleanString(body.phone, 100);
  if (body.notes !== undefined) out.notes = asCleanString(body.notes, 5000);
  if (body.received !== undefined) {
    const d = normalizeDate(body.received);
    out.received = d;
  }
  if (body.vendorNotes !== undefined) out.vendorNotes = asCleanString(body.vendorNotes, 5000);
  if (body.internalNotes !== undefined) out.internalNotes = asCleanString(body.internalNotes, 5000);

  if (body.checklist !== undefined) {
    if (!Array.isArray(body.checklist)) {
      errors.push('checklist must be an array');
    } else {
      out.checklist = body.checklist.map((t) => ({
        id: typeof t.id === 'string' ? t.id : newId('t'),
        text: asCleanString(t.text, 500),
        done: t.done === true,
      })).filter((t) => t.text !== '');
    }
  }
  if (body.inventory !== undefined) {
    if (!Array.isArray(body.inventory)) {
      errors.push('inventory must be an array');
    } else {
      const bad = body.inventory.some((it) => {
        if (it.quantity === '' || it.quantity === null || it.quantity === undefined) return false;
        return asNonNegativeInt(it.quantity) === null;
      });
      if (bad) {
        errors.push('inventory quantities must be whole numbers of 0 or more');
      } else {
        out.inventory = body.inventory.map((it) => ({
          id: typeof it.id === 'string' ? it.id : newId('i'),
          item: asCleanString(it.item, 300),
          quantity: (it.quantity === '' || it.quantity === null || it.quantity === undefined)
            ? '' : asNonNegativeInt(it.quantity),
          done: it.done === true,
        })).filter((it) => it.item !== '');
      }
    }
  }
  if (body.costs !== undefined) {
    if (typeof body.costs !== 'object' || body.costs === null || Array.isArray(body.costs)) {
      errors.push('costs must be an object');
    } else {
      const costs = {};
      let badCost = false;
      for (const key of ['estimated', 'deposit', 'paid']) {
        if (body.costs[key] !== undefined) {
          if (body.costs[key] === '' || body.costs[key] === null) {
            costs[key] = 0;
          } else {
            const n = asNonNegativeNumber(body.costs[key]);
            if (n === null) badCost = true;
            else costs[key] = n;
          }
        }
      }
      if (badCost) errors.push('costs must be numbers of 0 or more');
      else out.costs = costs;
    }
  }

  if (isCreate) {
    if (!out.name) errors.push('name is required');
    if (!out.preferredDate) errors.push('preferredDate is required');
  }
  return { errors, fields: out };
}

function validateOrderFields(body, isCreate) {
  const errors = [];
  const out = {};
  if (body.item !== undefined) out.item = asCleanString(body.item, 300);
  if (body.vendor !== undefined) out.vendor = asCleanString(body.vendor, 200);
  if (body.quantity !== undefined) {
    if (body.quantity === '' || body.quantity === null) {
      out.quantity = '';
    } else {
      const n = asNonNegativeInt(body.quantity);
      if (n === null) errors.push('quantity must be a whole number of 0 or more');
      else out.quantity = n;
    }
  }
  if (body.cost !== undefined) {
    if (body.cost === '' || body.cost === null) {
      out.cost = 0;
    } else {
      const n = asNonNegativeNumber(body.cost);
      if (n === null) errors.push('cost must be a number of 0 or more');
      else out.cost = n;
    }
  }
  if (body.status !== undefined) {
    if (!ORDER_STATUSES.includes(body.status)) {
      errors.push('status must be one of: ' + ORDER_STATUSES.join(', '));
    } else {
      out.status = body.status;
    }
  }
  if (body.dueDate !== undefined) {
    const d = normalizeDate(body.dueDate);
    if (!d && String(body.dueDate || '').trim() !== '') {
      errors.push('dueDate is not a valid date');
    } else {
      out.dueDate = d;
    }
  }
  if (body.bookingId !== undefined) out.bookingId = asCleanString(body.bookingId, 100);
  if (body.notes !== undefined) out.notes = asCleanString(body.notes, 5000);
  if (isCreate && !out.item) errors.push('item is required');
  return { errors, fields: out };
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

/** Minimal CSV parser: handles quoted fields, doubled quotes, CRLF. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

const CSV_COLUMNS = [
  'Received', 'Status', 'Offering', 'Preferred date', 'Backup date',
  'Time of day', 'People', 'Name', 'Email', 'Phone', 'Notes',
];

function importCsv(text, existing) {
  const rows = parseCsv(text);
  const result = { imported: 0, skipped: 0, errors: [] };
  if (rows.length === 0) {
    result.errors.push('No rows found in the CSV.');
    return result;
  }
  const header = rows[0].map((h) => String(h).trim());
  const idx = {};
  for (const col of CSV_COLUMNS) {
    const at = header.findIndex((h) => h.toLowerCase() === col.toLowerCase());
    if (at === -1) {
      result.errors.push('Missing column: ' + col);
      return result;
    }
    idx[col] = at;
  }
  const seen = seenKeys(existing);
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const get = (col) => (row[idx[col]] === undefined ? '' : String(row[idx[col]]).trim());
    importRecord({
      received: get('Received'),
      status: get('Status'),
      offering: get('Offering'),
      preferredDate: get('Preferred date'),
      backupDate: get('Backup date'),
      timeOfDay: get('Time of day'),
      people: get('People'),
      name: get('Name'),
      email: get('Email'),
      phone: get('Phone'),
      notes: get('Notes'),
    }, existing, seen, result, 'Row ' + (r + 1));
  }
  return result;
}

/** Duplicate check shared by CSV import and Google Sheet sync: same email + preferred date. */
function seenKeys(existing) {
  return new Set(existing.map((b) => (
    String(b.email || '').toLowerCase() + '|' + String(b.preferredDate || '')
  )));
}

/** Adds one booking from the sheet (raw strings) unless it's invalid or already there. */
function importRecord(rec, existing, seen, result, label) {
  const s = (k) => String(rec[k] === undefined || rec[k] === null ? '' : rec[k]).trim();
  const preferredDate = normalizeDate(s('preferredDate'));
  const name = s('name');
  const email = s('email');
  if (!name || !preferredDate) {
    result.skipped += 1;
    result.errors.push(label + ': skipped (needs a Name and a valid Preferred date).');
    return;
  }
  const key = email.toLowerCase() + '|' + preferredDate;
  if (seen.has(key)) {
    result.skipped += 1;
    return;
  }
  let status = s('status');
  if (!BOOKING_STATUSES.includes(status)) status = 'New';
  const peopleRaw = s('people');
  const people = peopleRaw === '' ? '' : asNonNegativeInt(peopleRaw);
  existing.push({
    id: uniqueId('b', existing),
    received: normalizeDate(s('received')),
    status,
    offering: asCleanString(s('offering'), 200),
    preferredDate,
    backupDate: normalizeDate(s('backupDate')),
    timeOfDay: asCleanString(s('timeOfDay'), 100),
    people: people === null ? '' : people,
    name: asCleanString(name, 200),
    email: asCleanString(email, 200),
    phone: asCleanString(s('phone'), 100),
    notes: asCleanString(s('notes'), 5000),
    checklist: [],
    inventory: [],
    costs: { estimated: 0, deposit: 0, paid: 0 },
    vendorNotes: '',
    internalNotes: '',
  });
  seen.add(key);
  result.imported += 1;
}

// ---------------------------------------------------------------------------
// Google Sheet sync
//
// Pulls bookings from the website's Apps Script (action=list, passcode in
// BOARD_KEY) and adds any new ones. One-way: it never changes or deletes
// bookings already in the app, so your planning edits are safe.
// Settings (script URL + passcode) live in data/sync.json on this computer.
// ---------------------------------------------------------------------------

const SYNC_FILE = path.join(DATA_DIR, 'sync.json');
const SYNC_EVERY_MS = 5 * 60 * 1000;
const syncState = { running: false, lastSync: null, lastResult: null, lastError: null };

function loadSyncSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(SYNC_FILE, 'utf8'));
    return { endpoint: String(s.endpoint || ''), key: String(s.key || '') };
  } catch (_) {
    return { endpoint: '', key: '' };
  }
}

function saveSyncSettings(settings) {
  const tmp = SYNC_FILE + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, SYNC_FILE);
}

function isScriptUrl(u) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u);
}

async function syncNow() {
  const settings = loadSyncSettings();
  if (!settings.endpoint || !settings.key) {
    syncState.lastError = 'Not set up yet: add the script URL and passcode.';
    return syncState;
  }
  if (syncState.running) return syncState;
  syncState.running = true;
  try {
    const res = await fetch(settings.endpoint, {
      method: 'POST',
      body: new URLSearchParams({ action: 'list', key: settings.key }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    let reply;
    try { reply = JSON.parse(text); } catch (_) {
      throw new Error(/<html/i.test(text)
        ? 'Google asked for a sign-in. Check the script is deployed with access "Anyone".'
        : 'Unexpected reply from the script.');
    }
    if (!reply.ok && /^Missing:/.test(reply.error || '')) {
      throw new Error('Your Apps Script is an older version without syncing. Paste the latest Code.gs into Apps Script and deploy a new version.');
    }
    if (!reply.ok) throw new Error(reply.error || 'The script reported an error.');
    if (!Array.isArray(reply.bookings)) {
      throw new Error('The script has no booking list yet. Paste the latest Code.gs into Apps Script and deploy a new version.');
    }
    const all = loadCollection(BOOKINGS_FILE);
    const seen = seenKeys(all);
    const result = { imported: 0, skipped: 0, errors: [] };
    for (const b of reply.bookings) {
      importRecord({
        received: b.received, status: b.status, offering: b.offering,
        preferredDate: b.date, backupDate: b.alt_date, timeOfDay: b.time,
        people: b.guests, name: b.name, email: b.email, phone: b.phone, notes: b.notes,
      }, all, seen, result, 'Sheet row ' + b.row);
    }
    if (result.imported > 0) saveCollection(BOOKINGS_FILE, all);
    syncState.lastResult = { imported: result.imported, total: reply.bookings.length };
    syncState.lastError = null;
  } catch (e) {
    syncState.lastError = e && e.name === 'TimeoutError' ? 'Google took too long to answer. Will retry.' : String(e.message || e);
  } finally {
    syncState.running = false;
    syncState.lastSync = new Date().toISOString();
  }
  return syncState;
}

// ---------------------------------------------------------------------------
// Blackout dates (vacations, holidays)
//
// Kept in data/blackouts.json. Only the date ranges (never the notes) are
// sent to the website's Apps Script, which shows them on the booking form and
// refuses booking requests on those dates.
// ---------------------------------------------------------------------------

const blackoutPush = { pending: false, lastPush: null, lastError: null };

// While this file exists the website may be out of date (an update failed or
// never finished), so the app retries. It survives restarts. On startup the app
// only pushes when it has blackout dates or this marker exists, so a fresh
// install elsewhere can't wipe the website's dates with an empty list.
const BLACKOUTS_PENDING_FILE = path.join(DATA_DIR, 'blackouts.pending');

function setPending(on) {
  blackoutPush.pending = on;
  try {
    if (on) fs.writeFileSync(BLACKOUTS_PENDING_FILE, '');
    else fs.rmSync(BLACKOUTS_PENDING_FILE, { force: true });
  } catch (_) { /* best effort */ }
}

function sortedBlackouts() {
  return loadCollection(BLACKOUTS_FILE).slice()
    .sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

async function pushBlackouts() {
  setPending(true);
  const settings = loadSyncSettings();
  if (!settings.endpoint || !settings.key) {
    blackoutPush.lastError = 'Not connected to the Google Sheet yet, so the website doesn\'t know about these dates.';
    return;
  }
  const ranges = sortedBlackouts().map((b) => ({ start: b.start, end: b.end }));
  try {
    const res = await fetch(settings.endpoint, {
      method: 'POST',
      body: new URLSearchParams({ action: 'setBlackouts', key: settings.key, ranges: JSON.stringify(ranges) }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    let reply;
    try { reply = JSON.parse(text); } catch (_) {
      throw new Error('Unexpected reply from the script. Check it is deployed with access "Anyone".');
    }
    if (!reply.ok && /^Missing:/.test(reply.error || '')) {
      throw new Error('Your Apps Script is an older version without blackout dates. Paste the latest Code.gs into Apps Script and deploy a new version.');
    }
    if (!reply.ok) throw new Error(reply.error || 'The script reported an error.');
    setPending(false);
    blackoutPush.lastPush = new Date().toISOString();
    blackoutPush.lastError = null;
  } catch (e) {
    blackoutPush.lastError = e && e.name === 'TimeoutError'
      ? 'Google took too long to answer. Will retry in a few minutes.'
      : String(e.message || e);
  }
}

function blackoutsReply() {
  return { ranges: sortedBlackouts(), push: { ...blackoutPush } };
}

function syncStatus() {
  const s = loadSyncSettings();
  return {
    configured: Boolean(s.endpoint && s.key),
    endpoint: s.endpoint,
    hasKey: Boolean(s.key),
    running: syncState.running,
    lastSync: syncState.lastSync,
    lastResult: syncState.lastResult,
    lastError: syncState.lastError,
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooBig = false;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) { tooBig = true; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) reject(new Error('Request body too large'));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  rel = decodeURIComponent(rel);
  if (rel.includes('..') || rel.includes('\0')) {
    sendError(res, 400, 'Bad path');
    return;
  }
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) {
    sendError(res, 400, 'Bad path');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      sendError(res, 404, 'Not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------------------------------------------------------------------------
// API routes
// ---------------------------------------------------------------------------

async function handleApi(req, res, segments) {
  const resource = segments[1];
  const id = segments[2] ? decodeURIComponent(segments[2]) : null;

  // --- Bookings ------------------------------------------------------------
  if (resource === 'bookings') {
    if (req.method === 'GET' && !id) {
      const all = loadCollection(BOOKINGS_FILE);
      const url = new URL(req.url, 'http://localhost');
      const status = url.searchParams.get('status');
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const offering = url.searchParams.get('offering');
      let out = all;
      if (status) out = out.filter((b) => b.status === status);
      if (offering) out = out.filter((b) => b.offering === offering);
      if (q) {
        out = out.filter((b) => [b.name, b.email, b.phone, b.offering, b.notes]
          .some((v) => String(v || '').toLowerCase().includes(q)));
      }
      out = out.slice().sort((a, b) => String(a.preferredDate || '').localeCompare(String(b.preferredDate || '')));
      sendJson(res, 200, out);
      return;
    }
    if (req.method === 'GET' && id) {
      const found = loadCollection(BOOKINGS_FILE).find((b) => b.id === id);
      if (!found) { sendError(res, 404, 'Booking not found'); return; }
      sendJson(res, 200, found);
      return;
    }
    if (req.method === 'POST' && !id) {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON body');
        return;
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        sendError(res, 400, 'Body must be a JSON object');
        return;
      }
      const { errors, fields } = validateBookingFields(body, true);
      if (errors.length) { sendJson(res, 400, { error: errors.join('; ') }); return; }
      const all = loadCollection(BOOKINGS_FILE);
      const booking = Object.assign({
        id: uniqueId('b', all),
        received: new Date().toISOString().slice(0, 10),
        status: 'New',
        offering: '',
        backupDate: '',
        timeOfDay: '',
        people: '',
        email: '',
        phone: '',
        notes: '',
        checklist: [],
        inventory: [],
        costs: { estimated: 0, deposit: 0, paid: 0 },
        vendorNotes: '',
        internalNotes: '',
      }, fields);
      all.push(booking);
      try {
        saveCollection(BOOKINGS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save booking');
        return;
      }
      sendJson(res, 201, booking);
      return;
    }
    if (req.method === 'PUT' && id) {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON body');
        return;
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        sendError(res, 400, 'Body must be a JSON object');
        return;
      }
      const { errors, fields } = validateBookingFields(body, false);
      if (errors.length) { sendJson(res, 400, { error: errors.join('; ') }); return; }
      const all = loadCollection(BOOKINGS_FILE);
      const idx = all.findIndex((b) => b.id === id);
      if (idx === -1) { sendError(res, 404, 'Booking not found'); return; }
      const merged = Object.assign({}, all[idx], fields);
      if (fields.costs) {
        merged.costs = Object.assign({}, all[idx].costs || {}, fields.costs);
      }
      all[idx] = merged;
      try {
        saveCollection(BOOKINGS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save booking');
        return;
      }
      sendJson(res, 200, merged);
      return;
    }
    if (req.method === 'DELETE' && id) {
      const all = loadCollection(BOOKINGS_FILE);
      const idx = all.findIndex((b) => b.id === id);
      if (idx === -1) { sendError(res, 404, 'Booking not found'); return; }
      all.splice(idx, 1);
      try {
        saveCollection(BOOKINGS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save booking');
        return;
      }
      sendJson(res, 200, { deleted: true });
      return;
    }
    sendError(res, 405, 'Method not allowed');
    return;
  }

  // --- Orders --------------------------------------------------------------
  if (resource === 'orders') {
    if (req.method === 'GET' && !id) {
      const all = loadCollection(ORDERS_FILE);
      const url = new URL(req.url, 'http://localhost');
      const status = url.searchParams.get('status');
      const bookingId = url.searchParams.get('bookingId');
      let out = all;
      if (status) out = out.filter((o) => o.status === status);
      if (bookingId) out = out.filter((o) => o.bookingId === bookingId);
      out = out.slice().sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
      sendJson(res, 200, out);
      return;
    }
    if (req.method === 'POST' && !id) {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON body');
        return;
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        sendError(res, 400, 'Body must be a JSON object');
        return;
      }
      const { errors, fields } = validateOrderFields(body, true);
      if (errors.length) { sendJson(res, 400, { error: errors.join('; ') }); return; }
      const all = loadCollection(ORDERS_FILE);
      const order = Object.assign({
        id: uniqueId('o', all),
        vendor: '',
        quantity: '',
        cost: 0,
        status: 'Needed',
        dueDate: '',
        bookingId: '',
        notes: '',
      }, fields);
      all.push(order);
      try {
        saveCollection(ORDERS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save order');
        return;
      }
      sendJson(res, 201, order);
      return;
    }
    if (req.method === 'PUT' && id) {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON body');
        return;
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        sendError(res, 400, 'Body must be a JSON object');
        return;
      }
      const { errors, fields } = validateOrderFields(body, false);
      if (errors.length) { sendJson(res, 400, { error: errors.join('; ') }); return; }
      const all = loadCollection(ORDERS_FILE);
      const idx = all.findIndex((o) => o.id === id);
      if (idx === -1) { sendError(res, 404, 'Order not found'); return; }
      const merged = Object.assign({}, all[idx], fields);
      all[idx] = merged;
      try {
        saveCollection(ORDERS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save order');
        return;
      }
      sendJson(res, 200, merged);
      return;
    }
    if (req.method === 'DELETE' && id) {
      const all = loadCollection(ORDERS_FILE);
      const idx = all.findIndex((o) => o.id === id);
      if (idx === -1) { sendError(res, 404, 'Order not found'); return; }
      all.splice(idx, 1);
      try {
        saveCollection(ORDERS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Could not save order');
        return;
      }
      sendJson(res, 200, { deleted: true });
      return;
    }
    sendError(res, 405, 'Method not allowed');
    return;
  }

  // --- CSV import ------------------------------------------------------------
  if (resource === 'import' && req.method === 'POST' && !id) {
    let text;
    try {
      text = await readBody(req, MAX_CSV_BODY);
    } catch (e) {
      sendError(res, 400, e.message || 'Could not read CSV body');
      return;
    }
    if (!text || !text.trim()) {
      sendError(res, 400, 'Empty CSV body');
      return;
    }
    const all = loadCollection(BOOKINGS_FILE);
    const result = importCsv(text, all);
    if (result.imported > 0) {
      try {
        saveCollection(BOOKINGS_FILE, all);
      } catch (e) {
        sendError(res, 500, 'Import parsed but could not save bookings');
        return;
      }
    }
    if (result.imported === 0 && result.errors.length) {
      sendJson(res, 400, result);
      return;
    }
    sendJson(res, 200, result);
    return;
  }

  // --- Blackout dates --------------------------------------------------------
  if (resource === 'blackouts') {
    if (req.method === 'GET' && !id) { sendJson(res, 200, blackoutsReply()); return; }
    if (req.method === 'POST' && !id) {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON');
        return;
      }
      const start = String(body.start || '').trim();
      const end = String(body.end || '').trim() || start;
      if (!isValidDateString(start) || !isValidDateString(end)) { sendError(res, 400, 'Choose a valid start date (and end date, if more than one day).'); return; }
      if (end < start) { sendError(res, 400, 'The end date is before the start date.'); return; }
      const all = loadCollection(BLACKOUTS_FILE);
      if (all.length >= 150) { sendError(res, 400, 'That\'s a lot of blackout dates. Remove some old ones first.'); return; }
      all.push({ id: uniqueId('x', all), start, end, note: asCleanString(body.note, 200) });
      saveCollection(BLACKOUTS_FILE, all);
      await pushBlackouts();
      sendJson(res, 201, blackoutsReply());
      return;
    }
    if (req.method === 'DELETE' && id) {
      const all = loadCollection(BLACKOUTS_FILE);
      const left = all.filter((b) => b.id !== id);
      if (left.length === all.length) { sendError(res, 404, 'Blackout not found'); return; }
      saveCollection(BLACKOUTS_FILE, left);
      await pushBlackouts();
      sendJson(res, 200, blackoutsReply());
      return;
    }
    if (req.method === 'POST' && id === 'push') { await pushBlackouts(); sendJson(res, 200, blackoutsReply()); return; }
  }

  // --- Google Sheet sync -----------------------------------------------------
  if (resource === 'sync') {
    if (req.method === 'GET' && !id) { sendJson(res, 200, syncStatus()); return; }
    if (req.method === 'POST' && !id) { await syncNow(); sendJson(res, 200, syncStatus()); return; }
    if (req.method === 'GET' && id === 'key') { sendJson(res, 200, { key: loadSyncSettings().key }); return; }
    if (req.method === 'POST' && id === 'new-key') {
      const settings = loadSyncSettings();
      settings.key = crypto.randomBytes(18).toString('base64url');
      saveSyncSettings(settings);
      sendJson(res, 200, { key: settings.key });
      return;
    }
    if (req.method === 'PUT' && id === 'settings') {
      let body;
      try {
        body = JSON.parse(await readBody(req, MAX_JSON_BODY));
      } catch (_) {
        sendError(res, 400, 'Invalid JSON');
        return;
      }
      const settings = loadSyncSettings();
      const endpoint = asCleanString(body.endpoint, 300);
      if (endpoint && !isScriptUrl(endpoint)) {
        sendError(res, 400, 'That doesn\'t look like an Apps Script web app URL (https://script.google.com/macros/s/…/exec).');
        return;
      }
      settings.endpoint = endpoint;
      if (typeof body.key === 'string' && body.key.trim()) settings.key = body.key.trim().slice(0, 200);
      saveSyncSettings(settings);
      await syncNow();
      if (blackoutPush.pending) await pushBlackouts();
      sendJson(res, 200, syncStatus());
      return;
    }
  }

  sendError(res, 404, 'Unknown API route');
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

/**
 * Blocks other websites open in the same browser from reaching the dashboard.
 * - Host must be localhost or an IP address: stops "DNS rebinding" pages from
 *   reading bookings through a lookalike domain.
 * - Changes (POST/PUT/DELETE) must come from the dashboard's own page: stops a
 *   random webpage from quietly adding, editing or deleting data.
 */
function requestAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase();
  const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  const hostOk = hostname === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || // IPv4
    hostname.includes(':'); // IPv6
  if (!hostOk) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + host) return false;
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  }
  return true;
}

const server = http.createServer((req, res) => {
  try {
    if (!requestAllowed(req)) {
      sendError(res, 403, 'Forbidden');
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments[0] === 'api') {
      handleApi(req, res, segments).catch((e) => {
        try { sendError(res, 500, 'Server error'); } catch (_) { /* ignore */ }
      });
      return;
    }
    if (req.method !== 'GET') {
      sendError(res, 405, 'Method not allowed');
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    try { sendError(res, 500, 'Server error'); } catch (_) { /* ignore */ }
  }
});

/**
 * Starts the dashboard. Resolves with the port it is listening on.
 * Used by `node server.js` (below) and by the desktop app (electron/main.js).
 */
function start({ port = PORT, host = HOST } = {}) {
  ensureDataFiles();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      // Pull new bookings from the Google Sheet now and every few minutes, and
      // make sure the website knows the current blackout dates.
      syncNow();
      if (fs.existsSync(BLACKOUTS_PENDING_FILE) || loadCollection(BLACKOUTS_FILE).length) pushBlackouts();
      setInterval(() => {
        syncNow();
        if (blackoutPush.pending) pushBlackouts();
      }, SYNC_EVERY_MS).unref();
      resolve(server.address().port);
    });
  });
}

module.exports = { start };

if (require.main === module) {
  start().then((port) => {
    const url = 'http://localhost:' + port;
    console.log("Nana's Corner Manager running at " + url);
    if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
      console.log('Other devices on your network can open it too (HOST=' + HOST + '). There is no login.');
    }
    console.log('Press Ctrl+C to stop.');
    // Best-effort: open the dashboard in the default browser. Never fatal.
    try {
      const cmd = process.platform === 'darwin'
        ? 'open "' + url + '"'
        : process.platform === 'win32'
          ? 'start "" "' + url + '"'
          : 'xdg-open "' + url + '"';
      exec(cmd, () => { /* ignore errors: no browser, headless, etc. */ });
    } catch (_) { /* ignore */ }
  }).catch((err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error('Port ' + PORT + ' is already in use. Try PORT=<another> node server.js');
    } else {
      console.error('Server error:', err && err.message ? err.message : err);
    }
    process.exit(1);
  });
}
