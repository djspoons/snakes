// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 8.2, the chomp: a Snake's mouth opens once anything it could close on (Food, Remains, a Power-up, a body it
// can Bite) is within MOUTH_LEAD seconds of its lips, judged by time to arrival, not distance.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { step, REMAINS } from '../src/logic/world.js';
import { timeToMouth } from '../src/logic/mouth.js';
import { headRadius, SPEED, MAGNET_SPEED, MAGNET_REACH, MAGNET_PAD, FOOD_R, POWER_UP_R, HIT_SCALE, MOUTH_LEAD, radiusFor } from '../src/logic/rules.js';
import { scene, place, bots, park, pieceAt, setPowerUps, DT, NONE } from './helpers.js';

// A Player of Length 20 alone at the origin heading right, the Food parked far away. The world takes one step, so
// its grids hold where everything is.
function alone(L = 20) {
  const w = scene({ food: 0.05 });
  w.snakes = [w.player];
  place(w.player, { x: 0, y: 0, angle: 0, L });
  park(w, -900, -900);
  setPowerUps(w, []);
  return w;
}
const settle = (w) => step(w, DT, NONE);
const magnetOf = (s) => headRadius(s) * MAGNET_REACH + MAGNET_PAD;

describe('when the mouth opens (spec 8.2, the chomp)', () => {
  test('Food straight ahead that arrives within the lead opens it; Food arriving later does not yet', () => {
    const w = alone();
    const s = w.player;
    const lips = headRadius(s) + FOOD_R;
    // beyond the magnet, so only the Snake's own speed brings it in
    const soon = magnetOf(s) + FOOD_R + 5;
    const near = pieceAt(w, soon, 0);
    settle(w);
    const t = timeToMouth(w, s);
    assert.ok(t > 0 && t < (soon - lips) / SPEED + 1e-9, `arrives in ${t.toFixed(3)} s, no later than at the Snake's own speed`);
    near.x = 900; // gone
    pieceAt(w, lips + SPEED * MOUTH_LEAD * 3 + magnetOf(s), 0);
    settle(w);
    assert.ok(timeToMouth(w, s) > MOUTH_LEAD, 'three leads away: not yet');
  });

  test('Food beyond the magnet counts the pull for the last stretch, so it arrives sooner than at the Snake\'s own speed', () => {
    const w = alone();
    const s = w.player;
    const f = pieceAt(w, magnetOf(s) + FOOD_R + 40, 0);
    settle(w);
    const own = (Math.hypot(f.x - s.x, f.y - s.y) - headRadius(s) - FOOD_R) / SPEED;
    const t = timeToMouth(w, s);
    assert.ok(t < own - 1e-6, `${t.toFixed(3)} s, against ${own.toFixed(3)} s at its own speed`);
  });

  test('Food ahead that the head\'s path takes nowhere near its magnet never opens it', () => {
    const w = alone();
    const s = w.player;
    pieceAt(w, SPEED * MOUTH_LEAD * 0.5, magnetOf(s) + FOOD_R + 10);
    settle(w);
    assert.equal(timeToMouth(w, s), Infinity);
  });

  test('judged by time, not distance: the same Food ahead arrives sooner with Boost', () => {
    const w = alone();
    const s = w.player;
    pieceAt(w, magnetOf(s) + FOOD_R + 40, 0);
    settle(w);
    const walking = timeToMouth(w, s);
    s.boosting = true;
    const boosting = timeToMouth(w, s);
    assert.ok(boosting < walking, `${boosting.toFixed(3)} s with Boost, ${walking.toFixed(3)} s without`);
  });

  test('Food behind the head, outside the magnet, never arrives', () => {
    const w = alone();
    const s = w.player;
    pieceAt(w, -(magnetOf(s) + FOOD_R + 20), 30);
    settle(w);
    assert.equal(timeToMouth(w, s), Infinity);
  });

  test('a piece beside the head, in the magnet\'s reach, arrives at the magnet\'s pull', () => {
    const w = alone();
    const s = w.player;
    const d = magnetOf(s) * 0.8;
    const f = pieceAt(w, s.x, d, 1, REMAINS);
    settle(w);
    const gap = Math.hypot(f.x - s.x, f.y - s.y) - headRadius(s) - (f.kind === REMAINS ? 0 : FOOD_R);
    const t = timeToMouth(w, s);
    assert.ok(t > 0 && t <= gap / MAGNET_SPEED + 1e-9, `${t.toFixed(3)} s, at least as soon as the pull alone brings it`);
  });

  test('onPulled reports each piece the magnet is pulling in, from its edge (0) toward the lips (1)', () => {
    const w = alone();
    const s = w.player;
    const inside = pieceAt(w, 0, magnetOf(s) * 0.5);
    pieceAt(w, 0, -(magnetOf(s) + FOOD_R + 30)); // outside the magnet
    settle(w);
    const seen = [];
    timeToMouth(w, s, MOUTH_LEAD, (i, k) => seen.push([w.food[i], k]));
    assert.equal(seen.length, 1);
    assert.equal(seen[0][0], inside);
    assert.ok(seen[0][1] > 0 && seen[0][1] < 1);
  });

  test('a Power-up straight ahead opens it, the same lead as Food', () => {
    const w = alone();
    const s = w.player;
    setPowerUps(w, [{ x: headRadius(s) + POWER_UP_R + SPEED * MOUTH_LEAD * 0.5, y: 0, kind: 'speed' }]);
    settle(w);
    assert.ok(timeToMouth(w, s) < MOUTH_LEAD);
  });

  test('a Power-up just off the head\'s path never opens it, however close', () => {
    const w = alone();
    const s = w.player;
    const off = headRadius(s) + POWER_UP_R + 5; // its edge passes 5 units clear of the head
    setPowerUps(w, [{ x: SPEED * MOUTH_LEAD * 0.3, y: off, kind: 'speed' }]);
    settle(w);
    assert.equal(timeToMouth(w, s), Infinity);
  });

  // A Bot lying across the Player's path, ahead of its head.
  function across(playerL, botL) {
    const w = scene({ food: 0.05 });
    const b = bots(w)[0];
    w.snakes = [w.player, b];
    place(w.player, { x: 0, y: 0, angle: 0, L: playerL });
    park(w, -900, -900);
    setPowerUps(w, []);
    const ahead = (headRadius(w.player) + radiusFor(botL)) * HIT_SCALE + SPEED * MOUTH_LEAD * 0.5;
    place(b, { x: ahead, y: 120, angle: Math.PI / 2, L: botL }); // its body runs back across y = 0
    settle(w);
    return { w, s: w.player, b };
  }

  test('a body it can Bite, coming up within the lead, opens it', () => {
    const { w, s } = across(80, 40);
    assert.ok(timeToMouth(w, s) < MOUTH_LEAD);
  });

  test('a body it would Bounce off never opens it, however close', () => {
    const { w, s } = across(40, 80);
    assert.equal(timeToMouth(w, s), Infinity);
  });

  test('a body it could Bite running beside its path, just clear of its head, never opens it', () => {
    const w = scene({ food: 0.05 });
    const b = bots(w)[0];
    w.snakes = [w.player, b];
    place(w.player, { x: 0, y: 0, angle: 0, L: 80 });
    park(w, -900, -900);
    setPowerUps(w, []);
    const off = (headRadius(w.player) + radiusFor(40)) * HIT_SCALE + 5;
    place(b, { x: 300, y: off, angle: 0, L: 40 }); // its body runs back along y = off
    settle(w);
    assert.equal(timeToMouth(w, w.player), Infinity);
  });

  test('nor does the body near a cut it is still immune to', () => {
    const { w, s, b } = across(80, 40);
    // immune near the cut only: put the cut right where its path crosses the body
    let best = 0;
    for (let i = 0; i < b.trail.n; i++) if (Math.abs(b.trail.y(i)) < Math.abs(b.trail.y(best))) best = i;
    s.immune.set(b.id, { until: w.t + 10, x: b.trail.x(best), y: b.trail.y(best) });
    assert.ok(timeToMouth(w, s) > MOUTH_LEAD, 'the rest of the body is further off than the lead');
  });
});
