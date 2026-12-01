'use strict';
// Small HTTP control API so Bitfocus Companion (Generic HTTP module) or anything else
// on the network can drive the runsheet. Every command works with GET or POST.
const http = require('http');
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

class HttpApi extends EventEmitter {
  /**
   * @param {(cmd:string, arg?:any)=>any} onCommand runs a command, may return a value
   * @param {()=>object} getState returns the JSON state for /api/state
   */
  constructor(onCommand, getState) {
    super();
    this.onCommand = onCommand;
    this.getState = getState;
    this.server = null;
    this.status = { ok: false, message: 'Not started', port: null };
  }

  start(port) {
    return new Promise(resolve => {
      this.stop();
      const server = http.createServer((req, res) => this.handle(req, res));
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
    if (this.server) { this.server.close(); this.server = null; }
    this.status = { ok: false, message: 'Stopped', port: null };
  }

  send(res, code, body, type = 'application/json') {
    res.writeHead(code, {
      'Content-Type': `${type}; charset=utf-8`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }

  async handle(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': '*' });
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'POST') return this.send(res, 405, { ok: false, error: 'Use GET or POST' });
    req.resume(); // ignore any body
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname.replace(/\/+$/, '').toLowerCase();

    if (p === '' || p === '/api') return this.send(res, 200, this.helpPage(), 'text/html');
    if (p === '/api/state') return this.send(res, 200, this.getState());

    let m = p.match(/^\/api\/goto\/(\d+)$/);
    try {
      if (m) {
        await this.onCommand('goto', parseInt(m[1], 10) - 1);
      } else if ((m = p.match(/^\/api\/output\/(show|hide|toggle)$/))) {
        await this.onCommand(`output-${m[1]}`);
      } else if ((m = p.match(/^\/api\/(go|next|prev|first|restart|reset|reload)$/))) {
        await this.onCommand(m[1]);
      } else {
        return this.send(res, 404, { ok: false, error: `Unknown command ${url.pathname}. Open http://<this computer>:${this.status.port}/ for the list.` });
      }
      this.emit('command', p);
      return this.send(res, 200, { ok: true, state: this.getState() });
    } catch (err) {
      return this.send(res, 500, { ok: false, error: err.message });
    }
  }

  helpPage() {
    const rows = Object.entries(COMMANDS).map(([c, d]) => `<tr><td><code>/api/${c}</code></td><td>${d}</td></tr>`).join('');
    return `<!doctype html><meta charset="utf-8"><title>Runsheet Display API</title>
<style>body{font:15px system-ui;background:#111;color:#eee;padding:24px;max-width:860px}code{color:#7dd3fc}td{padding:6px 12px;border-bottom:1px solid #333}</style>
<h1>Runsheet Display: HTTP control</h1>
<p>Send a GET or POST to any of these on port ${this.status.port}. In Companion, add a <b>Generic HTTP</b> connection with base URL <code>http://127.0.0.1:${this.status.port}</code> (or this computer's IP), then use a POST or GET action with the path below.</p>
<table>${rows}</table>`;
  }
}

module.exports = { HttpApi, COMMANDS };
