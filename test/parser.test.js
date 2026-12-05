'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { parseGrid, parseClock, parseLength } = require('../src/main/parser');
const { readFile, googleCsvUrl, readCsvText } = require('../src/main/sources');
const { ShowState } = require('../src/main/state');
const Timing = require('../src/shared/timing');

test('parses clock formats', () => {
  assert.strictEqual(parseClock('4:30pm'), 16 * 60 + 30);
  assert.strictEqual(parseClock('4.30 PM'), 16 * 60 + 30);
  assert.strictEqual(parseClock('12:05am'), 5);
  assert.strictEqual(parseClock('12pm'), 720);
  assert.strictEqual(parseClock('16:45'), 16 * 60 + 45);
  assert.strictEqual(parseClock('1630'), 16 * 60 + 30);
  assert.strictEqual(parseClock(0.75), 18 * 60);
  assert.strictEqual(parseClock(new Date(Date.UTC(1899, 11, 30, 18, 5))), 18 * 60 + 5);
  assert.strictEqual(parseClock('4:30pm - 4:45pm'), 16 * 60 + 30);
  assert.strictEqual(parseClock('4:30 - 4:45pm'), 16 * 60 + 30);
  assert.strictEqual(parseClock('Stage Clear'), null);
  assert.strictEqual(parseClock('15'), null);
});

test('parses lengths', () => {
  assert.strictEqual(parseLength(15), 900);
  assert.strictEqual(parseLength('5'), 300);
  assert.strictEqual(parseLength('2:30'), 150);
  assert.strictEqual(parseLength('1:00:00'), 3600);
  assert.strictEqual(parseLength('1h 30m'), 5400);
  assert.strictEqual(parseLength('90 mins'), 5400);
  assert.strictEqual(parseLength('45s'), 45);
  assert.strictEqual(parseLength(45, 'sec'), 45);
  assert.strictEqual(parseLength(new Date(Date.UTC(1899, 11, 30, 0, 5))), 300);
});

test('loads the sample runsheet', async () => {
  const sheets = await readFile(path.join(__dirname, 'fixtures/Event_Test_Runsheet.xlsx'));
  const rs = parseGrid(sheets[0].grid);
  assert.deepStrictEqual(rs.roles, { time: 'time', length: 'length_mins', cue: null, title: 'item' });
  assert.strictEqual(rs.items.length, 8);
  assert.strictEqual(rs.items[0].title, 'Stage Clear');
  assert.strictEqual(rs.items[0].schedStart, 16 * 60 + 30);
  assert.strictEqual(rs.items[0].lengthSec, 900);
  assert.strictEqual(rs.items[3].values.lighting_notes, 'Moving Busk Lights, Stage Wash On, House Light Off');
  assert.strictEqual(rs.items[7].schedStart, 18 * 60 + 5);
  assert.deepStrictEqual(rs.warnings, []);
});

test('finds headings below a title block, handles sections and missing values', () => {
  const grid = [
    ['Smith Wedding Runsheet'],
    ['Venue: Bay Hall', '', 'Date: 12/12'],
    [],
    ['Start', 'Duration', 'Segment', 'Who', 'Sound'],
    ['PRE-SHOW'],
    ['6:00pm', '30', 'Guests arrive', 'Ushers', 'BGM'],
    ['6:30pm', '', 'Bridal entry', 'MC', 'Walk-in track'],
    ['', '10', 'Vows', 'Celebrant', 'Lapel mics'],
    ['RECEPTION'],
    ['7:00pm', '45', 'Dinner', '', 'Dinner playlist']
  ];
  const rs = parseGrid(grid);
  assert.strictEqual(rs.headerRow, 4);
  assert.strictEqual(rs.roles.time, 'start');
  assert.strictEqual(rs.roles.length, 'duration');
  assert.strictEqual(rs.roles.title, 'segment');
  assert.strictEqual(rs.items.length, 4);
  assert.strictEqual(rs.items[0].section, 'PRE-SHOW');
  assert.strictEqual(rs.items[3].section, 'RECEPTION');
  // Bridal entry has no length: derived from next start? Next (Vows) has no time either,
  // so Vows start is derived from Bridal entry once Bridal has a length -> stays null here.
  assert.strictEqual(rs.items[1].lengthSec, null);
  assert.strictEqual(rs.items[2].schedStart, null);
});

test('derives missing start times and lengths', () => {
  const rs = parseGrid([
    ['Time', 'Length', 'Item'],
    ['5:00pm', '10', 'A'],
    ['', '5', 'B'],
    ['5:20pm', '', 'C'],
    ['5:30pm', '5', 'D']
  ]);
  assert.strictEqual(rs.items[1].schedStart, 17 * 60 + 10);
  assert.ok(rs.items[1].derivedStart);
  assert.strictEqual(rs.items[2].lengthSec, 600);
  assert.ok(rs.items[2].derivedLength);
});

test('role overrides', () => {
  const rs = parseGrid([['When', 'Mins', 'Thing', 'Notes'], ['5pm', '5', 'A', 'x']], { title: 'notes' });
  assert.strictEqual(rs.items[0].title, 'x');
});

test('google link conversion', () => {
  assert.strictEqual(googleCsvUrl('https://docs.google.com/spreadsheets/d/abc123_-XYZ/edit#gid=456'),
    'https://docs.google.com/spreadsheets/d/abc123_-XYZ/export?format=csv&gid=456');
  assert.strictEqual(googleCsvUrl('https://docs.google.com/spreadsheets/d/e/2PACX-1v/pubhtml'),
    'https://docs.google.com/spreadsheets/d/e/2PACX-1v/pub?output=csv');
  assert.strictEqual(googleCsvUrl('https://example.com'), null);
});

test('csv parsing', () => {
  const sheets = readCsvText('﻿Time,Length,Item\n5:00pm,5,"Hello, world"\n');
  const rs = parseGrid(sheets[0].grid);
  assert.strictEqual(rs.items[0].title, 'Hello, world');
});

test('show state: go, next, prev keeps start time, reload keeps place', () => {
  let now = new Date(2026, 11, 1, 16, 30, 0).getTime();
  const s = new ShowState(() => now);
  const grid = [['Time', 'Length', 'Item'], ['4:30pm', '15', 'A'], ['4:45pm', '15', 'B'], ['5:00pm', '5', 'C']];
  s.load(parseGrid(grid));
  assert.strictEqual(s.running, false);
  s.go();
  assert.strictEqual(s.running, true);
  assert.strictEqual(s.index, 0);
  const aStart = s.startedAt[s.current.id];
  now += 17 * 60 * 1000; // 2 minutes over
  let t = Timing.compute(s.current, s.startedAt[s.current.id], now);
  assert.strictEqual(Math.round(t.remainingSec), -120);
  assert.strictEqual(Math.round(t.offsetSec), 120);
  assert.strictEqual(Timing.fmtOffset(t.offsetSec), '2:00 behind');
  s.next();
  assert.strictEqual(s.index, 1);
  t = Timing.compute(s.current, s.startedAt[s.current.id], now);
  assert.strictEqual(Math.round(t.offsetSec), 120);
  s.prev();
  assert.strictEqual(s.startedAt[s.current.id], aStart, 'going back keeps original start');
  s.next();
  // Edit the sheet: insert a row before; we stay on B
  s.load(parseGrid([['Time', 'Length', 'Item'], ['4:00pm', '30', 'Z'], ...grid.slice(1)]));
  assert.strictEqual(s.current.title, 'B');
  assert.strictEqual(s.index, 2);
  // Can't go past the end
  s.next(); s.next(); s.next();
  assert.strictEqual(s.current.title, 'C');
});

test('timing formats', () => {
  assert.strictEqual(Timing.fmtDuration(125), '2:05');
  assert.strictEqual(Timing.fmtDuration(3725), '1:02:05');
  assert.strictEqual(Timing.fmtDuration(-61.5), '-1:01');
  assert.strictEqual(Timing.fmtOffset(10), 'On time');
  assert.strictEqual(Timing.fmtOffset(-90), '1:30 ahead');
  assert.strictEqual(Timing.fmtOffsetSigned(-90), '-1:30');
});

test('companion variables', () => {
  const { buildVariables } = require('../src/main/companion');
  const s = new ShowState(() => new Date(2026, 11, 1, 17, 0, 0).getTime());
  s.load(parseGrid([['Time', 'Length', 'Item', 'Audio Notes'], ['5:00pm', '5', 'MC Intro', 'MC Mic'], ['5:05pm', '30', 'Band', 'Full mix']]));
  s.go();
  const v = buildVariables(s.snapshot(), new Date(2026, 11, 1, 17, 1, 0).getTime());
  assert.strictEqual(v.rs_current, 'MC Intro');
  assert.strictEqual(v.rs_countdown, '4:00');
  assert.strictEqual(v.rs_offset_text, 'On time');
  assert.strictEqual(v.rs_next, 'Band');
  assert.strictEqual(v.rs_cur_audio_notes, 'MC Mic');
  assert.strictEqual(v.rs_next_audio_notes, 'Full mix');
  assert.strictEqual(v.rs_overrun, 'false');
});

test('google sign-in page is reported clearly', async () => {
  const { fetchGoogle } = require('../src/main/sources');
  const fakeFetch = async () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: async () => '<!DOCTYPE html><html>sign in</html>' });
  await assert.rejects(fetchGoogle('https://docs.google.com/spreadsheets/d/abc/edit', fakeFetch), /Anyone with the link/);
});

test('template file loads with sections and formula times', async () => {
  const sheets = await readFile(path.join(__dirname, '../templates/Runsheet_Template.xlsx'));
  assert.strictEqual(sheets[0].name, 'Runsheet');
  const rs = parseGrid(sheets[0].grid);
  assert.deepStrictEqual(rs.warnings, []);
  assert.strictEqual(rs.items.length, 6);
  assert.strictEqual(rs.items[0].section, 'PRE-SHOW');
  assert.strictEqual(rs.items[2].schedStart, 17 * 60); // 4:30 + 15 + 15
  assert.strictEqual(rs.items[2].derivedStart, false);
});
