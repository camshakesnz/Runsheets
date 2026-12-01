'use strict';
// Loading runsheets from Excel/CSV files (with auto-reload) and Google Sheets (polled).
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const ExcelJS = require('exceljs');
const Papa = require('papaparse');
const JSZip = require('jszip');

// ---------- Reading ----------

// Comments, notes, images and shapes aren't needed for a runsheet, and some files
// (e.g. ones written by openpyxl or other tools) reference them in ways exceljs can't read.
// Strip them before parsing so those files still load.
const SKIP_REL = /\/(comments|vmlDrawing|drawing|threadedComment|image|chart|table)s?$/i;
async function sanitiseXlsx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const sheetRels = Object.keys(zip.files).filter(n => /^xl\/worksheets\/_rels\/[^/]+\.rels$/i.test(n));
  for (const name of sheetRels) {
    const xml = await zip.file(name).async('string');
    const cleaned = xml.replace(/<Relationship\b[^>]*\/>/g, rel => {
      const type = (rel.match(/Type="([^"]+)"/) || [])[1] || '';
      return SKIP_REL.test(type) ? '' : rel;
    });
    zip.file(name, cleaned);
  }
  const sheets = Object.keys(zip.files).filter(n => /^xl\/worksheets\/[^/]+\.xml$/i.test(n));
  for (const name of sheets) {
    const xml = await zip.file(name).async('string');
    zip.file(name, xml.replace(/<(legacyDrawing|legacyDrawingHF|drawing|tableParts)\b[^>]*\/>/g, '')
      .replace(/<tableParts\b[\s\S]*?<\/tableParts>/g, ''));
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function readXlsx(filePath) {
  const wb = new ExcelJS.Workbook();
  const raw = await fs.promises.readFile(filePath);
  await wb.xlsx.load(await sanitiseXlsx(raw));
  const sheets = [];
  wb.eachSheet(ws => {
    if (ws.state && ws.state !== 'visible') return;
    const grid = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellValue(cell); });
      grid[rowNumber - 1] = vals;
    });
    // Merged cells: copy the master value across a merged heading row so section rows read as one cell
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    sheets.push({ name: ws.name, grid });
  });
  return sheets;
}

function cellValue(cell) {
  if (cell.isMerged && cell.master && cell.master !== cell) return null; // only the master holds the value
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if (v.result !== undefined) return v.result instanceof Date ? v.result : v.result;
    if (Array.isArray(v.richText)) return v.richText.map(r => r.text).join('');
    if (v.text !== undefined) return typeof v.text === 'object' ? cell.text : v.text;
    if (v.error) return null;
  }
  return v;
}

function readCsvText(text) {
  const res = Papa.parse(text.replace(/^﻿/, ''), { skipEmptyLines: false });
  return [{ name: 'CSV', grid: res.data }];
}

async function readFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.csv' || ext === '.tsv' || ext === '.txt') {
    return readCsvText(await fs.promises.readFile(filePath, 'utf8'));
  }
  if (ext === '.xlsx' || ext === '.xlsm') return readXlsx(filePath);
  throw new Error(`Unsupported file type ${ext}. Save the runsheet as .xlsx or .csv.`);
}

// ---------- Google Sheets ----------

// Accepts a normal share link, an /edit link with #gid, or a "Publish to web" link.
function googleCsvUrl(link) {
  const s = String(link || '').trim();
  const gidMatch = s.match(/[#&?]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : null;
  let m = s.match(/docs\.google\.com\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)/);
  if (m) return `https://docs.google.com/spreadsheets/d/e/${m[1]}/pub?output=csv${gid ? `&gid=${gid}` : ''}`;
  m = s.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
  if (/^[a-zA-Z0-9_-]{30,}$/.test(s)) return `https://docs.google.com/spreadsheets/d/${s}/export?format=csv`;
  return null;
}

async function fetchGoogle(link, fetchImpl = globalThis.fetch) {
  const url = googleCsvUrl(link);
  if (!url) throw new Error('That does not look like a Google Sheets link.');
  const res = await fetchImpl(url, { redirect: 'follow', headers: { 'Cache-Control': 'no-cache' } });
  const type = res.headers.get('content-type') || '';
  if (!res.ok) throw new Error(`Google Sheets returned ${res.status}. Check the sheet is shared as "Anyone with the link can view".`);
  const text = await res.text();
  if (/text\/html/.test(type) || /^\s*<!DOCTYPE html/i.test(text)) {
    throw new Error('Google asked for a sign-in. Share the sheet as "Anyone with the link can view" (or File → Share → Publish to web).');
  }
  return text;
}

// ---------- Source manager ----------
// Emits 'data' ({sheets, label}) and 'error' (Error). Keeps the latest content and
// re-emits only when something actually changed.

class SourceManager extends EventEmitter {
  constructor() {
    super();
    this.source = null; // {type:'file', path} | {type:'google', url}
    this.watcher = null;
    this.pollTimer = null;
    this.debounce = null;
    this.lastSignature = null;
    this.pollSeconds = 10;
    this.status = { ok: false, message: 'No runsheet loaded', lastLoaded: null };
  }

  describe() {
    if (!this.source) return null;
    if (this.source.type === 'file') return { type: 'file', label: path.basename(this.source.path), path: this.source.path };
    return { type: 'google', label: 'Google Sheet', url: this.source.url };
  }

  stop() {
    if (this.watcher) { this.watcher.close(); this.watcher = null; }
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
    if (this.debounce) { clearTimeout(this.debounce); this.debounce = null; }
  }

  async openFile(filePath) {
    this.stop();
    this.source = { type: 'file', path: filePath };
    this.lastSignature = null;
    await this.reload(true);
    this.watchFile();
  }

  watchFile() {
    const filePath = this.source.path;
    // Watch the folder rather than the file: Excel saves by writing a temp file and renaming it,
    // which breaks a watch on the file itself.
    try {
      this.watcher = fs.watch(path.dirname(filePath), (evt, name) => {
        if (name && path.basename(String(name)) !== path.basename(filePath)) return;
        clearTimeout(this.debounce);
        this.debounce = setTimeout(() => this.reload(false), 600);
      });
      this.watcher.on('error', () => {});
    } catch (e) { /* watching is best effort */ }
    // Backstop for network drives / cloud folders where fs.watch is unreliable
    this.pollTimer = setInterval(async () => {
      try {
        const st = await fs.promises.stat(filePath);
        if (this.lastMtime && st.mtimeMs !== this.lastMtime) this.reload(false);
      } catch (e) { /* file temporarily missing during save */ }
    }, 3000);
  }

  async openGoogle(link, pollSeconds) {
    this.stop();
    if (!googleCsvUrl(link)) throw new Error('That does not look like a Google Sheets link.');
    this.source = { type: 'google', url: link };
    this.lastSignature = null;
    if (pollSeconds) this.pollSeconds = pollSeconds;
    await this.reload(true);
    this.pollTimer = setInterval(() => this.reload(false), Math.max(3, this.pollSeconds) * 1000);
  }

  setPollSeconds(sec) {
    this.pollSeconds = sec;
    if (this.source && this.source.type === 'google') {
      clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => this.reload(false), Math.max(3, sec) * 1000);
    }
  }

  async reload(force) {
    if (!this.source) return;
    const src = this.source;
    try {
      let sheets, signature;
      if (src.type === 'file') {
        const st = await fs.promises.stat(src.path);
        this.lastMtime = st.mtimeMs;
        sheets = await readFile(src.path);
        signature = JSON.stringify(sheets);
      } else {
        const text = await fetchGoogle(src.url);
        signature = text;
        sheets = readCsvText(text);
        sheets[0].name = 'Google Sheet';
      }
      if (this.source !== src) return; // source changed while loading
      this.status = { ok: true, message: 'Loaded', lastLoaded: Date.now() };
      if (!force && signature === this.lastSignature) { this.emit('status', this.status); return; }
      this.lastSignature = signature;
      this.emit('data', { sheets, source: this.describe() });
    } catch (err) {
      if (this.source !== src) return;
      // A failed auto-reload keeps the last good runsheet on screen
      this.status = { ok: false, message: err.message, lastLoaded: this.status.lastLoaded };
      this.emit('status', this.status);
      if (force) throw err;
    }
  }
}

module.exports = { SourceManager, readFile, readXlsx, readCsvText, googleCsvUrl, fetchGoogle };
