// Timing maths shared by the main process (Companion push) and the windows (display).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Timing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function minutesOfDay(ms) {
    const d = new Date(ms);
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + d.getMilliseconds() / 60000;
  }

  // Normalise a minute difference into (-720, 720] so shows crossing midnight still work
  function wrapMinutes(diff) {
    diff = ((diff % 1440) + 1440) % 1440;
    return diff > 720 ? diff - 1440 : diff;
  }

  /**
   * @param {object} item  runsheet item (schedStart in minutes of day, lengthSec)
   * @param {number|null} startedAt  ms timestamp when the item went live (null = standby)
   * @param {number} now  ms timestamp
   * @returns {{elapsedSec, remainingSec, overrun, offsetSec, dueInSec}}
   *   offsetSec > 0 means running behind schedule, < 0 ahead.
   */
  function compute(item, startedAt, now) {
    const out = { elapsedSec: null, remainingSec: null, overrun: false, offsetSec: null, dueInSec: null };
    if (!item) return out;
    const hasSched = item.schedStart !== null && item.schedStart !== undefined;
    const hasLen = item.lengthSec !== null && item.lengthSec !== undefined;
    if (startedAt) {
      out.elapsedSec = Math.max(0, (now - startedAt) / 1000);
      if (hasLen) {
        out.remainingSec = item.lengthSec - out.elapsedSec;
        out.overrun = out.remainingSec < 0;
      }
      if (hasSched) {
        const startDelta = wrapMinutes(minutesOfDay(startedAt) - item.schedStart) * 60;
        const over = hasLen ? Math.max(0, out.elapsedSec - item.lengthSec) : 0;
        out.offsetSec = startDelta + over;
      }
    } else {
      if (hasLen) out.remainingSec = item.lengthSec;
      if (hasSched) {
        out.dueInSec = -wrapMinutes(minutesOfDay(now) - item.schedStart) * 60;
        // Not started and already past its scheduled time: we're behind by that much
        if (out.dueInSec < 0) out.offsetSec = -out.dueInSec;
      }
    }
    return out;
  }

  // 125 -> "2:05", 3725 -> "1:02:05", negative values get a leading "-"
  function fmtDuration(sec, opts = {}) {
    if (sec === null || sec === undefined || isNaN(sec)) return '';
    const neg = sec < 0;
    // Count down shows whole seconds remaining (ceil), overrun counts up (floor)
    let s = Math.abs(sec);
    s = opts.floor ? Math.floor(s) : (neg ? Math.floor(s) : Math.ceil(s));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    const body = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
    return (neg ? '-' : '') + body;
  }

  // Offset as words: "On time", "2:30 behind", "1:00 ahead". Within 30s counts as on time.
  function fmtOffset(offsetSec, tolerance = 30) {
    if (offsetSec === null || offsetSec === undefined) return '';
    if (Math.abs(offsetSec) < tolerance) return 'On time';
    return `${fmtDuration(Math.abs(offsetSec), { floor: true })} ${offsetSec > 0 ? 'behind' : 'ahead'}`;
  }

  function fmtOffsetSigned(offsetSec) {
    if (offsetSec === null || offsetSec === undefined) return '';
    const r = Math.round(offsetSec);
    return (r > 0 ? '+' : r < 0 ? '-' : '') + fmtDuration(Math.abs(r), { floor: true });
  }

  function fmtClock(min, use24) {
    if (min === null || min === undefined || isNaN(min)) return '';
    min = ((Math.round(min) % 1440) + 1440) % 1440;
    const h = Math.floor(min / 60), m = min % 60;
    if (use24) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`;
  }

  return { compute, fmtDuration, fmtOffset, fmtOffsetSigned, fmtClock, minutesOfDay, wrapMinutes };
});
