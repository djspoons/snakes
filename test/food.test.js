// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.5 and 4.9: Food (count, placement, top-up), eating and the magnet, Remains (count, worth,
// placement, lifetime) and the Bot Length limit's diminishing growth.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, botLimit, FOOD, REMAINS } from '../src/logic/world.js';
import { roundSettings } from '../src/logic/rounds.js';
import { headRadius, radiusFor, FOOD_COLORS, REMAINS_R, HIT_SCALE, SPEED, SIM_DT } from '../src/logic/rules.js';
import { scene, place, run, bots, fixedBrain, events, remains, ordinary, table, DT, NONE } from './helpers.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);

// Moves every alive piece into a tidy cluster around (x, y), out of the way of a scenario.
function park(w, x, y) {
  let k = 0;
  for (const f of w.food) {
    if (!f.alive) continue;
    f.x = x + (k % 10) * 12;
    f.y = y + Math.floor(k / 10) * 12;
    k++;
  }
}

// Whether the piece placed at (x, y) was eaten in the last step. (Pieces are pooled: an eaten piece's
// object can come straight back as new Food elsewhere, so its alive flag doesn't tell.)
const eatenAt = (w, x, y) => events(w, 'eat').some((e) => e.x === x && e.y === y);

// Takes one parked ordinary piece and puts it at (x, y), worth v.
function pieceAt(w, x, y, v = 1) {
  const f = w.food.find((p) => p.alive && p.kind === FOOD && !p.used);
  assert.ok(f, 'the scenario needs more Food in the Round');
  f.used = true;
  f.x = x;
  f.y = y;
  f.v = v;
  return f;
}

// Where a straight-moving Snake's head will be after one step without Boost.
const nextHead = (s) => [s.x + Math.cos(s.angle) * SPEED * SIM_DT, s.y + Math.sin(s.angle) * SPEED * SIM_DT];

describe('Food (spec 4.5)', () => {
  test('count is Arena area ÷ 15000 × the Round\'s food factor, placed at least 40 from the wall, in the 7 colours', () => {
    for (let n = 1; n <= 16; n++) {
      const r = roundSettings(table, n);
      const w = createWorld(r, 100 + n);
      const expected = ((Math.PI * w.R * w.R) / 15000) * r.food;
      const pieces = ordinary(w);
      assert.ok(Math.abs(pieces.length - expected) <= 1, `Round ${n}: ${pieces.length} pieces, expected ${expected.toFixed(1)}`);
      for (const f of pieces) {
        assert.ok(Math.hypot(f.x, f.y) <= w.R - 40 + 1e-9, `Round ${n}: a piece ${(w.R - Math.hypot(f.x, f.y)).toFixed(1)} from the wall`);
        assert.equal(f.v, 1, 'worth 1 Length');
        assert.ok(FOOD_COLORS.includes(f.color));
      }
      assert.equal(remains(w).length, 0);
    }
  });

  test('tops up at most 25 pieces per step until the count is back', () => {
    const w = scene({ food: 0.5 });
    w.snakes = [w.player];
    const target = ordinary(w).length;
    assert.ok(target >= 100);
    park(w, -600, -600);
    const [hx, hy] = nextHead(w.player);
    for (let k = 0; k < 60; k++) pieceAt(w, hx, hy);
    step(w, DT, NONE);
    assert.equal(events(w, 'eat').length, 60, 'all 60 eaten in one step');
    assert.equal(ordinary(w).length, target - 60 + 25);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target - 10);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target, 'no more than the count');
    for (const f of ordinary(w)) assert.ok(Math.hypot(f.x, f.y) <= w.R - 40 + 1e-9);
  });

  test('ordinary Food never runs out or expires', () => {
    const w = scene({ food: 0.05 });
    w.snakes = [w.player];
    park(w, 600, 600);
    const n = ordinary(w).length;
    run(w, 46 * 60);
    assert.equal(ordinary(w).length, n);
  });
});

describe('eating (spec 4.5)', () => {
  for (const L of [10, 130]) {
    test(`a head eats a piece closer than head radius + piece radius, and grows by its worth (Length ${L})`, () => {
      const w = scene({ food: 0.05 });
      w.snakes = [w.player];
      place(w.player, { x: 0, y: 0, angle: 0, L });
      park(w, -600, -600);
      const reach = headRadius(w.player) + 5;
      const [hx, hy] = nextHead(w.player);
      const inside = pieceAt(w, hx, hy + reach - 0.05, 1);
      const inside2 = pieceAt(w, hx - (reach - 0.05), hy, 2.4);
      const outside = pieceAt(w, hx, hy - reach - 0.3, 1);
      const spots = [inside, inside2, outside].map((f) => [f.x, f.y]);
      step(w, DT, NONE);
      assert.ok(eatenAt(w, ...spots[0]));
      assert.ok(eatenAt(w, ...spots[1]));
      assert.ok(!eatenAt(w, ...spots[2]), 'just outside the reach is not eaten this step');
      assert.ok(outside.alive);
      close(w.player.L, L + 3.4, 1e-9);
      const eats = events(w, 'eat');
      assert.equal(eats.length, 2);
      assert.ok(eats.every((e) => e.snake === w.player && e.kind === FOOD));
    });

    test(`the magnet pulls a piece within head radius × 3 + 10 + piece radius at 260 units/s (Length ${L})`, () => {
      const w = scene({ food: 0.05 });
      w.snakes = [w.player];
      place(w.player, { x: 0, y: 0, angle: 0, L });
      park(w, -600, -600);
      const magnet = headRadius(w.player) * 3 + 10 + 5;
      const [hx, hy] = nextHead(w.player);
      const near = pieceAt(w, hx, hy + magnet - 0.3);
      const far = pieceAt(w, hx, hy - magnet - 0.3);
      step(w, DT, NONE);
      close(Math.hypot(near.x - w.player.x, near.y - w.player.y), magnet - 0.3 - 260 * DT, 1e-6);
      close(near.x, hx, 1e-9, 'pulled straight toward the head');
      assert.equal(far.y, hy - magnet - 0.3, 'just outside the magnet does not move');
      // Pulled in, it is eaten within a few steps.
      run(w, 20);
      close(w.player.L, L + 1, 1e-9);
    });
  }
});

describe('Remains (spec 4.5, 4.7)', () => {
  // Two Bots meeting head-on with Lengths within 0.5: both die (spec 4.6), and nobody is left to eat.
  function tie(La, Lb, seed = 1) {
    const w = scene({ density: 0.05, bots: [{ skill: 'passive', count: 2, length: [40, 40] }] }, seed);
    const [A, B] = bots(w);
    place(w.player, { x: 0, y: -3000, angle: Math.PI, L: 10 });
    // Heads 1 unit inside the Head-on distance once this step brings them together.
    const th = (headRadius({ r: radiusFor(La) }) + headRadius({ r: radiusFor(Lb) })) * HIT_SCALE;
    const D = th + 2 * SPEED * SIM_DT - 1;
    place(A, { x: -D / 2, y: 0, angle: 0, L: La });
    place(B, { x: D / 2, y: 0, angle: Math.PI, L: Lb });
    step(w, DT, NONE);
    return { w, A, B };
  }

  for (const [La, Lb, count, worthA, worthB] of [
    [40, 40.3, 12, 24, 25], [7, 7.2, 2, 5, 5], [2, 2.3, 1, 3, 3],
    [5, 5, 2, 4, 4], [300, 300.2, 60, 180, 181], [150, 150.4, 45, 90, 91],
  ]) {
    test(`a death drops integral Remains with at least 60% worth (Lengths ${La}, ${Lb})`, () => {
      const { w, A, B } = tie(La, Lb);
      assert.equal(A.alive, false);
      assert.equal(B.alive, false);
      for (const [s, sign, worth] of [[A, -1, worthA], [B, 1, worthB]]) {
        const mine = remains(w).filter((f) => Math.sign(f.x) === sign);
        assert.equal(mine.length, count, `L=${s.L}: number of pieces`);
        assert.equal(mine.reduce((sum, f) => sum + f.v, 0), worth, `L=${s.L}: total worth`);
        assert.ok(mine.every((f) => Number.isInteger(f.v) && f.v >= 2));
        assert.ok(Math.max(...mine.map((f) => f.v)) - Math.min(...mine.map((f) => f.v)) <= 1);
      }
    });
  }

  test('death Remains are spread evenly along the whole body, jittered by at most ±0.6 × radius', () => {
    const { w, A } = tie(100, 100.2);
    const r = A.r;
    const len = 40 + 8 * 100;
    const head = A.x;
    const mine = remains(w).filter((f) => f.x < 0).sort((a, b) => b.x - a.x);
    assert.equal(mine.length, 30);
    const spacing = len / mine.length;
    for (const f of mine) {
      assert.ok(Math.abs(f.y) <= 0.6 * r + 1e-9, `off the body by ${f.y}`);
      assert.ok(f.x <= head + 0.6 * r + 1e-9 && f.x >= head - len - 4 - 0.6 * r - 1e-9, 'along the body');
    }
    for (let k = 1; k < mine.length; k++) {
      const gap = mine[k - 1].x - mine[k].x;
      assert.ok(Math.abs(gap - spacing) <= 1.2 * r + 1e-9, `uneven gap ${gap.toFixed(1)}, expected about ${spacing.toFixed(1)}`);
    }
  });

  test('Remains are worth more than Food, last 45 s and then vanish', () => {
    const { w } = tie(40, 40.3);
    const n = remains(w).length;
    assert.equal(n, 24);
    const tDeath = w.t;
    // Keep anything new away: take out replacement Bots as they appear.
    const until = (t) => {
      while (w.t < t - 1e-9) {
        step(w, DT, NONE);
        w.snakes = w.snakes.filter((s) => s.isPlayer);
      }
    };
    until(tDeath + 44.9);
    assert.equal(remains(w).length, n, 'all still there at 44.9 s');
    until(tDeath + 45.1);
    assert.equal(remains(w).length, 0, 'gone by 45.1 s');
  });

  test('a head eats a piece of Remains closer than head radius + the Remains radius', () => {
    const { w } = tie(40, 40.3);
    const [inside, outside] = remains(w);
    w.snakes = [w.player];
    place(w.player, { x: 0, y: 1000, angle: 0, L: 10 });
    park(w, -600, -600);
    const reach = headRadius(w.player) + REMAINS_R;
    const [hx, hy] = nextHead(w.player);
    inside.x = hx;
    inside.y = hy + reach - 0.05;
    outside.x = hx;
    outside.y = hy - reach - 0.3;
    const spots = [inside, outside].map((f) => [f.x, f.y]);
    step(w, DT, NONE);
    assert.ok(eatenAt(w, ...spots[0]), 'just inside the reach is eaten');
    assert.ok(!eatenAt(w, ...spots[1]), 'just outside the reach is not eaten this step');
    assert.ok(events(w, 'eat').every((e) => e.kind === REMAINS));
  });
});

describe('the Bot Length limit (spec 4.9)', () => {
  function limitScene(goalLength = 100) {
    const w = scene({ food: 0.05, goalLength, bots: [{ skill: 'easy', count: 1, length: [40, 40] }] });
    park(w, -600, -600);
    return w;
  }

  test('the limit is 90% of the Round\'s Goal Length', () => {
    for (let n = 1; n <= 16; n++) {
      const r = roundSettings(table, n);
      close(botLimit({ round: r }), 0.9 * r.goalLength, 1e-9);
    }
  });

  for (const [L, v] of [[45, 1], [45, 2.4], [10, 1], [80, 3], [89, 1], [90, 1], [95, 1]]) {
    test(`a Bot at Length ${L} eating a piece worth ${v} gains v × (1 − Length ÷ limit), never less than 0`, () => {
      const w = limitScene(100);
      const b = bots(w)[0];
      place(b, { x: 0, y: 300, angle: 0, L });
      pieceAt(w, ...nextHead(b), v);
      step(w, DT, NONE);
      close(b.L, L + v * Math.max(0, 1 - L / 90), 1e-9);
    });
  }

  test('a Bot approaches the limit but never reaches it', () => {
    const w = scene({ food: 0.3, goalLength: 100, bots: [{ skill: 'easy', count: 1, length: [40, 40] }] });
    park(w, -1000, -400);
    const b = bots(w)[0];
    place(b, { x: -600, y: 300, angle: 0, L: 80 });
    let last = b.L;
    for (let k = 0; k < 90; k++) {
      pieceAt(w, ...nextHead(b), 2);
      step(w, DT, NONE);
      assert.ok(b.L > last && b.L < 90, `Length ${b.L}`);
      last = b.L;
    }
  });

  for (const L of [40, 200]) {
    test(`the Player has no limit (Length ${L}, Goal 100)`, () => {
      const w = limitScene(100);
      w.snakes = [w.player];
      place(w.player, { x: 0, y: 0, angle: 0, L });
      pieceAt(w, ...nextHead(w.player), 2);
      step(w, DT, NONE);
      close(w.player.L, L + 2, 1e-9);
    });
  }

  test('a full Bot still eats what it runs over', () => {
    const w = limitScene(100);
    const b = bots(w)[0];
    place(b, { x: 0, y: 300, angle: 0, L: 0.97 * 90 });
    const f = pieceAt(w, ...nextHead(b), 1);
    const at = [f.x, f.y];
    step(w, DT, NONE);
    assert.ok(eatenAt(w, ...at));
    close(b.L, 0.97 * 90 + 0.03, 1e-9);
  });
});
