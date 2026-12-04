// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.6 "Never pass through" and section 12 "No pass-through": a shorter (or equally long) Snake
// steered into another Snake's body, at every angle, Boosting and not, with Super Speed and not, never ends up on the
// other side; and over whole simulated Rounds, no head crosses a longer body's centre line.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace } from '../src/logic/world.js';
import { makeBrain, botControl } from '../src/logic/bots.js';
import { roundSettings } from '../src/logic/rounds.js';
import {
  radiusFor, bodyLength, SP, NECK, HEAD_SCALE, HIT_SCALE, SPEED, BOOST_MULT, SUPER_SPEED_MULT, headRadius,
} from '../src/logic/rules.js';
import { scene, place, bots, fixedBrain, events, table, segmentsCross, giveAbility, DT, NONE, deg } from './helpers.js';

const hr = (L) => radiusFor(L) * HEAD_SCALE;
const STEP = SPEED * DT; // how far a head moves in a step without Boost

// The longer Snake B lies along the x axis heading +x; the shorter Snake A starts just outside the hit
// distance below it, heading `angle` (from +x) toward the middle of the body, and keeps steering in:
// either holding that direction ("hold") or straight across ("across"). With superSpeed, A has Super Speed
// (spec 4.10). Returns the first failure, or null.
function drive({ angle, boost, mode, AL, BL, aIsBot, superSpeed = false }) {
  const w = scene();
  const bot = bots(w)[0];
  const [A, B] = aIsBot ? [bot, w.player] : [w.player, bot];
  const hd = (hr(AL) + radiusFor(BL)) * HIT_SCALE;
  place(B, { x: 0, y: 0, angle: 0, L: BL });
  // A starts 3 units outside the hit distance. Holding its direction, it meets the body after about
  // n steps; seen from B (which moves +x at STEP per step), A drifts n × vx sideways meanwhile. Start A
  // so that it meets the middle of B's body.
  const d0 = hd + 3;
  const v = (boost ? STEP * BOOST_MULT : STEP) * (superSpeed ? SUPER_SPEED_MULT : 1);
  const n = 3 / (v * Math.sin(angle));
  const x0 = -bodyLength(BL) / 2 - n * (v * Math.cos(angle) - STEP);
  place(A, { x: x0, y: -d0, angle, L: AL });
  if (superSpeed) giveAbility(A, 'speed', Infinity);
  const want = mode === 'hold' ? angle : Math.PI / 2;
  if (aIsBot) bot.brain = fixedBrain({ want, boostUntil: boost ? Infinity : 0 });
  const ctl = aIsBot ? NONE : { angle: want, boost };
  let bounces = 0;
  let boostedBounce = false;
  const i0 = Math.ceil((NECK * headRadius(B)) / SP) + 1;
  for (let k = 0; k < 90; k++) {
    const ax = A.x;
    const ay = A.y;
    step(w, DT, ctl);
    const t = B.trail;
    for (let i = i0; i < t.n - 1; i++) {
      if (segmentsCross(ax, ay, A.x, A.y, t.x(i), t.y(i), t.x(i + 1), t.y(i + 1))) return `step ${k}: head path crossed the body centre line at trail point ${i}`;
    }
    for (const e of events(w, 'bounce')) {
      if (e.snake === A) {
        bounces++;
        if (A.boosting) boostedBounce = true;
      }
    }
    // Alongside the body (between its tail and its head) the head must stay on its own side, y < 0.
    const alongside = A.x > t.x(t.n - 1) && A.x < B.x;
    if (alongside && !(A.y < 0)) return `step ${k}: head at y=${A.y.toFixed(2)}, across the body (x=${A.x.toFixed(1)})`;
    if (!A.alive || !B.alive) return `step ${k}: a Snake died`;
    // Near B's neck, a Head-on can come next: the scenario is only about being alongside B's body.
    if (A.x > t.x(i0) - (hr(AL) + hr(BL)) * HIT_SCALE - v) break;
  }
  if (B.L !== BL || A.L !== AL) return 'a Length changed';
  if (bounces === 0) return 'never touched the body';
  if (boost && !boostedBounce) return 'no Bounce happened while Boosting';
  return null;
}

const angles = [];
for (let a = 5; a <= 90; a += 5) angles.push(a);
const behind = [];
for (let a = 95; a <= 175; a += 5) behind.push(a);

const lengths = [[10, 150], [149, 150], [150, 150], [40, 41]];

describe('never pass through: a head driven into a longer body (spec 4.6, 12)', () => {
  for (const [AL, BL] of lengths) {
    for (const aIsBot of [false, true]) {
      const who = aIsBot ? 'a Bot into the Player' : 'the Player into a Bot';
      test(`${who}, Lengths ${AL} into ${BL}: every angle 5°–90°, Boosting and not, holding or turning in`, () => {
        const fails = [];
        for (const a of angles) {
          for (const boost of [false, true]) {
            for (const mode of ['hold', 'across']) {
              const f = drive({ angle: deg(a), boost, mode, AL, BL, aIsBot });
              if (f) fails.push(`${a}° ${boost ? 'Boost' : 'no Boost'} ${mode}: ${f}`);
            }
          }
        }
        assert.deepEqual(fails, []);
      });
    }
  }

  test('also from behind (95°–175°), Boosting and not', () => {
    const fails = [];
    for (const [AL, BL] of lengths) {
      for (const a of behind) {
        for (const boost of [false, true]) {
          for (const mode of ['hold', 'across']) {
            const f = drive({ angle: deg(a), boost, mode, AL, BL, aIsBot: false });
            if (f) fails.push(`${AL}→${BL} ${a}° ${boost ? 'Boost' : 'no Boost'} ${mode}: ${f}`);
          }
        }
      }
    }
    assert.deepEqual(fails, []);
  });
});

// Super Speed with Boost on top is the fastest a head can go: SPEED × BOOST_MULT × SUPER_SPEED_MULT.
describe('never pass through at Super Speed (spec 4.6, 4.10, 12)', () => {
  test('every Length pair, the Player or a Bot, every angle 5°–175°, Boosting and not, holding or turning in', () => {
    const fails = [];
    for (const [AL, BL] of lengths) {
      for (const aIsBot of [false, true]) {
        for (const a of [...angles, ...behind]) {
          for (const boost of [false, true]) {
            for (const mode of ['hold', 'across']) {
              const f = drive({ angle: deg(a), boost, mode, AL, BL, aIsBot, superSpeed: true });
              if (f) fails.push(`${AL}→${BL} ${aIsBot ? 'Bot' : 'Player'} ${a}° ${boost ? 'Boost' : 'no Boost'} ${mode}: ${f}`);
            }
          }
        }
      }
    }
    assert.deepEqual(fails, []);
  });
});

// Plays a Round with a Good Simulated Player steering the Player (as the Round simulation does) for `secs`
// seconds, and after every step looks at every Snake's head move: a head path that crosses the centre
// line (trail polyline, past the neck) of a Snake that was longer both before and after the step is
// a pass-through. A biter crossing what it just Bit is not counted (it was longer).
export function countCrossings(round, seed, secs) {
  const w = createWorld(round, seed);
  w.player.brain = makeBrain(w, 'good', { simulatedPlayer: true });
  start(w);
  const found = [];
  let pairsChecked = 0;
  let longerCrossings = 0; // longer heads crossing shorter bodies: shows the detector sees crossings
  for (let k = 0; k < Math.round(secs / DT); k++) {
    const before = new Map();
    for (const s of w.snakes) if (s.alive) before.set(s, { x: s.x, y: s.y, L: s.L });
    const ctl = w.player.alive ? botControl(w, w.player, DT, inGrace(w)) : NONE;
    step(w, DT, ctl);
    for (const [A, a0] of before) {
      if (!A.alive) continue;
      const minx = Math.min(a0.x, A.x);
      const maxx = Math.max(a0.x, A.x);
      const miny = Math.min(a0.y, A.y);
      const maxy = Math.max(a0.y, A.y);
      for (const [B, b0] of before) {
        if (B === A || !B.alive) continue;
        const shorter = b0.L > a0.L && B.L > A.L;
        const longer = a0.L > b0.L;
        if (!shorter && !longer) continue;
        const t = B.trail;
        if (Math.hypot(A.x - B.x, A.y - B.y) > (t.n + 4) * SP) continue;
        if (shorter) pairsChecked++;
        const i0 = Math.ceil((NECK * headRadius(B)) / SP) + 1;
        for (let i = i0; i < t.n - 1; i++) {
          const x1 = t.x(i);
          const y1 = t.y(i);
          const x2 = t.x(i + 1);
          const y2 = t.y(i + 1);
          if (Math.max(x1, x2) < minx || Math.min(x1, x2) > maxx || Math.max(y1, y2) < miny || Math.min(y1, y2) > maxy) continue;
          if (segmentsCross(a0.x, a0.y, A.x, A.y, x1, y1, x2, y2)) {
            if (shorter) found.push({ t: +w.t.toFixed(3), head: A.id, body: B.id, headL: +A.L.toFixed(2), bodyL: +B.L.toFixed(2), at: i });
            else longerCrossings++;
            break;
          }
        }
      }
    }
  }
  return { found, pairsChecked, longerCrossings };
}

describe('never pass through: whole simulated Rounds (spec 12)', () => {
  test('no head crosses a longer body\'s centre line in Rounds 1–12 (30 s each)', () => {
    const all = [];
    let pairs = 0;
    let longer = 0;
    for (let n = 1; n <= 12; n++) {
      const r = countCrossings(roundSettings(table, n), 7000 + n, 30);
      pairs += r.pairsChecked;
      longer += r.longerCrossings;
      for (const f of r.found) all.push({ round: n, ...f });
    }
    assert.ok(pairs > 100000, `checked ${pairs} head/body pairs`);
    assert.ok(longer > 0, 'the check does see crossings (longer Snakes passing over what they Bit)');
    assert.deepEqual(all, []);
  });
});
