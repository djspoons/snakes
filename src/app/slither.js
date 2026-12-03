// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Slither (spec 8.2): the sideways wave drawn along a Snake's body behind its neck. It's drawn only:
// collisions, Bites, Bounces and Remains all use the trail. Pure geometry, no PixiJS, so it runs in Node.
//
// - How big: the sway each side is the hidden collision margin against the smallest possible head,
//   (1 − HIT_SCALE) × (smallest head radius + this body's radius), so a head never hits a body it visibly
//   hasn't touched.
// - How long: the bends are SLITHER_BEND × as sharp as the Snake's tightest turn without Boost.
// - Pinned to the ground: the wave's phase moves on with the ground the head covers, so the body slides
//   through a wave that stays put on the floor.
// - The neck: no sway within NECK × head radius of the head, then up to full over SLITHER_RAMP waves.
// - Already turning: a stretch of body sways less the more the trail under it already curves, and not at
//   all where it curves as sharply as the Slither's own bends.

import { pointAlong } from '../logic/world.js';
import {
  SP, SPEED, NECK, HIT_SCALE, SLITHER_BEND, SLITHER_RAMP,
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

const A = [0, 0];
const B = [0, 0];
const M = [0, 0];
const C = [0, 0];

// The wave's phase at the head. It moves on by 2π per wave of ground the head covers, so a spot the body
// slides over keeps its phase. It's kept per Snake, not worked out from the whole distance travelled, so a
// change of wave length (eating, a Bite) bends the body only a little, more toward the tail, instead of
// jumping by a share of every wave the Snake has ever travelled.
const phases = new WeakMap(); // Snake → { ground, phase }
function headPhase(s, wave) {
  // How far along its path the head is: trail point i was the (pushed − 1 − i)th laid down.
  const t = s.trail;
  const ground = (t.pushed - 1) * SP + Math.hypot(s.x - t.x(0), s.y - t.y(0));
  let p = phases.get(s);
  if (!p) {
    p = { ground, phase: 0 };
    phases.set(s, p);
  } else if (ground !== p.ground) {
    p.phase = (p.phase + (2 * Math.PI * (ground - p.ground)) / wave) % (2 * Math.PI);
    p.ground = ground;
  }
  return p.phase;
}

// Where the body is drawn at arc length d back from the head, as [x, y] (into `out` if given).
export function slitherPoint(s, d, out = [0, 0]) {
  const { sway, wave, bend } = slitherSize(s, size);
  const len = bodyLength(s.L);
  pointAlong(s, d, B);
  out[0] = B[0];
  out[1] = B[1];

  // The neck, then the ramp up to full sway (smoothstep).
  const neck = NECK * headRadius(s);
  if (d <= neck) return out;
  const u = Math.min(1, (d - neck) / (SLITHER_RAMP * wave));
  const ramp = u * u * (3 - 2 * u);

  // How sharply the trail already bends here: the circle through three points a quarter wave apart, the
  // window slid to stay on the body near the head and the tail.
  const h = wave / 4;
  const lo = Math.max(0, Math.min(d - h, len - 2 * h));
  const hi = Math.min(len, lo + 2 * h);
  pointAlong(s, lo, A);
  pointAlong(s, (lo + hi) / 2, M);
  pointAlong(s, hi, C);
  const abx = M[0] - A[0], aby = M[1] - A[1];
  const bcx = C[0] - M[0], bcy = C[1] - M[1];
  const cax = A[0] - C[0], cay = A[1] - C[1];
  const ab = Math.hypot(abx, aby), bc = Math.hypot(bcx, bcy), ca = Math.hypot(cax, cay);
  if (ca < 1e-6) return out;
  const curve = ab * bc > 1e-6 ? (2 * Math.abs(abx * bcy - aby * bcx)) / (ab * bc * ca) : 0;
  const fade = Math.max(0, 1 - curve / bend);
  if (fade === 0) return out;

  const off = sway * ramp * fade * Math.sin(headPhase(s, wave) - (2 * Math.PI * d) / wave);

  // Sideways: across the line from the point behind to the point ahead.
  out[0] += (-cay / ca) * off;
  out[1] += (cax / ca) * off;
  return out;
}
