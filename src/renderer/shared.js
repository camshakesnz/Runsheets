// Helpers shared by the operator and output windows.
/* global Timing */
(function () {
  'use strict';

  const esc = s => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function category(label) {
    const l = String(label).toLowerCase();
    if (/audio|sound|\bsfx\b|\bmic|music|\bbgm\b|\bfoh\b|\bmon/.test(l)) return 'audio';
    if (/light|\blx\b|\blfx\b|\bdmx\b/.test(l)) return 'light';
    if (/video|\bav\b|\bvx\b|screen|slide|stream|vision|graphic|camera|\bcam\b|projector|propresenter|led/.test(l)) return 'video';
    return 'other';
  }

  function itemTime(it, use24) {
    if (!it) return '';
    if (it.schedStart !== null && it.schedStart !== undefined) return Timing.fmtClock(it.schedStart, use24);
    return it.timeText || '';
  }

  // Columns to show as detail fields (everything except title/time/length), filtered by visibility
  function detailColumns(st, where) {
    const roles = st.show.roles || {};
    const vis = (st.settings && st.settings.columns) || {};
    return (st.show.columns || []).filter(c => {
      if (c.key === roles.title || c.key === roles.time || c.key === roles.length || c.key === roles.cue) return false;
      const v = vis[c.key];
      return !v || v[where] !== false;
    });
  }

  function fieldsHtml(item, cols, opts = {}) {
    return cols.map(c => {
      const val = item.values[c.key];
      if (!val && opts.hideEmpty) return '';
      return `<div class="field cat-${category(c.label)}${val ? '' : ' blank'}"><div class="label">${esc(c.label)}</div><div class="value">${val ? esc(val) : '—'}</div></div>`;
    }).join('');
  }

  function clockHtml(now, use24) {
    const d = new Date(now);
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    const s = String(d.getSeconds()).padStart(2, '0');
    if (use24) return `${String(h).padStart(2, '0')}:${m}<span class="sec">:${s}</span>`;
    const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return `${h}:${m}<span class="sec">:${s}</span><span class="ap">${ap}</span>`;
  }

  function timerInfo(st, now) {
    const snap = st.show;
    const cur = snap.items[snap.index];
    const t = Timing.compute(cur, snap.currentStartedAt, now);
    const warn = (st.settings && st.settings.warnSeconds) || 60;
    let cls = 'idle';
    if (snap.running && t.remainingSec !== null) cls = t.overrun ? 'over' : t.remainingSec <= warn ? 'warn' : '';
    let offsetCls = '';
    if (t.offsetSec !== null) offsetCls = Math.abs(t.offsetSec) < 30 ? 'ok' : t.offsetSec > 0 ? 'behind' : 'ahead';
    return {
      ...t,
      cls,
      countdownText: t.remainingSec !== null ? Timing.fmtDuration(t.remainingSec) : (t.elapsedSec !== null ? Timing.fmtDuration(t.elapsedSec, { floor: true }) : '--:--'),
      countsUp: t.remainingSec === null && t.elapsedSec !== null,
      offsetText: Timing.fmtOffset(t.offsetSec),
      offsetCls
    };
  }

  // Keyboard control. Holding a key or a clicker double-firing won't skip items.
  function bindKeys(extra = {}) {
    let lockUntil = 0;
    window.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      let cmd = null;
      switch (e.key) {
        case ' ': case 'ArrowRight': case 'PageDown': case 'ArrowDown': cmd = 'go'; break;
        case 'ArrowLeft': case 'PageUp': case 'ArrowUp': cmd = 'prev'; break;
        case 'Home': cmd = 'first'; break;
        default:
          if (extra[e.key]) { e.preventDefault(); extra[e.key](e); }
          return;
      }
      if (document.querySelector('.modal:not([hidden])')) return; // a dialog is open
      e.preventDefault();
      if (e.repeat) return;
      const now = Date.now();
      if (now < lockUntil) return;
      lockUntil = now + 300;
      window.runsheet.command(cmd);
    });
  }

  // ShowCue cue badges for an item: "Q 2", "Q B06 Band One walk on"
  function cueBadges(st, item, withName) {
    const links = (st.cueLinks && st.cueLinks.links && st.cueLinks.links[item.id]) || [];
    return links.map(l => `<span class="cue ${l.how}" title="ShowCue cue ${esc(l.number)} ${esc(l.name)} (${l.how === 'auto' ? 'suggested by name' : l.how === 'sheet' ? 'from the runsheet' : 'linked by hand'})">Q ${esc(l.number || '–')}${withName && l.name ? ` <span class="nm">${esc(l.name)}</span>` : ''}</span>`).join('');
  }

  function cueLabel(c) { return c ? `${c.number ? c.number + ' · ' : ''}${c.name || ''}` : ''; }

  window.Shared = { esc, category, itemTime, detailColumns, fieldsHtml, clockHtml, timerInfo, bindKeys, cueBadges, cueLabel };
})();
