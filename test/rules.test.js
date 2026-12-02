// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 3, 4.1, 4.2, 4.4 and 5: the fixed step, and the derived rules (body length, radius, head radius, turn
// rate, the Arena radius, colours), checked against the spec's statements in terms of the named constants.
// The constants' values live only in src/logic/rules.js; tests of what they do are with the behaviour they
// shape (movement, collisions, Food and Remains, Bots).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/logic/rules.js';
import { createWorld } from '../src/logic/world.js';
import { handRound } from './helpers.js';

const close = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);

// Spec 4.1 and 4.2: t is how far a Length is from SIZE_FROM to FULL_LENGTH, 0 to 1.
const sizeT = (L) => Math.min(1, Math.max(0, (L - R.SIZE_FROM) / (R.FULL_LENGTH - R.SIZE_FROM)));
// Lengths below, across and above the range the size rules cover.
const LENGTHS = [
  1, R.SIZE_FROM - 0.1, R.SIZE_FROM, R.SIZE_FROM + 1, (R.SIZE_FROM + R.FULL_LENGTH) / 2, R.FULL_LENGTH - 1,
  R.FULL_LENGTH, R.FULL_LENGTH + 1, 2 * R.FULL_LENGTH,
];

test('the game logic steps 60 times a second (spec 3)', () => {
  close(R.SIM_DT, 1 / 60);
});

test('body length along the trail is BODY_BASE + BODY_PER_L × Length (spec 4.1)', () => {
  for (const L of [0, 3, ...LENGTHS]) close(R.bodyLength(L), R.BODY_BASE + R.BODY_PER_L * L, 1e-9, `body length at L=${L}`);
});

test('body radius grows linearly from MIN_R at SIZE_FROM to MAX_R at FULL_LENGTH, and holds outside (spec 4.1)', () => {
  for (const L of LENGTHS) close(R.radiusFor(L), R.MIN_R + (R.MAX_R - R.MIN_R) * sizeT(L), 1e-9, `radius at L=${L}`);
  close(R.radiusFor(1), R.MIN_R);
  close(R.radiusFor(2 * R.FULL_LENGTH), R.MAX_R);
});

test('head radius is body radius × HEAD_SCALE (spec 4.1)', () => {
  for (const L of LENGTHS) {
    const s = { L, r: R.radiusFor(L) };
    close(R.headRadius(s), s.r * R.HEAD_SCALE, 1e-9, `head radius at L=${L}`);
  }
});

test('turn rate is TURN ÷ (1 + TURN_SLOWDOWN × t): TURN when small, slower as it grows, steady at full size (spec 4.2)', () => {
  for (const L of LENGTHS) close(R.turnRateFor(L), R.TURN / (1 + R.TURN_SLOWDOWN * sizeT(L)), 1e-9, `turn rate at L=${L}`);
  close(R.turnRateFor(1), R.TURN);
  assert.ok(R.turnRateFor(R.FULL_LENGTH) < R.turnRateFor(R.SIZE_FROM + 1));
  close(R.turnRateFor(2 * R.FULL_LENGTH), R.turnRateFor(R.FULL_LENGTH));
});

test('Arena radius is √(Bots ÷ (π × density × 10⁻⁶)), clamped to ARENA_MIN_R–ARENA_MAX_R and rounded (spec 4.4)', () => {
  const spec = (n, d) => Math.round(Math.min(R.ARENA_MAX_R, Math.max(R.ARENA_MIN_R, Math.sqrt(n / (Math.PI * d * 1e-6)))));
  // From a lone Bot in a dense Round to a thousand in a sparse one, so both clamps are reached.
  const cases = [[1, 7], [8, 1.4], [40, 7], [9, 0.7], [20, 1.4], [40, 5], [12, 0.7], [100, 1], [1000, 0.1]];
  for (const [n, d] of cases) {
    const r = R.arenaRadius(n, d);
    assert.equal(r, spec(n, d), `${n} Bots at density ${d}`);
    assert.ok(r >= R.ARENA_MIN_R && r <= R.ARENA_MAX_R);
  }
});

test('the Player is always PLAYER_COLOR, and the Bots take the BOT_COLORS in turn, never the Player\'s (spec 5)', () => {
  const n = R.BOT_COLORS.length + 2; // enough to come round again
  const w = createWorld(handRound({ bots: [{ skill: 'passive', count: n, length: [10, 10] }], density: 0.05 }), 3);
  assert.equal(w.player.color, R.PLAYER_COLOR);
  assert.ok(!R.BOT_COLORS.includes(R.PLAYER_COLOR));
  const colors = w.snakes.filter((s) => !s.isPlayer).map((s) => s.color);
  assert.equal(colors.length, n);
  for (let i = 1; i < n; i++) {
    const prev = R.BOT_COLORS.indexOf(colors[i - 1]);
    assert.ok(prev >= 0, `Bot ${i - 1} has a Bot colour`);
    assert.equal(colors[i], R.BOT_COLORS[(prev + 1) % R.BOT_COLORS.length], `Bot ${i} takes the next colour`);
  }
});

// These all lack a test that observes their behaviour: SPAWN_TRIES only bounds the search for a spot when none
// fits; MAX_FRAME, DEAD_ZONE and REMAINS_FADE are used only by the page (the frame loop, steering, drawing).
// Leave them as checks of their values for now.
// TODO: add tests that observe what each one does, then delete its line here.
test('tuned numbers no test observes yet', () => {
  const expect = { SPAWN_TRIES: 40, MAX_FRAME: 0.1, DEAD_ZONE: 15, REMAINS_FADE: 5 };
  for (const [k, v] of Object.entries(expect)) assert.equal(R[k], v, k);
});
