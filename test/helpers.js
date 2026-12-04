// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Shared set-up for the logic tests: a small hand-written Round, Snakes placed exactly where a
// scenario needs them, and Bots that drive straight (or hold one direction) instead of thinking.
// Not a test file: it registers no tests.

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createWorld, start, step, REMAINS, FOOD } from '../src/logic/world.js';
import { Trail } from '../src/logic/util.js';
import { SP, BOOST_MAX, bodyLength, radiusFor } from '../src/logic/rules.js';

export const DT = 1 / 60;
export const NONE = Object.freeze({ angle: null, boost: false });
export const deg = (d) => (d * Math.PI) / 180;

export const table = JSON.parse(readFileSync(new URL('../docs/spec/rounds.json', import.meta.url), 'utf8'));

// A Round small enough to set up scenarios in: no Food unless asked for.
export function handRound(over = {}) {
  return {
    round: 1, kind: 'regular', startLength: 10, goalLength: 1000, food: 0, density: 1.4, timeLimitFactor: null, aimSeconds: 30,
    bots: [{ skill: 'passive', count: 1, length: [40, 40] }], replaceLength: [5, 5],
    ...over,
  };
}

// A brain that never re-thinks: botControl returns { angle: want, boost: t < boostUntil }.
// With the defaults the Bot drives straight without Boost.
export function fixedBrain(over = {}) {
  return { skill: 'passive', nextThink: Infinity, want: null, boostUntil: 0, react: 1, aim: 0, blunder: 0, look: 100, p: {}, simulatedPlayer: false, ...over };
}

// A started world from a hand Round, every Bot driving straight.
export function scene(roundOver = {}, seed = 1) {
  const w = createWorld(handRound(roundOver), seed);
  for (const s of w.snakes) if (!s.isPlayer) s.brain = fixedBrain({ skill: s.brain.skill });
  start(w);
  return w;
}

export const bots = (w) => w.snakes.filter((s) => !s.isPlayer);

function reset(s, L, x, y, angle) {
  s.L = L;
  s.r = radiusFor(L);
  s.x = x;
  s.y = y;
  s.px = x;
  s.py = y;
  s.angle = angle;
  s.wantAngle = angle;
  s.alive = true;
  s.boostBudget = BOOST_MAX;
  s.boostArmed = true;
  s.boosting = false;
  s.immune = new Map();
}

// Puts a Snake's head at (x, y) heading `angle`, its body laid straight behind it, trail points 4 apart
// starting 4 behind the head (as a new Snake's body is laid out). `travelled`: how far the head has already
// come along that line, as if the Snake had been moving straight for a while.
export function place(s, { x, y, angle = 0, L, travelled = 0 }) {
  reset(s, L, x, y, angle);
  const t = new Trail(1024);
  const n = Math.ceil(bodyLength(L) / SP) + 1;
  for (let i = n - 1 + Math.round(travelled / SP); i >= 0; i--) {
    t.push(x - Math.cos(angle) * SP * (i + 1), y - Math.sin(angle) * SP * (i + 1));
    t.trim(n);
  }
  s.trail = t;
  return s;
}

// Sets a Snake's Length, and its radius with it, as eating or a Bite does; the trail is left as it is.
export function setLength(s, L) {
  s.L = L;
  s.r = radiusFor(L);
}

// Puts a Snake's body along a path given head first as a function of arc length d (0 = head):
// path(d) -> [x, y]. Trail points are at d = 4, 8, 12, ...
// `travelled`: how far the head has already come along the path (path(d) for d past the tail is where it was).
export function placeAlong(s, { L, path, angle, travelled = 0 }) {
  const [x, y] = path(0);
  reset(s, L, x, y, angle);
  const t = new Trail(1024);
  const n = Math.ceil(bodyLength(L) / SP) + 1;
  for (let i = n - 1 + Math.round(travelled / SP); i >= 0; i--) {
    const [px, py] = path(SP * (i + 1));
    t.push(px, py);
    t.trim(n);
  }
  s.trail = t;
  return s;
}

// Runs n steps. ctl is a control, or a function (w, k) -> control.
export function run(w, n, ctl = NONE, each) {
  for (let k = 0; k < n; k++) {
    step(w, DT, typeof ctl === 'function' ? ctl(w, k) : ctl);
    if (each && each(w, k) === false) return k;
  }
  return n;
}

export const alivePieces = (w, kind) => w.food.filter((f) => f.alive && f.kind === kind);
export const remains = (w) => alivePieces(w, REMAINS);
export const ordinary = (w) => alivePieces(w, FOOD);
export const events = (w, type) => w.events.filter((e) => e.type === type);

export function trailPoints(s) {
  const out = [];
  for (let i = 0; i < s.trail.n; i++) out.push([s.trail.x(i), s.trail.y(i)]);
  return out;
}

// Whether segments p1-p2 and q1-q2 properly intersect.
export function segmentsCross(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y) {
  const d1 = (q2x - q1x) * (p1y - q1y) - (q2y - q1y) * (p1x - q1x);
  const d2 = (q2x - q1x) * (p2y - q1y) - (q2y - q1y) * (p2x - q1x);
  const d3 = (p2x - p1x) * (q1y - p1y) - (p2y - p1y) * (q1x - p1x);
  const d4 = (p2x - p1x) * (q2y - p1y) - (p2y - p1y) * (q2x - p1x);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

// Moves every alive piece into a tidy cluster around (x, y), out of the way of a scenario.
export function park(w, x, y) {
  let k = 0;
  for (const f of w.food) {
    if (!f.alive) continue;
    f.x = x + (k % 10) * 12;
    f.y = y + Math.floor(k / 10) * 12;
    k++;
  }
}

// Takes one parked ordinary piece and puts it at (x, y), worth v; with kind REMAINS, as a piece of Remains.
export function pieceAt(w, x, y, v = 1, kind = FOOD) {
  const f = w.food.find((p) => p.alive && p.kind === FOOD && !p.used);
  assert.ok(f, 'the scenario needs more Food in the Round');
  f.used = true;
  if (kind !== FOOD) {
    f.kind = kind;
    w.ordinaryAlive--; // as if it had been eaten and the piece spawned again as this kind
  }
  f.x = x;
  f.y = y;
  f.v = v;
  return f;
}

// Makes the Power-ups lying in the Arena exactly these ({ x, y, kind }), with none due to appear. Returns them.
export function setPowerUps(w, list) {
  w.powerUps = list.map((p) => ({ ...p }));
  w.powerUpsDue = [];
  return w.powerUps;
}

// Gives Snake s a Power-up's ability (spec 4.10) with `seconds` left, as if it had eaten one.
export function giveAbility(s, kind, seconds) {
  s.abilities[kind] = seconds;
}
