// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.1, 4.2, 4.4, 4.6: the derived rules (radius, head radius, turn rate, body length, the Arena
// radius, size decides), checked against the spec's formulas written out again here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/logic/rules.js';

const close = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);

// Spec 4.1: grows from 8 to 17 over Length 10 to 250, linearly; 8 below 10, 17 above 250.
const specRadius = (L) => (L <= 10 ? 8 : L >= 250 ? 17 : 8 + ((L - 10) / 240) * 9);
// Spec 4.2: 4 rad/s ÷ (1 + 1.5 t), t = how far the Length is from 10 to 250.
const specTurn = (L) => 4 / (1 + 1.5 * Math.min(1, Math.max(0, (L - 10) / 240)));

test('the fixed step is 1/60 s and a frame adds at most 0.1 s (spec 3)', () => {
  close(R.SIM_DT, 1 / 60);
  close(R.MAX_FRAME, 0.1);
});

test('body length along the trail is 40 + 8 × Length (spec 4.1)', () => {
  for (const L of [0, 3, 10, 40, 123.5, 250, 400]) close(R.bodyLength(L), 40 + 8 * L);
  assert.equal(R.SP, 4, 'trail points are spaced 4 units apart');
});

test('body radius grows linearly from 8 at Length 10 to 17 at Length 250 (spec 4.1)', () => {
  for (const L of [1, 5, 9.9, 10, 11, 40, 100, 130, 200, 249, 250, 251, 500]) close(R.radiusFor(L), specRadius(L), 1e-9, `radius at L=${L}`);
  close(R.radiusFor(130), 12.5);
  close(R.radiusFor(40), 9.125);
});

test('head radius is body radius × 1.15 (spec 4.1)', () => {
  for (const L of [10, 40, 250]) {
    const s = { L, r: R.radiusFor(L) };
    close(R.headRadius(s), specRadius(L) * 1.15);
  }
});

test('turn rate is 4 rad/s ÷ (1 + 1.5 t): 4 when small, 1.6 at full size (spec 4.2)', () => {
  close(R.turnRateFor(10), 4);
  close(R.turnRateFor(3), 4);
  close(R.turnRateFor(250), 1.6);
  close(R.turnRateFor(1000), 1.6);
  close(R.turnRateFor(130), 4 / 1.75);
  for (const L of [10, 20, 40, 77, 160, 249]) close(R.turnRateFor(L), specTurn(L), 1e-9, `turn rate at L=${L}`);
});

test('speed is 150 units/s and Boost doubles it (spec 4.2)', () => {
  assert.equal(R.SPEED, 150);
  assert.equal(R.SPEED * R.BOOST_MULT, 300);
});

test('size decides: only a strictly longer Snake Bites (spec 4.6)', () => {
  assert.equal(R.canBite({ L: 41 }, { L: 40 }), true);
  assert.equal(R.canBite({ L: 40.01 }, { L: 40 }), true);
  assert.equal(R.canBite({ L: 40 }, { L: 40 }), false, 'exactly as long bounces');
  assert.equal(R.canBite({ L: 39 }, { L: 40 }), false);
});

test('Arena radius is √(Bots ÷ (π × density × 10⁻⁶)), clamped to 1350–3400 and rounded (spec 4.4)', () => {
  const spec = (n, d) => Math.round(Math.min(3400, Math.max(1350, Math.sqrt(n / (Math.PI * d * 1e-6)))));
  const cases = [[8, 1.4], [40, 7], [9, 0.7], [20, 1.4], [40, 5], [12, 0.7], [1, 1.4], [100, 1], [1000, 1.4]];
  for (const [n, d] of cases) assert.equal(R.arenaRadius(n, d), spec(n, d), `${n} Bots at density ${d}`);
  assert.equal(R.arenaRadius(1, 1.4), 1350, 'clamped up to 1350');
  assert.equal(R.arenaRadius(100, 1), 3400, 'clamped down to 3400');
  assert.equal(R.arenaRadius(9, 0.7), 2023);
  assert.equal(R.arenaRadius(40, 5), 1596);
});

test('the tuned numbers match the spec tables (spec 4.3–4.9)', () => {
  const expect = {
    BOOST_MAX: 1, BOOST_RECHARGE: 5, ARENA_MIN_R: 1350, ARENA_MAX_R: 3400, FOOD_R: 5, FOOD_AREA: 15000, FOOD_WALL_GAP: 40,
    FOOD_TOP_UP: 25, REMAINS_R: 8, REMAINS_VALUE: 2, REMAINS_FRAC: 0.6, REMAINS_MAX_PIECES: 60, REMAINS_LIFE: 45, REMAINS_FADE: 5,
    MAGNET_SPEED: 260, HIT_SCALE: 0.75, HEAD_ON_TIE: 0.5, NECK: 1.5, BITE_DEATH: 3, BITE_IMMUNE: 0.6, BITE_IMMUNE_REACH: 2,
    BOT_REPLACE_DELAY: 2, SPAWN_WALL_GAP: 200, SPAWN_TRIES: 40, SPAWN_CLEAR_PLAYER: 500, SPAWN_CLEAR_HEADS: 150, SPAWN_CLEAR_BODIES: 80, GRACE: 3,
    BOT_LIMIT_FRAC: 0.9, BOT_FULL_FRAC: 0.95, DEAD_ZONE: 15,
  };
  for (const [k, v] of Object.entries(expect)) assert.equal(R[k], v, k);
});

test('colours: the Player is #ffd23f, Bots cycle through the 10 spec colours, Food has 7 (spec 4.5, 5)', () => {
  assert.equal(R.PLAYER_COLOR, 0xffd23f);
  assert.deepEqual(R.BOT_COLORS, [0x4cc9f0, 0xf72585, 0x7bd389, 0xff8c42, 0xb388ff, 0x2ec4b6, 0xff5d73, 0x9ad1ff, 0xe0aaff, 0x80ffdb]);
  assert.equal(new Set(R.FOOD_COLORS).size, 7);
});
