// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 14, Diagnostics mode: turning it on with a triple tap on the Round badge, and what the frame-rate readout
// says. Here stand-ins take the place of the page: touches arrive as pointer events on the window, frames at a set
// cadence through frame(now), and the outcome is the readout, as the iPad shows it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnostics } from '../src/app/diagnostics.js';

// Diagnostics mode, turned on already unless `off`, with a clock (ms) that only the test moves, and the page's
// background switch. frames(fps, seconds) draws frames at that rate; down(id) and up(id) put a finger on the Round
// badge and lift it; blur() is the page losing focus.
function diagnostics({ off = false } = {}) {
  const on = {};
  const win = {};
  globalThis.window = { addEventListener: (type, fn) => (win[type] = fn) };
  globalThis.document = { addEventListener: (type, fn) => (on[type] = fn) };
  const readout = { hidden: true, textContent: '' };
  const startup = { hidden: true, textContent: '' };
  const storage = { getItem: () => (off ? null : '1'), setItem() {}, removeItem() {} };
  const badge = { getBoundingClientRect: () => ({ left: 100, right: 200, top: 10, bottom: 54, width: 100 }) };
  const d = createDiagnostics({ storage, targets: [badge], readout, startup });
  let now = 0;
  const touch = (type, pointerId) => win[type]?.({ pointerId, clientX: 150, clientY: 30, timeStamp: now });
  return {
    d,
    readout,
    startup,
    down: (id) => touch('pointerdown', id),
    up: (id) => touch('pointerup', id),
    blur: () => win.blur?.(),
    wait(ms) {
      now += ms;
    },
    frames(fps, seconds) {
      for (let i = 0; i < fps * seconds; i++) d.frame((now += 1000 / fps));
    },
    // One frame that takes this long to draw, with the game in the foreground.
    stall(seconds) {
      d.frame((now += seconds * 1000));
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
  assert.equal(g.readout.textContent, '60 fps now · 60 lowest this Round');
  g.frames(40, 3); // long enough to hold a whole second, wherever the seconds fall
  assert.equal(g.readout.textContent, '40 fps now · 40 lowest this Round', 'slow seconds show, now and as the lowest');
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps now · 40 lowest this Round', 'back to 60, the slowest second stays the lowest');
});

test('a new Round starts the lowest again (spec 14)', () => {
  const g = diagnostics();
  g.frames(30, 3);
  g.frames(60, 3);
  assert.equal(g.readout.textContent, '60 fps now · 30 lowest this Round');
  g.d.newRound();
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps now · 60 lowest this Round');
});

test('a frame that takes longer than a second counts as one slow second (spec 14)', () => {
  const g = diagnostics();
  g.frames(60, 2.5);
  g.stall(2);
  g.frames(60, 2);
  const [, lowest] = g.readout.textContent.match(/(\d+) lowest this Round$/);
  assert.ok(Number(lowest) <= 1, `at most one frame in that second: ${g.readout.textContent}`);
});

test('time with the game in the background is not a slow second (spec 14)', () => {
  const g = diagnostics();
  g.frames(60, 2);
  g.frames(60, 0.5); // half way through a second
  g.away(10);
  g.frames(60, 2);
  assert.equal(g.readout.textContent, '60 fps now · 60 lowest this Round');
});

test('three taps on the Round badge, one after another, turn it on, and three more turn it off (spec 14)', () => {
  const g = diagnostics({ off: true });
  assert.equal(g.readout.hidden, true, 'off to start with');
  const tap = (id) => {
    g.down(id);
    g.wait(80);
    g.up(id);
    g.wait(120);
  };
  tap(1);
  tap(2);
  tap(3);
  assert.equal(g.readout.hidden, false, 'on');
  tap(4);
  tap(5);
  tap(6);
  assert.equal(g.readout.hidden, true, 'off again');
});

test('fingers pressed on the Round badge together are not taps (spec 14)', () => {
  const g = diagnostics({ off: true });
  for (const id of [1, 2, 3]) {
    g.down(id);
    g.wait(50);
  }
  assert.equal(g.readout.hidden, true);
});

test('taps seconds apart are not a triple tap (spec 14)', () => {
  const g = diagnostics({ off: true });
  for (const id of [1, 2, 3]) {
    g.down(id);
    g.up(id);
    g.wait(2000);
  }
  assert.equal(g.readout.hidden, true);
});

test('a touch the page lost while the game was out of focus does not block the next triple tap (spec 14)', () => {
  const g = diagnostics({ off: true });
  g.down(1); // never reported lifted
  g.blur();
  g.wait(1000);
  for (const id of [2, 3, 4]) {
    g.down(id);
    g.wait(80);
    g.up(id);
    g.wait(120);
  }
  assert.equal(g.readout.hidden, false);
});

test("the start-up times show only while the game is still, and only in Diagnostics mode (spec 14)", () => {
  const g = diagnostics();
  g.d.setStartup('Start-up, this launch');
  g.d.setStill(true);
  assert.equal(g.startup.hidden, false, 'waiting or paused: shown');
  g.d.setStill(false);
  assert.equal(g.startup.hidden, true, 'playing: hidden');
  assert.equal(g.readout.hidden, false, 'while the frame rate stays');
  const off = diagnostics({ off: true });
  off.d.setStartup('Start-up, this launch');
  off.d.setStill(true);
  assert.equal(off.startup.hidden, true, 'Diagnostics mode off: hidden');
});
