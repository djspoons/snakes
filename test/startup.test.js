// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 14, Diagnostics mode: the start-up times, as the readout lists them, from the launcher's record and the
// page's own steps (issue 108).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startupLines } from '../src/app/startup.js';

// A launch: the launcher opened at 1000 ms (absolute) and the page 300 ms later, the first frame 2000 ms after that.
const launcher = { origin: 1000, nav: { workerStart: 5, responseEnd: 20 }, marks: [['script runs', 50], ['opens v3', 280]] };
const page = { origin: 1300, nav: { workerStart: 2, responseEnd: 10, domInteractive: 30 }, script: { startTime: 35, responseEnd: 400 }, marks: [['main.js runs', 500], ['first frame drawn', 2000]] };
const steps = (lines, group) => {
  const from = lines.indexOf(group) + 1;
  const rows = [];
  for (const l of lines.slice(from)) {
    const m = /^\s*(\d+) {2}(.+)$/.exec(l);
    if (!m) break;
    rows.push([Number(m[1]), m[2]]);
  }
  return rows;
};

test('start-up times count from the launcher opening, the launcher steps then the page steps (spec 14)', () => {
  const lines = startupLines({ launcher, page, app: 'Home Screen app', online: false });
  assert.deepEqual(lines.slice(0, 3), ['Start-up, this launch', 'Home Screen app · offline', '2300 ms to the first frame']);
  assert.deepEqual(steps(lines, 'Launcher'), [[5, 'service worker started'], [20, 'arrived'], [50, 'script runs'], [280, 'opens v3']]);
  assert.deepEqual(steps(lines, 'Page'), [
    [300, 'opened'], [302, 'service worker started'], [310, 'arrived'], [330, 'read'], [335, 'main.js requested'],
    [700, 'main.js arrived'], [800, 'main.js runs'], [2300, 'first frame drawn'],
  ]);
});

test('without a launcher, or with a record from a later launch, times count from the page opening (spec 14)', () => {
  for (const [name, l] of [['no launcher', null], ['a later launch', { ...launcher, origin: 1500 }]]) {
    const lines = startupLines({ launcher: l, page, app: 'browser', online: true });
    assert.equal(lines[2], '2000 ms to the first frame', name);
    assert.ok(lines.includes('(no launcher: from the page opening)'), name);
    assert.equal(lines.indexOf('Launcher'), -1, name);
    assert.deepEqual(steps(lines, 'Page')[0], [0, 'opened'], name);
  }
});

test('before the first frame, the readout says none is drawn yet (spec 14)', () => {
  const lines = startupLines({ launcher, page: { ...page, marks: [['main.js runs', 500]] }, app: 'browser', online: true });
  assert.equal(lines[2], 'no frame drawn yet');
});
