// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.6: Head-ons, body hits (Bite or Bounce by Length), the Bite cut and its Remains, the Bite death
// below BITE_DEATH, Bite immunity, bounce side and direction, own body, the neck. Scenarios are laid out
// from the named constants, so they stay what they say they are when a number is retuned.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { step, inGrace, REMAINS } from '../src/logic/world.js';
import {
  radiusFor, headRadius, bodyLength, SP, BODY_BASE, BODY_PER_L, HEAD_SCALE, SPEED, BOOST_MULT, HIT_SCALE, HEAD_ON_TIE,
  NECK, BITE_DEATH, BITE_IMMUNE, BITE_IMMUNE_REACH, REMAINS_FRAC, REMAINS_VALUE, REMAINS_MAX_PIECES, REMAINS_JITTER,
  REMAINS_DEATH_MIN, MAGNET_SPEED,
} from '../src/logic/rules.js';
import { scene, place, placeAlong, run, bots, fixedBrain, events, remains, giveAbility, DT, NONE, deg } from './helpers.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);
const hr = (L) => radiusFor(L) * HEAD_SCALE;
const STEP = SPEED * DT; // how far a head moves in a step without Boost
const GRID = 2 * SP; // every second trail point is on the collision grid

describe('Head-on (spec 4.6)', () => {
  // The Player (Length La) and a Bot (Length Lb) driving at each other along the x axis; `gap` is how far
  // inside (negative: outside) the Head-on distance their heads are after one step.
  function headOn(La, Lb, gap = 0.5) {
    const w = scene();
    const B = bots(w)[0];
    const th = (hr(La) + hr(Lb)) * HIT_SCALE;
    place(w.player, { x: 0, y: 0, angle: 0, L: La });
    place(B, { x: th + 2 * STEP - gap, y: 0, angle: Math.PI, L: Lb });
    step(w, DT, NONE);
    return { w, A: w.player, B };
  }

  const T = HEAD_ON_TIE;
  for (const [La, Lb] of [[40, 40], [40, 40 + 0.8 * T], [40 + 0.8 * T, 40], [10, 10 + 0.98 * T], [200, 200 + 0.6 * T]]) {
    test(`Lengths within HEAD_ON_TIE (${La} and ${Lb}): both die`, () => {
      const { w, A, B } = headOn(La, Lb);
      assert.equal(A.alive, false);
      assert.equal(B.alive, false);
      const deaths = events(w, 'death');
      assert.equal(deaths.length, 2);
      assert.ok(deaths.every((e) => e.cause === 'headon'));
    });
  }

  for (const [La, Lb] of [[40, 40 + 1.2 * T], [40 + 1.2 * T, 40], [10, 10 + 30 * T], [100 + 30 * T, 100], [40 + 2 * T, 40]]) {
    test(`Lengths ${La} and ${Lb}: only the shorter dies`, () => {
      const { w, A, B } = headOn(La, Lb);
      const shorter = La < Lb ? A : B;
      const longer = La < Lb ? B : A;
      assert.equal(shorter.alive, false);
      assert.equal(longer.alive, true);
      assert.equal(longer.L, Math.max(La, Lb), 'the winner keeps its Length');
      const deaths = events(w, 'death');
      assert.equal(deaths.length, 1);
      assert.equal(deaths[0].snake, shorter);
      assert.equal(deaths[0].by, longer);
    });
  }

  test('heads just outside (head radius A + head radius B) × HIT_SCALE do not collide', () => {
    const { w, A, B } = headOn(40, 60, -0.5);
    assert.equal(A.alive, true);
    assert.equal(B.alive, true);
    assert.equal(w.events.length, 0);
  });

  test('collisions count during the start grace (spec 4.8)', () => {
    const { w, A } = headOn(10, 40);
    assert.equal(inGrace(w), true);
    assert.equal(A.alive, false);
  });
});

// A Bot lying along the x axis heading +x, its head at (H, 0), and the Player driving straight up into
// its body at x = 0 from just outside the hit distance. With H a multiple of GRID the body point under
// the Player after one step is one the collision check uses, at arc H + STEP from the Bot's head.
// abilities: { A, B }, each a list of the Power-up abilities (spec 4.10) that Snake has for the step.
function bodyHit({ AL, BL, H = 200, swap = false, x0 = 0, boost = false, abilities = {} }) {
  const w = scene();
  const bot = bots(w)[0];
  const [A, B] = swap ? [bot, w.player] : [w.player, bot];
  const hd = (hr(AL) + radiusFor(BL)) * HIT_SCALE;
  place(B, { x: H, y: 0, angle: 0, L: BL });
  place(A, { x: x0, y: -(hd + 0.4 * STEP), angle: Math.PI / 2, L: AL });
  if (swap) bot.brain = fixedBrain({ boostUntil: boost ? Infinity : 0 });
  for (const k of abilities.A ?? []) giveAbility(A, k, Infinity);
  for (const k of abilities.B ?? []) giveAbility(B, k, Infinity);
  const remainsBefore = remains(w).length;
  step(w, DT, { angle: null, boost });
  return { w, A, B, hd, remainsBefore };
}

// Remains dropped in the last step, counting the ones eaten at once.
function droppedNow(w) {
  const left = remains(w);
  const eaten = events(w, 'eat').filter((e) => e.kind === REMAINS).length;
  return { count: left.length + eaten, left };
}

// Spec 4.5: what a loss of `lost` Length drops.
const expectDrop = (lost) => {
  const total = REMAINS_FRAC * lost;
  const count = Math.max(1, Math.min(REMAINS_MAX_PIECES, Math.round(total / REMAINS_VALUE)));
  const worth = Math.max(REMAINS_VALUE * count, Math.ceil(total));
  return { count, worth, minValue: Math.floor(worth / count), maxValue: Math.ceil(worth / count) };
};

describe('body hits: size decides (spec 4.6)', () => {
  for (const [AL, BL] of [[41, 40], [40.01, 40], [100, 40], [11, 10]]) {
    test(`a strictly longer head Bites (${AL} into ${BL})`, () => {
      const { w, A, B } = bodyHit({ AL, BL, H: BL >= 40 ? 200 : 96 });
      const bites = events(w, 'bite');
      assert.equal(bites.length, 1, 'one Bite');
      assert.equal(bites[0].by, A);
      assert.equal(bites[0].snake, B);
      assert.ok(B.L < BL, 'the bitten Snake is shorter');
      assert.equal(events(w, 'bounce').length, 0);
      assert.equal(A.alive, true);
      assert.equal(B.alive, true);
    });
  }

  for (const [AL, BL] of [[40, 40], [39, 40], [10, 40], [149, 150], [10, 250]]) {
    test(`a head that is not longer Bounces and nobody is hurt (${AL} into ${BL})`, () => {
      const { w, A, B, hd } = bodyHit({ AL, BL });
      assert.equal(events(w, 'bite').length, 0);
      const b = events(w, 'bounce');
      assert.equal(b.length, 1);
      assert.equal(b[0].snake, A);
      assert.equal(b[0].by, B, 'the puff knows whose color it is');
      assert.equal(B.L, BL);
      assert.equal(A.L, AL);
      assert.ok(A.alive && B.alive);
      // Pushed back out to just outside the hit distance, on the side it came from.
      assert.ok(A.y < 0, 'still on its own side');
      const d = Math.hypot(A.x - 0, A.y - 0);
      assert.ok(d >= hd - 1e-6 && d <= hd + 2, `pushed to ${d.toFixed(2)} from the body point, hit distance ${hd.toFixed(2)}`);
      // It hit straight on, so nothing of its heading is left but along the body: it slides toward the tail.
      assert.ok(Math.abs(Math.sin(A.angle)) < 1e-9, `sliding along the body after the Bounce (angle ${A.angle.toFixed(2)})`);
      assert.ok(Math.cos(A.angle) < 0, 'toward the tail');
    });
  }

  test('a Bot Bites the Player by the same rule', () => {
    const { w, A, B } = bodyHit({ AL: 41, BL: 40, swap: true });
    assert.equal(events(w, 'bite').length, 1);
    assert.equal(events(w, 'bite')[0].snake, B);
    assert.ok(B.isPlayer && B.L < 40);
    assert.ok(!A.isPlayer);
  });

  test('a Bot Bounces off the Player by the same rule', () => {
    const { w, A, B } = bodyHit({ AL: 40, BL: 40, swap: true });
    assert.equal(events(w, 'bounce').length, 1);
    assert.equal(B.L, 40);
    assert.ok(A.y < 0);
  });

  test('a body hit needs the head closer than (its head radius + the body\'s radius) × HIT_SCALE', () => {
    // From 1.4 steps outside, one step leaves it 0.4 of a step outside: no hit. The next is inside.
    const w = scene();
    const B = bots(w)[0];
    const hd = (hr(10) + radiusFor(40)) * HIT_SCALE;
    place(B, { x: 200, y: 0, angle: 0, L: 40 });
    place(w.player, { x: 0, y: -(hd + 1.4 * STEP), angle: Math.PI / 2, L: 10 });
    step(w, DT, NONE);
    assert.equal(w.events.length, 0);
    step(w, DT, NONE);
    assert.equal(events(w, 'bounce').length, 1, 'the next step is inside');
  });
});

describe('Super Bite and Super Scales change what a body hit does (spec 4.10)', () => {
  const bit = (w, A, B) => events(w, 'bite').length === 1 && events(w, 'bite')[0].by === A && B.L < B.startL;
  const bounced = (w, A, B) => events(w, 'bite').length === 0 && events(w, 'bounce').length === 1 && events(w, 'bounce')[0].snake === A && B.L === B.startL;
  // [hitter's Length, body's Length, hitter's abilities, body's abilities, what happens], and each with the Bot hitting.
  const cases = [
    [40, 100, ['bite'], [], 'Bites', 'a shorter head with Super Bite Bites a longer body'],
    [40, 40, ['bite'], [], 'Bites', 'a head exactly as long, with Super Bite, Bites'],
    [100, 40, [], ['scales'], 'Bounces', 'a longer head Bounces off a body in Super Scales'],
    [40, 100, ['bite'], ['scales'], 'Bounces', 'Super Scales stop Super Bite'],
    [100, 40, ['bite'], ['scales'], 'Bounces', 'Super Scales stop a longer head with Super Bite'],
    [40, 100, ['scales'], [], 'Bounces', 'Super Scales on the hitter don\'t help it Bite'],
  ];
  for (const [AL, BL, a, b, what, name] of cases) {
    for (const swap of [false, true]) {
      test(`${name} (${AL} into ${BL}, ${swap ? 'a Bot hitting the Player' : 'the Player hitting a Bot'})`, () => {
        const { w, A, B } = bodyHit({ AL, BL, swap, abilities: { A: a, B: b } });
        B.startL = BL;
        assert.ok(what === 'Bites' ? bit(w, A, B) : bounced(w, A, B), what);
        assert.ok(A.alive && B.alive);
      });
    }
  }

  test('Super Bite goes on after a Bite: it can Bite again while it lasts', () => {
    const { w, A } = bodyHit({ AL: 40, BL: 100, abilities: { A: ['bite'] } });
    assert.equal(events(w, 'bite').length, 1);
    assert.ok(A.abilities.bite > 0, 'still has Super Bite');
  });

  // Neither changes a Head-on: the longer Snake still wins, whatever either has.
  for (const [a, b] of [[['bite'], []], [[], ['scales']], [['bite', 'scales'], []], [[], ['bite', 'scales']]]) {
    test(`a Head-on still goes to the longer Snake (the shorter with ${a.join(' and ') || 'nothing'}, the longer with ${b.join(' and ') || 'nothing'})`, () => {
      const w = scene();
      const B = bots(w)[0];
      const [La, Lb] = [40, 40 + 2 * HEAD_ON_TIE];
      const th = (hr(La) + hr(Lb)) * HIT_SCALE;
      place(w.player, { x: 0, y: 0, angle: 0, L: La });
      place(B, { x: th + 2 * STEP - 0.5, y: 0, angle: Math.PI, L: Lb });
      for (const k of a) giveAbility(w.player, k, Infinity);
      for (const k of b) giveAbility(B, k, Infinity);
      step(w, DT, NONE);
      assert.equal(w.player.alive, false, 'the shorter dies');
      assert.equal(B.alive, true, 'the longer lives');
    });
  }
});

describe('the Bite cut and its Remains (spec 4.5, 4.6)', () => {
  for (const H of [200, 296, 120]) {
    test(`the bitten Snake is cut where it was hit and the cut-off part becomes Remains (hit ${H + STEP} behind its head)`, () => {
      const BL = 50;
      const { w, A, B } = bodyHit({ AL: 60, BL, H });
      const cutArc = H + STEP; // from the Bot's head to the point under the Player's head
      const expectL = (cutArc - BODY_BASE) / BODY_PER_L;
      // The cut lands on a trail point, within SP of the point under the head.
      assert.ok(Math.abs(B.L - expectL) <= SP / BODY_PER_L + 1e-9, `Length after the Bite ${B.L}, expected about ${expectL}`);
      const lost = BL - B.L;
      close(events(w, 'bite')[0].lost, lost, 1e-9);
      // The body now ends at the cut.
      const t = B.trail;
      assert.ok(t.n <= Math.ceil(bodyLength(B.L) / SP) + 1, 'trail cut to the new body length');
      assert.ok(Math.abs(t.x(t.n - 1) - 0) <= GRID, `tail at x=${t.x(t.n - 1)}, the cut was at x=0`);
      // REMAINS_FRAC of the lost Length, as integral pieces worth at least REMAINS_VALUE.
      const e = expectDrop(lost);
      const { count, left } = droppedNow(w);
      assert.equal(count, e.count, `${count} pieces, expected ${e.count}`);
      for (const f of left) assert.ok(Number.isInteger(f.v) && f.v >= e.minValue && f.v <= e.maxValue);
      close(A.L - 60 + left.reduce((a, f) => a + f.v, 0), e.worth, 1e-9, 'eaten + left = what was dropped');
      // Spread along the cut-off part (out to the tail's trail point), jittered by up to REMAINS_JITTER × the
      // radius, maybe pulled once by the magnet.
      const tail = H - SP * (Math.ceil(bodyLength(BL) / SP) + 1);
      const slack = REMAINS_JITTER * radiusFor(BL) + MAGNET_SPEED * DT + 1e-6;
      for (const f of left) {
        assert.ok(f.x <= 0 + slack && f.x >= tail - slack, `a piece at x=${f.x.toFixed(1)}, outside the cut-off part ${tail}..0`);
        assert.ok(Math.abs(f.y) <= slack);
      }
    });
  }

  // The Length a hit with the Bot's head at H (a multiple of GRID) leaves. H_DIES and H_LIVES put the hit
  // on the grid points leaving just under BITE_DEATH, and the nearest leaving at least that much.
  const leftAfter = (H) => (H + STEP - BODY_BASE) / BODY_PER_L;
  const atDeath = (BODY_BASE + BODY_PER_L * BITE_DEATH - STEP) / GRID;
  const H_DIES = GRID * (Math.ceil(atDeath) - 1);
  const H_LIVES = GRID * Math.ceil(atDeath);

  test('a small Bite drops one piece worth REMAINS_VALUE even when that exceeds the lost Length', () => {
    // The victim is a little longer than what the hit leaves, so the Bite takes REMAINS_VALUE / 8. The hit is
    // well past where a Bite would kill.
    const H = H_LIVES + 6 * GRID;
    const BL = leftAfter(H) + REMAINS_VALUE / 8;
    const AL = BL + 10;
    const { w, A, B } = bodyHit({ AL, BL, H });
    const [bite] = events(w, 'bite');
    assert.ok(bite && bite.lost > 0 && bite.lost < REMAINS_VALUE, `lost ${bite?.lost}`);
    assert.equal(B.alive, true);
    const { count, left } = droppedNow(w);
    assert.equal(count, 1);
    assert.equal(A.L - AL + left.reduce((sum, f) => sum + f.v, 0), REMAINS_VALUE);
  });

  test('a Bite that would leave less than BITE_DEATH Length kills, dropping Remains for the whole Length', () => {
    assert.ok(leftAfter(H_DIES) > 0 && leftAfter(H_DIES) < BITE_DEATH, `${leftAfter(H_DIES)} would remain`);
    const { w, A, B } = bodyHit({ AL: 41, BL: 40, H: H_DIES });
    assert.equal(B.alive, false);
    const d = events(w, 'death');
    assert.equal(d.length, 1);
    assert.equal(d[0].snake, B);
    assert.equal(d[0].cause, 'bite');
    assert.equal(d[0].by, A);
    const e = expectDrop(Math.max(40, REMAINS_DEATH_MIN));
    assert.equal(droppedNow(w).count, e.count);
  });

  test('a Bite leaving BITE_DEATH or more is survived', () => {
    assert.ok(leftAfter(H_LIVES) >= BITE_DEATH, `${leftAfter(H_LIVES)} would remain`);
    const { B } = bodyHit({ AL: 41, BL: 40, H: H_LIVES });
    assert.equal(B.alive, true);
    assert.ok(B.L >= BITE_DEATH && B.L < BITE_DEATH + GRID / BODY_PER_L, `Length ${B.L}`);
  });
});

describe('several hits on one Snake in the same step (spec 4.6)', () => {
  // A Length-50 Bot lies along the x axis heading +x with its head at (300, 0). The Player and a second
  // Bot, both Length 70, drive up into its body in the same step, one at x = 200 (near its head) and
  // one at x = 0 (near its tail). The Player's hit is resolved first.
  function twoBites(playerX, otherX, otherL = 70) {
    const w = scene({ bots: [{ skill: 'passive', count: 2, length: [40, 40] }] });
    const [V, O] = bots(w);
    place(V, { x: 300, y: 0, angle: 0, L: 50 });
    place(w.player, { x: playerX, y: -12, angle: Math.PI / 2, L: 70 });
    place(O, { x: otherX, y: -12, angle: Math.PI / 2, L: otherL });
    step(w, DT, NONE);
    return { w, V, P: w.player, O };
  }

  test('near the head first: the hit on the part already cut off counts for nothing', () => {
    const { w, V, P, O } = twoBites(200, 0);
    const bites = events(w, 'bite');
    assert.equal(bites.length, 1, 'one Bite');
    assert.equal(bites[0].by, P);
    assert.ok(bites[0].lost > 0);
    assert.equal(events(w, 'bounce').length, 0, 'no Bounce off the part that is gone');
    assert.ok(V.alive);
    close(V.L, 50 - bites[0].lost, 1e-9);
    assert.ok(V.L < 50, `Length ${V.L} grew`);
    assert.equal(droppedNow(w).count, expectDrop(bites[0].lost).count, 'Remains for the one Bite only');
    assert.equal(O.immune.has(V.id), false, 'no immunity from a hit that took nothing');
    assert.ok(P.immune.has(V.id));
  });

  test('a shorter Snake does not Bounce off the part already cut off', () => {
    // The second Bot is Length 5: shorter than what's left of the bitten Bot (about 7), so on its own it Bounces.
    const alone = twoBites(1000, 0, 5); // the Player is far away: no Bite
    assert.equal(events(alone.w, 'bounce').length, 1, 'without the Bite it Bounces');
    const { w, V, P, O } = twoBites(200, 0, 5);
    assert.equal(events(w, 'bite').length, 1);
    assert.equal(events(w, 'bite')[0].by, P);
    assert.ok(O.L < V.L, `Lengths ${O.L}, ${V.L}`);
    assert.equal(events(w, 'bounce').length, 0, 'no Bounce');
    close(O.x, 0, 1e-9, 'not pushed sideways');
    close(O.angle, Math.PI / 2, 1e-9, 'not turned');
  });

  test('near the tail first: both Bites count, each taking only what was still there', () => {
    const { w, V, P, O } = twoBites(0, 200);
    const bites = events(w, 'bite');
    assert.equal(bites.length, 2, 'two Bites');
    assert.equal(bites[0].by, P);
    assert.equal(bites[1].by, O);
    assert.ok(bites.every((e) => e.lost > 0), `losses ${bites.map((e) => e.lost)}`);
    close(V.L, 50 - bites[0].lost - bites[1].lost, 1e-9);
    // The second cut is the one near the head, 100 + STEP behind it.
    const expectL = (100 + STEP - BODY_BASE) / BODY_PER_L;
    assert.ok(Math.abs(V.L - expectL) <= SP / BODY_PER_L + 1e-9, `Length ${V.L}, expected about ${expectL}`);
    const dropped = expectDrop(bites[0].lost).count + expectDrop(bites[1].lost).count;
    assert.equal(droppedNow(w).count, dropped, 'Remains for each Bite');
  });
});

describe('a hit at the end of the tail (spec 4.6)', () => {
  // The trail runs a few units past the end of the body. A Bot of Length TAIL_L (about 50) lies along the x
  // axis heading +x with its head at (300, 0); its body length is a multiple of GRID, so its body ends on a
  // grid point, at x = END. A Length-70 Player drives up into it.
  const TAIL_L = (GRID * Math.round((BODY_BASE + BODY_PER_L * 50) / GRID) - BODY_BASE) / BODY_PER_L;
  const END = 300 - bodyLength(TAIL_L);
  function tailHit(x) {
    const w = scene({ bots: [{ skill: 'passive', count: 1, length: [40, 40] }] });
    const [V] = bots(w);
    place(V, { x: 300, y: 0, angle: 0, L: TAIL_L });
    place(w.player, { x, y: -12, angle: Math.PI / 2, L: 70 });
    step(w, DT, NONE);
    return { w, V, P: w.player };
  }

  test('a cut at or past the end of the body is no Bite: the hit counts for nothing', () => {
    const { w, V, P } = tailHit(END);
    assert.equal(events(w, 'bite').length, 0, 'no Bite');
    assert.equal(events(w, 'bounce').length, 0, 'no Bounce');
    assert.equal(V.L, TAIL_L, 'the Bot is not longer');
    assert.equal(droppedNow(w).count, 0, 'no Remains');
    assert.equal(P.immune.has(V.id), false, 'no immunity');
  });

  test('just inside the end it is still a Bite', () => {
    const { w, V } = tailHit(END + GRID + STEP); // past the grid point nearest the end, after the Bot's step
    const bites = events(w, 'bite');
    assert.equal(bites.length, 1);
    assert.ok(bites[0].lost > 0 && V.L < TAIL_L, `lost ${bites[0].lost}`);
  });
});

describe('Bite immunity (spec 4.6)', () => {
  test('after a Bite the biter passes over the body near the cut', () => {
    const { w, A, B } = bodyHit({ AL: 41, BL: 40, H: 200 });
    assert.equal(events(w, 'bite').length, 1);
    const L1 = B.L;
    // The Player drives on across the rest of the body (≈ 30 units: 12 steps, 0.2 s).
    let hits = 0;
    run(w, 20, NONE, (ww) => {
      hits += events(ww, 'bite').length + events(ww, 'bounce').length;
    });
    assert.equal(hits, 0, 'no second Bite and no Bounce while crossing');
    assert.equal(B.L, L1);
    assert.ok(A.y > 20, 'it got across');
  });

  // A Bite cuts the body exactly at the body point (0, 0): the biter drives up into a body lying along the x
  // axis, its head right below that point. (In the step, the bitten Snake moves on and adds a trail point at
  // its head, so the points on the grid, every second one, are then x = 200, 192, …, 8, 0, −8, ….) The bitten Snake then moves on, and its tail end leaves the cut
  // behind. To probe the immunity later, lay that Snake down again along the x axis (place() leaves the
  // biter's immunity alone), still shorter than the biter, with a body point exactly dd from the cut. The
  // biter, moved by hand, ends its next move right below that point and inside the hit distance by 1, close
  // enough to touch only that point: the next ones are 2 × SP away on the grid. Returns the biter's Bites,
  // the hit distance and the immunity's reach.
  const CUT_X = 0;
  function immunityProbe(t, dd) {
    const { w, A, B } = bodyHit({ AL: 41, BL: 40, H: 200, x0: CUT_X });
    assert.equal(events(w, 'bite').length, 1);
    const tBite = w.t;
    // Out of the way while time passes.
    A.x = -400;
    A.y = -600;
    A.angle = Math.PI;
    while (w.t < tBite + t - 1e-9) step(w, DT, NONE);
    const L = A.L - 3;
    const hd = (headRadius(A) + radiusFor(L)) * HIT_SCALE;
    const reach = BITE_IMMUNE_REACH * hd;
    // The probed point is laid as trail point 21, and becomes point 22 (on the grid) once the step adds a point
    // at the head: well behind the neck, and well before the tail.
    const x = CUT_X + dd;
    place(B, { x: x + SP * 22, y: 0, angle: 0, L });
    A.x = x;
    A.y = -(hd - 1) - SPEED * DT;
    A.angle = Math.PI / 2;
    step(w, DT, NONE);
    return { bites: events(w, 'bite').filter((e) => e.by === A).length, hd, reach };
  }

  test('the immunity lasts BITE_IMMUNE', () => {
    const step3 = 3 * DT;
    assert.equal(immunityProbe(BITE_IMMUNE - step3, 0).bites, 0, 'still passing over the cut just before');
    assert.equal(immunityProbe(BITE_IMMUNE + step3, 0).bites, 1, 'Bites there again just after');
  });

  test('the immunity reaches BITE_IMMUNE_REACH × the hit distance from the cut, and no further', () => {
    const { reach } = immunityProbe(DT, 0);
    for (const side of [-1, 1]) {
      const where = side < 0 ? 'toward the tail' : 'toward the head';
      assert.equal(immunityProbe(DT, side * (reach - SP)).bites, 0, `just inside the reach, ${where}: passed over`);
      assert.equal(immunityProbe(DT, side * (reach + SP)).bites, 1, `just past the reach, ${where}: a Bite`);
    }
    assert.equal(immunityProbe(DT, 0).bites, 0, 'on the cut: passed over');
  });

  test('a head that nips one part of a Snake and crosses another part soon after Bites it again', () => {
    // The Bot (Length 40) is bent in a hairpin: head at (0, 0) heading +x, body back along y = 0 to x = −150,
    // round a half circle, and back along y = D toward its tail. The Player (Length 80) Boosts straight down
    // at x = −100: it crosses the tail leg first, then the middle of the body. D puts every point the head
    // touches on the middle leg more than the reach from the first cut.
    const w = scene();
    const B = bots(w)[0];
    const hd = (radiusFor(80) * HEAD_SCALE + radiusFor(40)) * HIT_SCALE;
    const D = (BITE_IMMUNE_REACH + 2) * hd;
    const rr = D / 2;
    const bend = 150 + Math.PI * rr;
    const path = (d) => {
      if (d <= 150) return [-d, 0];
      if (d <= bend) {
        const a = (d - 150) / rr;
        return [-150 - rr * Math.sin(a), rr - rr * Math.cos(a)];
      }
      return [-150 + (d - bend), D];
    };
    placeAlong(B, { L: 40, path, angle: 0 });
    assert.ok(B.trail.x(B.trail.n - 1) > -100 + hd, 'the tail leg reaches past where the Player crosses');
    place(w.player, { x: -100, y: D + 40, angle: deg(-90), L: 80 });
    const bites = [];
    run(w, Math.ceil((D + 80) / (SPEED * BOOST_MULT * DT)), { angle: deg(-90), boost: true }, (ww) => {
      for (const e of events(ww, 'bite')) bites.push({ y: ww.player.y, lost: e.lost });
    });
    assert.ok(w.player.boosting, 'Boosting all the way across');
    assert.equal(bites.length, 2, `Bites at ${JSON.stringify(bites)}`);
    assert.ok(bites[0].y > D / 2, 'the first on the tail leg');
    assert.ok(bites[1].y < D / 2, 'the second on the middle of the body');
    // A nibble at the cut takes less than the 2 × SP of body between two grid points.
    assert.ok(bites.every((b) => b.lost > (2 * SP) / BODY_PER_L), 'two real Bites, no nibbles');
  });

  test('the immunity holds only while the biter is still longer', () => {
    const { w, A, B } = bodyHit({ AL: 41, BL: 40, H: 200 });
    assert.equal(events(w, 'bite').length, 1);
    B.L = A.L + 5; // the bitten Snake is suddenly the longer one (say it ate)
    const L1 = B.L;
    step(w, DT, NONE);
    assert.equal(events(w, 'bite').length, 0);
    assert.equal(events(w, 'bounce').length, 1, 'within BITE_IMMUNE, but no longer longer: it Bounces');
    assert.equal(B.L, L1);
    assert.ok(A.y < 0);
  });

  test('a Bounce gives no immunity: a head steering back in Bounces again and slides along', () => {
    const w = scene();
    const B = bots(w)[0];
    place(B, { x: 700, y: 0, angle: 0, L: 150 });
    const hd = (hr(10) + radiusFor(150)) * HIT_SCALE;
    place(w.player, { x: 0, y: -(hd + 0.4 * STEP), angle: Math.PI / 2, L: 10 });
    let bounces = 0;
    run(w, 90, { angle: Math.PI / 2, boost: false }, (ww) => {
      bounces += events(ww, 'bounce').length;
      assert.ok(ww.player.y < 0, 'never across');
    });
    assert.ok(bounces >= 3, `${bounces} Bounces`);
    assert.ok(Math.abs(w.player.x) > 20, 'it slid along the body');
    assert.equal(B.L, 150);
  });

  test('squeezed between two longer bodies, a Bounce off one never pushes the head across the other', () => {
    // Two Length 150 bodies side by side along y = 0 and y = -gap (heads far apart, going opposite ways),
    // closer than the push out of a Bounce.
    const w = scene({ bots: [{ skill: 'passive', count: 2, length: [40, 40] }] });
    const [B, C] = bots(w);
    const hd = (hr(10) + radiusFor(150)) * HIT_SCALE;
    const gap = hd * 0.8;
    place(B, { x: 700, y: 0, angle: 0, L: 150 });
    place(C, { x: -700, y: -gap, angle: Math.PI, L: 150 });
    place(w.player, { x: 0, y: -gap * 0.4, angle: deg(80), L: 10 });
    let bounces = 0;
    run(w, 30, { angle: deg(80), boost: true }, (ww) => {
      bounces += events(ww, 'bounce').length;
      assert.ok(ww.player.y < 0 && ww.player.y > -gap, `between the bodies (y = ${ww.player.y.toFixed(2)})`);
    });
    assert.ok(bounces >= 1, `${bounces} Bounces`);
  });

  test('a head driving straight onto the end of a tail turns a quarter turn, not round', () => {
    // B heads +x; A comes up behind its tail end, heading +x, straight at it.
    const w = scene();
    const B = bots(w)[0];
    place(B, { x: 400, y: 0, angle: 0, L: 40 });
    const tail = (B.trail.n - 1) & ~1; // the last point on the collision grid (every second point)
    const hd = (hr(10) + radiusFor(40)) * HIT_SCALE;
    place(w.player, { x: B.trail.x(tail) - hd + SP, y: 0, angle: 0, L: 10 }); // inside: the tail end moves on by up to a trail point in the step
    step(w, DT, NONE);
    assert.equal(events(w, 'bounce').length, 1);
    assert.ok(Math.abs(Math.cos(w.player.angle)) < 1e-6, `turned a quarter (angle ${w.player.angle.toFixed(3)})`);
  });

  for (const a of [30, 60, 80, 100, 120, 150]) {
    test(`a Bounce at ${a}° keeps the heading's part along the body and turns at most 90°, like the wall`, () => {
      // B's body lies along y = 0, heading +x; A comes in from below at angle `a` to the body.
      const w = scene();
      const B = bots(w)[0];
      place(B, { x: 400, y: 0, angle: 0, L: 150 });
      const hd = (hr(10) + radiusFor(150)) * HIT_SCALE;
      place(w.player, { x: 0, y: -(hd + 0.4 * STEP), angle: deg(a), L: 10 });
      const before = w.player.angle;
      step(w, DT, NONE);
      assert.equal(events(w, 'bounce').length, 1);
      const after = w.player.angle;
      assert.ok(Math.abs(Math.sin(after)) < 1e-9, `sliding along the body (angle ${after.toFixed(3)})`);
      assert.equal(Math.sign(Math.cos(after)), Math.sign(Math.cos(before)), 'the way it was already going');
      const turn = Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before)));
      assert.ok(turn <= Math.PI / 2 + 1e-9, `turned ${((turn * 180) / Math.PI).toFixed(1)}°`);
    });
  }
});

describe('Bounce side (spec 4.6)', () => {
  // The head starts a step just short of the body's center line and its move takes it across: the
  // side it came from is where the step began, so it must end the step there.
  const cases = [
    { name: 'Boosting straight across', y0: -2, x0: 0, angle: deg(90), boost: true },
    { name: 'straight across', y0: -1, x0: 0, angle: deg(90), boost: false },
    { name: 'Boosting across between body points', y0: -2, x0: 1.7, angle: deg(90), boost: true },
    { name: 'Boosting across at 60°', y0: -1, x0: 0, angle: deg(60), boost: true },
    { name: 'Boosting across at 120°', y0: -1, x0: 0, angle: deg(120), boost: true },
    { name: 'Boosting across at 20°', y0: -0.5, x0: 0, angle: deg(20), boost: true },
  ];
  for (const c of cases) {
    for (const [AL, BL] of [[10, 150], [40, 40]]) {
      test(`a head that crossed the center line during the step is pushed back to its own side (${c.name}, ${AL} into ${BL})`, () => {
        const w = scene();
        const B = bots(w)[0];
        place(B, { x: 200, y: 0, angle: 0, L: BL });
        place(w.player, { x: c.x0, y: c.y0, angle: c.angle, L: AL });
        step(w, DT, { angle: null, boost: c.boost });
        assert.equal(events(w, 'bounce').length, 1);
        assert.ok(w.player.y < 0, `ended at y=${w.player.y.toFixed(2)}, across the body`);
        // Straight across, it turns to slide along the body. (At an angle, the code slides along the
        // nearest body point it checks, which can leave the head still angled in a little: it then Bounces
        // again next step. So only the side is checked.)
        if (c.angle === deg(90)) assert.ok(Math.abs(Math.sin(w.player.angle)) <= 1e-9, 'sliding along the body');
      });
    }
  }
});

describe('own body and neck (spec 4.6)', () => {
  test('a Snake\'s own body is always harmless', () => {
    const w = scene();
    w.snakes = [w.player];
    place(w.player, { x: 0, y: 0, angle: 0, L: 60 });
    const p = w.player;
    let overlapped = false;
    run(w, 240, (ww) => ({ angle: ww.player.angle + 1, boost: false }), (ww) => {
      assert.equal(ww.events.length, 0, `event ${ww.events[0]?.type}`);
      const reach = (hr(60) + radiusFor(60)) * HIT_SCALE;
      for (let i = 10; i < p.trail.n; i++) {
        if (Math.hypot(p.x - p.trail.x(i), p.y - p.trail.y(i)) < reach) overlapped = true;
      }
    });
    assert.ok(overlapped, 'the scenario did put the head on its own body');
    assert.equal(p.alive, true);
    assert.equal(p.L, 60);
  });

  // The Player (Length 10) driving beside a Length 250 Bot, both heading +x, the Player's head `back`
  // behind the Bot's head and SIDE to the side, just inside the body-hit distance of the trail points beside
  // it. At NEAR its head is outside the Head-on distance, and every trail point within the body-hit distance
  // is inside the neck: [NEAR_MIN, NEAR_MAX] is where both hold.
  const HEAD_ON = (hr(10) + hr(250)) * HIT_SCALE;
  const BODY_HIT = (hr(10) + radiusFor(250)) * HIT_SCALE;
  const SIDE = BODY_HIT - 0.25;
  const NECK_END = NECK * hr(250);
  const NEAR_MIN = Math.sqrt(Math.max(0, HEAD_ON ** 2 - SIDE ** 2));
  const NEAR_MAX = NECK_END - Math.sqrt(BODY_HIT ** 2 - SIDE ** 2);
  const NEAR = (NEAR_MIN + NEAR_MAX) / 2;
  function beside(back, side = SIDE) {
    const w = scene();
    const B = bots(w)[0];
    place(B, { x: 100, y: 0, angle: 0, L: 250 });
    place(w.player, { x: 100 - back, y: -side, angle: 0, L: 10 });
    return { w, B, A: w.player };
  }

  test('trail points within NECK × head radius of the head are not body: only a Head-on can happen there', () => {
    assert.ok(NEAR_MIN < NEAR_MAX, `a spot beside the neck and outside the Head-on distance exists (${NEAR_MIN}..${NEAR_MAX})`);
    const { w, A, B } = beside(NEAR);
    let n = 0;
    run(w, 30, NONE, (ww) => {
      n += ww.events.length;
    });
    assert.equal(n, 0);
    assert.equal(A.y, -SIDE, 'not pushed');
    assert.ok(A.alive && B.alive);
  });

  test('(control) further back along the body, past the neck, it Bounces', () => {
    // Close enough to the side that the trail points in reach span a little more than GRID along the body,
    // so at least one grid point is in reach, all of them just past the neck.
    const reach = GRID / 2 + 1;
    const back = NECK_END + reach + 1;
    const side = Math.sqrt(BODY_HIT ** 2 - reach ** 2);
    assert.ok(Math.hypot(back, side) > HEAD_ON, 'outside the Head-on distance');
    const { w } = beside(back, side);
    step(w, DT, NONE);
    assert.equal(events(w, 'bounce').length, 1);
  });
});
