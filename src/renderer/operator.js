/* global Shared, Timing */
(function () {
  'use strict';
  const { esc, itemTime, detailColumns, fieldsHtml, clockHtml, timerInfo, bindKeys } = Shared;
  const $ = id => document.getElementById(id);
  const api = window.runsheet;
  let st = null;
  let scrolledTo = null;

  // ---------- Rendering ----------

  function render() {
    if (!st) return;
    const snap = st.show;
    const use24 = st.settings.use24h;

    // Source
    const src = st.source;
    $('sourceLabel').textContent = src ? (src.type === 'google' ? 'Google Sheet' : src.label) : 'No runsheet loaded';
    $('source').title = src ? (src.path || src.url) : '';
    const ss = st.sourceStatus || {};
    $('sourceDot').className = 'dot' + (src ? (ss.ok ? ' ok' : ' err') : '');
    let msg = '';
    if (src && !ss.ok && ss.message) msg = '⚠ ' + ss.message;
    else if (src && ss.lastLoaded) msg = `· auto-reload on · loaded ${new Date(ss.lastLoaded).toLocaleTimeString()}`;
    $('sourceMsg').textContent = msg;

    const sel = $('sheetSelect');
    sel.hidden = !(st.sheetNames && st.sheetNames.length > 1);
    if (!sel.hidden) {
      sel.innerHTML = st.sheetNames.map(n => `<option ${n === st.sheetName ? 'selected' : ''}>${esc(n)}</option>`).join('');
    }

    $('btnOutput').classList.toggle('on', !!st.outputOpen);
    $('btnOutput').textContent = st.outputOpen ? 'Output Open' : 'Output Window';

    // Status bar
    const a = st.apiStatus;
    $('apiStatus').className = 'chip ' + (a && a.ok ? 'ok' : st.settings.httpEnabled ? 'err' : '');
    $('apiStatus').textContent = a && a.ok ? `HTTP control on :${a.port}` : st.settings.httpEnabled ? `HTTP control: ${a ? a.message : 'starting'}` : 'HTTP control off';
    const c = st.companionStatus;
    $('compStatus').className = 'chip ' + (!st.settings.companion.enabled ? '' : c.ok ? (c.missing && c.missing.length ? 'warn' : 'ok') : 'err');
    $('compStatus').textContent = st.settings.companion.enabled ? `Companion: ${c.message}` : 'Companion variables off';
    const w = snap.warnings || [];
    $('warnings').hidden = !snap.hasSheet || !w.length;
    $('warnings').textContent = w.join(' · ') + ' (set it in ⚙ Settings)';

    const has = snap.items.length > 0;
    $('empty').hidden = has;
    $('nowWrap').hidden = !has;
    $('listCount').textContent = has ? `${snap.index + 1} / ${snap.total}` : '';
    if (!has) {
      $('list').innerHTML = snap.hasSheet ? '<p class="muted small" style="padding:10px">No items found under the headings. Check ⚙ Settings → Columns.</p>' : '';
      tick();
      return;
    }

    const cur = snap.items[snap.index];
    $('nowStatus').className = 'badge ' + (snap.running ? 'live' : 'standby');
    $('nowStatus').textContent = snap.running ? 'Live' : 'Standby · press Space to start';
    $('nowPos').textContent = `Item ${snap.index + 1} of ${snap.total}`;
    $('nowSection').textContent = cur.section || '';
    const sched = itemTime(cur, use24);
    const len = cur.lengthSec !== null ? Timing.fmtDuration(cur.lengthSec) : '';
    $('nowSched').textContent = [sched && `Scheduled ${sched}${cur.derivedStart ? '*' : ''}`, len && `Length ${len}${cur.derivedLength ? '*' : ''}`].filter(Boolean).join(' · ');
    $('nowTitle').textContent = cur.title;
    const opCols = detailColumns(st, 'operator');
    $('nowFields').innerHTML = fieldsHtml(cur, opCols);

    // Up next
    const n = Number(st.settings.upcoming) || 2;
    const upcoming = snap.items.slice(snap.index + 1, snap.index + 1 + n);
    $('nextList').innerHTML = upcoming.map(it => `
      <div class="next-item">
        <div class="next-top">
          <span class="next-time num">${esc(itemTime(it, use24))}</span>
          <span class="next-title">${esc(it.title)}</span>
          <span class="next-len num">${it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : ''}</span>
        </div>
        <div class="fields">${fieldsHtml(it, opCols, { hideEmpty: true })}</div>
      </div>`).join('') || '<div class="end-card">End of runsheet</div>';

    // Full list
    let html = '';
    let lastSection = null;
    snap.items.forEach((it, i) => {
      if (it.section && it.section !== lastSection) html += `<div class="list-section">${esc(it.section)}</div>`;
      lastSection = it.section;
      const cls = i < snap.index ? 'done' : i === snap.index ? 'current' : i === snap.index + 1 ? 'next1' : '';
      html += `<div class="row-item ${cls}" data-i="${i}" title="Double-click to jump here">
        <span class="n num">${i + 1}</span><span class="t num">${esc(itemTime(it, use24))}</span>
        <span class="ti">${esc(it.title)}</span><span class="l num">${it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : ''}</span></div>`;
    });
    $('list').innerHTML = html;
    const curRow = $('list').querySelector('.current');
    const key = cur.id + '|' + snap.index;
    if (curRow && key !== scrolledTo) { scrolledTo = key; curRow.scrollIntoView({ block: 'center', behavior: 'smooth' }); }

    tick();
  }

  function tick() {
    const now = Date.now();
    const use24 = st && st.settings.use24h;
    $('clock').innerHTML = clockHtml(now, use24);
    if (!st || !st.show.items.length) return;
    const snap = st.show;
    const t = timerInfo(st, now);
    const cd = $('countdown');
    cd.textContent = t.countdownText;
    cd.className = 'countdown ' + t.cls;
    let label = '';
    if (!snap.running) {
      label = t.dueInSec !== null ? (t.dueInSec > 0 ? `Due in ${Timing.fmtDuration(t.dueInSec)}` : 'Due now') : 'Length';
    } else if (t.countsUp) label = 'Elapsed';
    else label = t.overrun ? 'Over time' : 'Remaining';
    $('countLabel').textContent = label;
    const off = $('offset');
    off.hidden = !t.offsetText;
    off.textContent = t.offsetText;
    off.className = 'badge ' + t.offsetCls;
    document.querySelector('.now').className = 'now' + (!snap.running ? ' standby' : t.overrun ? ' over' : '');
  }

  // ---------- Settings ----------

  function roleOptions(selected) {
    const cols = st.show.columns || [];
    return `<option value="">(none)</option>` + cols.map(c => `<option value="${esc(c.key)}" ${c.key === selected ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  }

  async function fillSettings() {
    const s = st.settings;
    document.querySelectorAll('[data-role]').forEach(sel => { sel.innerHTML = roleOptions(st.show.roles[sel.dataset.role]); });
    $('rolesAuto').hidden = !st.roleOverridden;
    const roles = st.show.roles || {};
    $('colRows').innerHTML = (st.show.columns || []).map(c => {
      const role = c.key === roles.title ? 'item name' : c.key === roles.time ? 'time' : c.key === roles.length ? 'length' : '';
      if (role) return `<tr><td>${esc(c.label)}</td><td colspan="2" class="muted small">used as ${role}</td></tr>`;
      const v = s.columns[c.key] || {};
      return `<tr><td>${esc(c.label)}</td>
        <td><input type="checkbox" data-col="${esc(c.key)}" data-where="operator" ${v.operator === false ? '' : 'checked'}></td>
        <td><input type="checkbox" data-col="${esc(c.key)}" data-where="output" ${v.output === false ? '' : 'checked'}></td></tr>`;
    }).join('') || '<tr><td colspan="3" class="muted small">Load a runsheet to see its columns.</td></tr>';
    $('setUpcoming').value = String(s.upcoming);
    $('setWarn').value = s.warnSeconds;
    $('setScale').value = s.outputScale;
    $('setScaleVal').textContent = Math.round(s.outputScale * 100) + '%';
    $('setFull').checked = !!s.outputFullscreen;
    $('set24').checked = !!s.use24h;
    $('setPoll').value = s.googlePollSeconds;
    $('compEnabled').checked = !!s.companion.enabled;
    $('compHost').value = s.companion.host;
    $('compPort').value = s.companion.port;
    $('compPrefix').value = s.companion.prefix;
    $('compDetails').checked = s.companion.details !== false;
    $('httpEnabled').checked = !!s.httpEnabled;
    $('httpPort').value = s.httpPort;
    $('baseUrl').textContent = `http://127.0.0.1:${s.httpPort}`;
    const names = await api.variableNames();
    $('varList').textContent = names.join('\n');
    const missing = (st.companionStatus && st.companionStatus.missing) || [];
    $('missingVars').textContent = missing.length ? `Not yet created in Companion: ${missing.join(', ')}` : '';
    $('missingVars').className = 'small ' + (missing.length ? 'error' : '');
  }

  function bindSettings() {
    $('btnSettings').onclick = () => { $('settings').hidden = false; fillSettings(); };
    $('settingsClose').onclick = () => { $('settings').hidden = true; };
    document.querySelectorAll('[data-role]').forEach(sel => sel.addEventListener('change', async () => {
      const roles = {};
      document.querySelectorAll('[data-role]').forEach(s2 => { roles[s2.dataset.role] = s2.value; });
      await api.setRoles(roles);
    }));
    $('rolesAuto').onclick = () => api.setRoles(null);
    $('colRows').addEventListener('change', e => {
      const cb = e.target;
      if (!cb.dataset.col) return;
      const columns = { ...st.settings.columns };
      columns[cb.dataset.col] = { ...(columns[cb.dataset.col] || {}), [cb.dataset.where]: cb.checked };
      api.saveSettings({ columns });
    });
    const save = patch => api.saveSettings(patch);
    $('setUpcoming').onchange = e => save({ upcoming: Number(e.target.value) });
    $('setWarn').onchange = e => save({ warnSeconds: Math.max(0, Number(e.target.value) || 0) });
    $('setScale').oninput = e => { $('setScaleVal').textContent = Math.round(e.target.value * 100) + '%'; save({ outputScale: Number(e.target.value) }); };
    $('setFull').onchange = e => save({ outputFullscreen: e.target.checked });
    $('set24').onchange = e => save({ use24h: e.target.checked });
    $('setPoll').onchange = e => save({ googlePollSeconds: Math.max(3, Number(e.target.value) || 10) });
    const comp = () => save({ companion: {
      enabled: $('compEnabled').checked, host: $('compHost').value.trim() || '127.0.0.1',
      port: Number($('compPort').value) || 8000, prefix: $('compPrefix').value.trim().replace(/[^\w-]/g, '') || 'rs_',
      details: $('compDetails').checked
    } }).then(fillSettings);
    ['compEnabled', 'compHost', 'compPort', 'compPrefix', 'compDetails'].forEach(id => { $(id).onchange = comp; });
    const http = () => save({ httpEnabled: $('httpEnabled').checked, httpPort: Number($('httpPort').value) || 8800 }).then(fillSettings);
    $('httpEnabled').onchange = http;
    $('httpPort').onchange = http;
    $('apiHelp').onclick = () => api.openApiHelp();
    $('showTemplate').onclick = () => api.showTemplate();
    $('copyVars').onclick = async () => {
      await navigator.clipboard.writeText($('varList').textContent);
      $('copyVars').textContent = 'Copied';
      setTimeout(() => { $('copyVars').textContent = 'Copy variable names'; }, 1500);
    };
  }

  // ---------- Loading ----------

  async function openFile() {
    const r = await api.openFileDialog();
    if (r && !r.ok && !r.canceled) showError(r.error);
  }

  function showError(msg) {
    $('emptyError').textContent = msg || '';
    if (msg && st && st.show.items.length) alertBar(msg);
  }

  function alertBar(msg) { $('sourceMsg').textContent = '⚠ ' + msg; }

  function openGoogleDialog() {
    $('googleModal').hidden = false;
    $('googleError').textContent = '';
    $('googleLink').value = (st && st.source && st.source.type === 'google') ? st.source.url : '';
    $('googleLink').focus();
  }

  async function loadGoogle(link, errEl, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
    const r = await api.openGoogle(link.trim());
    if (btn) { btn.disabled = false; btn.textContent = 'Load'; }
    if (r.ok) { $('googleModal').hidden = true; errEl.textContent = ''; }
    else errEl.textContent = r.error;
  }

  function bindLoading() {
    $('btnOpen').onclick = openFile;
    $('emptyOpen').onclick = openFile;
    $('btnGoogle').onclick = openGoogleDialog;
    $('btnReload').onclick = () => api.command('reload');
    $('btnOutput').onclick = () => api.command('output-toggle');
    $('btnRestart').onclick = () => api.command('restart');
    $('btnReset').onclick = () => { if (confirm('Reset the show back to standby on item 1? All timers are cleared.')) api.command('reset'); };
    $('sheetSelect').onchange = e => api.chooseSheet(e.target.value);
    $('googleCancel').onclick = () => { $('googleModal').hidden = true; };
    $('googleForm').onsubmit = e => { e.preventDefault(); loadGoogle($('googleLink').value, $('googleError'), $('googleSubmit')); };
    $('emptyGoogleForm').onsubmit = e => { e.preventDefault(); loadGoogle($('emptyGoogle').value, $('emptyError')); };
    $('list').addEventListener('dblclick', e => {
      const row = e.target.closest('.row-item');
      if (row) api.command('goto', Number(row.dataset.i));
    });
    api.onMenu(what => {
      if (what === 'open-file') openFile();
      if (what === 'open-google') openGoogleDialog();
    });

    // Drag and drop a file anywhere
    let depth = 0;
    window.addEventListener('dragenter', e => { e.preventDefault(); depth++; $('dropzone').hidden = false; });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('dropzone').hidden = true; } });
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', async e => {
      e.preventDefault();
      depth = 0;
      $('dropzone').hidden = true;
      const f = e.dataTransfer.files[0];
      if (!f) return;
      const r = await api.openFile(api.pathForFile(f));
      if (!r.ok) showError(r.error);
    });
  }

  // ---------- Start ----------

  bindKeys({
    Escape: () => { $('settings').hidden = true; $('googleModal').hidden = true; }
  });
  bindSettings();
  bindLoading();
  api.onState(s => {
    const colsChanged = !st || JSON.stringify(st.show.columns) !== JSON.stringify(s.show.columns) || JSON.stringify(st.show.roles) !== JSON.stringify(s.show.roles);
    st = s;
    render();
    if (!$('settings').hidden && colsChanged) fillSettings();
  });
  api.getState().then(s => { st = s; render(); });
  setInterval(tick, 200);
})();
