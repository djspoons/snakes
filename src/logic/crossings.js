// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The crossing recorder (spec 14, Diagnostics mode; issue 200): catches a head that crossed another Snake's body
// with nothing happening between the two, keeps the Round so far so it can be replayed exactly, and replays it.
//
// - A catch: after a step, a head whose path in that step crossed the center line of another live Snake's body (its
//   trail, from the head to the end of the body). Either a longer head over a body it should have Bitten (outside the
//   Bite immunity near a cut, spec 4.6), or a shorter (or equally long) head through a longer body, which must never
//   happen. A Bite cuts the body where the head hits it, so a head that Bites doesn't cross what's left; a Head-on
//   kills one or both.
// - A record: the Round's settings and seed, and the control the Player's Snake was given at each step, which is all
//   a step takes from outside the world; with a few positions along the way, to tell where a replay strays.
//
// Pure: no page, so the tests and scripts/replay-crossing.mjs run it in Node.

import { createWorld, step, start, inGrace } from './world.js';
import { makeBrain, botControl } from './bots.js';
import { SP, SIM_DT, HIT_SCALE, BITE_IMMUNE_REACH, bodyLength, headRadius, canBite } from './rules.js';

export const FORMAT = 1;
export const KEEP = 3; // the catches kept on the device, newest first
const CATCHES_PER_ROUND = 5; // a missed Bite can go on for a few steps: the first few are enough
const CHECK_EVERY = 60; // steps between the positions kept to tell where a replay strays

// Where every live head is before a step, and how long its Snake is.
export function headsBefore(w) {
  const m = new Map();
  for (const s of w.snakes) if (s.alive) m.set(s, { x: s.x, y: s.y, L: s.L });
  return m;
}

// Whether the head's path from p1 to p2 crosses the body's segment from q1 to q2. o is the body point before q1 (toward
// the head). A path straight through q1, between two segments, crosses this one only if the body goes from one side
// of the path to the other there (o and q2 on opposite sides); one that only touches a bend crosses neither.
function crosses(p1x, p1y, p2x, p2y, ox, oy, q1x, q1y, q2x, q2y) {
  const side = (x, y) => (p2x - p1x) * (y - p1y) - (p2y - p1y) * (x - p1x); // which side of the path's line
  const d1 = (q2x - q1x) * (p1y - q1y) - (q2y - q1y) * (p1x - q1x);
  const d2 = (q2x - q1x) * (p2y - q1y) - (q2y - q1y) * (p2x - q1x);
  if (d1 * d2 >= 0) return false;
  const d3 = side(q1x, q1y);
  const d4 = side(q2x, q2y);
  return d3 * d4 < 0 || (d3 === 0 && side(ox, oy) * d4 < 0);
}

// The crossings in the step just taken. before: headsBefore(w) from before it. Each is { A, B, i, kind }: A's head
// crossed B's trail between points i and i + 1; kind 'missed-bite' (A was longer) or 'pass-through'. It looks up the
// trail points near each head's path in the step's body grid (every other point), so it costs little more than the
// step's own collisions.
export function findCrossings(w, before) {
  const found = [];
  const S = w.gridSnakes;
  for (const [A, a0] of before) {
    if (!A.alive) continue;
    const move = Math.hypot(A.x - a0.x, A.y - a0.y);
    if (move === 0) continue;
    const seen = new Set(); // the bodies already looked at for this head
    // A crossing point lies within move / 2 of the path's middle, and one end of its segment is an even point.
    w.bodyGrid.query((A.x + a0.x) / 2, (A.y + a0.y) / 2, move / 2 + SP + 1, (item) => {
      const B = S[item >> 16];
      if (B === A || !B.alive || seen.has(B) || !before.has(B)) return;
      const t = B.trail;
      // Only segments wholly in the body: the trail runs a little past its end, and a hit at the very tip, where a cut
      // would leave the Snake as long as before, is no Bite (spec 4.6).
      const len = bodyLength(B.L) - Math.hypot(B.x - t.x(0), B.y - t.y(0));
      const even = item & 0xffff;
      for (let i = Math.max(0, even - 1); i <= even && i + 1 < t.n && (i + 1) * SP < len; i++) {
        const ox = i > 0 ? t.x(i - 1) : B.x;
        const oy = i > 0 ? t.y(i - 1) : B.y;
        if (!crosses(a0.x, a0.y, A.x, A.y, ox, oy, t.x(i), t.y(i), t.x(i + 1), t.y(i + 1))) continue;
        seen.add(B);
        // Whether it could Bite that body: longer, or with Super Bite, and the body not in Super Scales (spec 4.10).
        const longer = canBite({ alive: true, L: a0.L, abilities: A.abilities }, { alive: true, L: before.get(B).L, abilities: B.abilities });
        if (longer) {
          // Passing over the body near a cut, just after Biting it, is as it should be (spec 4.6).
          const imm = A.immune.get(B.id);
          const reach = (headRadius(A) + B.r) * HIT_SCALE;
          if (imm && imm.until > w.t && Math.hypot(t.x(i) - imm.x, t.y(i) - imm.y) < reach * BITE_IMMUNE_REACH + SP) return;
        }
        found.push({ A, B, i, kind: longer ? 'missed-bite' : 'pass-through' });
        return;
      }
    });
  }
  return found;
}

// A Snake as it is now, all that a collision reads, for a record.
function snapshot(s, w) {
  const t = s.trail;
  const trail = [];
  for (let i = 0; i < t.n; i++) trail.push(t.x(i), t.y(i));
  const immune = [];
  for (const [id, v] of s.immune) immune.push({ id, until: v.until, x: v.x, y: v.y, left: v.until - w.t });
  return {
    id: s.id, isPlayer: s.isPlayer, skill: s.brain?.skill ?? null, x: s.x, y: s.y, px: s.px, py: s.py, angle: s.angle,
    L: s.L, r: s.r, boosting: s.boosting, abilities: { ...s.abilities }, immune, trail,
  };
}

// ---- the controls, packed: per step a byte of flags (1 Boost, 2 no finger, 4 the same angle as the step before),
// then the angle as 8 bytes (a float64, little-endian) when it's a new one. Angles are kept exactly: a replay that
// steers a hair differently soon plays a different Round.
const BOOST = 1;
const NO_ANGLE = 2;
const SAME = 4;

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(text) {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

export function decodeControls(text) {
  const bytes = fromBase64(text);
  const view = new DataView(bytes.buffer);
  const out = [];
  let angle = null;
  for (let k = 0; k < bytes.length; ) {
    const f = bytes[k++];
    if (f & NO_ANGLE) angle = null;
    else if (!(f & SAME)) {
      angle = view.getFloat64(k, true);
      k += 8;
    }
    out.push({ angle, boost: !!(f & BOOST) });
  }
  return out;
}

// A recorder for one Round. round: the Round's settings (createWorld's), seed: its seed, n: its number, version: the
// game's, sim: the Simulated Player's skill, or null for a kid. Call before(w) before each step and after(w, ctl)
// after it; after() returns the record when the step brought a new catch, to keep, and null otherwise.
export function createRecorder({ round, seed, n, version, sim = null }) {
  let bytes = new Uint8Array(4096);
  let len = 0;
  let view = new DataView(bytes.buffer);
  let steps = 0;
  let last = null;
  let heads = null;
  const checks = [];
  const catches = [];
  const room = (k) => {
    if (len + k <= bytes.length) return;
    const b = new Uint8Array(bytes.length * 2);
    b.set(bytes);
    bytes = b;
    view = new DataView(bytes.buffer);
  };
  function push(ctl) {
    room(9);
    let f = ctl.boost ? BOOST : 0;
    if (ctl.angle == null) f |= NO_ANGLE;
    else if (ctl.angle === last) f |= SAME;
    bytes[len++] = f;
    if (ctl.angle != null && ctl.angle !== last) {
      view.setFloat64(len, ctl.angle, true);
      len += 8;
    }
    last = ctl.angle ?? null;
  }
  function record() {
    return {
      kind: 'snakes-crossing', format: FORMAT, version, round: n, seed, sim, settings: round, steps,
      controls: toBase64(bytes.subarray(0, len)), checks: checks.slice(), catches: catches.slice(),
    };
  }
  return {
    before(w) {
      heads = headsBefore(w);
    },
    after(w, ctl) {
      push(ctl);
      steps++;
      if (steps % CHECK_EVERY === 0 && w.player) checks.push([steps, w.player.x, w.player.y]);
      if (!heads || catches.length >= CATCHES_PER_ROUND) return null;
      const found = findCrossings(w, heads);
      if (!found.length) return null;
      for (const c of found.slice(0, CATCHES_PER_ROUND - catches.length)) {
        const b = heads.get(c.B);
        catches.push({
          step: steps, t: w.t, kind: c.kind, at: c.i, headBefore: heads.get(c.A), bodyLengthBefore: b.L,
          head: snapshot(c.A, w), body: snapshot(c.B, w),
          events: w.events.map((e) => ({ type: e.type, snake: e.snake?.id ?? null, by: e.by?.id ?? null })),
        });
      }
      return record();
    },
    get steps() {
      return steps;
    },
    record,
  };
}

// Keeps a record on the device, newest first, KEEP at most; a record of the same Round replaces its last one.
// storage: localStorage, or null; a full or blocked storage keeps nothing new. Returns the records the device keeps.
export const STORAGE_KEY = 'snakes.crossings';
export function loadRecords(storage) {
  try {
    const list = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function keepRecord(storage, rec) {
  const list = loadRecords(storage).filter((r) => !(r.seed === rec.seed && r.round === rec.round));
  list.unshift(rec);
  list.length = Math.min(list.length, KEEP);
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // full or blocked: nothing new kept
  }
  return loadRecords(storage); // what the device really keeps, for the Share crossing button
}

// Plays a record's Round again, step by step, with the same controls. Returns where it strayed from the positions
// kept (the first step whose Player's head is off, or null), and the catches, as in a record.
export function replay(rec) {
  if (rec?.kind !== 'snakes-crossing' || rec.format !== FORMAT) throw new Error('not a crossing record this replay reads');
  const w = createWorld(rec.settings, rec.seed);
  if (rec.sim) w.player.brain = makeBrain(w, rec.sim, { simulatedPlayer: true });
  start(w);
  const controls = decodeControls(rec.controls);
  const rr = createRecorder({ round: rec.settings, seed: rec.seed, n: rec.round, version: rec.version, sim: rec.sim });
  const want = new Map(rec.checks.map(([k, x, y]) => [k, [x, y]]));
  let strayed = null;
  for (let k = 0; k < controls.length; k++) {
    // A dead Player gets no control in the death hold, as in the game.
    const ctl = rec.sim && w.player.alive ? botControl(w, w.player, SIM_DT, inGrace(w)) : controls[k];
    rr.before(w);
    step(w, SIM_DT, ctl);
    rr.after(w, ctl);
    const p = want.get(k + 1);
    if (p && strayed === null && (p[0] !== w.player.x || p[1] !== w.player.y)) strayed = k + 1;
  }
  return { strayed, catches: rr.record().catches, world: w };
}
