/* global Shared, Timing */
(function () {
  'use strict';
  const { esc, itemTime, detailColumns, fieldsHtml, clockHtml, timerInfo, cueBadges, cueLabel } = Shared;
  const $ = id => document.getElementById(id);
  const api = window.runsheet;
  const now = () => (api.now ? api.now() : Date.now());
  let st = null;
  let showAll = false;
  let scrolledTo = null;

  function unlocked() { return api.hasPin && api.hasPin() && st && st.web && st.web.pinSet; }

  function render() {
    if (!st) return;
    const snap = st.show;
    const use24 = st.settings.use24h;
    const has = snap.items.length > 0;
    $('waiting').hidden = has;
    $('waiting').textContent = has ? '' : 'No runsheet loaded on the Runsheet computer';
    $('main').hidden = !has;
    $('controls').hidden = !unlocked() || !has;
    $('lockBtn').classList.toggle('unlocked', !!unlocked());
    $('lockBtn').textContent = unlocked() ? '🔓' : '🔒';
    $('lockBtn').hidden = !(st.web && st.web.pinSet);
    if (!has) { $('status').textContent = ''; $('pos').textContent = ''; tick(); return; }

    const cur = snap.items[snap.index];
    $('status').className = 'badge ' + (snap.running ? 'live' : 'standby');
    $('status').textContent = snap.running ? 'Live' : 'Standby';
    $('pos').textContent = `${snap.index + 1} / ${snap.total}`;

    // ShowCue line
    const sc = st.showcue || {};
    const scOn = st.settings.showcue && st.settings.showcue.enabled && sc.status && sc.status.connected;
    $('scLine').hidden = !scOn;
    if (scOn) {
      const sb = sc.standby;
      $('scLine').innerHTML = `ShowCue standby <b>${sb ? esc(cueLabel(sb)) : 'end of list'}</b>${sb && sb.item < 0 ? ' (not in runsheet)' : ''}`;
    }

    // Now
    $('nowSection').textContent = cur.section || '';
    const len = cur.lengthSec !== null ? Timing.fmtDuration(cur.lengthSec) : '';
    $('nowSched').textContent = [itemTime(cur, use24), len].filter(Boolean).join(' · ');
    $('nowCues').innerHTML = cueBadges(st, cur, true);
    $('nowTitle').textContent = cur.title;
    const cols = detailColumns(st, 'output');
    $('nowFields').innerHTML = fieldsHtml(cur, cols);

    // Next (in detail) and the one after (portrait only, one line)
    const nx = snap.items[snap.index + 1];
    $('nextCard').hidden = !nx;
    if (nx) {
      $('nextSched').textContent = [itemTime(nx, use24), nx.lengthSec !== null ? Timing.fmtDuration(nx.lengthSec) : ''].filter(Boolean).join(' · ');
      $('nextCues').innerHTML = cueBadges(st, nx, true);
      $('nextTitle').textContent = nx.title;
      $('nextFields').innerHTML = fieldsHtml(nx, cols, { hideEmpty: true });
    }
    const then = snap.items.slice(snap.index + 2, snap.index + 2 + Math.max(0, (Number(st.settings.upcoming) || 2) - 1));
    $('thenList').innerHTML = then.map(it => `<div class="row"><span class="t num">${esc(itemTime(it, use24))}</span><span>${esc(it.title)}</span><span class="l num">${it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : ''}</span></div>`).join('')
      + (nx ? '' : '<div class="row"><span></span><span class="muted">End of runsheet</span><span></span></div>');

    renderOverview();
    tick();
  }

  function renderOverview() {
    const snap = st.show;
    const use24 = st.settings.use24h;
    const ahead = Number(st.settings.overviewAhead) || 6;
    const from = showAll ? 0 : Math.max(0, snap.index - 1);
    const to = showAll ? snap.items.length : Math.min(snap.items.length, snap.index + 1 + ahead);
    let html = from > 0 ? `<div class="ov-more">${from} earlier</div>` : '';
    let lastSection = from > 0 ? snap.items[from - 1].section : null;
    for (let i = from; i < to; i++) {
      const it = snap.items[i];
      if (it.section && it.section !== lastSection) html += `<div class="ov-sect">${esc(it.section)}</div>`;
      lastSection = it.section;
      const cls = i < snap.index ? 'done' : i === snap.index ? 'current' : i === snap.index + 1 ? 'next1' : '';
      const q = ((st.cueLinks && st.cueLinks.links) || {})[it.id] || [];
      html += `<div class="ov-row ${cls}"><span class="n num">${i + 1}</span><span class="t num">${esc(itemTime(it, use24))}</span>
        <span class="ti">${esc(it.title)}${q.map(l => `<span class="cue ${l.how}">Q${esc(l.number)}</span>`).join('')}</span>
        <span class="l num">${it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : ''}</span></div>`;
    }
    if (to < snap.items.length) html += `<div class="ov-more">${snap.items.length - to} more</div>`;
    $('ovList').innerHTML = html;
    $('ovToggle').textContent = showAll ? 'Show fewer' : 'Show all';
    const key = `${snap.index}|${showAll}`;
    const curRow = $('ovList').querySelector('.current');
    if (curRow && key !== scrolledTo) { scrolledTo = key; curRow.scrollIntoView({ block: showAll ? 'center' : 'nearest' }); }
  }

  function tick() {
    const t0 = now();
    $('clock').innerHTML = clockHtml(t0, st && st.settings.use24h);
    if (!st || !st.show.items.length) return;
    const snap = st.show;
    const t = timerInfo(st, t0);
    $('countdown').textContent = t.countdownText;
    $('countdown').className = 'countdown ' + t.cls;
    let label;
    if (!snap.running) label = t.dueInSec !== null ? (t.dueInSec > 0 ? `Due in ${Timing.fmtDuration(t.dueInSec)}` : 'Due now') : 'Length';
    else label = t.countsUp ? 'Elapsed' : t.overrun ? 'Over time' : 'Remaining';
    $('countLabel').textContent = label;
    $('offset').hidden = !t.offsetText;
    $('offset').textContent = t.offsetText;
    $('offset').className = 'badge ' + t.offsetCls;
    $('nowCard').className = 'card now' + (!snap.running ? ' standby' : t.overrun ? ' over' : '');
  }

  // ---------- Controls ----------

  let toastTimer = null;
  function toast(msg) {
    $('toast').textContent = msg;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 1600);
  }

  let lockUntil = 0;
  async function send(cmd, label) {
    if (!unlocked()) return;
    const t = Date.now();
    if (t < lockUntil) return; // ignore double taps
    lockUntil = t + 400;
    const r = await api.command(cmd);
    if (r && r.ok) toast(label);
    else if (r && r.status !== 401) toast(r.error || 'Didn’t work');
  }

  function bindControls() {
    $('btnGo').onclick = () => send('go', st && !st.show.running ? 'Started' : 'GO');
    $('btnBack').onclick = () => send('prev', 'Back');
    $('ovToggle').onclick = () => { showAll = !showAll; renderOverview(); };

    // Swipe on the main area: left = GO, right = Back (deliberate swipes only)
    let sx = 0, sy = 0, stime = 0;
    const area = $('primary');
    area.addEventListener('touchstart', e => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; stime = Date.now(); }, { passive: true });
    area.addEventListener('touchend', e => {
      if (!unlocked()) return;
      const p = e.changedTouches[0];
      const dx = p.clientX - sx, dy = p.clientY - sy;
      if (Date.now() - stime > 700 || Math.abs(dx) < 120 || Math.abs(dy) > 60) return;
      if (dx < 0) send('go', 'GO'); else send('prev', 'Back');
    }, { passive: true });

    // Keyboard (e.g. an iPad keyboard or a Bluetooth clicker)
    window.addEventListener('keydown', e => {
      if (!unlocked() || !$('pinModal').hidden) return;
      if ([' ', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); if (!e.repeat) send('go', 'GO'); }
      if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); if (!e.repeat) send('prev', 'Back'); }
    });

    // PIN
    $('lockBtn').onclick = () => {
      if (unlocked()) { api.lock(); render(); toast('Locked'); return; }
      $('pinError').textContent = '';
      $('pinInput').value = '';
      $('pinModal').hidden = false;
      setTimeout(() => $('pinInput').focus(), 50);
    };
    $('pinCancel').onclick = () => { $('pinModal').hidden = true; };
    $('pinForm').onsubmit = async e => {
      e.preventDefault();
      const r = await api.unlock($('pinInput').value.trim());
      if (r.ok) { $('pinModal').hidden = true; render(); toast('Unlocked'); }
      else $('pinError').textContent = r.error || 'Wrong PIN';
    };
    api.onLocked(() => { render(); toast('PIN changed – tap 🔒 to unlock again'); });
  }

  // Keep the iPad screen on while this is open (Safari 16.4+)
  let wakeLock = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* not allowed yet */ }
  }
  document.addEventListener('touchend', keepAwake, { passive: true });
  document.addEventListener('click', keepAwake);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

  bindControls();
  api.onConnection(ok => { $('offline').hidden = ok; });
  api.onState(s => { st = s; render(); });
  api.getState().then(s => { if (!st) { st = s; render(); } }).catch(() => {});
  setInterval(tick, 200);
})();
