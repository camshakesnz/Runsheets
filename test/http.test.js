'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { HttpApi } = require('../src/main/http-api');

test('browser view: page, live updates after commands, PIN check', async () => {
  let n = 0;
  const api = new HttpApi(async cmd => { if (cmd === 'next') { n++; api.pushWebState(() => ({ n })); } }, () => ({ n }), {
    webRoot: path.join(__dirname, '..', 'src'),
    getWebState: () => ({ n }),
    pinOk: pin => pin === '1234',
    pinSet: () => true
  });
  const port = 18000 + Math.floor(Math.random() * 1000);
  await api.start(port);
  const page = await fetch(`http://127.0.0.1:${port}/remote`);
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /Unlock controls/);
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/shared/timing.js`)).status, 200);
  assert.strictEqual((await fetch(`http://127.0.0.1:${port}/..%2fmain%2fmain.js`)).status, 404);

  // live updates keep arriving after the first message
  const got = [];
  const req = http.get(`http://127.0.0.1:${port}/events`, res => {
    res.on('data', d => { for (const m of String(d).matchAll(/data: (.*)/g)) got.push(JSON.parse(m[1]).n); });
  });
  await new Promise(r => setTimeout(r, 150));
  await fetch(`http://127.0.0.1:${port}/api/next`, { method: 'POST' });
  await fetch(`http://127.0.0.1:${port}/api/next`, { method: 'POST' });
  await new Promise(r => setTimeout(r, 150));
  assert.deepStrictEqual(got, [0, 1, 2]);
  assert.strictEqual(api.webClientCount(), 1);

  const bad = await fetch(`http://127.0.0.1:${port}/api/auth`, { method: 'POST', headers: { 'X-Runsheet-Pin': '9' } });
  assert.strictEqual(bad.status, 401);
  const good = await fetch(`http://127.0.0.1:${port}/api/auth`, { method: 'POST', headers: { 'X-Runsheet-Pin': '1234' } });
  assert.strictEqual(good.status, 200);

  req.destroy();
  await new Promise(r => setTimeout(r, 100));
  assert.strictEqual(api.webClientCount(), 0);
  api.stop();
  clearInterval(api.keepAlive);
});
