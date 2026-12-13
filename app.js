/* Wedding Seating Chart — plain JavaScript, no build step, no server.
 *
 * Data model (saved automatically to the browser's localStorage):
 *   state.settings  { rooms, tables, seats, sheetUrl }
 *   state.rooms     [{ id, name, tables: [{ id, name, seats: [guestId | null, ...] }] }]
 *   state.guests    [{ id, name, group, meal, notes }]
 * A guest is "unassigned" when their id is not in any table's seats array.
 */

const STORAGE_KEY = 'wedding-seating-chart-v1';
const SEAT_SIZE = 66; // must match .seat width/height in style.css

const $ = (sel) => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let state = loadState();

/* ======================= Persistence ======================= */

function defaultState() {
  return {
    settings: { rooms: 1, tables: 10, seats: 8, sheetUrl: '', sortBy: 'first', groupByParty: true },
    rooms: [],
    guests: [],
  };
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && Array.isArray(s.rooms) && Array.isArray(s.guests)) {
      s.settings = { ...defaultState().settings, ...s.settings };
      return s;
    }
  } catch { /* ignore corrupt data */ }
  return defaultState();
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/* ======================= Helpers ======================= */

function allTables() {
  return state.rooms.flatMap((r) => r.tables);
}

function findTable(id) {
  for (const room of state.rooms) {
    const table = room.tables.find((t) => t.id === id);
    if (table) return { room, table };
  }
  return null;
}

function locateGuest(gid) {
  for (const table of allTables()) {
    const idx = table.seats.indexOf(gid);
    if (idx !== -1) return { table, idx };
  }
  return null;
}

function seatedIds() {
  return new Set(allTables().flatMap((t) => t.seats).filter(Boolean));
}

function groupColor(group) {
  if (!group) return '#c8c0b6';
  let h = 0;
  for (const ch of norm(group)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 50%, 58%)`;
}

function guestTip(g) {
  return [g.name, g.group && `Party: ${g.group}`, g.meal && `Meal: ${g.meal}`, g.notes && `Notes: ${g.notes}`]
    .filter(Boolean).join('\n');
}

const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|v|md|phd|esq)\.?$/i;

/** Split "Mary Ann Smith Jr." into { first: "Mary Ann", last: "Smith", suffix: "Jr." }. */
function splitName(name) {
  const parts = name.trim().split(/\s+/);
  let suffix = '';
  if (parts.length > 2 && NAME_SUFFIX.test(parts[parts.length - 1])) suffix = parts.pop();
  const last = parts.length > 1 ? parts.pop() : '';
  return { first: parts.join(' '), last, suffix };
}

/** Name as shown in the guest list: "Smith, Mary Ann" when sorting by last name. */
function listName(g) {
  if (state.settings.sortBy !== 'last') return g.name;
  const { first, last, suffix } = splitName(g.name);
  return last ? `${last}, ${first}${suffix ? ` ${suffix}` : ''}` : first;
}

function compareGuests(a, b) {
  const key = (g) => {
    if (state.settings.sortBy !== 'last') return g.name;
    const { first, last } = splitName(g.name);
    return `${last || first} ${first}`;
  };
  return key(a).localeCompare(key(b), undefined, { sensitivity: 'base' });
}

function nextTableNumber() {
  return allTables().length + 1;
}

function newTable(num, seats) {
  return { id: uid(), name: `Table ${num}`, seats: Array(seats).fill(null) };
}

let toastTimer;
function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), isError ? 6000 : 3000);
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ======================= Layout building ======================= */

/** Build rooms/tables. Guests already seated keep their table+seat (by position) when it still exists. */
function buildLayout(nRooms, nTables, nSeats) {
  const oldTables = allTables();
  let num = 1;
  let displaced = 0;
  state.rooms = Array.from({ length: nRooms }, (_, r) => ({
    id: state.rooms[r]?.id || uid(),
    name: state.rooms[r]?.name || (nRooms === 1 ? 'Reception' : `Room ${r + 1}`),
    tables: Array.from({ length: nTables }, () => {
      const old = oldTables[num - 1];
      const t = newTable(num++, nSeats);
      if (old) {
        t.id = old.id;
        t.name = old.name;
        old.seats.forEach((gid, i) => {
          if (!gid) return;
          if (i < nSeats) t.seats[i] = gid; else displaced++;
        });
      }
      return t;
    }),
  }));
  displaced += oldTables.slice(nRooms * nTables).flatMap((t) => t.seats).filter(Boolean).length;
  return displaced;
}

function addRoom() {
  const n = state.rooms.length + 1;
  const start = nextTableNumber();
  state.rooms.push({
    id: uid(),
    name: `Room ${n}`,
    tables: Array.from({ length: state.settings.tables }, (_, i) => newTable(start + i, state.settings.seats)),
  });
}

/* ======================= Seating actions ======================= */

function unseat(gid) {
  const loc = locateGuest(gid);
  if (loc) loc.table.seats[loc.idx] = null;
}

/** Put a guest in a specific seat. If someone is there, swap them into the guest's old seat (or unassign). */
function seatGuest(gid, table, idx) {
  const from = locateGuest(gid);
  const occupant = table.seats[idx];
  if (from && from.table === table && from.idx === idx) return;
  if (from) from.table.seats[from.idx] = occupant; // swap (occupant may be null)
  table.seats[idx] = gid;
}

function seatAtTable(gid, table) {
  const from = locateGuest(gid);
  if (from && from.table === table) return true;
  const idx = table.seats.indexOf(null);
  if (idx === -1) return false;
  seatGuest(gid, table, idx);
  return true;
}

/** Seat every unassigned member of a party at a table, starting at a seat and going around. */
function seatGroup(groupName, table, startIdx = 0) {
  const seated = seatedIds();
  const members = state.guests.filter((g) => norm(g.group) === norm(groupName) && !seated.has(g.id));
  const n = table.seats.length;
  let placed = 0;
  for (let k = 0; k < n && placed < members.length; k++) {
    const i = (startIdx + k) % n;
    if (!table.seats[i]) table.seats[i] = members[placed++].id;
  }
  const left = members.length - placed;
  if (left > 0) toast(`${table.name} ran out of seats — ${left} of “${groupName}” still unassigned.`, true);
}

function removeGuest(gid) {
  unseat(gid);
  state.guests = state.guests.filter((g) => g.id !== gid);
}

/* ======================= CSV / Google Sheets import ======================= */

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** Turn CSV rows into guest objects, detecting columns from the header row. */
function rowsToGuests(rows) {
  if (!rows.length) return [];
  const header = rows[0].map(norm);
  const find = (re) => header.findIndex((h) => re.test(h));
  const col = {
    name: find(/^(full ?name|name|guest|guest name|guests?)$/),
    first: find(/first/),
    last: find(/last|surname/),
    group: find(/party|group|household|family|invit/),
    meal: find(/meal|entr[eé]e|menu|food|dinner/),
    notes: find(/note|diet|allerg|comment/),
  };
  if (col.name === -1 && col.first === -1) col.name = find(/name/);
  const hasHeader = col.name !== -1 || col.first !== -1;
  if (!hasHeader) col.name = 0; // no recognisable header: first column is the name

  const get = (r, i) => (i >= 0 && r[i] != null ? r[i].trim() : '');
  return rows.slice(hasHeader ? 1 : 0).map((r) => {
    let name = get(r, col.name);
    if (!name && col.first !== -1) name = [get(r, col.first), get(r, col.last)].filter(Boolean).join(' ');
    return { name, group: get(r, col.group), meal: get(r, col.meal), notes: get(r, col.notes) };
  }).filter((g) => g.name);
}

/** Merge imported guests into state by name. Seated guests stay where they are. */
function importGuests(list, removeMissing) {
  const byName = new Map(state.guests.map((g) => [norm(g.name), g]));
  const seen = new Set();
  let added = 0, updated = 0, removed = 0;
  for (const g of list) {
    const key = norm(g.name);
    if (seen.has(key)) continue; // skip duplicate rows
    seen.add(key);
    const existing = byName.get(key);
    if (existing) {
      if (existing.group !== g.group || existing.meal !== g.meal || existing.notes !== g.notes) updated++;
      Object.assign(existing, { group: g.group, meal: g.meal, notes: g.notes });
    } else {
      state.guests.push({ id: uid(), ...g });
      added++;
    }
  }
  if (removeMissing) {
    for (const g of [...state.guests]) {
      if (!seen.has(norm(g.name))) { removeGuest(g.id); removed++; }
    }
  }
  return { added, updated, removed };
}

/** Convert any Google Sheets link into a CSV download URL that browsers are allowed to fetch. */
function sheetUrlToCsv(url) {
  url = url.trim();
  if (/\/pub(\?|$|html)|output=csv|tqx=out:csv/.test(url)) {
    return url.replace('/pubhtml', '/pub').replace(/output=html/, 'output=csv');
  }
  const m = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) return null;
  const gid = (url.match(/[#&?]gid=(\d+)/) || [])[1];
  return `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv${gid ? `&gid=${gid}` : ''}`;
}

async function importFromSheet() {
  const url = $('#sheetUrl').value;
  const csvUrl = sheetUrlToCsv(url);
  if (!csvUrl) return toast('That doesn’t look like a Google Sheets link.', true);
  const btn = $('#loadSheet');
  btn.disabled = true;
  btn.textContent = 'Importing…';
  try {
    const res = await fetch(csvUrl);
    const text = await res.text();
    if (!res.ok || /^\s*<(!doctype|html)/i.test(text)) throw new Error('not shared');
    finishImport(text);
    state.settings.sheetUrl = url;
    save();
  } catch (err) {
    console.error(err);
    toast('Couldn’t read the sheet. Make sure it’s shared as “Anyone with the link can view”, or use File → Download → CSV and upload that.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Import from Google Sheets';
  }
}

function finishImport(csvText) {
  const guests = rowsToGuests(parseCSV(csvText));
  if (!guests.length) return toast('No guest names found. Is there a “Name” column?', true);
  const { added, updated, removed } = importGuests(guests, $('#syncRemove').checked);
  render();
  toast(`Imported: ${added} new, ${updated} updated${removed ? `, ${removed} removed` : ''}.`);
}

/* ======================= Export ======================= */

function csvCell(v) {
  v = String(v ?? '');
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function exportCsv() {
  const gmap = new Map(state.guests.map((g) => [g.id, g]));
  const lines = [['Room', 'Table', 'Seat', 'Guest', 'Party', 'Meal', 'Notes']];
  for (const room of state.rooms) {
    for (const t of room.tables) {
      t.seats.forEach((gid, i) => {
        const g = gid && gmap.get(gid);
        if (g) lines.push([room.name, t.name, i + 1, g.name, g.group, g.meal, g.notes]);
      });
    }
  }
  const seated = seatedIds();
  state.guests.filter((g) => !seated.has(g.id))
    .forEach((g) => lines.push(['', 'Unassigned', '', g.name, g.group, g.meal, g.notes]));
  download('seating-chart.csv', lines.map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
}

/* ======================= Rendering ======================= */

function render() {
  save();
  const gmap = new Map(state.guests.map((g) => [g.id, g]));
  const seated = seatedIds();
  const q = norm($('#search').value);
  renderStats(seated);
  renderSidebar(seated, q);
  renderRooms(gmap, q);
}

function renderStats(seated) {
  const totalSeats = allTables().reduce((n, t) => n + t.seats.length, 0);
  const un = state.guests.length - seated.size;
  const short = state.guests.length > totalSeats;
  $('#stats').innerHTML = `
    <span>Guests <b>${state.guests.length}</b></span>
    <span>Seated <b>${seated.size}</b></span>
    <span>Unassigned <b>${un}</b></span>
    <span class="${short ? 'warn' : ''}" title="${short ? 'More guests than seats!' : ''}">Seats <b>${totalSeats}</b></span>`;
}

function renderSidebar(seated, q) {
  const un = state.guests.filter((g) => !seated.has(g.id));
  const shown = q ? un.filter((g) => norm(`${g.name} ${g.group}`).includes(q)) : un;
  $('#unCount').textContent = `(${un.length})`;

  // party suggestions for the "add guest" form
  const parties = [...new Set(state.guests.map((g) => g.group).filter(Boolean))].sort();
  $('#partyList').innerHTML = parties.map((p) => `<option value="${esc(p)}">`).join('');

  if (!state.guests.length) {
    $('#unassigned').innerHTML = `<p class="empty-note">No guests yet. Import from Google Sheets, upload a CSV, or add guests one at a time above.</p>`;
    return;
  }
  if (!un.length) {
    $('#unassigned').innerHTML = `<p class="empty-note">🎉 Everyone has a seat! Drag a guest here to unseat them.</p>`;
    return;
  }
  if (!shown.length) {
    $('#unassigned').innerHTML = `<p class="empty-note">No unassigned guests match “${esc(q)}”. Matching seated guests are highlighted in gold.</p>`;
    return;
  }

  const byParty = state.settings.groupByParty;
  const groups = new Map();
  for (const g of shown) {
    const key = byParty ? g.group || '' : null; // null = one flat list
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || String(a).localeCompare(String(b)));

  $('#unassigned').innerHTML = keys.map((key) => {
    const list = groups.get(key).sort(compareGuests);
    const head = key === null ? '' : key
      ? `<div class="party-head" draggable="true" data-group="${esc(key)}" title="Drag onto a table to seat this whole party">
           <span class="dot" style="--c:${groupColor(key)}"></span>${esc(key)} · ${list.length}
           <span class="hint">drag whole party</span></div>`
      : `<div class="party-head"><span class="dot"></span>No party · ${list.length}</div>`;
    const chips = list.map((g) => `
      <div class="chip" draggable="true" data-guest="${g.id}" title="${esc(guestTip(g))}" style="--c:${groupColor(g.group)}">
        <span class="dot"></span><span class="cname">${esc(listName(g))}</span>
        ${g.meal ? `<span class="meta">${esc(g.meal)}</span>` : ''}
        <button class="x" data-action="del-guest" data-id="${g.id}" title="Remove guest">×</button>
      </div>`).join('');
    return `<div class="party">${head}${chips}</div>`;
  }).join('');
}

function renderRooms(gmap, q) {
  const el = $('#rooms');
  if (!state.rooms.length) {
    el.innerHTML = `<div class="welcome">
      <h2>Let’s seat your guests</h2>
      <p>1. Enter the number of rooms, tables per room and seats per table above, then click <b>Build tables</b>.<br>
      2. Import your guest list from Google Sheets on the left.<br>
      3. Drag names onto seats. Drop on a taken seat to swap, drop on the table’s center to take the next free seat,
      or drag a party heading to seat the whole group.</p>
      <p>Everything saves automatically in this browser.</p></div>`;
    return;
  }
  el.innerHTML = state.rooms.map((room) => {
    const seats = room.tables.reduce((n, t) => n + t.seats.length, 0);
    const filled = room.tables.reduce((n, t) => n + t.seats.filter(Boolean).length, 0);
    return `<section class="room">
      <div class="room-head">
        <span class="room-name" contenteditable="true" spellcheck="false" data-edit="room" data-id="${room.id}">${esc(room.name)}</span>
        <span class="room-meta">${room.tables.length} tables · ${filled}/${seats} seated</span>
        <span class="spacer"></span>
        <button data-action="add-table" data-id="${room.id}">+ Table</button>
        <button data-action="del-room" data-id="${room.id}" class="danger">Delete room</button>
      </div>
      <div class="tables">${room.tables.map((t) => tableHTML(t, gmap, q)).join('')}</div>
    </section>`;
  }).join('');
}

function tableHTML(table, gmap, q) {
  const n = table.seats.length;
  const R = Math.max(78, (n * (SEAT_SIZE + 6)) / (2 * Math.PI)); // radius of the seat ring
  const C = R + SEAT_SIZE / 2 + 4;                                // center of the card
  const topSize = Math.max(76, 2 * R - SEAT_SIZE - 8);
  const filled = table.seats.filter(Boolean).length;

  const seats = table.seats.map((gid, i) => {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2;
    const x = C + R * Math.cos(a) - SEAT_SIZE / 2;
    const y = C + R * Math.sin(a) - SEAT_SIZE / 2;
    const pos = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px`;
    const g = gid && gmap.get(gid);
    if (!g) {
      return `<div class="seat empty" data-table="${table.id}" data-seat="${i}" style="${pos}"><span class="num">${i + 1}</span></div>`;
    }
    const [first, ...rest] = g.name.split(/\s+/);
    const match = q && norm(`${g.name} ${g.group}`).includes(q);
    return `<div class="seat filled${match ? ' match' : ''}" draggable="true" data-guest="${g.id}" data-table="${table.id}" data-seat="${i}"
        style="${pos};--c:${groupColor(g.group)}" title="${esc(guestTip(g))}\n(double-click to unseat)">
        <span class="first">${esc(first)}</span><span class="last">${esc(rest.join(' '))}</span></div>`;
  }).join('');

  return `<div class="table-card">
    <div class="table-wrap" style="width:${(2 * C).toFixed(0)}px;height:${(2 * C).toFixed(0)}px">
      <div class="table-top${filled === n ? ' full' : ''}" data-table="${table.id}" style="width:${topSize.toFixed(0)}px;height:${topSize.toFixed(0)}px">
        <span class="tname" contenteditable="true" spellcheck="false" data-edit="table" data-id="${table.id}">${esc(table.name)}</span>
        <span class="tcount">${filled}/${n}</span>
      </div>
      ${seats}
    </div>
    <div class="table-actions">
      <button data-action="seat-minus" data-id="${table.id}" title="Remove a seat">− seat</button>
      <button data-action="seat-plus" data-id="${table.id}" title="Add a seat">+ seat</button>
      <button data-action="clear-table" data-id="${table.id}" title="Unseat everyone at this table">Clear</button>
      <button data-action="del-table" data-id="${table.id}" class="danger" title="Delete table">✕</button>
    </div>
  </div>`;
}

/* ======================= Drag and drop ======================= */

function dropTargetOf(node) {
  const el = node && node.nodeType === 3 ? node.parentElement : node;
  return el?.closest?.('.seat, .table-top, #unassigned') || null;
}

let overEl = null;
function setOver(el) {
  if (overEl === el) return;
  overEl?.classList.remove('over');
  overEl = el;
  overEl?.classList.add('over');
}

document.addEventListener('dragstart', (e) => {
  const el = e.target.closest?.('[data-guest], [data-group]');
  if (!el) return;
  const payload = el.dataset.guest ? `guest:${el.dataset.guest}` : `group:${el.dataset.group}`;
  e.dataTransfer.setData('text/plain', payload);
  e.dataTransfer.effectAllowed = 'move';
  document.body.classList.add('dragging');
});

document.addEventListener('dragend', () => {
  document.body.classList.remove('dragging');
  setOver(null);
});

document.addEventListener('dragover', (e) => {
  const t = dropTargetOf(e.target);
  if (!t) return setOver(null);
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  setOver(t);
});

document.addEventListener('drop', (e) => {
  const t = dropTargetOf(e.target);
  setOver(null);
  if (!t) return;
  e.preventDefault();
  const data = e.dataTransfer.getData('text/plain');
  const [kind, ...restParts] = data.split(':');
  const value = restParts.join(':');
  if (kind !== 'guest' && kind !== 'group') return;

  if (t.id === 'unassigned') {
    if (kind === 'guest') unseat(value);
    return render();
  }
  const found = findTable(t.dataset.table);
  if (!found) return;
  const { table } = found;

  if (t.classList.contains('seat')) {
    const idx = Number(t.dataset.seat);
    if (kind === 'guest') seatGuest(value, table, idx);
    else seatGroup(value, table, idx);
  } else if (kind === 'guest') {
    if (!seatAtTable(value, table)) toast(`${table.name} is full.`, true);
  } else {
    seatGroup(value, table, 0);
  }
  render();
});

/* ======================= Other UI events ======================= */

// Buttons inside the rooms area and the guest list
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;

  if (action === 'del-guest') {
    const g = state.guests.find((x) => x.id === id);
    if (g && confirm(`Remove ${g.name} from the guest list?`)) removeGuest(id);
  } else if (action === 'add-table') {
    const room = state.rooms.find((r) => r.id === id);
    room.tables.push(newTable(nextTableNumber(), state.settings.seats));
  } else if (action === 'del-room') {
    const room = state.rooms.find((r) => r.id === id);
    const n = room.tables.flatMap((t) => t.seats).filter(Boolean).length;
    if (!confirm(`Delete “${room.name}”?${n ? ` ${n} seated guests will go back to Unassigned.` : ''}`)) return;
    state.rooms = state.rooms.filter((r) => r !== room);
  } else {
    const found = findTable(id);
    if (!found) return;
    const { room, table } = found;
    if (action === 'seat-plus') table.seats.push(null);
    else if (action === 'seat-minus') {
      if (table.seats.length <= 1) return;
      const lastEmpty = table.seats.lastIndexOf(null);
      if (lastEmpty !== -1) table.seats.splice(lastEmpty, 1);
      else if (confirm(`${table.name} is full. Remove the last seat and unseat that guest?`)) table.seats.pop();
    } else if (action === 'clear-table') {
      table.seats.fill(null);
    } else if (action === 'del-table') {
      const n = table.seats.filter(Boolean).length;
      if (n && !confirm(`Delete ${table.name}? ${n} guests will go back to Unassigned.`)) return;
      room.tables = room.tables.filter((t) => t !== table);
    }
  }
  render();
});

// Double-click a seated guest to send them back to Unassigned
document.addEventListener('dblclick', (e) => {
  const seat = e.target.closest('.seat.filled');
  if (!seat) return;
  unseat(seat.dataset.guest);
  render();
});

// Inline renaming of rooms and tables
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset?.edit) { e.preventDefault(); e.target.blur(); }
});
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (!el.dataset?.edit) return;
  const name = el.textContent.trim();
  const target = el.dataset.edit === 'room'
    ? state.rooms.find((r) => r.id === el.dataset.id)
    : findTable(el.dataset.id)?.table;
  if (!target) return;
  if (!name) { el.textContent = target.name; return; }
  target.name = name;
  save(); // no full re-render, so a button click that caused the blur still lands
});

$('#buildBtn').addEventListener('click', () => {
  const nRooms = Math.max(1, parseInt($('#nRooms').value, 10) || 1);
  const nTables = Math.max(1, parseInt($('#nTables').value, 10) || 1);
  const nSeats = Math.max(1, parseInt($('#nSeats').value, 10) || 1);
  const seatedBefore = seatedIds().size;
  if (seatedBefore && !confirm('Rebuild all tables? Guests stay at the same table and seat number where those still exist; anyone else goes back to Unassigned. Custom per-table seat counts will be reset.')) return;
  Object.assign(state.settings, { rooms: nRooms, tables: nTables, seats: nSeats });
  const displaced = buildLayout(nRooms, nTables, nSeats);
  render();
  toast(`Built ${nRooms * nTables} tables (${nRooms * nTables * nSeats} seats).${displaced ? ` ${displaced} guests moved back to Unassigned.` : ''}`);
});

$('#addRoomBtn').addEventListener('click', () => { addRoom(); render(); });

$('#loadSheet').addEventListener('click', importFromSheet);

$('#csvFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) finishImport(await file.text());
  e.target.value = '';
});

$('#addGuest').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#newName').value.trim();
  if (!name) return;
  if (state.guests.some((g) => norm(g.name) === norm(name))) return toast(`${name} is already on the list.`, true);
  state.guests.push({ id: uid(), name, group: $('#newGroup').value.trim(), meal: '', notes: '' });
  $('#newName').value = '';
  $('#newName').focus();
  render();
});

$('#search').addEventListener('input', render);

$('#sortBy').addEventListener('change', (e) => { state.settings.sortBy = e.target.value; render(); });
$('#groupByParty').addEventListener('change', (e) => { state.settings.groupByParty = e.target.checked; render(); });

$('#exportCsv').addEventListener('click', exportCsv);

$('#saveFile').addEventListener('click', () => {
  download(`seating-chart-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2), 'application/json');
});

$('#openFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const s = JSON.parse(await file.text());
    if (!Array.isArray(s.rooms) || !Array.isArray(s.guests)) throw new Error('bad file');
    if (!confirm('Replace the current chart with this file?')) return;
    state = { ...defaultState(), ...s, settings: { ...defaultState().settings, ...s.settings } };
    syncSetupInputs();
    render();
    toast('Chart loaded.');
  } catch {
    toast('That file isn’t a saved seating chart.', true);
  }
});

/* ---------- Print / PDF ---------- */

function mealSummary(guests) {
  const counts = new Map();
  for (const g of guests) {
    const meal = g.meal || 'No choice';
    counts.set(meal, (counts.get(meal) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => (a[0] === 'No choice') - (b[0] === 'No choice') || b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([meal, n]) => `${esc(meal)} <b>${n}</b>`).join(' · ');
}

const PL_COLS = '<colgroup><col class="c-seat"><col class="c-guest"><col class="c-meal"><col></colgroup>';

/** Part 2 of the printout: each table's guests in seat order (seat 1 = 12 o'clock, then clockwise). */
function renderPrintList() {
  const gmap = new Map(state.guests.map((g) => [g.id, g]));
  const seatedGuests = allTables().flatMap((t) => t.seats).filter(Boolean).map((id) => gmap.get(id)).filter(Boolean);
  const multiRoom = state.rooms.length > 1;

  let html = `<header class="pl-header">
      <h2>Seating List</h2>
      <p>Guests are listed clockwise, starting with seat 1 at 12 o’clock.</p>
      ${seatedGuests.length ? `<p class="pl-totals">Dinner totals (${seatedGuests.length} seated): ${mealSummary(seatedGuests)}</p>` : ''}
    </header>`;

  for (const room of state.rooms) {
    if (multiRoom) html += `<h3 class="pl-room">${esc(room.name)}</h3>`;
    html += '<div class="pl-tables">';
    for (const table of room.tables) {
      const guests = table.seats.map((id) => id && gmap.get(id)).filter(Boolean);
      const rows = table.seats.map((id, i) => {
        const g = id && gmap.get(id);
        if (!g) return `<tr class="pl-empty"><td>${i + 1}</td><td colspan="3">empty seat</td></tr>`;
        return `<tr><td>${i + 1}</td><td>${esc(g.name)}</td><td>${esc(g.meal)}</td><td>${esc(g.notes)}</td></tr>`;
      }).join('');
      html += `<div class="pl-table">
        <div class="pl-thead">
          <h4>${esc(table.name)}</h4>
          <span>${guests.length}/${table.seats.length} seated${guests.length ? ` · ${mealSummary(guests)}` : ''}</span>
        </div>
        ${guests.length ? `<table>${PL_COLS}
          <thead><tr><th>Seat</th><th>Guest</th><th>Dinner</th><th>Notes</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : '<p class="pl-none">No one seated yet.</p>'}
      </div>`;
    }
    html += '</div>';
  }

  const seated = seatedIds();
  const unassigned = state.guests.filter((g) => !seated.has(g.id)).sort(compareGuests);
  if (unassigned.length) {
    html += `<div class="pl-table pl-unassigned">
      <div class="pl-thead"><h4>Not yet seated</h4><span>${unassigned.length} guests</span></div>
      <table>${PL_COLS}<thead><tr><th></th><th>Guest</th><th>Dinner</th><th>Notes</th></tr></thead><tbody>
      ${unassigned.map((g) => `<tr><td></td><td>${esc(g.name)}</td><td>${esc(g.meal)}</td><td>${esc(g.notes)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  $('#printList').innerHTML = html;
}

let savedTitle = null;
window.addEventListener('beforeprint', () => {
  renderPrintList(); // also covers Ctrl+P
  savedTitle = document.title;
  document.title = `Seating Chart ${new Date().toISOString().slice(0, 10)}`; // default PDF file name
});
window.addEventListener('afterprint', () => {
  if (savedTitle) document.title = savedTitle;
});

$('#printBtn').addEventListener('click', () => {
  if (!state.rooms.length) return toast('Build your tables first.', true);
  window.print();
});

$('#resetBtn').addEventListener('click', () => {
  if (!confirm('Erase all rooms, tables and guests? (Tip: use “Save file” first to keep a backup.)')) return;
  state = defaultState();
  syncSetupInputs();
  render();
});

function syncSetupInputs() {
  $('#nRooms').value = state.settings.rooms;
  $('#nTables').value = state.settings.tables;
  $('#nSeats').value = state.settings.seats;
  $('#sheetUrl').value = state.settings.sheetUrl || '';
  $('#sortBy').value = state.settings.sortBy;
  $('#groupByParty').checked = state.settings.groupByParty;
}

/* ======================= Start ======================= */
syncSetupInputs();
if (state.guests.length) $('#importBox').open = false;
render();
