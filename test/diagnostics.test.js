// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 14, Diagnostics mode: what the frame-rate readout says. Here stand-ins take the place of the page: frames
// arrive at a set cadence through frame(now), and the outcome is the readout's text, as the iPad shows it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnostics } from '../src/app/diagnostics.js';

// Diagnostics mode, already turned on, with a clock (ms) that only the test moves, and the page's background
// switch. frames(fps, seconds) draws frames at that rate.
function diagnostics() {
  const on = {};
  globalThis.window = { addEventListener: () => {} };
  globalThis.document = { addEventListener: (type, fn) => (on[type] = fn) };
  const readout = { hidden: true, textContent: '' };
  const storage = { getItem: () => '1', setItem() {}, removeItem() {} };
  const badge = { getBoundingClientRect: () => ({ width: 0 }) };
  const d = createDiagnostics({ storage, badge, readout });
  let now = 0;
  return {
    d,
    readout,
    frames(fps, seconds) {
      for (let i = 0; i < fps * seconds; i++) d.frame((now += 1000 / fps));
    },
    away(seconds) {
      on.visibilitychange();
      now += seconds * 1000;
      on.visibilitychange();
    },
  };
}

test('the readout shows the frames drawn in the last second, and the lowest second so far (spec 14)', () => {
  const g = diagnostics();
  assert.equal(g.readout.hidden, false, 'shown while the mode is on');
  g.frames(60, 3);
  assert.equal(g.readout.textContent, '60 fps · lowest 60');
  g.frames(40, 3); // long enough to hold a whole second, wherever the seconds fall
  assert.equal(g.readout.textContent, '40 fps · lowest 40', 'slow seconds show, now and as the lowest');
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps · lowest 40', 'back to 60, the slowest second stays the lowest');
});

test('a new Round starts the lowest again (spec 14)', () => {
  const g = diagnostics();
  g.frames(30, 3);
  g.frames(60, 3);
  assert.equal(g.readout.textContent, '60 fps · lowest 30');
  g.d.newRound();
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps · lowest 60');
});

test('time with the game in the background is not a slow second (spec 14)', () => {
  const g = diagnostics();
  g.frames(60, 2);
  g.frames(60, 0.5); // half way through a second
  g.away(10);
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps · lowest 60');
});
