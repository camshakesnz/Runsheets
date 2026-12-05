/* global Shared, Timing */
(function () {
  'use strict';
  const { esc, category, itemTime, detailColumns, fieldsHtml, clockHtml, timerInfo, bindKeys } = Shared;
  const $ = id => document.getElementById(id);
  const api = window.runsheet;
  let st = null;

  function render() {
    if (!st) return;
    const snap = st.show;
    const use24 = st.settings.use24h;
    document.documentElement.style.setProperty('--scale', st.settings.outputScale || 1);
    const has = snap.items.length > 0;
    $('waiting').hidden = has;
    $('body').hidden = !has;
    if (!has) { $('status').textContent = ''; $('pos').textContent = ''; $('section').textContent = ''; tick(); return; }

    const cur = snap.items[snap.index];
    $('status').className = 'badge ' + (snap.running ? 'live' : 'standby');
    $('status').textContent = snap.running ? 'Live' : 'Standby';
    $('pos').textContent = `${snap.index + 1} / ${snap.total}`;
    $('section').textContent = cur.section || '';
    const sched = itemTime(cur, use24);
    $('sched').textContent = sched ? `· ${sched}` : '';
    $('title').textContent = cur.title;
    const cols = detailColumns(st, 'output');
    $('fields').innerHTML = fieldsHtml(cur, cols);

    const n = Number(st.settings.upcoming) || 2;
    const upcoming = snap.items.slice(snap.index + 1, snap.index + 1 + n);
    $('nextList').innerHTML = upcoming.map((it, i) => {
      let details = '';
      if (i === 0) {
        details = cols.filter(c => it.values[c.key]).map(c =>
          `<span class="cat-${category(c.label)}"><span class="k">${esc(c.label)}</span>${esc(it.values[c.key])}</span>`).join('');
        if (details) details = `<div class="next-details">${details}</div>`;
      }
      return `<div class="next-row"><span class="t num">${esc(itemTime(it, use24))}</span><span class="ti">${esc(it.title)}</span>
        <span class="l num">${it.lengthSec !== null ? Timing.fmtDuration(it.lengthSec) : ''}</span></div>${details}`;
    }).join('') || '<div class="end">End of runsheet</div>';
    tick();
  }

  function tick() {
    const now = api.now ? api.now() : Date.now();
    $('clock').innerHTML = clockHtml(now, st && st.settings.use24h);
    if (!st || !st.show.items.length) return;
    const snap = st.show;
    const t = timerInfo(st, now);
    $('countdown').textContent = t.countdownText;
    $('countdown').className = 'countdown ' + t.cls;
    let label = '';
    if (!snap.running) label = t.dueInSec !== null ? (t.dueInSec > 0 ? `Due in ${Timing.fmtDuration(t.dueInSec)}` : 'Due now') : 'Length';
    else label = t.countsUp ? 'Elapsed' : t.overrun ? 'Over time' : 'Remaining';
    $('countLabel').textContent = label;
    $('offset').hidden = !t.offsetText;
    $('offset').textContent = t.offsetText;
    $('offset').className = 'badge ' + t.offsetCls;
    document.querySelector('.now').className = 'now' + (!snap.running ? ' standby' : t.overrun ? ' over' : '');
  }

  bindKeys({
    f: () => api.command('output-fullscreen'),
    F: () => api.command('output-fullscreen'),
    Escape: () => { if (document.body.classList.contains('fs')) api.command('output-fullscreen'); }
  });
  document.addEventListener('dblclick', () => api.command('output-fullscreen'));
  window.addEventListener('resize', () => {
    document.body.classList.toggle('fs', window.innerHeight >= screen.height - 2 && window.innerWidth >= screen.width - 2);
  });
  if (api.web) document.querySelector('.hint').textContent = 'Double-click or press F for full screen';
  api.onState(s => { st = s; render(); });
  api.getState().then(s => { st = s; render(); });
  setInterval(tick, 200);
})();
