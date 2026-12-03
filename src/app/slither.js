// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Slither (spec 8.2): the sideways wave drawn along a Snake's body behind its neck. It's drawn only:
// collisions, Bites, Bounces and Remains all use the trail. Pure geometry, no PixiJS, so it runs in Node.
//
// - How big: the sway each side is the hidden collision margin against the smallest possible head,
//   (1 − HIT_SCALE) × (smallest head radius + this body's radius), so a head never hits a body it visibly
//   hasn't touched. Along the tail's taper the drawn body is narrower and the margin smaller, so the sway
//   eases down to stay within it.
// - How long: the bends are SLITHER_BEND × as sharp as the Snake's tightest turn without Boost.
// - Pinned to the ground: the wave's phase moves on with the ground the head covers, so the body slides
//   through a wave that stays put on the floor.
// - The neck: no sway within NECK × head radius of the head, then up to full over SLITHER_RAMP waves.
// - Already turning: a stretch of body sways less the more the trail around it already turns, either way,
//   and not at all where it turns SLITHER_STILL × as sharply as the tightest turn.

import { pointAlong } from '../logic/world.js';
import { wrapAngle } from '../logic/util.js';
import {
  SP, SPEED, NECK, HIT_SCALE, SLITHER_BEND, SLITHER_RAMP, SLITHER_TURN_WINDOW, SLITHER_STILL,
  radiusFor, headRadius, turnRateFor, bodyLength,
} from '../logic/rules.js';

const SMALLEST_HEAD = headRadius({ r: radiusFor(0) });

// The sway each side, the length of one wave, and the bend sharpness (1 / radius) the sway fades out at.
// Pass `out` to fill an object instead of making a new one.
export function slitherSize(s, out = {}) {
  out.sway = (1 - HIT_SCALE) * (SMALLEST_HEAD + s.r);
  out.bend = SLITHER_BEND / (SPEED / turnRateFor(s.L));
  // A sine wave of height `sway` and length `wave` bends at most sway × (2π / wave)² at its crests.
  out.wave = 2 * Math.PI * Math.sqrt(out.sway / out.bend);
  return out;
}

const size = {};

// How wide the body is drawn at arc length d back from the head, as a share of its radius: full, then
// tapering evenly over the last TAPER_FROM of the body to TAPER_TIP at the tail tip (spec 4.1).
const TAPER_FROM = 0.7;
const TAPER_TIP = 0.55;
export function taperAt(s, d) {
  const u = d / bodyLength(s.L);
  return u > TAPER_FROM ? 1 - ((u - TAPER_FROM) / (1 - TAPER_FROM)) * (1 - TAPER_TIP) : 1;
}

// How much of the full sway is left at arc length d, toward the tail. The room to sway is the part of a hit
// distance the drawn shapes leave out, for the smallest head: a head of radius h hits closer than
// HIT_SCALE × (h + r) to the trail and looks to touch closer than h + taper × r to where the body is drawn,
// and that gap only grows with h. Along the taper the room shrinks evenly, from the full sway to nothing at
// `zero` (past the tail tip on a small Snake). A smoothstep from 1 down to 0 over 1.5 × that stretch, ending
// at `zero`, stays under it all the way and has no corner to put a sharp bend in the body.
function tailShare(s, d, sway) {
  const len = bodyLength(s.L);
  const from = TAPER_FROM * len;
  const zero = from + (sway * len * (1 - TAPER_FROM)) / ((1 - TAPER_TIP) * s.r);
  const width = 1.5 * (zero - from);
  const u = Math.min(1, Math.max(0, (d - (zero - width)) / width));
  return 1 - u * u * (3 - 2 * u);
}

const A = [0, 0];
const B = [0, 0];
const C = [0, 0];

// How much of the full sway the body has at arc length d, before any fading on curves: none in the neck,
// a smoothstep up to full over SLITHER_RAMP waves, and easing down along the tail.
function envelope(s, d, sway, wave) {
  const neck = NECK * headRadius(s);
  if (d <= neck) return 0;
  const u = Math.min(1, (d - neck) / (SLITHER_RAMP * wave));
  return u * u * (3 - 2 * u) * tailShare(s, d, sway);
}

// Per Snake: the wave's phase at the head, and how much the whole sway is scaled down to fit its Length.
const state = new WeakMap(); // Snake → its phase, its fit for its Length, and its turn profile
function stateOf(s) {
  let p = state.get(s);
  if (!p) {
    p = {
      ground: null, phase: 0, L: null, fit: 1,
      turnsPushed: -1, turnsD0: -1, turnsL: -1, turnsTrail: null,
      turns: new Float64Array(0), inBody: new Float64Array(0), tmp: new Float64Array(0),
    };
    state.set(s, p);
  }
  return p;
}

// The wave's phase at the head. It moves on by 2π per wave of ground the head covers, so a spot the body
// slides over keeps its phase. It's kept per Snake, not worked out from the whole distance travelled, so a
// change of wave length (eating, a Bite) bends the body only a little, more toward the tail, instead of
// jumping by a share of every wave the Snake has ever travelled.
function headPhase(s, wave) {
  // How far along its path the head is: trail point i was the (pushed − 1 − i)th laid down.
  const t = s.trail;
  const ground = (t.pushed - 1) * SP + Math.hypot(s.x - t.x(0), s.y - t.y(0));
  const p = stateOf(s);
  if (p.ground !== null && ground !== p.ground) {
    p.phase = (p.phase + (2 * Math.PI * (ground - p.ground)) / wave) % (2 * Math.PI);
  }
  p.ground = ground;
  return p.phase;
}

// How much the whole sway is scaled down so every bend stays within the turning circle. A body point at d is
// drawn sway × e(d) × sin(phase − kd) off the trail (k = 2π / wave), which bends at most
// sway × √((e'' − e k²)² + (2 e' k)²) at the worst phase. On a long body that's within the turning circle
// everywhere; on a short one the neck ramp and the tail's easing overlap and can bend it tighter, so the sway
// shrinks until it fits. Worked out again only when the Length changes.
function fit(s, sway, wave, bend) {
  const p = stateOf(s);
  if (p.L === s.L) return p.fit;
  const k = (2 * Math.PI) / wave;
  const tightest = bend / SLITHER_BEND;
  const len = bodyLength(s.L);
  const h = 0.5;
  let most = 0;
  for (let d = h; d <= len - h; d += 1) {
    const e = envelope(s, d, sway, wave);
    const e0 = envelope(s, d - h, sway, wave);
    const e1 = envelope(s, d + h, sway, wave);
    const de = (e1 - e0) / (2 * h);
    const dde = (e1 - 2 * e + e0) / (h * h);
    most = Math.max(most, sway * Math.hypot(dde - e * k * k, 2 * de * k));
  }
  p.L = s.L;
  p.fit = most > tightest ? tightest / most : 1;
  return p.fit;
}

// How sharply the trail already turns around arc length d, per unit length. At each trail point the change
// of direction, left or right alike, so an S-turn can't cancel itself out and read as straight; then
// averaged along the body over about SLITHER_TURN_WINDOW waves, with a smooth bell-shaped weighting (three
// running averages in a row) cut off at the head and tail, so the reading changes smoothly as the point moves
// along the body. Worked out once each time the Snake moves, then read off for every point.
function turning(s, d, wave) {
  const t = s.trail;
  const p = stateOf(s);
  const n = Math.min(t.n, Math.ceil(bodyLength(s.L) / SP) + 1);
  const d0 = Math.hypot(s.x - t.x(0), s.y - t.y(0));
  if (p.turnsPushed !== t.pushed || p.turnsD0 !== d0 || p.turnsL !== s.L || p.turnsTrail !== t) {
    p.turnsPushed = t.pushed;
    p.turnsD0 = d0;
    p.turnsL = s.L;
    p.turnsTrail = t;
    if (p.turns.length < n) {
      p.turns = new Float64Array(n * 2);
      p.inBody = new Float64Array(n * 2);
      p.tmp = new Float64Array(n * 2);
    }
    // The turn at trail point i, between the piece ahead of it (from the head, for i = 0) and the one behind.
    let ax = s.x, ay = s.y;
    for (let i = 0; i < n; i++) {
      const bx = t.x(i), by = t.y(i);
      const cx = i + 1 < t.n ? t.x(i + 1) : bx, cy = i + 1 < t.n ? t.y(i + 1) : by;
      const ok = (ax !== bx || ay !== by) && (cx !== bx || cy !== by);
      p.turns[i] = ok ? Math.abs(wrapAngle(Math.atan2(by - cy, bx - cx) - Math.atan2(ay - by, ax - bx))) / SP : 0;
      p.inBody[i] = 1;
      ax = bx;
      ay = by;
    }
    const half = Math.max(1, Math.round((SLITHER_TURN_WINDOW * wave) / 3 / SP / 2));
    for (let pass = 0; pass < 3; pass++) {
      runningAverage(p.turns, p.tmp, n, half);
      runningAverage(p.inBody, p.tmp, n, half);
    }
  }
  const f = Math.max(0, (d - d0) / SP);
  const i = Math.min(n - 1, Math.floor(f));
  const j = Math.min(n - 1, i + 1);
  const k = Math.min(1, f - i);
  const turns = p.turns[i] + (p.turns[j] - p.turns[i]) * k;
  const weight = p.inBody[i] + (p.inBody[j] - p.inBody[i]) * k;
  return weight > 0 ? turns / weight : 0;
}

// Replaces a[0 .. n) with the sum of a over each index ± half (nothing past either end), using tmp.
function runningAverage(a, tmp, n, half) {
  let sum = 0;
  for (let i = 0; i < Math.min(n, half); i++) sum += a[i];
  for (let i = 0; i < n; i++) {
    if (i + half < n) sum += a[i + half];
    tmp[i] = sum;
    if (i - half >= 0) sum -= a[i - half];
  }
  for (let i = 0; i < n; i++) a[i] = tmp[i];
}

// Where the body is drawn at arc length d back from the head, as [x, y] (into `out` if given).
export function slitherPoint(s, d, out = [0, 0]) {
  const { sway, wave, bend } = slitherSize(s, size);
  const len = bodyLength(s.L);
  pointAlong(s, d, B);
  out[0] = B[0];
  out[1] = B[1];

  const share = envelope(s, d, sway, wave);
  if (share === 0) return out;

  const curve = turning(s, d, wave);
  // No sway where the trail turns SLITHER_STILL × as sharply as the Snake's tightest turn, eased with a
  // smoothstep so the sway fades in and out without a corner.
  const x = Math.min(1, curve / ((SLITHER_STILL * bend) / SLITHER_BEND));
  const fade = 1 - x * x * (3 - 2 * x);
  if (fade === 0) return out;

  // Sideways: across the trail here.
  pointAlong(s, Math.max(0, d - SP), A);
  pointAlong(s, Math.min(len, d + SP), C);
  const cax = A[0] - C[0], cay = A[1] - C[1];
  const ca = Math.hypot(cax, cay);
  if (ca < 1e-6) return out;

  const off = sway * fit(s, sway, wave, bend) * share * fade * Math.sin(headPhase(s, wave) - (2 * Math.PI * d) / wave);

  // Sideways: across the line from the point behind to the point ahead.
  out[0] += (-cay / ca) * off;
  out[1] += (cax / ca) * off;
  return out;
}
