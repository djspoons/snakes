// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 3 and 12 "Determinism": the same seed and inputs give the same world after 60 s.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start } from '../src/logic/world.js';
import { roundSettings, runRound } from '../src/logic/rounds.js';
import { table, DT } from './helpers.js';

// Everything that makes up the world's state, in a form deepEqual can compare exactly.
function snapshot(w) {
  return {
    t: w.t,
    R: w.R,
    snakes: w.snakes.map((s) => {
      const trail = [];
      for (let i = 0; i < s.trail.n; i++) trail.push(s.trail.x(i), s.trail.y(i));
      return {
        id: s.id, x: s.x, y: s.y, angle: s.angle, L: s.L, r: s.r, alive: s.alive, boost: s.boostBudget, boosting: s.boosting,
        want: s.brain?.want ?? null, trail,
      };
    }),
    food: w.food.map((f) => [f.alive, f.x, f.y, f.v, f.kind, f.age]),
    pending: w.pendingBots.map((p) => [p.at, p.skill]),
  };
}

// A scripted Player: the same touches every run, a direction that wanders and Boost now and then.
const script = (k) => ({ angle: Math.sin(k / 50) * 3 + Math.cos(k / 17), boost: k % 240 < 40 });

for (const n of [3, 4, 9]) {
  test(`Round ${n}: two worlds with the same seed and the same inputs are identical after 60 s`, () => {
    const a = createWorld(roundSettings(table, n), 1234);
    const b = createWorld(roundSettings(table, n), 1234);
    assert.deepEqual(snapshot(a), snapshot(b));
    start(a);
    start(b);
    for (let k = 0; k < 60 * 60; k++) {
      step(a, DT, script(k));
      step(b, DT, script(k));
      if (k % 600 === 599) assert.deepEqual(snapshot(a), snapshot(b), `diverged by ${a.t.toFixed(1)} s`);
    }
    assert.deepEqual(snapshot(a), snapshot(b));
    assert.ok(Math.abs(a.t - 60) < 1e-6);
  });
}

test('a different seed gives a different world (the seed is really used)', () => {
  const a = createWorld(roundSettings(table, 3), 1);
  const b = createWorld(roundSettings(table, 3), 2);
  assert.notDeepEqual(snapshot(a), snapshot(b));
});

test('a different input gives a different world (the inputs are really used)', () => {
  const a = createWorld(roundSettings(table, 3), 5);
  const b = createWorld(roundSettings(table, 3), 5);
  start(a);
  start(b);
  for (let k = 0; k < 600; k++) {
    step(a, DT, script(k));
    step(b, DT, script(k + 1));
  }
  assert.notDeepEqual(snapshot(a), snapshot(b));
});

test('runRound gives the same result twice for the same Round, skill and seed', () => {
  for (const [n, skill, seed] of [[1, 'good', 3], [4, 'easy', 8], [8, 'medium', 21]]) {
    const r = roundSettings(table, n);
    const x = runRound(r, skill, seed, 60);
    const y = runRound(r, skill, seed, 60);
    assert.deepEqual(x, y, `Round ${n}`);
    assert.ok(['cleared', 'died', 'cap', 'bell'].includes(x.outcome));
  }
});
