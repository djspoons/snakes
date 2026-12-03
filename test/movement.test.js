// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 3, 4.2, 4.3, 4.4, 4.8: moving, steering, the Boost budget, the soft wall, the start of a Round, in terms
// of the named constants.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace } from '../src/logic/world.js';
import { wrapAngle } from '../src/logic/util.js';
import {
  SPEED, BOOST_MULT, BOOST_MAX, BOOST_RECHARGE, GRACE, SIZE_FROM, FULL_LENGTH, radiusFor, turnRateFor,
} from '../src/logic/rules.js';
import { scene, place, run, handRound, fixedBrain, bots, DT, NONE, deg } from './helpers.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);
const STEP = SPEED * DT; // how far a head moves in a step without Boost
const steps = (seconds) => Math.round(seconds / DT);
const HALF = steps(BOOST_MAX / 2); // about half the Boost budget's worth of steps

// A world with only the Player in it (the one Bot taken out), the Player at (x, y).
function solo({ L = 10, x = 0, y = 0, angle = 0, round = {} } = {}) {
  const w = scene(round);
  w.snakes = w.snakes.filter((s) => s.isPlayer);
  place(w.player, { x, y, angle, L });
  return w;
}

describe('before the first touch', () => {
  test('the world does nothing until start() (spec 3, 8.5)', () => {
    const w = createWorld(handRound({ food: 0.2 }), 5);
    const before = JSON.stringify(w.snakes.map((s) => [s.x, s.y, s.angle, s.L, s.trail.n]));
    const food = JSON.stringify(w.food.map((f) => [f.x, f.y, f.alive]));
    for (let k = 0; k < 120; k++) step(w, DT, { angle: 1, boost: true });
    assert.equal(w.t, 0);
    assert.equal(w.events.length, 0);
    assert.equal(JSON.stringify(w.snakes.map((s) => [s.x, s.y, s.angle, s.L, s.trail.n])), before);
    assert.equal(JSON.stringify(w.food.map((f) => [f.x, f.y, f.alive])), food);
    start(w);
    step(w, DT, NONE);
    close(w.t, DT);
  });

  test('the Player starts each Round at (0, 0), pointing right, at the Start Length (spec 4.8, 6.1)', () => {
    const w = createWorld(handRound({ startLength: 40 }), 3);
    assert.equal(w.player.x, 0);
    assert.equal(w.player.y, 0);
    assert.equal(w.player.angle, 0);
    assert.equal(w.player.L, 40);
    assert.equal(w.player.isPlayer, true);
  });

  test('radius and turn rate are measured from Length SIZE_FROM, whatever the Start Length (spec 4.1)', () => {
    const w = createWorld(handRound({ startLength: 40 }), 3);
    start(w);
    w.snakes = [w.player];
    step(w, DT, { angle: Math.PI / 2, boost: false });
    close(w.player.r, radiusFor(40));
    close(w.player.angle, turnRateFor(40) * DT);
  });
});

describe('the start grace (spec 4.8)', () => {
  test('lasts GRACE seconds from the first touch, not from when the world was made', () => {
    const w = createWorld(handRound(), 1);
    for (let k = 0; k < steps(GRACE) * 2; k++) step(w, DT, NONE); // waiting for the touch: no time passes
    start(w);
    assert.equal(inGrace(w), true);
    run(w, steps(GRACE - 0.1));
    assert.equal(inGrace(w), true, 'still in grace just before');
    run(w, steps(0.2));
    assert.equal(inGrace(w), false, 'grace over just after');
  });
});

describe('steering and speed (spec 4.2)', () => {
  test('moves SPEED units/s, SPEED × BOOST_MULT with Boost', () => {
    const w = solo();
    step(w, DT, NONE);
    close(w.player.x, STEP);
    close(w.player.y, 0);
    step(w, DT, { angle: null, boost: true });
    close(w.player.x, STEP + STEP * BOOST_MULT);
    run(w, 30, NONE);
    close(w.player.x, STEP + STEP * BOOST_MULT + 30 * STEP);
  });

  test('with no direction the Snake keeps going straight', () => {
    const w = solo({ angle: 0.7 });
    run(w, 60, NONE);
    close(w.player.angle, 0.7);
    close(w.player.x, Math.cos(0.7) * SPEED, 1e-6);
    close(w.player.y, Math.sin(0.7) * SPEED, 1e-6);
  });

  for (const L of [SIZE_FROM, 40, 130, FULL_LENGTH, FULL_LENGTH + 50]) {
    test(`turns toward the wanted direction at most its turn rate (Length ${L})`, () => {
      const rate = turnRateFor(L);
      const w = solo({ L });
      for (let k = 1; k <= 10; k++) {
        step(w, DT, { angle: Math.PI / 2, boost: false });
        close(w.player.angle, rate * DT * k, 1e-9);
      }
      // ... and stops on the wanted direction instead of overshooting.
      run(w, 120, { angle: Math.PI / 2, boost: false });
      close(w.player.angle, Math.PI / 2, 1e-9);
    });
  }

  test('turns the short way round', () => {
    const w = solo({ angle: deg(170) });
    step(w, DT, { angle: deg(-170), boost: false });
    assert.ok(w.player.angle > deg(170), 'turned through ±180°, not back through 0');
  });

  test('a Bot steers and moves by the same rules (spec 5)', () => {
    const w = scene({ bots: [{ skill: 'good', count: 1, length: [130, 130] }] });
    const b = bots(w)[0];
    place(b, { x: 0, y: 300, angle: 0, L: 130 });
    b.brain = fixedBrain({ skill: 'good', want: Math.PI / 2 });
    step(w, DT, NONE);
    close(b.angle, turnRateFor(130) * DT, 1e-9);
    close(b.x, Math.cos(b.angle) * STEP, 1e-9);
  });
});

describe('the Boost budget (spec 4.3)', () => {
  const BOOST = { angle: null, boost: true };

  test('starts full at BOOST_MAX and drains 1 s per second of Boost', () => {
    const w = solo();
    close(w.player.boostBudget, BOOST_MAX);
    run(w, HALF, BOOST);
    close(w.player.boostBudget, BOOST_MAX - HALF * DT, 1e-9);
    assert.equal(w.player.boosting, true);
  });

  test('holds at most BOOST_MAX of Boost: a held Boost lasts that long, then the Snake goes at normal speed', () => {
    const w = solo();
    // Circle while holding Boost, so the Snake stays clear of the wall, and measure each step's distance.
    const CIRCLE_BOOST = (ww) => ({ angle: ww.player.angle + 1, boost: true });
    let fast = 0;
    for (let k = 0; k < 2 * steps(BOOST_MAX); k++) {
      const [x0, y0] = [w.player.x, w.player.y];
      step(w, DT, CIRCLE_BOOST(w));
      if (Math.hypot(w.player.x - x0, w.player.y - y0) > (STEP * (1 + BOOST_MULT)) / 2) fast++;
    }
    assert.ok(Math.abs(fast - steps(BOOST_MAX)) <= 1, `Boosted for ${fast} steps, expected ${steps(BOOST_MAX)}`);
  });

  test('refills 1 s every BOOST_RECHARGE seconds while not Boosting, up to the maximum', () => {
    const w = solo();
    run(w, HALF, BOOST);
    run(w, steps(1), NONE); // a second's refill
    close(w.player.boostBudget, Math.min(BOOST_MAX, BOOST_MAX - HALF * DT + 1 / BOOST_RECHARGE), 1e-9);
    run(w, steps(BOOST_MAX * BOOST_RECHARGE), NONE); // more than enough to fill it
    close(w.player.boostBudget, BOOST_MAX, 1e-9);
    run(w, steps(BOOST_RECHARGE), NONE);
    close(w.player.boostBudget, BOOST_MAX, 0, 'never above BOOST_MAX');
  });

  test('running dry: Boost stays off until let go, even after the budget refills', () => {
    const w = solo();
    // Circle while holding Boost, so the Snake stays clear of the wall.
    const CIRCLE_BOOST = (ww) => ({ angle: ww.player.angle + 1, boost: true });
    run(w, steps(BOOST_MAX) + 2, CIRCLE_BOOST); // (a step to spare for rounding in the drain)
    assert.equal(w.player.boosting, false, 'dry after BOOST_MAX');
    run(w, steps(2 * BOOST_MAX * BOOST_RECHARGE), CIRCLE_BOOST); // keep holding, long enough to refill twice over
    assert.equal(w.player.boosting, false, 'still off while held');
    close(w.player.boostBudget, BOOST_MAX, 1e-9, 'the budget refilled while it was off');
    const x0 = w.player.x;
    const y0 = w.player.y;
    step(w, DT, CIRCLE_BOOST(w));
    close(Math.hypot(w.player.x - x0, w.player.y - y0), STEP, 0.01, 'held Boost still gives normal speed');
    step(w, DT, NONE); // let go
    step(w, DT, BOOST);
    assert.equal(w.player.boosting, true, 'Boosts again after letting go');
  });

  test('letting go before running dry keeps Boost ready', () => {
    const w = solo();
    run(w, HALF, BOOST);
    step(w, DT, NONE);
    step(w, DT, BOOST);
    assert.equal(w.player.boosting, true);
  });

  test('Boost costs no Length', () => {
    const w = solo({ L: 40 });
    run(w, 200, BOOST);
    assert.equal(w.player.L, 40);
  });

  test('Bots follow the same Boost rules', () => {
    const w = scene();
    const b = bots(w)[0];
    place(b, { x: -600, y: 300, angle: 0, L: 40 });
    b.brain = fixedBrain({ boostUntil: Infinity }); // holds Boost for ever
    run(w, HALF);
    close(b.boostBudget, BOOST_MAX - HALF * DT, 1e-9);
    run(w, steps(BOOST_MAX) - HALF + 2); // the rest of the budget (a step to spare for rounding in the drain)
    assert.equal(b.boosting, false);
    run(w, steps(2 * BOOST_MAX * BOOST_RECHARGE));
    assert.equal(b.boosting, false, 'a Bot that ran dry stays off while it keeps asking for Boost');
    close(b.boostBudget, BOOST_MAX, 1e-9);
  });
});

describe('the soft wall (spec 4.4)', () => {
  test('a head heading straight out is held at the radius minus its body radius and slides along', () => {
    const w = solo();
    const R = w.R;
    place(w.player, { x: R - radiusFor(10) - 0.4 * STEP, y: 0, angle: 0, L: 10 });
    step(w, DT, NONE);
    const p = w.player;
    assert.ok(Math.hypot(p.x, p.y) <= R - p.r + 1e-9, 'held inside');
    const radial = (Math.cos(p.angle) * p.x + Math.sin(p.angle) * p.y) / Math.hypot(p.x, p.y);
    assert.ok(radial <= 1e-9, `direction bent along the wall (outward component ${radial})`);
  });

  test('a head meeting the wall at an angle keeps its sideways direction', () => {
    const w = solo();
    const R = w.R;
    place(w.player, { x: R - radiusFor(10) - 0.4 * STEP, y: 0, angle: deg(45), L: 10 }); // a step at 45° reaches the wall
    step(w, DT, NONE);
    const p = w.player;
    assert.ok(Math.hypot(p.x, p.y) <= R - p.r + 1e-9);
    assert.ok(Math.sin(p.angle) > 0.99, `slides along the wall the way it was going (angle ${p.angle})`);
  });

  for (const L of [10, 130, 300]) {
    test(`steering into the wall for 5 s never gets past it and never hurts (Length ${L})`, () => {
      const w = solo({ L });
      const R = w.R;
      place(w.player, { x: R - 200, y: 0, angle: 0, L });
      let worst = 0;
      run(w, 300, (ww) => {
        const p = ww.player;
        return { angle: Math.atan2(p.y, p.x) + 0.2, boost: true }; // always aiming a little outward
      }, (ww) => {
        const p = ww.player;
        worst = Math.max(worst, Math.hypot(p.x, p.y) - (R - p.r));
      });
      assert.ok(worst <= 1e-6, `got ${worst} past R − r`);
      assert.equal(w.player.alive, true);
      assert.equal(w.player.L, L);
      assert.ok(Math.hypot(w.player.x, w.player.y) > R - w.player.r - 5, 'it is at the wall');
    });
  }

  test('a head heading inward near the wall is not bent', () => {
    const w = solo();
    place(w.player, { x: w.R - radiusFor(10) - 1, y: 0, angle: deg(150), L: 10 });
    step(w, DT, NONE);
    close(w.player.angle, deg(150), 1e-12);
  });

  test('Bots are held by the wall too', () => {
    const w = scene();
    const b = bots(w)[0];
    place(b, { x: 0, y: w.R - 100, angle: Math.PI / 2, L: 40 });
    run(w, 120);
    assert.ok(Math.hypot(b.x, b.y) <= w.R - b.r + 1e-9);
    assert.equal(b.alive, true);
    assert.ok(Math.abs(wrapAngle(b.angle - Math.PI / 2)) > deg(80), 'its direction was bent along the wall');
  });
});
