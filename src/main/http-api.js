'use strict';
// The app's HTTP server:
//  - control API for Bitfocus Companion (Generic HTTP module) or anything else: /api/...
//  - the iPad / browser view: /remote (and /output), with live updates over /events
// If a PIN is set, commands from other computers must include it (header X-Runsheet-Pin or ?pin=).
// Commands from this computer (e.g. Companion running here) never need it.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const COMMANDS = {
  go: 'Start the show if in standby, otherwise advance (same as Space)',
  next: 'Next item',
  prev: 'Previous item',
  first: 'Go to the first item',
  'goto/<n>': 'Go to item number n (1 = first)',
  restart: 'Restart the current item\'s countdown from now',
  reset: 'Back to standby on item 1, clears all timers',
  reload: 'Reload the runsheet from its file / Google Sheet',
  'output/show': 'Open the output window',
  'output/hide': 'Close the output window',
  'output/toggle': 'Open/close the output window',
  state: 'Current state as JSON (read-only)'
};

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

class HttpApi extends EventEmitter {
  /**
   * @param {(cmd:string, arg?:any)=>any} onCommand runs a command, may return a value
   * @param {()=>object} getState returns the JSON state for /api/state
   * @param {{webRoot:string, getWebState:()=>object, pinOk:(pin)=>boolean, pinSet:()=>boolean}} web
   */
  constructor(onCommand, getState, web = {}) {
    super();
    this.onCommand = onCommand;
    this.getState = getState;
    this.web = web;
    this.server = null;
    this.sse = new Set();
    this.lastWebJson = null;
    this.status = { ok: false, message: 'Not started', port: null };
    this.keepAlive = setInterval(() => { for (const c of this.sse) c.write(': ping\n\n'); }, 15000);
  }

  start(port) {
    return new Promise(resolve => {
      this.stop();
      const server = http.createServer((req, res) => this.handle(req, res).catch(err => {
        try { this.send(res, 500, { ok: false, error: err.message }); } catch (e) { /* already sent */ }
      }));
      server.on('error', err => {
        this.status = { ok: false, port, message: err.code === 'EADDRINUSE' ? `Port ${port} is already in use` : err.message };
        this.emit('status', this.status);
        resolve(this.status);
      });
      server.listen(port, '0.0.0.0', () => {
        this.server = server;
        this.status = { ok: true, port, message: `Listening on port ${port}` };
        this.emit('status', this.status);
        resolve(this.status);
      });
    });
  }

  stop() {
    for (const c of this.sse) { try { c.end(); } catch (e) { /* gone */ } }
    this.sse.clear();
    if (this.server) { this.server.close(); this.server = null; }
    this.status = { ok: false, message: 'Stopped', port: null };
  }

  webClientCount() { return this.sse.size; }

  // Send the latest state to every open browser (only does the work if someone is watching)
  pushWebState(getter) {
    if (!this.sse.size) return;
    const json = JSON.stringify(getter());
    this.lastWebJson = json;
    for (const c of this.sse) c.write(`data: ${json}\n\n`);
  }

  send(res, code, body, type = 'application/json') {
    res.writeHead(code, {
      'Content-Type': `${type}; charset=utf-8`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body, null, 2));
  }

  isLocal(req) {
    const a = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    return a === '127.0.0.1' || a === '::1';
  }

  pinFrom(req, url) {
    return req.headers['x-runsheet-pin'] || url.searchParams.get('pin') || '';
  }

  async serveFile(res, file) {
    try {
      const buf = await fs.promises.readFile(file);
      this.send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream');
    } catch (e) {
      this.send(res, 404, 'Not found', 'text/plain');
    }
  }

  async handle(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': '*' });
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'POST') return this.send(res, 405, { ok: false, error: 'Use GET or POST' });
    req.resume(); // ignore any body
    const url = new URL(req.url, 'http://localhost');
    const raw = url.pathname.replace(/\/+$/, '') || '/';
    const p = raw.toLowerCase();
    const root = this.web.webRoot;

    // ---- Browser view ----
    if (p === '/') { res.writeHead(302, { Location: '/remote' }); return res.end(); }
    if (root && (p === '/remote' || p === '/output')) return this.serveFile(res, path.join(root, 'renderer', `${p.slice(1)}.html`));
    if (root && /^\/shared\/[\w.-]+\.js$/.test(raw)) return this.serveFile(res, path.join(root, 'shared', path.basename(raw)));
    if (root && /^\/[\w.-]+\.(css|js|png|svg)$/.test(raw)) return this.serveFile(res, path.join(root, 'renderer', path.basename(raw)));
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1500\n\n');
      if (this.web.getWebState) res.write(`data: ${JSON.stringify(this.web.getWebState())}\n\n`);
      this.sse.add(res);
      this.emit('clients', this.sse.size);
      res.on('close', () => { this.sse.delete(res); this.emit('clients', this.sse.size); });
      return;
    }
    if (p === '/api/web-state') return this.send(res, 200, this.web.getWebState ? this.web.getWebState() : {});
    if (p === '/api/auth') {
      const set = this.web.pinSet ? this.web.pinSet() : false;
      const ok = set && this.web.pinOk(this.pinFrom(req, url));
      return this.send(res, ok ? 200 : 401, { ok, pinSet: set, error: !set ? 'No PIN set on the Runsheet computer, so browsers can only view.' : ok ? undefined : 'Wrong PIN' });
    }

    // ---- Control API ----
    if (p === '/api') return this.send(res, 200, this.helpPage(), 'text/html');
    if (p === '/api/state') return this.send(res, 200, this.getState());

    if (/^\/api\/(go|next|prev|first|restart|reset|reload|goto\/\d+|output\/(show|hide|toggle))$/.test(p) && !this.isLocal(req)) {
      const set = this.web.pinSet ? this.web.pinSet() : false;
      if (set && !this.web.pinOk(this.pinFrom(req, url))) return this.send(res, 401, { ok: false, error: 'PIN required' });
    }

    let m = p.match(/^\/api\/goto\/(\d+)$/);
    if (m) {
      await this.onCommand('goto', parseInt(m[1], 10) - 1);
    } else if ((m = p.match(/^\/api\/output\/(show|hide|toggle)$/))) {
      await this.onCommand(`output-${m[1]}`);
    } else if ((m = p.match(/^\/api\/(go|next|prev|first|restart|reset|reload)$/))) {
      await this.onCommand(m[1]);
    } else {
      return this.send(res, 404, { ok: false, error: `Unknown command ${url.pathname}. Open http://<this computer>:${this.status.port}/api for the list.` });
    }
    this.emit('command', p);
    return this.send(res, 200, { ok: true, state: this.getState() });
  }

  helpPage() {
    const rows = Object.entries(COMMANDS).map(([c, d]) => `<tr><td><code>/api/${c}</code></td><td>${d}</td></tr>`).join('');
    return `<!doctype html><meta charset="utf-8"><title>Runsheet Display API</title>
<style>body{font:15px system-ui;background:#111;color:#eee;padding:24px;max-width:860px}code{color:#7dd3fc}td{padding:6px 12px;border-bottom:1px solid #333}a{color:#7dd3fc}</style>
<h1>Runsheet Display: HTTP control</h1>
<p>Send a GET or POST to any of these on port ${this.status.port}. In Companion, add a <b>Generic HTTP</b> connection with base URL <code>http://127.0.0.1:${this.status.port}</code> (or this computer's IP), then use a POST or GET action with the path below.</p>
<p>If a remote PIN is set, commands from other computers need <code>?pin=1234</code> on the end (or an <code>X-Runsheet-Pin</code> header). Commands from this computer don't.</p>
<table>${rows}</table>
<p>iPad / browser view: <a href="/remote">/remote</a> · clean output view: <a href="/output">/output</a></p>`;
  }
}

module.exports = { HttpApi, COMMANDS };
