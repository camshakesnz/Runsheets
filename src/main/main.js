'use strict';
const { app, BrowserWindow, ipcMain, dialog, screen, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { parseGrid } = require('./parser');
const { ShowState } = require('./state');
const { SourceManager } = require('./sources');
const { HttpApi } = require('./http-api');
const { CompanionPusher, buildVariables } = require('./companion');
const Timing = require('../shared/timing');
const { ShowCueLink } = require('./showcue');
const { linkCues, itemForCue } = require('./cuelink');

// ---------- Settings ----------

const DEFAULTS = {
  httpEnabled: true,
  httpPort: 8800,
  companion: { enabled: true, host: '127.0.0.1', port: 8000, prefix: 'rs_', details: true },
  upcoming: 2,
  googlePollSeconds: 10,
  use24h: false,
  warnSeconds: 60,
  outputScale: 1,
  outputFullscreen: true,
  columns: {},        // column key -> { operator: bool, output: bool }
  roleOverrides: {},  // heading signature -> { time, length, title }
  sheetChoice: {},    // source key -> sheet name
  lastSource: null,
  showcue: { enabled: false, host: '127.0.0.1', port: 53001, follow: true, allowBack: false, autoMatch: true },
  cueLinks: {},       // source key -> { item id -> [{id, number}] } set on the Link screen
  remotePin: '',      // PIN for GO/Back from browsers (iPad); empty = browsers can only view
  overviewAhead: 6    // items after the current one in the iPad overview
};

let settingsPath;
let settings;

function loadSettings() {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settings = { ...DEFAULTS, ...saved, companion: { ...DEFAULTS.companion, ...(saved.companion || {}) }, showcue: { ...DEFAULTS.showcue, ...(saved.showcue || {}) } };
  } catch (e) {
    settings = JSON.parse(JSON.stringify(DEFAULTS));
  }
}

let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2)); } catch (e) { console.error('Could not save settings', e); }
  }, 300);
}

// ---------- Core objects ----------

const show = new ShowState();
const sources = new SourceManager();
const companion = new CompanionPusher();
const showcue = new ShowCueLink();
let api;
let cueLinkResult = { links: {}, unlinkedCues: [], missing: [] };
let lastFiredInfo = null; // { cue, item (index or -1), at }

let operatorWin = null;
let outputWin = null;
let lastSheets = null;     // raw sheets from the last load
let sheetNames = [];
let sheetName = null;
let signature = '';        // heading signature of the loaded sheet (for remembering column choices)
let freshSource = false;   // a different file/sheet was just opened: start from the top

function sourceKey() {
  const d = sources.describe();
  return d ? (d.path || d.url) : '';
}

function applySheets(sheets) {
  lastSheets = sheets;
  sheetNames = sheets.map(s => s.name);
  const key = sourceKey();
  let chosen = sheets.find(s => s.name === settings.sheetChoice[key]);
  if (!chosen) {
    // First sheet that actually parses into items
    chosen = sheets.find(s => parseGrid(s.grid).items.length > 0) || sheets[0];
  }
  sheetName = chosen ? chosen.name : null;
  const firstPass = parseGrid(chosen ? chosen.grid : []);
  signature = firstPass.columns.map(c => c.key).join('|');
  const overrides = settings.roleOverrides[signature];
  const parsed = overrides ? parseGrid(chosen.grid, overrides) : firstPass;
  if (freshSource) { show.sheet = null; freshSource = false; lastFiredInfo = null; }
  relink(parsed.items);
  show.load(parsed);
}

function reparse() { if (lastSheets) applySheets(lastSheets); }

// ---------- ShowCue ----------

function relink(items = show.items) {
  const cues = showcue.show ? showcue.show.cues : [];
  cueLinkResult = linkCues(items, cues, settings.cueLinks[sourceKey()] || {}, { autoMatch: settings.showcue.autoMatch !== false });
}

function onCueFired(cue) {
  let item = -1;
  if (settings.showcue.follow && show.items.length) {
    item = itemForCue(show.items, cueLinkResult.links, cue, show.index, settings.showcue.allowBack);
    if (item >= 0) show.follow(item);
    else {
      // A cue linked to the current item while in standby starts the show
      const cur = show.current;
      const linkedHere = cur && (cueLinkResult.links[cur.id] || []).some(l => l.id === cue.id);
      if (linkedHere) { item = show.index; if (!show.running) show.go(); }
    }
  }
  lastFiredInfo = { cue: { id: cue.id, number: cue.number, name: cue.name }, item, at: Date.now() };
  broadcast();
}

function itemIndexForCue(cue) {
  if (!cue) return -1;
  return show.items.findIndex(it => (cueLinkResult.links[it.id] || []).some(l => l.id === cue.id));
}

function showcueState() {
  const snap = showcue.snapshot();
  return {
    status: snap.status,
    title: snap.title,
    lists: snap.lists,
    cues: snap.cues,
    standby: snap.standby ? { id: snap.standby.id, number: snap.standby.number, name: snap.standby.name, item: itemIndexForCue(snap.standby) } : null,
    lastFired: lastFiredInfo
  };
}

function networkUrls() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, url: `http://${a.address}:${settings.httpPort}/remote` });
    }
  }
  return out;
}

// ---------- State broadcast ----------

function fullState() {
  return {
    show: show.snapshot(),
    source: sources.describe(),
    sourceStatus: sources.status,
    sheetNames,
    sheetName,
    settings,
    companionStatus: companion.status,
    apiStatus: api ? api.status : null,
    outputOpen: !!outputWin,
    roleOverridden: !!settings.roleOverrides[signature],
    showcue: showcueState(),
    cueLinks: cueLinkResult,
    web: { urls: networkUrls(), pinSet: !!settings.remotePin, clients: api ? api.webClientCount() : 0 },
    serverNow: Date.now()
  };
}

// What browsers get: same as the windows, minus the PIN
function webState() {
  const st = fullState();
  st.settings = { ...st.settings, remotePin: undefined, cueLinks: undefined, roleOverrides: undefined, sheetChoice: undefined, lastSource: undefined };
  return st;
}

function broadcast() {
  const st = fullState();
  for (const w of [operatorWin, outputWin]) if (w && !w.isDestroyed()) w.webContents.send('app-state', st);
  if (api) api.pushWebState(webState);
  pushCompanion();
}

function pushCompanion() {
  companion.update(buildVariables(show.snapshot(), Date.now(), {
    prefix: settings.companion.prefix, details: settings.companion.details, use24h: settings.use24h, links: cueLinkResult.links
  }));
}

// JSON for GET /api/state
function apiState() {
  const snap = show.snapshot();
  const cur = snap.items[snap.index] || null;
  const t = Timing.compute(cur, snap.currentStartedAt, Date.now());
  const describe = it => it && {
    title: it.title,
    time: it.timeText || Timing.fmtClock(it.schedStart, settings.use24h),
    length: it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : '',
    section: it.section || '',
    details: Object.fromEntries(snap.columns
      .filter(c => c.key !== snap.roles.title && c.key !== snap.roles.time && c.key !== snap.roles.length && c.key !== snap.roles.cue)
      .map(c => [c.label, it.values[c.key]]))
  };
  return {
    status: !snap.items.length ? 'empty' : snap.running ? 'running' : 'standby',
    number: cur ? snap.index + 1 : 0,
    total: snap.total,
    current: describe(cur),
    next: snap.items.slice(snap.index + 1, snap.index + 4).map(describe),
    countdown: t.remainingSec !== null ? Timing.fmtDuration(t.remainingSec) : '',
    overrun: t.overrun,
    offset: Timing.fmtOffsetSigned(t.offsetSec),
    offsetText: Timing.fmtOffset(t.offsetSec),
    source: sources.describe()
  };
}

// ---------- Commands (keyboard, buttons, HTTP) ----------

async function runCommand(cmd, arg) {
  switch (cmd) {
    case 'go': show.go(); break;
    case 'next': show.next(); break;
    case 'prev': show.prev(); break;
    case 'first': show.goto(0); break;
    case 'goto': show.goto(Number(arg) || 0); break;
    case 'restart': show.restartTimer(); break;
    case 'reset': show.reset(); break;
    case 'reload': await sources.reload(true).catch(() => {}); break;
    case 'output-show': openOutput(); break;
    case 'output-hide': closeOutput(); break;
    case 'output-toggle': outputWin ? closeOutput() : openOutput(); break;
    case 'output-fullscreen':
      if (outputWin) outputWin.setFullScreen(!outputWin.isFullScreen());
      break;
    default: throw new Error(`Unknown command ${cmd}`);
  }
}

// ---------- Windows ----------

function createOperator() {
  operatorWin = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0d10',
    title: 'Runsheet Display',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  operatorWin.loadFile(path.join(__dirname, '..', 'renderer', 'operator.html'));
  operatorWin.on('closed', () => {
    operatorWin = null;
    if (outputWin) outputWin.close();
  });
}

function openOutput() {
  if (outputWin) { outputWin.show(); outputWin.focus(); return; }
  const displays = screen.getAllDisplays();
  const opBounds = operatorWin ? operatorWin.getBounds() : null;
  const opDisplay = opBounds ? screen.getDisplayMatching(opBounds) : screen.getPrimaryDisplay();
  const external = displays.find(d => d.id !== opDisplay.id);
  const target = external || opDisplay;
  const b = target.workArea;
  outputWin = new BrowserWindow({
    x: b.x + 40, y: b.y + 40, width: Math.min(1280, b.width - 80), height: Math.min(760, b.height - 80),
    backgroundColor: '#000000',
    title: 'Runsheet Output',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  outputWin.loadFile(path.join(__dirname, '..', 'renderer', 'output.html'));
  outputWin.webContents.once('did-finish-load', () => {
    if (external && settings.outputFullscreen) outputWin.setFullScreen(true);
    broadcast();
  });
  outputWin.on('closed', () => { outputWin = null; broadcast(); });
  broadcast();
}

function closeOutput() { if (outputWin) outputWin.close(); }

// ---------- Loading ----------

async function openFile(filePath) {
  try {
    freshSource = true;
    await sources.openFile(filePath);
    settings.lastSource = { type: 'file', path: filePath };
    saveSettings();
    return { ok: true };
  } catch (err) {
    freshSource = false;
    broadcast();
    return { ok: false, error: err.message };
  }
}

async function openGoogle(link) {
  try {
    freshSource = true;
    await sources.openGoogle(link, settings.googlePollSeconds);
    settings.lastSource = { type: 'google', url: link };
    saveSettings();
    return { ok: true };
  } catch (err) {
    freshSource = false;
    broadcast();
    return { ok: false, error: err.message };
  }
}

function templatePath() {
  const base = app.isPackaged ? path.join(process.resourcesPath, 'templates') : path.join(__dirname, '..', '..', 'templates');
  return path.join(base, 'Runsheet_Template.xlsx');
}

// ---------- IPC ----------

function setupIpc() {
  ipcMain.handle('get-state', () => fullState());
  ipcMain.handle('command', (e, cmd, arg) => runCommand(cmd, arg));
  ipcMain.handle('open-file-dialog', async () => {
    const res = await dialog.showOpenDialog(operatorWin, {
      title: 'Open runsheet',
      filters: [{ name: 'Runsheets', extensions: ['xlsx', 'xlsm', 'csv'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    return openFile(res.filePaths[0]);
  });
  ipcMain.handle('open-file', (e, p) => openFile(p));
  ipcMain.handle('open-google', (e, link) => openGoogle(link));
  ipcMain.handle('choose-sheet', (e, name) => {
    settings.sheetChoice[sourceKey()] = name;
    saveSettings();
    freshSource = true;
    reparse();
  });
  ipcMain.handle('set-roles', (e, roles) => {
    if (roles) settings.roleOverrides[signature] = roles; else delete settings.roleOverrides[signature];
    saveSettings();
    reparse();
  });
  ipcMain.handle('save-settings', async (e, patch) => {
    const before = JSON.stringify({ http: [settings.httpEnabled, settings.httpPort] });
    settings = { ...settings, ...patch, companion: { ...settings.companion, ...(patch.companion || {}) }, showcue: { ...settings.showcue, ...(patch.showcue || {}) } };
    saveSettings();
    if (JSON.stringify({ http: [settings.httpEnabled, settings.httpPort] }) !== before) await startApi();
    companion.configure(settings.companion);
    showcue.configure(settings.showcue);
    sources.setPollSeconds(settings.googlePollSeconds);
    relink();
    broadcast();
  });
  ipcMain.handle('set-cue-link', (e, itemId, refs) => {
    const key = sourceKey();
    const m = { ...(settings.cueLinks[key] || {}) };
    if (refs === null) delete m[itemId]; else m[itemId] = refs;
    settings.cueLinks[key] = m;
    saveSettings();
    relink();
    broadcast();
  });
  ipcMain.handle('clear-cue-links', () => {
    delete settings.cueLinks[sourceKey()];
    saveSettings();
    relink();
    broadcast();
  });
  ipcMain.handle('variable-names', () => Object.keys(buildVariables(show.snapshot(), Date.now(), {
    prefix: settings.companion.prefix, details: settings.companion.details, links: cueLinkResult.links
  })));
  ipcMain.handle('open-url', (e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('show-template', () => {
    const p = templatePath();
    if (fs.existsSync(p)) shell.showItemInFolder(p);
    return p;
  });
  ipcMain.handle('open-api-help', () => shell.openExternal(`http://127.0.0.1:${settings.httpPort}/api`));
}

async function startApi() {
  if (!api) {
    api = new HttpApi(runCommand, apiState, {
      webRoot: path.join(__dirname, '..'),
      getWebState: webState,
      pinOk: pin => !settings.remotePin || String(pin || '') === String(settings.remotePin),
      pinSet: () => !!settings.remotePin
    });
    api.on('status', broadcast);
    api.on('clients', broadcast);
  }
  if (settings.httpEnabled) await api.start(settings.httpPort); else api.stop();
  broadcast();
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Runsheet…', accelerator: 'CmdOrCtrl+O', click: () => operatorWin && operatorWin.webContents.send('menu', 'open-file') },
        { label: 'Open Google Sheet…', accelerator: 'CmdOrCtrl+G', click: () => operatorWin && operatorWin.webContents.send('menu', 'open-google') },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => runCommand('reload') },
        { type: 'separator' },
        { label: 'Show Runsheet Template', click: () => shell.showItemInFolder(templatePath()) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Output Window', accelerator: 'CmdOrCtrl+Shift+O', click: () => runCommand('output-toggle') },
        { label: 'Output Full Screen', accelerator: 'CmdOrCtrl+Shift+F', click: () => runCommand('output-fullscreen') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Show',
      submenu: [
        { label: 'Restart Current Item Timer', click: () => runCommand('restart') },
        { label: 'Reset Show (back to standby)', click: () => runCommand('reset') },
        { type: 'separator' },
        { label: 'Companion / HTTP API Help', click: () => shell.openExternal(`http://127.0.0.1:${settings.httpPort}/api`) }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Startup ----------

app.whenReady().then(async () => {
  loadSettings();
  setupIpc();
  buildMenu();

  show.on('change', broadcast);
  sources.on('data', ({ sheets }) => applySheets(sheets));
  sources.on('status', broadcast);
  companion.on('status', broadcast);
  companion.configure(settings.companion);
  showcue.on('status', broadcast);
  showcue.on('catalog', () => { relink(); broadcast(); });
  showcue.on('standby', broadcast);
  showcue.on('fired', onCueFired);
  showcue.configure(settings.showcue);

  createOperator();
  await startApi();

  // A runsheet passed on the command line wins; otherwise re-open whatever was loaded last time (starts in standby)
  const argFile = process.argv.slice(1).find(a => /\.(xlsx|xlsm|csv)$/i.test(a) && fs.existsSync(a));
  const last = settings.lastSource;
  if (argFile) openFile(path.resolve(argFile));
  else if (last && last.type === 'file' && last.path && fs.existsSync(last.path)) openFile(last.path);
  else if (last && last.type === 'google' && last.url) openGoogle(last.url);

  // Countdown changes every second: keep Companion in step
  setInterval(pushCompanion, 1000);
  // Browsers re-sync their clocks against this computer now and then
  setInterval(() => { if (api) api.pushWebState(webState); }, 10000);
});

app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (!operatorWin) createOperator(); });
app.on('before-quit', () => {
  clearTimeout(saveTimer);
  try { fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2)); } catch (e) { /* ignore */ }
});
