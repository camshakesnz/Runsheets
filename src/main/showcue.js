'use strict';
// Listens to ShowCue's control connection (the one its Companion module uses):
// newline-delimited JSON over TCP, default port 53001. ShowCue sends
//   {type:'hello'}, {type:'show', title, lists, cues:[{id,number,name,type,list,top}]}
//   {type:'state', values:{running_ids, standby_list_ids, standby_number, ...}} (changes only)
// We never send commands, so the runsheet can't affect the show.
//
// Emits: 'status' (status object), 'catalog' (show), 'fired' (cue), 'standby' (cue|null)
const net = require('net');
const { EventEmitter } = require('events');

class ShowCueLink extends EventEmitter {
  constructor() {
    super();
    this.config = { enabled: false, host: '127.0.0.1', port: 53001 };
    this.sock = null;
    this.retryTimer = null;
    this.retryMs = 1000;
    this.reset();
    this.status = { enabled: false, connected: false, message: 'Off' };
  }

  reset() {
    this.show = null;          // last catalog
    this.values = {};          // merged state values
    this.runningIds = new Set();
    this.standbyByList = {};   // list id -> cue id
    this.lastFired = null;
    this.firedRecently = new Map(); // cue id -> time, to avoid double events
  }

  configure(cfg) {
    const changed = ['enabled', 'host', 'port'].some(k => cfg[k] !== this.config[k]);
    this.config = { ...this.config, ...cfg };
    if (changed) this.restart();
  }

  restart() {
    this.disconnect();
    if (!this.config.enabled) return this.setStatus({ enabled: false, connected: false, message: 'Off' });
    this.retryMs = 1000;
    this.connect();
  }

  disconnect() {
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    if (this.sock) { this.sock.removeAllListeners(); this.sock.destroy(); this.sock = null; }
  }

  setStatus(s) {
    this.status = s;
    this.emit('status', s);
  }

  connect() {
    const { host, port } = this.config;
    const sock = net.createConnection({ host, port: Number(port) });
    this.sock = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 5000);
    let buf = '';
    let lastData = Date.now();
    sock.on('connect', () => {
      this.retryMs = 1000;
      this.reset();
      this.setStatus({ enabled: true, connected: true, message: 'Connected', host, port });
      // ShowCue answers pings; if it goes quiet (crash, sleep, cable) we reconnect
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (Date.now() - lastData > 12000) { sock.destroy(); return; }
        try { sock.write(JSON.stringify({ cmd: 'ping', t: Date.now() }) + '\n'); } catch (e) { /* closed */ }
      }, 4000);
    });
    sock.on('data', d => {
      lastData = Date.now();
      buf += d.toString('utf8');
      if (buf.length > 5e6) { sock.destroy(); return; }
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        this.handle(msg);
      }
    });
    const lost = err => {
      if (this.sock !== sock) return;
      clearInterval(this.pingTimer);
      this.sock = null;
      const wasConnected = this.status.connected;
      const why = err && err.code === 'ECONNREFUSED'
        ? `ShowCue isn't running at ${host}:${port}, or its control connection is off`
        : err && err.code ? `Can't reach ShowCue at ${host}:${port} (${err.code})` : 'Disconnected from ShowCue';
      this.setStatus({ enabled: true, connected: false, message: wasConnected ? 'Disconnected from ShowCue – retrying' : why, host, port });
      this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(5000, this.retryMs * 2);
    };
    sock.on('error', lost);
    sock.on('close', () => lost(null));
  }

  handle(msg) {
    if (msg.type === 'hello') {
      this.setStatus({ ...this.status, app: msg.app, message: 'Connected' });
    } else if (msg.type === 'show') {
      this.show = { title: msg.title || '', lists: msg.lists || [], cues: (msg.cues || []).map(c => ({ ...c, number: String(c.number || '') })) };
      this.setStatus({ ...this.status, message: 'Connected', show: this.show.title, cueCount: this.show.cues.length });
      this.emit('catalog', this.show);
    } else if (msg.type === 'state' && msg.values) {
      this.applyState(msg.values, !!msg.full);
    }
  }

  cueById(id) { return this.show ? this.show.cues.find(c => c.id === id) || null : null; }

  applyState(values, full) {
    Object.assign(this.values, values);
    const fired = [];

    // 1. Cues that just started running
    if (values.running_ids !== undefined) {
      const now = new Set(String(values.running_ids || '').split('|').filter(Boolean));
      if (!full) for (const id of now) if (!this.runningIds.has(id)) fired.push(id);
      this.runningIds = now;
    }

    // 2. Standby moved on by one in a list without anything new running: an instant cue
    //    (memo, OSC, a snap lighting cue) fired too quickly to be seen running.
    if (values.standby_list_ids !== undefined) {
      const next = {};
      for (const part of String(values.standby_list_ids || '').split('|')) {
        const [list, cue] = part.split(':');
        if (list) next[list] = cue || '';
      }
      if (!full && this.show && !fired.length) {
        for (const [list, cueId] of Object.entries(next)) {
          const prev = this.standbyByList[list];
          if (!prev || prev === cueId) continue;
          const listCues = this.show.cues.filter(c => c.list === list && c.top);
          const pi = listCues.findIndex(c => c.id === prev);
          const ni = cueId ? listCues.findIndex(c => c.id === cueId) : listCues.length;
          if (pi !== -1 && ni === pi + 1) fired.push(prev);
        }
      }
      this.standbyByList = next;
      const activeList = this.values.list_id;
      const sb = activeList ? this.cueById(next[activeList]) : null;
      this.emit('standby', sb);
    }

    const t = Date.now();
    // Top-level cues first, so a group and its numbered children resolve to the group's item
    fired.sort((a, b) => ((this.cueById(b) || {}).top ? 1 : 0) - ((this.cueById(a) || {}).top ? 1 : 0));
    for (const id of fired) {
      const last = this.firedRecently.get(id);
      if (last && t - last < 500) continue;
      this.firedRecently.set(id, t);
      const cue = this.cueById(id);
      if (!cue) continue; // un-numbered child cue: not something a runsheet links to
      this.lastFired = { ...cue, at: t };
      this.emit('fired', this.lastFired);
    }
  }

  snapshot() {
    const activeList = this.values.list_id;
    const sb = activeList && this.show ? this.cueById(this.standbyByList[activeList]) : null;
    return {
      status: this.status,
      title: this.show ? this.show.title : '',
      lists: this.show ? this.show.lists : [],
      cues: this.show ? this.show.cues : [],
      standby: sb,
      lastFired: this.lastFired
    };
  }
}

module.exports = { ShowCueLink };
