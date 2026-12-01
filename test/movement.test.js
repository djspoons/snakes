// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 3, 4.2, 4.3, 4.4, 4.8: moving, steering, the Boost budget, the soft wall, the start of a Round.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace } from '../src/logic/world.js';
import { wrapAngle } from '../src/logic/util.js';
import { scene, place, run, handRound, fixedBrain, bots, DT, NONE, deg } from './helpers.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);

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

  test('radius and turn rate are measured from Length 10, whatever the Start Length (spec 4.1)', () => {
    const w = createWorld(handRound({ startLength: 40 }), 3);
    start(w);
    w.snakes = [w.player];
    step(w, DT, { angle: Math.PI / 2, boost: false });
    close(w.player.r, 8 + (30 / 240) * 9);
    close(w.player.angle, (4 / (1 + 1.5 * (30 / 240))) * DT);
  });
});

describe('the start grace (spec 4.8)', () => {
  test('lasts 3 s from the first touch, not from when the world was made', () => {
    const w = createWorld(handRound(), 1);
    for (let k = 0; k < 600; k++) step(w, DT, NONE); // waiting for the touch: no time passes
    start(w);
    assert.equal(inGrace(w), true);
    run(w, 174); // 2.9 s
    assert.equal(inGrace(w), true, 'still in grace at 2.9 s');
    run(w, 12); // 3.1 s
    assert.equal(inGrace(w), false, 'grace over at 3.1 s');
  });
});

describe('steering and speed (spec 4.2)', () => {
  test('moves 150 units/s, 300 with Boost', () => {
    const w = solo();
    step(w, DT, NONE);
    close(w.player.x, 2.5);
    close(w.player.y, 0);
    step(w, DT, { angle: null, boost: true });
    close(w.player.x, 7.5);
    run(w, 30, NONE);
    close(w.player.x, 7.5 + 75);
  });

  test('with no direction the Snake keeps going straight', () => {
    const w = solo({ angle: 0.7 });
    run(w, 60, NONE);
    close(w.player.angle, 0.7);
    close(w.player.x, Math.cos(0.7) * 150, 1e-6);
    close(w.player.y, Math.sin(0.7) * 150, 1e-6);
  });

  for (const L of [10, 40, 130, 250, 300]) {
    test(`turns toward the wanted direction at most 4 ÷ (1 + 1.5 t) rad/s (Length ${L})`, () => {
      const rate = 4 / (1 + 1.5 * Math.min(1, Math.max(0, (L - 10) / 240)));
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
    close(b.angle, (4 / 1.75) * DT, 1e-9);
    close(b.x, Math.cos(b.angle) * 2.5, 1e-9);
  });
});

describe('the Boost budget (spec 4.3)', () => {
  const BOOST = { angle: null, boost: true };

  test('starts full at 1 s and drains 1 s per second of Boost', () => {
    const w = solo();
    close(w.player.boostBudget, 1);
    run(w, 30, BOOST);
    close(w.player.boostBudget, 0.5, 1e-9);
    assert.equal(w.player.boosting, true);
  });

  test('holds at most 1 s of Boost: a held Boost lasts 1 s, then the Snake goes at normal speed', () => {
    const w = solo();
    let fast = 0;
    let lastX = w.player.x;
    for (let k = 0; k < 120; k++) {
      step(w, DT, BOOST);
      if (w.player.x - lastX > 3.75) fast++;
      lastX = w.player.x;
    }
    assert.ok(Math.abs(fast - 60) <= 1, `Boosted for ${fast} steps, expected 60 (1 s)`);
  });

  test('refills 1 s every 5 s while not Boosting, up to the maximum', () => {
    const w = solo();
    run(w, 30, BOOST); // 0.5 left
    run(w, 60, NONE); // +0.2
    close(w.player.boostBudget, 0.7, 1e-9);
    run(w, 90, NONE); // +0.3
    close(w.player.boostBudget, 1, 1e-9);
    run(w, 300, NONE);
    close(w.player.boostBudget, 1, 0, 'never above 1 s');
  });

  test('running dry: Boost stays off until let go, even after the budget refills', () => {
    const w = solo();
    // Circle while holding Boost, so the Snake stays clear of the wall.
    const CIRCLE_BOOST = (ww) => ({ angle: ww.player.angle + 1, boost: true });
    run(w, 61, CIRCLE_BOOST);
    assert.equal(w.player.boosting, false, 'dry after 1 s');
    run(w, 600, CIRCLE_BOOST); // keep holding for 10 s
    assert.equal(w.player.boosting, false, 'still off while held');
    close(w.player.boostBudget, 1, 1e-9, 'the budget refilled while it was off');
    const x0 = w.player.x;
    const y0 = w.player.y;
    step(w, DT, CIRCLE_BOOST(w));
    close(Math.hypot(w.player.x - x0, w.player.y - y0), 2.5, 0.01, 'held Boost still gives normal speed');
    step(w, DT, NONE); // let go
    step(w, DT, BOOST);
    assert.equal(w.player.boosting, true, 'Boosts again after letting go');
  });

  test('letting go before running dry keeps Boost ready', () => {
    const w = solo();
    run(w, 30, BOOST);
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
    run(w, 30);
    close(b.boostBudget, 0.5, 1e-9);
    run(w, 31);
    assert.equal(b.boosting, false);
    run(w, 400);
    assert.equal(b.boosting, false, 'a Bot that ran dry stays off while it keeps asking for Boost');
    close(b.boostBudget, 1, 1e-9);
  });
});

describe('the soft wall (spec 4.4)', () => {
  test('a head heading straight out is held at the radius minus its body radius and slides along', () => {
    const w = solo();
    const R = w.R;
    place(w.player, { x: R - 8 - 1, y: 0, angle: 0, L: 10 });
    step(w, DT, NONE);
    const p = w.player;
    assert.ok(Math.hypot(p.x, p.y) <= R - p.r + 1e-9, 'held inside');
    const radial = (Math.cos(p.angle) * p.x + Math.sin(p.angle) * p.y) / Math.hypot(p.x, p.y);
    assert.ok(radial <= 1e-9, `direction bent along the wall (outward component ${radial})`);
  });

  test('a head meeting the wall at an angle keeps its sideways direction', () => {
    const w = solo();
    const R = w.R;
    place(w.player, { x: R - 8 - 1, y: 0, angle: deg(45), L: 10 });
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
    place(w.player, { x: w.R - 9, y: 0, angle: deg(150), L: 10 });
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
