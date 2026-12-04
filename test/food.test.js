// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.5 and 4.9: Food (count, placement, top-up), eating and the magnet, Remains (count, worth,
// placement, lifetime) and the Bot Length limit's diminishing growth, in terms of the named constants.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, botLimit, FOOD, REMAINS } from '../src/logic/world.js';
import { roundSettings } from '../src/logic/rounds.js';
import {
  headRadius, radiusFor, bodyLength, SP, FOOD_COLORS, FOOD_R, FOOD_AREA, FOOD_WALL_GAP, FOOD_TOP_UP, REMAINS_R, REMAINS_VALUE,
  REMAINS_FRAC, REMAINS_MAX_PIECES, REMAINS_DEATH_MIN, REMAINS_JITTER, REMAINS_LIFE, MAGNET_REACH, MAGNET_PAD, MAGNET_SPEED,
  BOT_LIMIT_FRAC, BOT_FULL_FRAC, HIT_SCALE, SPEED, SIM_DT,
} from '../src/logic/rules.js';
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
  test('count is Arena area ÷ FOOD_AREA × the Round\'s food factor, placed at least FOOD_WALL_GAP from the wall, in the FOOD_COLORS', () => {
    for (let n = 1; n <= 16; n++) {
      const r = roundSettings(table, n);
      const w = createWorld(r, 100 + n);
      const expected = ((Math.PI * w.R * w.R) / FOOD_AREA) * r.food;
      const pieces = ordinary(w);
      assert.ok(Math.abs(pieces.length - expected) <= 1, `Round ${n}: ${pieces.length} pieces, expected ${expected.toFixed(1)}`);
      for (const f of pieces) {
        assert.ok(Math.hypot(f.x, f.y) <= w.R - FOOD_WALL_GAP + 1e-9, `Round ${n}: a piece ${(w.R - Math.hypot(f.x, f.y)).toFixed(1)} from the wall`);
        assert.equal(f.v, 1, 'worth 1 Length');
        assert.ok(FOOD_COLORS.includes(f.color));
      }
      assert.equal(remains(w).length, 0);
    }
  });

  test('tops up at most FOOD_TOP_UP pieces per step until the count is back', () => {
    const part = Math.max(1, Math.floor(FOOD_TOP_UP / 2));
    const N = 2 * FOOD_TOP_UP + part; // two full top-ups, then a part one
    // Enough Food in the Arena for N to be eaten at once.
    const area = Math.PI * scene().R ** 2;
    const w = scene({ food: Math.max(0.5, (1.5 * N * FOOD_AREA) / area) });
    w.snakes = [w.player];
    const target = ordinary(w).length;
    assert.ok(target >= N);
    park(w, -600, -600);
    const [hx, hy] = nextHead(w.player);
    for (let k = 0; k < N; k++) pieceAt(w, hx, hy);
    step(w, DT, NONE);
    assert.equal(events(w, 'eat').length, N, `all ${N} eaten in one step`);
    assert.equal(ordinary(w).length, target - N + FOOD_TOP_UP);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target - part);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target);
    step(w, DT, NONE);
    assert.equal(ordinary(w).length, target, 'no more than the count');
    for (const f of ordinary(w)) assert.ok(Math.hypot(f.x, f.y) <= w.R - FOOD_WALL_GAP + 1e-9);
  });

  test('ordinary Food never runs out or expires', () => {
    const w = scene({ food: 0.05 });
    w.snakes = [w.player];
    park(w, 600, 600);
    const n = ordinary(w).length;
    run(w, (REMAINS_LIFE + 1) * 60); // longer than Remains last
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
      const reach = headRadius(w.player) + FOOD_R;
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

    test(`the magnet pulls a piece within head radius × MAGNET_REACH + MAGNET_PAD + piece radius at MAGNET_SPEED (Length ${L})`, () => {
      const w = scene({ food: 0.05 });
      w.snakes = [w.player];
      const a = Math.PI / 4; // a diagonal heading, so a pull moves a piece in both x and y
      place(w.player, { x: 0, y: 0, angle: a, L });
      park(w, -600, -600);
      const magnet = headRadius(w.player) * MAGNET_REACH + MAGNET_PAD + FOOD_R;
      const [hx, hy] = nextHead(w.player);
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      // One piece just inside the magnet, straight ahead of the head; one just outside it, straight behind.
      const near = pieceAt(w, hx + ux * (magnet - 0.3), hy + uy * (magnet - 0.3));
      const far = pieceAt(w, hx - ux * (magnet + 0.3), hy - uy * (magnet + 0.3));
      const farAt = [far.x, far.y];
      step(w, DT, NONE);
      close(Math.hypot(near.x - w.player.x, near.y - w.player.y), magnet - 0.3 - MAGNET_SPEED * DT, 1e-6);
      // Still on the line ahead of the head: pulled straight toward it.
      close((near.x - w.player.x) * uy - (near.y - w.player.y) * ux, 0, 1e-6, 'pulled straight toward the head');
      assert.deepEqual([far.x, far.y], farAt, 'just outside the magnet does not move');
      // Pulled in, it is eaten once the head and the piece close the distance between them.
      run(w, Math.ceil(magnet / ((MAGNET_SPEED + SPEED) * DT)) + 1);
      close(w.player.L, L + 1, 1e-9);
    });
  }

  test('a head eats whichever piece it reaches, however much Food the Round holds', () => {
    // Thousands of pieces, more than a Feast holds, then a sample from across them put in the head's way one at a time.
    const area = Math.PI * scene().R ** 2;
    const w = scene({ food: (5000 * FOOD_AREA) / area });
    w.snakes = [w.player];
    const pieces = ordinary(w);
    assert.ok(pieces.length >= 4900, `${pieces.length} pieces`);
    for (let k = 7; k < pieces.length; k += 61) {
      const f = pieces[k];
      [f.x, f.y] = nextHead(w.player);
      const at = [f.x, f.y];
      step(w, DT, NONE);
      assert.ok(eatenAt(w, ...at), `piece ${k} of ${pieces.length} not eaten`);
    }
  });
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

  // Spec 4.5: what a death at Length L drops.
  const deathDrop = (L) => {
    const total = REMAINS_FRAC * Math.max(L, REMAINS_DEATH_MIN);
    const count = Math.max(1, Math.min(REMAINS_MAX_PIECES, Math.round(total / REMAINS_VALUE)));
    return { count, worth: Math.max(REMAINS_VALUE * count, Math.ceil(total)) };
  };

  // Small (below REMAINS_DEATH_MIN, so counted as that), middling, and long enough to hit REMAINS_MAX_PIECES.
  const SMALL = REMAINS_DEATH_MIN / 2;
  const LONG = Math.ceil(((REMAINS_MAX_PIECES + 2) * REMAINS_VALUE) / REMAINS_FRAC);
  for (const [La, Lb] of [[40, 40.3], [7, 7.2], [SMALL, SMALL + 0.3], [5, 5], [LONG, LONG + 0.2], [150, 150.4]]) {
    test(`a death drops integral Remains worth at least REMAINS_FRAC of the Length, as the spec counts them (Lengths ${La}, ${Lb})`, () => {
      if (La === SMALL) assert.ok(SMALL + 0.3 < REMAINS_DEATH_MIN, 'both are counted as REMAINS_DEATH_MIN');
      if (La === LONG) assert.ok(Math.round((REMAINS_FRAC * LONG) / REMAINS_VALUE) > REMAINS_MAX_PIECES, 'more pieces than the cap, unclamped');
      const { w, A, B } = tie(La, Lb);
      assert.equal(A.alive, false);
      assert.equal(B.alive, false);
      for (const [s, sign, L] of [[A, -1, La], [B, 1, Lb]]) {
        const want = deathDrop(L);
        const mine = remains(w).filter((f) => Math.sign(f.x) === sign);
        assert.equal(mine.length, want.count, `L=${s.L}: number of pieces`);
        assert.equal(mine.reduce((sum, f) => sum + f.v, 0), want.worth, `L=${s.L}: total worth`);
        assert.ok(mine.every((f) => Number.isInteger(f.v) && f.v >= REMAINS_VALUE));
        assert.ok(Math.max(...mine.map((f) => f.v)) - Math.min(...mine.map((f) => f.v)) <= 1);
      }
    });
  }

  test('death Remains are spread evenly along the whole body, jittered by up to ±REMAINS_JITTER × radius', () => {
    const { w, A } = tie(100, 100.2);
    const r = A.r;
    const J = REMAINS_JITTER * r;
    const len = bodyLength(100);
    const head = A.x;
    const mine = remains(w).filter((f) => f.x < 0).sort((a, b) => b.x - a.x);
    assert.equal(mine.length, deathDrop(100).count);
    const spacing = len / mine.length;
    for (const f of mine) {
      assert.ok(Math.abs(f.y) <= J + 1e-9, `off the body by ${f.y}`);
      assert.ok(f.x <= head + J + 1e-9 && f.x >= head - len - SP - J - 1e-9, 'along the body');
    }
    for (let k = 1; k < mine.length; k++) {
      const gap = mine[k - 1].x - mine[k].x;
      // (Trail points are stored as 32-bit floats, hence the small allowance even with no jitter.)
      assert.ok(Math.abs(gap - spacing) <= 2 * J + 1e-3, `uneven gap ${gap.toFixed(1)}, expected about ${spacing.toFixed(1)}`);
    }
    // And the jitter is really that wide: with enough pieces (all within half of it has odds of 2^−pieces), some
    // land more than half of it off the body.
    if (J > 0 && mine.length >= 10) assert.ok(Math.max(...mine.map((f) => Math.abs(f.y))) > J / 2, 'jittered across the range');
  });

  test('Remains are worth more than Food, last REMAINS_LIFE seconds and then vanish', () => {
    const { w } = tie(40, 40.3);
    const n = remains(w).length;
    assert.equal(n, deathDrop(40).count + deathDrop(40.3).count);
    assert.ok(remains(w).every((f) => f.v > 1), 'every piece is worth more than a piece of Food (1 Length)');
    const tDeath = w.t;
    // Keep anything new away: take out replacement Bots as they appear.
    const until = (t) => {
      while (w.t < t - 1e-9) {
        step(w, DT, NONE);
        w.snakes = w.snakes.filter((s) => s.isPlayer);
      }
    };
    until(tDeath + REMAINS_LIFE - 0.1);
    assert.equal(remains(w).length, n, 'all still there just before');
    until(tDeath + REMAINS_LIFE + 0.1);
    assert.equal(remains(w).length, 0, 'gone just after');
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

  test('the limit is BOT_LIMIT_FRAC × the Round\'s Goal Length; a Special Round, with no Goal, has its botLimitBase instead', () => {
    for (let n = 1; n <= 16; n++) {
      const r = roundSettings(table, n);
      const base = r.kind === 'regular' ? r.goalLength : r.botLimitBase;
      assert.ok(base > 0, `Round ${n}`);
      close(botLimit({ round: r }), BOT_LIMIT_FRAC * base, 1e-9);
    }
  });

  // limitScene's Round has Goal Length 100.
  const LIMIT = 100 * BOT_LIMIT_FRAC;
  const growth = (L, v) => v * Math.max(0, 1 - L / LIMIT);
  for (const [L, v] of [[LIMIT / 2, 1], [LIMIT / 2, 2.4], [10, 1], [0.9 * LIMIT, 3], [LIMIT - 1, 1], [LIMIT, 1], [LIMIT + 5, 1]]) {
    test(`a Bot at Length ${L} eating a piece worth ${v} gains v × (1 − Length ÷ limit), never less than 0`, () => {
      const w = limitScene(100);
      const b = bots(w)[0];
      place(b, { x: 0, y: 300, angle: 0, L });
      pieceAt(w, ...nextHead(b), v);
      step(w, DT, NONE);
      close(b.L, L + growth(L, v), 1e-9);
    });
  }

  test('a Bot approaches the limit but never reaches it', () => {
    const w = scene({ food: 0.3, goalLength: 100, bots: [{ skill: 'easy', count: 1, length: [40, 40] }] });
    park(w, -1000, -400);
    const b = bots(w)[0];
    place(b, { x: -600, y: 300, angle: 0, L: 0.9 * LIMIT });
    let last = b.L;
    for (let k = 0; k < 90; k++) {
      pieceAt(w, ...nextHead(b), 2);
      step(w, DT, NONE);
      assert.ok(b.L > last && b.L < LIMIT, `Length ${b.L}`);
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
    const L = LIMIT * (1 + BOT_FULL_FRAC) / 2; // between BOT_FULL_FRAC of the limit and the limit: full
    place(b, { x: 0, y: 300, angle: 0, L });
    const f = pieceAt(w, ...nextHead(b), 1);
    const at = [f.x, f.y];
    step(w, DT, NONE);
    assert.ok(eatenAt(w, ...at));
    close(b.L, L + growth(L, 1), 1e-9);
  });
});
