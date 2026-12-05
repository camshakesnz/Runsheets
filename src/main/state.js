'use strict';
// Show state: which item is live and when each item went live.
const { EventEmitter } = require('events');

class ShowState extends EventEmitter {
  constructor(clock = () => Date.now()) {
    super();
    this.clock = clock;
    this.sheet = null;      // parsed runsheet
    this.index = 0;         // current item
    this.running = false;   // false = standby (loaded, not started)
    this.startedAt = {};    // item id -> ms timestamp it went live
  }

  get items() { return this.sheet ? this.sheet.items : []; }
  get current() { return this.items[this.index] || null; }

  load(sheet) {
    const prevId = this.current ? this.current.id : null;
    const hadSheet = !!this.sheet;
    this.sheet = sheet;
    if (hadSheet && prevId) {
      // Keep our place when the file is edited mid-show
      const found = sheet.items.findIndex(i => i.id === prevId);
      if (found !== -1) this.index = found;
      else this.index = Math.min(this.index, Math.max(0, sheet.items.length - 1));
      // Forget timers for items that no longer exist
      const ids = new Set(sheet.items.map(i => i.id));
      for (const id of Object.keys(this.startedAt)) if (!ids.has(id)) delete this.startedAt[id];
      if (this.running && this.current && !this.startedAt[this.current.id]) this.startedAt[this.current.id] = this.clock();
    } else {
      this.index = 0;
      this.running = false;
      this.startedAt = {};
    }
    this.changed();
  }

  // Space / GO: first press starts the show, after that it advances
  go() {
    if (!this.items.length) return;
    if (!this.running) { this.running = true; this.markLive(); this.changed(); }
    else this.next();
  }

  next() {
    if (!this.items.length) return;
    if (!this.running) return this.go();
    if (this.index >= this.items.length - 1) return;
    this.index++;
    this.markLive();
    this.changed();
  }

  prev() {
    if (!this.items.length || this.index === 0) return;
    // Going back to correct a mistake: the earlier item keeps its original start time
    this.index--;
    if (this.running) this.markLive();
    this.changed();
  }

  goto(i) {
    if (!this.items.length) return;
    i = Math.max(0, Math.min(this.items.length - 1, i));
    if (i === this.index) return;
    this.index = i;
    if (this.running) this.markLive(true);
    this.changed();
  }

  // ShowCue fired a cue linked to item i: make it live now (starts the show if in standby)
  follow(i) {
    if (!this.items.length || i < 0 || i >= this.items.length) return;
    if (i === this.index && this.running) return;
    this.index = i;
    this.running = true;
    this.markLive(true);
    this.changed();
  }

  restartTimer() {
    if (!this.current) return;
    if (!this.running) this.running = true;
    this.startedAt[this.current.id] = this.clock();
    this.changed();
  }

  // Back to standby on item 1, clearing all timers
  reset() {
    this.index = 0;
    this.running = false;
    this.startedAt = {};
    this.changed();
  }

  markLive(forceRestart = false) {
    const it = this.current;
    if (!it) return;
    // Items after the live one haven't happened yet
    for (const later of this.items.slice(this.index + 1)) delete this.startedAt[later.id];
    if (forceRestart || !this.startedAt[it.id]) this.startedAt[it.id] = this.clock();
  }

  snapshot() {
    const items = this.items;
    return {
      hasSheet: !!this.sheet,
      columns: this.sheet ? this.sheet.columns : [],
      roles: this.sheet ? this.sheet.roles : {},
      detectedRoles: this.sheet ? this.sheet.detectedRoles : {},
      warnings: this.sheet ? this.sheet.warnings : [],
      items,
      index: this.index,
      total: items.length,
      running: this.running,
      currentStartedAt: this.running && this.current ? this.startedAt[this.current.id] || null : null
    };
  }

  changed() { this.emit('change', this.snapshot()); }
}

module.exports = { ShowState };
