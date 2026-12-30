// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.10 and 12 "Power-ups": how many a Round has and where they appear, which kind, the top-up after one is
// eaten, eating one, what Super Speed and Super Magnet do, and how long an ability lasts. In terms of the named
// constants, in hand Rounds with Bots that drive straight.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace, FOOD, REMAINS } from '../src/logic/world.js';
import { KINDS, has, endAbilities } from '../src/logic/power-ups.js';
import { makeBrain, botControl } from '../src/logic/bots.js';
import {
  headRadius, radiusFor, bodyLength, HEAD_SCALE, HIT_SCALE, SPEED, BOOST_MULT, BOOST_MAX, BOT_REPLACE_DELAY,
  FOOD_R, REMAINS_R, MAGNET_REACH, MAGNET_PAD, MAGNET_SPEED, POWER_UP_R, POWER_UP_AREA, POWER_UP_MIN, POWER_UP_DELAY,
  POWER_UP_WALL_GAP, POWER_UP_CLEAR_HEADS, POWER_UP_GAP, SUPER_SPEED_MULT, SUPER_SPEED_TIME, SUPER_MAGNET_REACH, SUPER_MAGNET_PULL,
  SUPER_MAGNET_TIME, BODY_BASE, BODY_PER_L, BITE_DEATH, NECK,
} from '../src/logic/rules.js';
import {
  scene, handRound, place, run, bots, events, park, pieceAt, setPowerUps, giveAbility, DT, NONE,
} from './helpers.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);
const STEP = SPEED * DT; // how far a head moves in a step without Boost
const steps = (seconds) => Math.round(seconds / DT);
const TIME = { speed: SUPER_SPEED_TIME, magnet: SUPER_MAGNET_TIME };

// A started hand Round with only the Player in it (the one Bot taken out), the Player at (x, y) heading
// `angle`, and no Power-ups lying about. `round`: changes to the hand Round.
function solo({ L = 10, x = 0, y = 0, angle = 0, round = {}, seed = 1 } = {}) {
  const w = scene(round, seed);
  w.snakes = w.snakes.filter((s) => s.isPlayer);
  place(w.player, { x, y, angle, L });
  setPowerUps(w, []);
  return w;
}

// Snake s eats a Power-up of this kind in the next step: one lies under its head. Afterwards the Arena is left
// with no Power-ups again, and none due. Returns the step's power-up events.
function eatOne(w, s, kind, ctl = NONE) {
  setPowerUps(w, [{ x: s.x, y: s.y, kind }]);
  step(w, DT, ctl);
  const eaten = events(w, 'power-up');
  setPowerUps(w, []);
  return eaten;
}

describe('where and how many (spec 4.10)', () => {
  test('a Round has its Arena area ÷ POWER_UP_AREA of them, rounded, at least POWER_UP_MIN; none when its powerUps list is empty', () => {
    for (const count of [1, 12, 30, 60]) {
      for (const density of [1.4, 0.5]) {
        const round = { bots: [{ skill: 'passive', count, length: [5, 5] }], density };
        const w = createWorld(handRound({ ...round, powerUps: KINDS }), count);
        const want = Math.max(POWER_UP_MIN, Math.round((Math.PI * w.R * w.R) / POWER_UP_AREA));
        assert.equal(w.powerUps.length, want, `${count} Bots, density ${density}: R ${w.R.toFixed(0)}`);
        assert.equal(createWorld(handRound({ ...round, powerUps: [] }), count).powerUps.length, 0, 'empty list');
      }
    }
  });

  test('each appears at least POWER_UP_WALL_GAP inside the wall and POWER_UP_CLEAR_HEADS from every live head', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const w = createWorld(handRound({ bots: [{ skill: 'passive', count: 30, length: [5, 5] }], powerUps: KINDS }), seed);
      for (const p of w.powerUps) {
        assert.ok(Math.hypot(p.x, p.y) <= w.R - POWER_UP_WALL_GAP, `seed ${seed}: ${Math.hypot(p.x, p.y).toFixed(0)} from the center`);
        for (const s of w.snakes) assert.ok(Math.hypot(p.x - s.x, p.y - s.y) >= POWER_UP_CLEAR_HEADS, `seed ${seed}: near a head`);
      }
    }
  });

  test('each appears at least POWER_UP_GAP from every other, whatever their kinds: at the set-up and later', () => {
    const apart = (list, what) => {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
          assert.ok(d >= POWER_UP_GAP, `${what}: a ${list[i].kind} and a ${list[j].kind} ${d.toFixed(0)} apart`);
        }
      }
    };
    for (let seed = 1; seed <= 20; seed++) {
      // At the set-up, in an Arena with room for many.
      const w0 = createWorld(handRound({ bots: [{ skill: 'passive', count: 30, length: [5, 5] }], powerUps: KINDS }), seed);
      assert.ok(w0.powerUps.length > POWER_UP_MIN, `seed ${seed}: ${w0.powerUps.length} at the set-up`);
      apart(w0.powerUps, `seed ${seed} at the set-up`);
      // Later: six lie on a ring POWER_UP_GAP from the Player, of both kinds, POWER_UP_GAP apart, and it eats one
      // under its head. Any spot is then closer than POWER_UP_GAP to one of them, except in narrow pockets between
      // them more than √3 × POWER_UP_GAP from the middle. The Arena reaches about 2 × POWER_UP_GAP inside its wall
      // gap, so those pockets lie in it, and they are clear of the Player's head, held in the middle.
      const g = POWER_UP_GAP;
      const R = 2 * g + POWER_UP_WALL_GAP;
      const w = solo({ round: { powerUps: KINDS, density: 1 / (Math.PI * R * R * 1e-6) }, seed });
      assert.ok(w.R - POWER_UP_WALL_GAP > Math.sqrt(3) * g, `pockets fit in an Arena of R ${w.R}`);
      assert.ok(Math.sqrt(3) * g >= POWER_UP_CLEAR_HEADS, 'the pockets are clear of the head');
      const lying = KINDS.flatMap((kind, k) => [0, 1, 2].map((i) => {
        const a = ((2 * i + k) * Math.PI) / 3;
        return { x: Math.cos(a) * g, y: Math.sin(a) * g, kind };
      }));
      setPowerUps(w, [...lying, { x: w.player.x, y: w.player.y, kind: 'speed' }]);
      run(w, steps(POWER_UP_DELAY) * 2, NONE, () => place(w.player, { x: 0, y: 0, angle: 0, L: 10 }));
      assert.equal(w.powerUps.length, lying.length + 1, `seed ${seed}: a new one appeared`);
      for (const p of lying) apart([p, w.powerUps[lying.length]], `seed ${seed} later`);
    }
  });

  test('of the Round\'s kinds, the one there are fewer of appears, at random on a tie', () => {
    const appeared = new Set();
    for (let seed = 1; seed <= 20; seed++) {
      const w = solo({ round: { powerUps: KINDS }, x: -1000, angle: Math.PI, seed });
      // At the start: never more than one more of either kind.
      const w0 = createWorld(handRound({ powerUps: KINDS }), seed);
      const n = (list, k) => list.filter((p) => p.kind === k).length;
      assert.ok(Math.abs(n(w0.powerUps, 'speed') - n(w0.powerUps, 'magnet')) <= 1, `seed ${seed} at the start`);
      // Two Super Speeds lie in the Arena, and the Player eats a third: the next to appear is a Super Magnet.
      const far = [{ x: 0, y: 700, kind: 'speed' }, { x: 0, y: -700, kind: 'speed' }];
      setPowerUps(w, [...far, { x: w.player.x, y: w.player.y, kind: 'speed' }]);
      run(w, steps(POWER_UP_DELAY) + 2);
      assert.equal(w.powerUps.length, 3);
      assert.equal(w.powerUps[2].kind, 'magnet', `seed ${seed}`);
      // One of each lies in the Arena, and the Player eats a third: a tie, so either kind may appear.
      setPowerUps(w, [far[0], { ...far[1], kind: 'magnet' }, { x: w.player.x, y: w.player.y, kind: 'speed' }]);
      run(w, steps(POWER_UP_DELAY) + 2);
      appeared.add(w.powerUps[2].kind);
    }
    assert.deepEqual([...appeared].sort(), ['magnet', 'speed'], 'both kinds appear on a tie');
    // A Round with one kind only ever has that kind.
    for (let seed = 1; seed <= 5; seed++) {
      assert.ok(createWorld(handRound({ powerUps: ['speed'] }), seed).powerUps.every((p) => p.kind === 'speed'));
    }
  });

  test('a new one appears POWER_UP_DELAY after one is eaten, and those not eaten stay where they are', () => {
    const w = solo({ round: { powerUps: KINDS } });
    const left = [{ x: 0, y: 700, kind: 'speed' }, { x: 0, y: -700, kind: 'magnet' }];
    setPowerUps(w, [...left, { x: 0, y: 0, kind: 'speed' }]);
    step(w, DT, NONE);
    assert.equal(events(w, 'power-up').length, 1);
    const eatenAt = w.t;
    run(w, steps(POWER_UP_DELAY) * 2, NONE, (w) => {
      if (w.t < eatenAt + POWER_UP_DELAY - DT / 2) assert.equal(w.powerUps.length, 2, `none yet at ${(w.t - eatenAt).toFixed(3)} s`);
    });
    assert.equal(w.powerUps.length, 3);
    assert.deepEqual(w.powerUps.slice(0, 2), left);
  });

  test('when no spot fits, it is tried again at every step until one does', () => {
    // 36 heads on a grid 500 apart cover the whole Arena: every spot is within 500 × √2 ÷ 2 < POWER_UP_CLEAR_HEADS
    // of a head (the heads are put back on the grid after every step, so the cover holds).
    const SPACING = 500;
    assert.ok((SPACING * Math.SQRT2) / 2 + STEP < POWER_UP_CLEAR_HEADS);
    const w = scene({ bots: [{ skill: 'passive', count: 35, length: [3, 3] }], density: 7, powerUps: KINDS });
    const grid = [];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) grid.push([(i - 2.5) * SPACING, (j - 2.5) * SPACING]);
    grid.sort((p, q) => Math.hypot(...p) - Math.hypot(...q)); // the Player (first) in the middle
    const cover = () => w.snakes.forEach((s, k) => place(s, { x: grid[k][0], y: grid[k][1], angle: 0, L: 3 }));
    cover();
    setPowerUps(w, [{ x: w.player.x, y: w.player.y, kind: 'speed' }]);
    run(w, steps(POWER_UP_DELAY) * 2, NONE, cover);
    assert.equal(w.powerUps.length, 0, 'no spot fits while the Arena is covered');
    // The Bots go: the next step finds a spot clear of the Player's head.
    w.snakes = [w.player];
    step(w, DT, NONE);
    assert.equal(w.powerUps.length, 1);
    assert.ok(Math.hypot(w.powerUps[0].x - w.player.x, w.powerUps[0].y - w.player.y) >= POWER_UP_CLEAR_HEADS);
  });
});

describe('eating one (spec 4.10)', () => {
  for (const L of [10, 150]) {
    for (const kind of KINDS) {
      test(`a head eats one closer than head radius + POWER_UP_R; it adds no Length and gives its ability (${kind}, Length ${L})`, () => {
        const w = solo({ L });
        const reach = headRadius(w.player) + POWER_UP_R;
        // One just inside the reach of the head after its step, straight ahead; one just outside it, behind.
        const [near, far] = setPowerUps(w, [{ x: STEP + reach - 0.3, y: 0, kind }, { x: STEP - reach - 0.3, y: 0, kind }]);
        step(w, DT, NONE);
        const eaten = events(w, 'power-up');
        assert.equal(eaten.length, 1);
        assert.equal(eaten[0].snake, w.player);
        assert.equal(eaten[0].kind, kind);
        assert.deepEqual([eaten[0].x, eaten[0].y], [near.x, near.y]);
        assert.deepEqual(w.powerUps, [far]);
        assert.equal(w.player.L, L, 'no Length');
        assert.ok(has(w.player, kind));
      });
    }
  }

  test('no magnet pulls one, not even Super Magnet: a Snake has to steer onto it', () => {
    const w = solo({ L: 150 });
    giveAbility(w.player, 'magnet', Infinity);
    // Behind the head, well inside the Super Magnet's reach and just outside eating distance.
    const p = { x: -(headRadius(w.player) + POWER_UP_R + 1), y: 0, kind: 'speed' };
    setPowerUps(w, [p]);
    run(w, 30);
    assert.deepEqual(w.powerUps, [p]);
  });

  test('a Bot eats one by the same rule', () => {
    const w = scene();
    const b = bots(w)[0];
    place(w.player, { x: -900, y: 0, angle: Math.PI, L: 10 });
    place(b, { x: 300, y: 300, angle: 0, L: 40 });
    assert.deepEqual(eatOne(w, b, 'magnet').map((e) => [e.snake, e.kind]), [[b, 'magnet']]);
    assert.equal(b.L, 40);
    assert.ok(has(b, 'magnet'));
  });
});

describe('Super Speed (spec 4.10)', () => {
  test('moves SPEED × SUPER_SPEED_MULT with no finger needed, × BOOST_MULT on top with Boost from the budget as usual', () => {
    const w = solo();
    eatOne(w, w.player, 'speed');
    const x0 = w.player.x;
    step(w, DT, NONE);
    close(w.player.x - x0, STEP * SUPER_SPEED_MULT);
    step(w, DT, { angle: null, boost: true });
    close(w.player.x - x0, STEP * SUPER_SPEED_MULT + STEP * SUPER_SPEED_MULT * BOOST_MULT);
    close(w.player.boostBudget, BOOST_MAX - DT, 1e-9, 'Boost drains the budget as without Super Speed');
  });

  test('a Bot moves at Super Speed by the same rule', () => {
    const w = scene();
    const b = bots(w)[0];
    place(w.player, { x: -900, y: 0, angle: Math.PI, L: 10 });
    place(b, { x: 300, y: 300, angle: 0, L: 40 });
    eatOne(w, b, 'speed');
    const x0 = b.x;
    run(w, 10);
    close(b.x - x0, 10 * STEP * SUPER_SPEED_MULT);
  });
});

describe('Super Magnet (spec 4.10)', () => {
  for (const [L, kind, pieceR] of [[10, FOOD, FOOD_R], [150, FOOD, FOOD_R], [10, REMAINS, REMAINS_R], [150, REMAINS, REMAINS_R]]) {
    test(`the magnet reaches SUPER_MAGNET_REACH × as far and pulls at MAGNET_SPEED × SUPER_MAGNET_PULL (Length ${L}, ${kind === FOOD ? 'Food' : 'Remains'})`, () => {
      const w = solo({ L, round: { food: 0.05 } });
      park(w, -600, -600);
      giveAbility(w.player, 'magnet', Infinity);
      const magnet = (headRadius(w.player) * MAGNET_REACH + MAGNET_PAD) * SUPER_MAGNET_REACH + pieceR;
      // Where the head will be after the step: one piece just inside the magnet straight ahead of it, one just
      // outside it straight behind.
      const hx = STEP;
      const near = pieceAt(w, hx + magnet - 0.3, 0, 1, kind);
      const far = pieceAt(w, hx - magnet - 0.3, 0, 1, kind);
      const farAt = [far.x, far.y];
      step(w, DT, NONE);
      close(near.x - w.player.x, magnet - 0.3 - MAGNET_SPEED * SUPER_MAGNET_PULL * DT);
      assert.deepEqual([far.x, far.y], farAt, 'just outside the magnet does not move');
    });
  }
});

describe('how long an ability lasts (spec 4.10)', () => {
  // Whether Snake s still has `kind` just before and just after `until` (steps of DT; a step's rounding either way).
  function endsAt(w, s, kind, until) {
    run(w, steps(until - w.t) - 1);
    assert.ok(has(s, kind), `${kind} still on just before ${until.toFixed(2)} s`);
    run(w, 2);
    assert.ok(!has(s, kind), `${kind} over just after ${until.toFixed(2)} s`);
  }

  for (const kind of KINDS) {
    test(`${kind}: it lasts its full time from being eaten, and stops at once`, () => {
      const w = solo();
      eatOne(w, w.player, kind);
      endsAt(w, w.player, kind, w.t + TIME[kind]);
    });

    test(`${kind}: the same kind again goes back to the full time; times don't add up`, () => {
      const w = solo();
      eatOne(w, w.player, kind);
      run(w, steps(TIME[kind] / 2));
      eatOne(w, w.player, kind);
      endsAt(w, w.player, kind, w.t + TIME[kind]);
    });
  }

  test('both kinds at once, each on its own timer', () => {
    const w = solo();
    eatOne(w, w.player, 'speed');
    const speedEnds = w.t + SUPER_SPEED_TIME;
    run(w, steps(SUPER_SPEED_TIME / 2));
    eatOne(w, w.player, 'magnet');
    const magnetEnds = w.t + SUPER_MAGNET_TIME;
    assert.ok(has(w.player, 'speed') && has(w.player, 'magnet'));
    const [first, then] = speedEnds < magnetEnds ? [['speed', speedEnds], ['magnet', magnetEnds]] : [['magnet', magnetEnds], ['speed', speedEnds]];
    endsAt(w, w.player, first[0], first[1]);
    assert.ok(has(w.player, then[0]), `${then[0]} goes on`);
    endsAt(w, w.player, then[0], then[1]);
  });

  test('it runs down with the Round: not while waiting for the first touch', () => {
    const w = createWorld(handRound(), 1);
    w.snakes = [w.player];
    giveAbility(w.player, 'speed', SUPER_SPEED_TIME);
    run(w, steps(2 * SUPER_SPEED_TIME));
    start(w);
    endsAt(w, w.player, 'speed', w.t + SUPER_SPEED_TIME);
  });

  test('death ends every ability, and a replacement Bot starts with none', () => {
    // A Head-on: the shorter Bot dies.
    const w = scene();
    const b = bots(w)[0];
    const hr = (L) => radiusFor(L) * HEAD_SCALE;
    place(w.player, { x: 0, y: 0, angle: 0, L: 60 });
    place(b, { x: (hr(60) + hr(10)) * HIT_SCALE + STEP, y: 0, angle: Math.PI, L: 10 });
    for (const k of KINDS) giveAbility(b, k, Infinity);
    step(w, DT, NONE);
    assert.equal(b.alive, false);
    for (const k of KINDS) assert.ok(!has(b, k), `${k} ended`);
    run(w, steps(BOT_REPLACE_DELAY) + 2);
    const fresh = bots(w);
    assert.equal(fresh.length, 1);
    for (const k of KINDS) assert.ok(!has(fresh[0], k), `the replacement has no ${k}`);
  });

  test('the end of a Round ends every ability: a new Round\'s Snakes start with none', () => {
    // Each Round is a new world from createWorld (beginRound in main.js). Every Snake of the Round before ends it
    // with both abilities.
    const round = handRound({ powerUps: KINDS, bots: [{ skill: 'easy', count: 8, length: [10, 20] }] });
    const before = createWorld(round, 3);
    start(before);
    for (const s of before.snakes) for (const k of KINDS) giveAbility(s, k, TIME[k]);
    run(before, 10);
    for (const s of before.snakes) for (const k of KINDS) assert.ok(has(s, k), 'the Round before ends with abilities');
    const w = createWorld(round, 4);
    for (const s of w.snakes) for (const k of KINDS) assert.ok(!has(s, k));
  });

  test('the end of a Round ends every ability on every Snake, as the Round\'s card or the end screen comes up', () => {
    const w = scene({ bots: [{ skill: 'passive', count: 3, length: [40, 40] }] });
    for (const s of w.snakes) for (const k of KINDS) giveAbility(s, k, TIME[k]);
    endAbilities(w);
    for (const s of w.snakes) for (const k of KINDS) assert.ok(!has(s, k), `${s.isPlayer ? 'the Player' : 'a Bot'}: ${k} ended`);
  });

  test('a death records the abilities its cause had as it happened: not one eaten later in the step, still one of a Snake that died with it', () => {
    // Head-ons: the longer Bot kills the Player, and in the same step eats a Super Magnet lying just behind its head.
    const hr = (L) => radiusFor(L) * HEAD_SCALE;
    const w = scene();
    const b = bots(w)[0];
    const bx = (hr(60) + hr(10)) * HIT_SCALE + STEP;
    place(w.player, { x: 0, y: 0, angle: 0, L: 10 });
    place(b, { x: bx, y: 0, angle: Math.PI, L: 60 });
    setPowerUps(w, [{ x: bx + hr(60) / 2, y: 0, kind: 'magnet' }]);
    step(w, DT, NONE);
    const [death] = events(w, 'death');
    assert.equal(death.snake, w.player);
    assert.equal(death.by, b);
    assert.deepEqual(events(w, 'power-up').map((e) => e.snake), [b], 'the Bot ate it in that step');
    assert.ok(has(b, 'magnet'));
    for (const k of KINDS) assert.equal(death.byAbilities[k], 0, `no ${k} when it caused the death`);

    // Lengths alike: both die, the Bot with Super Speed.
    const tie = scene();
    const t = bots(tie)[0];
    place(tie.player, { x: 0, y: 0, angle: 0, L: 40 });
    place(t, { x: 2 * hr(40) * HIT_SCALE + STEP, y: 0, angle: Math.PI, L: 40 });
    giveAbility(t, 'speed', Infinity);
    step(tie, DT, NONE);
    const playerDeath = events(tie, 'death').find((e) => e.snake === tie.player);
    assert.equal(t.alive, false);
    assert.equal(playerDeath.by, t);
    assert.ok(playerDeath.byAbilities.speed > 0, 'its Super Speed counts');
  });

  test('a Bite doesn\'t end one: a bitten Snake that lives keeps its abilities', () => {
    // The longer Player drives up into the middle of the Bot's body, from just outside the hit distance.
    const w = scene();
    const b = bots(w)[0];
    const BL = 60;
    const H = 4 * Math.round(bodyLength(BL) / 8); // the hit lands halfway along the body
    place(b, { x: H, y: 0, angle: 0, L: BL });
    const hd = (radiusFor(100) * HEAD_SCALE + radiusFor(BL)) * HIT_SCALE;
    place(w.player, { x: 0, y: -(hd + 0.4 * STEP), angle: Math.PI / 2, L: 100 });
    for (const k of KINDS) giveAbility(b, k, Infinity);
    step(w, DT, NONE);
    assert.equal(events(w, 'bite').length, 1, 'a Bite');
    assert.ok(b.alive && b.L < BL, `bitten to ${b.L.toFixed(1)}`);
    for (const k of KINDS) assert.ok(has(b, k), `${k} goes on`);
  });
});

describe('winning a Head-on takes the loser\'s abilities (spec 4.10, issue 236)', () => {
  const hr = (L) => radiusFor(L) * HEAD_SCALE;
  // The Player (Length PL) at the origin heading right, and a Bot (Length BL) heading left, its head one step
  // outside Head-on distance: they meet head-on in the next step.
  function headOn({ PL, BL }) {
    const w = scene();
    const b = bots(w)[0];
    place(w.player, { x: 0, y: 0, angle: 0, L: PL });
    place(b, { x: (hr(PL) + hr(BL)) * HIT_SCALE + STEP, y: 0, angle: Math.PI, L: BL });
    return { w, b };
  }

  test('the longer Snake gets every ability the shorter had, for the time it had left', () => {
    const { w, b } = headOn({ PL: 10, BL: 60 });
    giveAbility(w.player, 'speed', 3);
    giveAbility(w.player, 'magnet', 1.5);
    step(w, DT, NONE);
    assert.equal(w.player.alive, false, 'the shorter Player lost');
    close(b.abilities.speed, 3 - DT, 1e-9, `Super Speed: ${b.abilities.speed}`);
    close(b.abilities.magnet, 1.5 - DT, 1e-9, `Super Magnet: ${b.abilities.magnet}`);
    const [steal] = events(w, 'steal');
    assert.equal(steal.snake, b);
    assert.equal(steal.from, w.player);
    assert.deepEqual([...steal.kinds].sort(), ['magnet', 'speed']);
  });

  test('the Player takes them from a shorter Bot by the same rule', () => {
    const { w, b } = headOn({ PL: 60, BL: 10 });
    giveAbility(b, 'magnet', 4);
    step(w, DT, NONE);
    assert.equal(b.alive, false);
    close(w.player.abilities.magnet, 4 - DT, 1e-9);
    assert.ok(!has(w.player, 'speed'), 'nothing the Bot didn\'t have');
  });

  test('for a kind the winner has already, it keeps the longer of the two times: they don\'t add up', () => {
    for (const [mine, theirs] of [[5, 2], [2, 5]]) {
      const { w, b } = headOn({ PL: 10, BL: 60 });
      giveAbility(b, 'speed', mine);
      giveAbility(w.player, 'speed', theirs);
      step(w, DT, NONE);
      close(b.abilities.speed, Math.max(mine, theirs) - DT, 1e-9, `${mine} s and ${theirs} s: ${b.abilities.speed}`);
    }
  });

  test('a loser with no ability passes nothing on, and shows no steal', () => {
    const { w, b } = headOn({ PL: 10, BL: 60 });
    step(w, DT, NONE);
    assert.equal(w.player.alive, false);
    for (const k of KINDS) assert.ok(!has(b, k), `no ${k}`);
    assert.equal(events(w, 'steal').length, 0);
  });

  test('a Bite that kills takes nothing: only a Head-on does', () => {
    // The longer Player drives up into the Bot's body near its head, where the cut would leave it under
    // BITE_DEATH, so the Bite kills it.
    const w = scene();
    const b = bots(w)[0];
    const BL = 40;
    const H = BODY_BASE + 2 * BODY_PER_L; // a cut there would leave Length 2
    assert.ok(2 < BITE_DEATH && H > hr(BL) * NECK, 'the hit lands past the neck and kills');
    place(b, { x: H, y: 0, angle: 0, L: BL });
    const hd = (hr(100) + radiusFor(BL)) * HIT_SCALE;
    place(w.player, { x: 0, y: -(hd + 0.4 * STEP), angle: Math.PI / 2, L: 100 });
    giveAbility(b, 'speed', 5);
    step(w, DT, NONE);
    const [death] = events(w, 'death');
    assert.equal(death?.snake, b);
    assert.equal(death.cause, 'bite');
    assert.ok(!has(w.player, 'speed'), 'the biter has no Super Speed');
    assert.equal(events(w, 'steal').length, 0);
  });
});

describe('a Simulated Player goes after Power-ups (spec 5)', () => {
  test('one in view to its side draws it, as it draws a Bot of its skill', () => {
    for (const skill of ['passive', 'easy', 'medium', 'good']) {
      const w = solo({ round: { powerUps: KINDS } });
      setPowerUps(w, [{ x: 0, y: 150, kind: 'speed' }]);
      w.player.brain = makeBrain(w, skill, { simulatedPlayer: true });
      w.player.brain.aim = 0;
      const ctl = botControl(w, w.player, DT, inGrace(w));
      close(ctl.angle, Math.PI / 2, 0.3, `${skill}: wants ${ctl.angle.toFixed(2)} rad`);
    }
  });
});
