'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { linkCues, itemForCue, nameScore, splitCueRefs } = require('../src/main/cuelink');
const { ShowCueLink } = require('../src/main/showcue');
const { parseGrid } = require('../src/main/parser');

const CUES = [
  { id: 'c1', number: '1', name: 'Preshow music', type: 'audio', list: 'L1', top: true },
  { id: 'c2', number: '2', name: 'MC walk up sting', type: 'audio', list: 'L1', top: true },
  { id: 'c3', number: 'B06', name: 'Band One walk on', type: 'group', list: 'L1', top: true },
  { id: 'c4', number: '4', name: 'Haze on', type: 'osc', list: 'L1', top: true },
  { id: 'c5', number: '5', name: 'Outro music', type: 'audio', list: 'L1', top: true }
];

test('cue column detected and cue refs split', () => {
  const rs = parseGrid([['Time', 'Length', 'Cue', 'Item', 'Audio Cue'], ['5pm', '5', 'Q2, B06', 'MC Intro', 'MC mic']]);
  assert.strictEqual(rs.roles.cue, 'cue');
  assert.strictEqual(rs.items[0].cueText, 'Q2, B06');
  assert.deepStrictEqual(splitCueRefs('Q2, B06 & 7/8'), ['2', 'b06', '7', '8']);
});

test('linking: sheet column, manual override, name suggestions, unlinked cues', () => {
  const items = [
    { id: 'a', title: 'Stage Clear', cueText: '' },
    { id: 'b', title: 'Pre-show Music', cueText: '' },
    { id: 'c', title: 'MC Intro', cueText: '2' },
    { id: 'd', title: 'Band One On', cueText: 'b06, 99' },
    { id: 'e', title: 'Outro', cueText: '' }
  ];
  const r = linkCues(items, CUES, { e: [{ id: 'c5', number: '5' }] });
  assert.strictEqual(r.links.a, undefined);
  assert.deepStrictEqual(r.links.b.map(l => [l.number, l.how]), [['1', 'auto']]);
  assert.deepStrictEqual(r.links.c.map(l => [l.number, l.how]), [['2', 'sheet']]);
  assert.deepStrictEqual(r.links.d.map(l => [l.number, l.how]), [['B06', 'sheet']]);
  assert.deepStrictEqual(r.links.e.map(l => [l.number, l.how]), [['5', 'manual']]);
  assert.deepStrictEqual(r.missing.map(m => m.ref), ['99']);
  assert.deepStrictEqual(r.unlinkedCues.map(c => c.number), ['4']);
  // explicitly no cue
  const r2 = linkCues(items, CUES, { b: [] });
  assert.deepStrictEqual(r2.links.b, []);
});

test('name scoring', () => {
  assert.ok(nameScore('Band One On', 'Band One walk on') >= 0.6);
  assert.ok(nameScore('Stage Clear', 'Haze on') < 0.3);
});

test('following fired cues: forward first, ignore unlinked, optional back', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const links = { a: [{ id: 'c1' }], b: [{ id: 'c2' }, { id: 'c3' }], d: [{ id: 'c2' }] };
  assert.strictEqual(itemForCue(items, links, { id: 'c2' }, 0), 1);
  assert.strictEqual(itemForCue(items, links, { id: 'c3' }, 1), -1, 'second cue of the current item stays put');
  assert.strictEqual(itemForCue(items, links, { id: 'c2' }, 2), 3, 'repeated cue goes to the next item that uses it');
  assert.strictEqual(itemForCue(items, links, { id: 'c4' }, 0), -1, 'unlinked cue ignored');
  assert.strictEqual(itemForCue(items, links, { id: 'c1' }, 3), -1, 'no jumping back by default');
  assert.strictEqual(itemForCue(items, links, { id: 'c1' }, 3, true), 0);
});

function fakeShowCue() {
  const clients = new Set();
  const server = net.createServer(s => {
    clients.add(s);
    const w = o => s.write(JSON.stringify(o) + '\n');
    w({ type: 'hello', app: 'ShowCue' });
    w({ type: 'show', title: 'Test Show', lists: [{ id: 'L1', name: 'Main', index: 1 }], cues: CUES });
    w({ type: 'state', full: true, values: { running_ids: '', standby_list_ids: 'L1:c1', list_id: 'L1' } });
    s.on('error', () => {});
  });
  const send = values => { for (const s of clients) s.write(JSON.stringify({ type: 'state', values }) + '\n'); };
  return new Promise(res => server.listen(0, '127.0.0.1', () => res({ server, port: server.address().port, send, clients })));
}

const wait = ms => new Promise(r => setTimeout(r, ms));

test('ShowCue link: catalog, fired cues from running and from standby moves', async () => {
  const fake = await fakeShowCue();
  const link = new ShowCueLink();
  const fired = [];
  const standby = [];
  link.on('fired', c => fired.push(c.number));
  link.on('standby', c => standby.push(c && c.number));
  link.configure({ enabled: true, host: '127.0.0.1', port: fake.port });
  await wait(200);
  assert.strictEqual(link.status.connected, true);
  assert.strictEqual(link.snapshot().cues.length, 5);
  assert.strictEqual(link.snapshot().standby.number, '1');
  // GO on cue 1: it starts running, standby moves to 2
  fake.send({ running_ids: 'c1', standby_list_ids: 'L1:c2' });
  await wait(80);
  // GO on cue 2... then an instant OSC cue (4) that never shows as running
  fake.send({ running_ids: 'c1|c2', standby_list_ids: 'L1:c3' });
  await wait(80);
  fake.send({ standby_list_ids: 'L1:c4' }); // c3 fired? no: nothing running new, standby advanced by one -> infer c3
  await wait(80);
  assert.deepStrictEqual(fired, ['1', '2', 'B06']);
  assert.strictEqual(link.snapshot().standby.number, '4');
  link.configure({ enabled: false });
  assert.strictEqual(link.status.connected, false);
  for (const s of fake.clients) s.destroy();
  fake.server.close();
});

test('ShowCue link reconnects after ShowCue restarts', async () => {
  const fake = await fakeShowCue();
  const port = fake.port;
  const link = new ShowCueLink();
  link.configure({ enabled: true, host: '127.0.0.1', port });
  await wait(150);
  assert.strictEqual(link.status.connected, true);
  for (const s of fake.clients) s.destroy();
  fake.server.close();
  await wait(100);
  assert.strictEqual(link.status.connected, false);
  // ShowCue comes back on the same port
  const again = net.createServer(s => { s.write(JSON.stringify({ type: 'hello' }) + '\n'); s.on('error', () => {}); });
  await new Promise(r => again.listen(port, '127.0.0.1', r));
  await wait(2500);
  assert.strictEqual(link.status.connected, true);
  link.configure({ enabled: false });
  again.close();
});
