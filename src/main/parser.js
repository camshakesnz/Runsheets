'use strict';
// Turns a 2D grid of cell values (from Excel, CSV or Google Sheets) into a runsheet.
// Pure functions only, so it can be unit tested without Electron.

const ROLE_PATTERNS = {
  time: [/^(start\s*)?time$/i, /^start$/i, /^(sched(uled)?\s*)?time\b/i, /\btime\s*\(?start/i, /^at$/i, /^when$/i, /\bstart\s*time\b/i, /\btime\b/i],
  length: [/^length\b/i, /^duration\b/i, /^dur\.?\b/i, /\blength\b/i, /\bduration\b/i, /^mins?\b/i, /^minutes\b/i, /^run\s*time\b/i, /^len\b/i],
  cue: [/^(show\s*)?cues?$/i, /^cues?\s*(no\.?|nos\.?|#|numbers?|ref)$/i, /^q\s*(#|no\.?|nos?\.?)?$/i, /^showcue\b/i, /^sc\s*(cue|#)/i],
  title: [/^item$/i, /^item\b/i, /^segment\b/i, /^title\b/i, /^event\b/i, /^cue\s*name\b/i, /^what\b/i, /^programme\b/i, /^program\b/i, /^session\b/i, /^activity\b/i, /^description$/i]
};

const HEADER_HINTS = /time|length|duration|item|segment|title|audio|sound|video|av|lighting|lx|light|notes?|description|who|presenter|cue|mic|stage|run|action|comments?/i;

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return formatClockFromDate(v);
  if (typeof v === 'object') {
    // exceljs rich text / hyperlink / formula objects
    if (Array.isArray(v.richText)) return v.richText.map(r => r.text).join('').trim();
    if (v.text !== undefined) return cellText(v.text);
    if (v.result !== undefined) return cellText(v.result);
    if (v.hyperlink) return String(v.hyperlink);
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

function unwrap(v) {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if (v.result !== undefined) return v.result;
    if (Array.isArray(v.richText)) return cellText(v);
    if (v.text !== undefined) return v.text;
  }
  return v;
}

function formatClockFromDate(d) {
  // Excel time-only cells come through as dates on 1899-12-30 in UTC
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return formatMinutesOfDay(h * 60 + m);
}

function formatMinutesOfDay(min, use24 = false) {
  if (min === null || min === undefined || isNaN(min)) return '';
  min = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (use24) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const ap = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')}${ap}`;
}

// Returns minutes since midnight, or null.
function parseClock(v) {
  v = unwrap(v);
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.getUTCHours() * 60 + v.getUTCMinutes() + Math.round(v.getUTCSeconds() / 60);
  if (typeof v === 'number') {
    if (v >= 0 && v < 1) return Math.round(v * 1440); // Excel day fraction
    if (v >= 1 && v < 2) return Math.round((v % 1) * 1440);
    if (Number.isInteger(v) && v >= 0 && v <= 2359 && v % 100 < 60 && v >= 100) return Math.floor(v / 100) * 60 + (v % 100); // 1630
    return null;
  }
  let s = String(v).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  s = s.replace(/a\.m\.?/g, 'am').replace(/p\.m\.?/g, 'pm');
  if (/^(noon|midday)$/.test(s)) return 720;
  if (s === 'midnight') return 0;
  // Ranges like "4:30pm - 4:45pm": take the first time
  const range = s.split(/\s*(?:-|–|—|to)\s*/);
  if (range.length > 1 && range[0]) {
    const first = parseClock(range[0] + (/[ap]m$/.test(range[0]) ? '' : (range[1].match(/[ap]m$/) || [''])[0]));
    if (first !== null) return first;
  }
  let m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?(?:[:.](\d{2}))?\s*(am|pm|a|p)?$/);
  if (m) {
    let h = parseInt(m[1], 10);
    const mi = m[2] ? parseInt(m[2], 10) : 0;
    const ap = m[4];
    if (!m[2] && !ap) return null; // a bare number isn't a time
    if (mi > 59 || h > 24) return null;
    if (ap) {
      if (h > 12 || h === 0) return null;
      if (ap.startsWith('p') && h !== 12) h += 12;
      if (ap.startsWith('a') && h === 12) h = 0;
    }
    return (h % 24) * 60 + mi;
  }
  m = s.match(/^(\d{2})(\d{2})\s*(hrs?|h)?$/); // 1630 or 1630hrs
  if (m) {
    const h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
    if (h < 24 && mi < 60) return h * 60 + mi;
  }
  // Full date-time strings
  const d = new Date(s);
  if (!isNaN(d.getTime()) && /\d{1,2}:\d{2}/.test(s)) return d.getHours() * 60 + d.getMinutes();
  return null;
}

// Returns seconds, or null. `unitHint` is 'min' | 'sec' | 'hr' from the column heading.
function parseLength(v, unitHint = 'min') {
  v = unwrap(v);
  if (v === null || v === undefined || v === '') return null;
  const mult = unitHint === 'sec' ? 1 : unitHint === 'hr' ? 3600 : 60;
  if (v instanceof Date) return v.getUTCHours() * 3600 + v.getUTCMinutes() * 60 + v.getUTCSeconds();
  if (typeof v === 'number') {
    if (v > 0 && v < 1 && !Number.isInteger(v) && unitHint === 'min' && v < 0.1) return Math.round(v * 86400); // Excel time fraction
    return Math.round(v * mult);
  }
  let s = String(v).trim().toLowerCase();
  if (!s) return null;
  // h:mm:ss
  let m = s.match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
  // m:ss (typed text) — runsheet item lengths are almost always minutes:seconds
  m = s.match(/^(\d+):(\d{1,2})$/);
  if (m) return unitHint === 'hr' ? (+m[1]) * 3600 + (+m[2]) * 60 : (+m[1]) * 60 + (+m[2]);
  // "1h 30m", "90 mins", "45s", "1 hr", "2'30"
  let total = 0, found = false;
  const re = /(\d+(?:\.\d+)?)\s*(h(?:ou)?rs?|h|m(?:in(?:ute)?s?)?|'|s(?:ec(?:ond)?s?)?|")/g;
  let mm;
  while ((mm = re.exec(s))) {
    found = true;
    const n = parseFloat(mm[1]);
    const u = mm[2];
    if (u.startsWith('h')) total += n * 3600;
    else if (u.startsWith('m') || u === "'") total += n * 60;
    else total += n;
  }
  if (found) return Math.round(total);
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) return Math.round(parseFloat(m[1]) * mult);
  return null;
}

function lengthUnitFromHeader(label) {
  const l = (label || '').toLowerCase();
  if (/\bsec|\(s\)|seconds/.test(l)) return 'sec';
  if (/\bhrs?\b|hours|\(h\)/.test(l)) return 'hr';
  return 'min';
}

function slug(label) {
  return String(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'col';
}

// Find the heading row: the first row (within the first 25) that looks like headings
// and has data below it.
function findHeaderRow(grid) {
  let best = -1, bestScore = -1;
  const limit = Math.min(grid.length, 25);
  for (let r = 0; r < limit; r++) {
    const cells = (grid[r] || []).map(cellText);
    const filled = cells.filter(Boolean);
    if (filled.length < 2) continue;
    const allText = filled.every(c => isNaN(Number(c)) && parseClock(c) === null);
    if (!allText) continue;
    let score = filled.filter(c => HEADER_HINTS.test(c)).length * 2 + filled.length * 0.1;
    for (const role of Object.keys(ROLE_PATTERNS)) {
      if (filled.some(c => ROLE_PATTERNS[role].some(p => p.test(c)))) score += 3;
    }
    // must have something underneath
    const hasBelow = grid.slice(r + 1, r + 6).some(row => (row || []).map(cellText).filter(Boolean).length >= 1);
    if (!hasBelow) continue;
    if (score > bestScore) { bestScore = score; best = r; }
    if (score >= 8) break; // clearly a heading row; take the first good one
  }
  if (best === -1) {
    best = grid.findIndex(row => (row || []).map(cellText).filter(Boolean).length >= 2);
  }
  return best;
}

function detectRoles(columns) {
  const roles = { time: null, length: null, cue: null, title: null };
  const used = new Set();
  for (const role of ['length', 'time', 'cue', 'title']) {
    for (const p of ROLE_PATTERNS[role]) {
      const col = columns.find(c => !used.has(c.key) && p.test(c.label));
      if (col) { roles[role] = col.key; used.add(col.key); break; }
    }
  }
  return roles;
}

/**
 * @param {Array<Array<any>>} grid raw cell values
 * @param {{time?:string,length?:string,title?:string}} roleOverrides column keys chosen by the user
 */
function parseGrid(grid, roleOverrides = {}) {
  grid = (grid || []).map(row => (row || []).map(unwrap));
  const headerRow = findHeaderRow(grid);
  if (headerRow === -1) return { columns: [], items: [], roles: {}, headerRow: -1, warnings: ['No heading row found'] };

  const header = grid[headerRow].map(cellText);
  const width = Math.max(header.length, ...grid.slice(headerRow + 1).map(r => r.length));
  const columns = [];
  const seen = {};
  for (let c = 0; c < width; c++) {
    let label = header[c] || '';
    const hasData = grid.slice(headerRow + 1).some(r => cellText(r[c]));
    if (!label && !hasData) continue;
    if (!label) label = `Column ${c + 1}`;
    let key = slug(label);
    if (seen[key]) key = `${key}_${++seen[key]}`; else seen[key] = 1;
    columns.push({ key, label, index: c });
  }

  const detected = detectRoles(columns);
  const roles = { ...detected };
  for (const r of ['time', 'length', 'cue', 'title']) {
    if (roleOverrides[r] !== undefined) {
      roles[r] = roleOverrides[r] && columns.some(c => c.key === roleOverrides[r]) ? roleOverrides[r] : (roleOverrides[r] === '' ? null : roles[r]);
    }
  }
  if (!roles.title) {
    // first text-ish column that isn't time/length
    const cand = columns.find(c => c.key !== roles.time && c.key !== roles.length && c.key !== roles.cue);
    roles.title = cand ? cand.key : null;
  }
  const colByKey = Object.fromEntries(columns.map(c => [c.key, c]));
  const lengthUnit = roles.length ? lengthUnitFromHeader(colByKey[roles.length].label) : 'min';

  const items = [];
  let section = null;
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const texts = columns.map(c => cellText(row[c.index]));
    const filled = texts.filter(Boolean);
    if (filled.length === 0) continue;

    const rawTime = roles.time ? row[colByKey[roles.time].index] : null;
    const rawLen = roles.length ? row[colByKey[roles.length].index] : null;
    const clock = roles.time ? parseClock(rawTime) : null;
    const len = roles.length ? parseLength(rawLen, lengthUnit) : null;

    // A row with a single filled cell and no time/length is a section heading
    if (filled.length === 1 && clock === null && len === null) {
      section = filled[0];
      continue;
    }

    const values = {};
    columns.forEach((c, i) => { values[c.key] = texts[i]; });
    let title = roles.title ? values[roles.title] : '';
    if (!title) title = columns.filter(c => c.key !== roles.time && c.key !== roles.length && c.key !== roles.cue).map(c => values[c.key]).find(Boolean) || '(untitled)';

    items.push({
      row: r + 1,
      title,
      section,
      timeText: roles.time ? values[roles.time] : '',
      cueText: roles.cue ? values[roles.cue] : '',
      schedStart: clock, // minutes of day (as written), may be null
      lengthSec: len,
      values
    });
  }

  // Fill gaps: derive missing start times from previous start + length,
  // and missing lengths from the next item's start time.
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    it.derivedStart = false;
    if (it.schedStart === null && i > 0) {
      const prev = items[i - 1];
      if (prev.schedStart !== null && prev.lengthSec !== null) {
        it.schedStart = (prev.schedStart + prev.lengthSec / 60) % 1440;
        it.derivedStart = true;
      }
    }
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    it.derivedLength = false;
    if (it.lengthSec === null && it.schedStart !== null && items[i + 1] && items[i + 1].schedStart !== null) {
      let diff = items[i + 1].schedStart - it.schedStart;
      if (diff < 0) diff += 1440;
      if (diff > 0 && diff < 720) { it.lengthSec = Math.round(diff * 60); it.derivedLength = true; }
    }
  }

  // Stable-ish ids so we can keep our place when the sheet is edited
  const counts = {};
  for (const it of items) {
    const base = `${it.title}|${it.timeText}`.toLowerCase();
    counts[base] = (counts[base] || 0) + 1;
    it.id = `${base}#${counts[base]}`;
  }

  const warnings = [];
  if (!roles.time) warnings.push('No time column found');
  if (!roles.length) warnings.push('No length column found');
  return { columns, items, roles, detectedRoles: detected, headerRow: headerRow + 1, warnings };
}

module.exports = { parseGrid, parseClock, parseLength, formatMinutesOfDay, cellText, findHeaderRow, detectRoles, slug };
