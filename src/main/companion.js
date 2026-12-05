'use strict';
// Pushes the show state into Bitfocus Companion custom variables using Companion's
// HTTP remote control API: POST /api/custom-variable/<name>/value?value=<value>
const { EventEmitter } = require('events');
const Timing = require('../shared/timing');

/** Build the variable map from a state snapshot. Pure, so it is easy to test. */
function buildVariables(snap, now, opts = {}) {
  const prefix = opts.prefix || 'rs_';
  const use24 = !!opts.use24h;
  const details = opts.details !== false;
  const v = {};
  const set = (k, val) => { v[prefix + k] = val === null || val === undefined ? '' : String(val); };
  const items = snap.items || [];
  const cur = items[snap.index] || null;
  const timeOf = it => (it ? (it.timeText || Timing.fmtClock(it.schedStart, use24)) : '');

  set('status', !snap.hasSheet || !items.length ? 'No runsheet' : snap.running ? 'Running' : 'Standby');
  set('number', cur ? snap.index + 1 : '');
  set('total', items.length || '');
  set('position', cur ? `${snap.index + 1}/${items.length}` : '');
  set('current', cur ? cur.title : '');
  set('current_time', timeOf(cur));
  set('current_length', cur && cur.lengthSec !== null ? Timing.fmtDuration(cur.lengthSec) : '');

  const t = Timing.compute(cur, snap.currentStartedAt, now);
  set('countdown', t.remainingSec !== null ? Timing.fmtDuration(t.remainingSec) : '');
  set('elapsed', t.elapsedSec !== null ? Timing.fmtDuration(t.elapsedSec, { floor: true }) : '');
  set('overrun', t.overrun ? 'true' : 'false');
  set('offset', Timing.fmtOffsetSigned(t.offsetSec));
  set('offset_text', Timing.fmtOffset(t.offsetSec));

  // ShowCue cue numbers linked to the current / next item
  if (opts.links) {
    const nums = it => (it && opts.links[it.id] ? opts.links[it.id].map(l => l.number).filter(Boolean).join(', ') : '');
    set('current_cue', nums(cur));
    set('next_cue', nums(items[snap.index + 1]));
  }

  for (let n = 1; n <= 3; n++) {
    const it = items[snap.index + n] || null;
    const key = n === 1 ? 'next' : `next${n}`;
    set(key, it ? it.title : (n === 1 && cur ? 'END' : ''));
    set(`${key}_time`, timeOf(it));
  }

  if (details) {
    const roles = snap.roles || {};
    const nxt = items[snap.index + 1] || null;
    for (const c of snap.columns || []) {
      if (c.key === roles.title || c.key === roles.time || c.key === roles.length || c.key === roles.cue) continue;
      set(`cur_${c.key}`, cur ? cur.values[c.key] : '');
      set(`next_${c.key}`, nxt ? nxt.values[c.key] : '');
    }
  }
  return v;
}

class CompanionPusher extends EventEmitter {
  constructor(fetchImpl = globalThis.fetch) {
    super();
    this.fetch = fetchImpl;
    this.config = { enabled: false, host: '127.0.0.1', port: 8000 };
    this.sent = {};          // name -> last value Companion accepted
    this.missing = new Set(); // variables Companion said don't exist
    this.missingRetryAt = 0;
    this.inFlight = false;
    this.pending = null;
    this.status = { ok: false, message: 'Off', missing: [] };
  }

  configure(cfg) {
    const changed = JSON.stringify(cfg) !== JSON.stringify(this.config);
    this.config = { ...cfg };
    if (changed) { this.sent = {}; this.missing.clear(); }
    if (!cfg.enabled) this.setStatus({ ok: false, message: 'Off', missing: [] });
  }

  setStatus(s) {
    const was = JSON.stringify(this.status);
    this.status = s;
    if (JSON.stringify(s) !== was) this.emit('status', s);
  }

  // Queue a full variable map; only values that changed are sent.
  update(vars) {
    if (!this.config.enabled) return;
    this.pending = vars;
    if (!this.inFlight) this.flush();
  }

  async flush() {
    this.inFlight = true;
    try {
      while (this.pending) {
        const vars = this.pending;
        this.pending = null;
        const now = Date.now();
        const retryMissing = now >= this.missingRetryAt;
        if (retryMissing) this.missingRetryAt = now + 15000;
        const todo = Object.entries(vars).filter(([k, val]) => this.sent[k] !== val && (retryMissing || !this.missing.has(k)));
        if (!todo.length) continue;
        const base = `http://${this.config.host}:${this.config.port}`;
        let unreachable = null;
        // Small batches in parallel so a full refresh is quick but Companion isn't flooded
        for (let i = 0; i < todo.length && !unreachable; i += 8) {
          await Promise.all(todo.slice(i, i + 8).map(async ([name, val]) => {
            try {
              const res = await this.fetch(`${base}/api/custom-variable/${encodeURIComponent(name)}/value?value=${encodeURIComponent(val)}`, {
                method: 'POST', signal: AbortSignal.timeout(2000)
              });
              if (res.ok) { this.sent[name] = val; this.missing.delete(name); }
              else if (res.status === 404) this.missing.add(name);
              else unreachable = `Companion replied ${res.status}`;
              if (res.body && res.body.cancel) res.body.cancel().catch(() => {});
            } catch (err) {
              unreachable = `Can't reach Companion at ${this.config.host}:${this.config.port}`;
            }
          }));
        }
        if (unreachable) {
          this.sent = {}; // resend everything once it comes back
          this.setStatus({ ok: false, message: unreachable, missing: [] });
        } else {
          const missing = [...this.missing].sort();
          this.setStatus({
            ok: true,
            message: missing.length ? `Connected · ${missing.length} variable${missing.length > 1 ? 's' : ''} not created in Companion` : 'Connected',
            missing
          });
        }
      }
    } finally {
      this.inFlight = false;
    }
  }
}

module.exports = { buildVariables, CompanionPusher };
