// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The crossing recorder (spec 14, Diagnostics mode; issue 200): it catches a head that crossed another Snake's body
// with no Bite between them, and only that, and a Round it records replays exactly.
//
// A crossing the rules allow can't be played (that is the bug the recorder hunts), so the catches are made by moving a
// head across a body by hand between headsBefore and findCrossings, as a broken step would.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, start, step } from '../src/logic/world.js';
import { roundSettings } from '../src/logic/rounds.js';
import { headsBefore, findCrossings, createRecorder, replay, keepRecord, loadRecords, KEEP } from '../src/logic/crossings.js';
import { scene, place, placeAlong, bots, events, table, DT, NONE, deg } from './helpers.js';
import { bodyLength, SIM_DT, BOOST_MAX, SP } from '../src/logic/rules.js';

// The Player (Length PL) below the middle of a Bot's body (Length BL), which lies along the x axis heading +x, both
// standing still between steps. dx: where P is from the middle of the body, which is a trail point; the default
// puts it between two. Returns the world and the two.
function across(PL, BL, dx = 1) {
  const w = scene();
  const B = bots(w)[0];
  const P = w.player;
  place(B, { x: 0, y: 0, angle: 0, L: BL });
  place(P, { x: -bodyLength(BL) / 2 + dx, y: -40, angle: Math.PI / 2, L: PL });
  return { w, P, B };
}

// Moves P's head from below the body to above it with nothing happening, as a step that missed the hit would: a
// step that moves nothing near the body, then the jump.
function jumpOver(w, P) {
  step(w, DT, NONE);
  const before = headsBefore(w);
  w.events.length = 0;
  P.y = 40;
  return findCrossings(w, before);
}

describe('the crossing recorder (spec 14, issue 200)', () => {
  test('catches a longer head crossing a body with no Bite, and a shorter head passing through', () => {
    for (const [PL, BL, kind] of [[100, 40, 'missed-bite'], [40, 100, 'pass-through'], [60, 60, 'pass-through']]) {
      const { w, P, B } = across(PL, BL);
      const found = jumpOver(w, P);
      assert.equal(found.length, 1, `${PL} over ${BL}: one catch`);
      assert.equal(found[0].A, P);
      assert.equal(found[0].B, B);
      assert.equal(found[0].kind, kind);
    }
    // Straight through a trail point, between two segments, is one crossing too.
    const { w, P } = across(100, 40, 0);
    assert.equal(jumpOver(w, P).length, 1, 'through a trail point');
  });

  test('catches nothing when a head only touches a bend in a body', () => {
    // The Bot's body bends at a trail point into a V opening upward; the Player's head slides along the line through
    // the bend's point, from one side of the V to the other, touching the body there without crossing it.
    const w = scene();
    const B = bots(w)[0];
    const P = w.player;
    const M = SP * 30; // the bend, at a trail point
    placeAlong(B, { L: 60, path: (d) => [-d, Math.abs(d - M) * 0.5], angle: 0 });
    place(P, { x: 600, y: 600, angle: 0, L: 100 }); // out of the way for the step that builds the body grid
    step(w, DT, NONE);
    let k = 0; // the bend: the lowest trail point
    for (let i = 1; i < B.trail.n; i++) if (B.trail.y(i) < B.trail.y(k)) k = i;
    const bend = [B.trail.x(k), B.trail.y(k)];
    P.x = bend[0] - 20;
    P.y = bend[1];
    const before = headsBefore(w);
    w.events.length = 0;
    P.x = bend[0] + 20;
    assert.deepEqual(findCrossings(w, before), []);
  });

  test('catches nothing when the crossing came with a Bite, or a head stays on its side', () => {
    // A longer Player driven across the Bot's body: it Bites, then passes over the cut (spec 4.6). Boosting in at
    // 45°, it catches up with the front part just after cutting it, and passes over that too while immune.
    for (const [a, boost] of [[90, false], [45, true]]) {
      const { w, P } = across(100, 40);
      place(P, { x: P.x - 40 / Math.tan(deg(a)), y: P.y, angle: deg(a), L: 100 });
      let bites = 0;
      for (let k = 0; k < 60; k++) {
        const before = headsBefore(w);
        P.boostBudget = BOOST_MAX;
        step(w, DT, { angle: deg(a), boost });
        bites += events(w, 'bite').length;
        assert.deepEqual(findCrossings(w, before), [], `${a}°${boost ? ' Boosting' : ''}, step ${k}`);
      }
      assert.ok(bites >= 1 && P.y > 40, `${a}°: it Bit (${bites}) and came out above the body`);
    }
    // A shorter Player driven into a body bounces off it.
    {
      const { w, P } = across(40, 100);
      let bounces = 0;
      for (let k = 0; k < 60; k++) {
        const before = headsBefore(w);
        step(w, DT, { angle: Math.PI / 2, boost: false });
        bounces += events(w, 'bounce').length;
        assert.deepEqual(findCrossings(w, before), [], `step ${k}`);
      }
      assert.ok(bounces >= 1 && P.y < 0, `it bounced (${bounces}) and stayed below`);
    }
  });

  test('keeps a catch with both Snakes, and replays a recorded Round step for step', () => {
    // A real Round, steered by a made-up hand: turns, a still finger, no finger, Boost.
    const round = roundSettings(table, 9);
    const seed = 4242;
    const w = createWorld(round, seed);
    start(w);
    const rec = createRecorder({ round, seed, n: 9, version: 'test', sim: null });
    let caught = null;
    const steps = Math.round(20 / SIM_DT);
    for (let k = 0; k < steps; k++) {
      const ctl = k % 300 < 40 ? { angle: null, boost: false } : { angle: Math.floor(k / 25) * 0.7, boost: k % 200 < 50 };
      rec.before(w);
      step(w, SIM_DT, ctl);
      caught = rec.after(w, ctl) ?? caught;
    }
    const kept = JSON.parse(JSON.stringify(rec.record()));
    assert.equal(kept.steps, steps);
    const out = replay(kept);
    assert.equal(out.strayed, null, 'the replay keeps to the Round');
    assert.equal(out.world.player.x, w.player.x);
    assert.equal(out.world.player.y, w.player.y);
    assert.equal(out.world.snakes.length, w.snakes.length);
    assert.deepEqual(out.catches, kept.catches);
  });

  test(`keeps the newest ${KEEP} records on the device, one per Round`, () => {
    const items = new Map();
    const storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
    const rec = (seed, steps) => ({ kind: 'snakes-crossing', seed, round: 9, steps });
    keepRecord(storage, rec(1, 10));
    keepRecord(storage, rec(1, 20)); // the same Round, caught again later
    assert.deepEqual(loadRecords(storage).map((r) => r.steps), [20]);
    for (let s = 2; s <= KEEP + 2; s++) keepRecord(storage, rec(s, 1));
    assert.deepEqual(loadRecords(storage).map((r) => r.seed), Array.from({ length: KEEP }, (_, i) => KEEP + 2 - i));
    assert.deepEqual(loadRecords({ getItem: () => 'not json' }), []);
    // A full or blocked storage keeps nothing new, so there's nothing new to share.
    const full = { getItem: (k) => items.get(k) ?? null, setItem: () => { throw new Error('full'); } };
    assert.equal(keepRecord(full, rec(99, 1)).some((r) => r.seed === 99), false);
    assert.deepEqual(keepRecord(null, rec(99, 1)), []);
  });
});

// The replay throws on anything that isn't a record it reads, rather than playing some other Round.
test('the replay refuses what is not a crossing record (issue 200)', () => {
  assert.throws(() => replay({ kind: 'something else' }));
});
