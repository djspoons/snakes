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
// - Turns: the sway is drawn on top of them as on a straight body.

import { pointAlong } from '../logic/world.js';
import {
  SP, SPEED, NECK, HIT_SCALE, SLITHER_BEND, SLITHER_RAMP, radiusFor, headRadius, turnRateFor, bodyLength,
} from '../logic/rules.js';

const SMALLEST_HEAD = headRadius({ r: radiusFor(0) });

// The sway each side, the length of one wave, and how sharply its bends curve (1 / radius) on a straight body.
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
export const TAPER_TIP = 0.55;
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

// How much of the full sway the body has at arc length d: none in the neck, a smoothstep up to full over
// SLITHER_RAMP waves, and easing down along the tail.
function envelope(s, d, sway, wave) {
  const neck = NECK * headRadius(s);
  if (d <= neck) return 0;
  const u = Math.min(1, (d - neck) / (SLITHER_RAMP * wave));
  return u * u * (3 - 2 * u) * tailShare(s, d, sway);
}

const phases = new WeakMap(); // Snake → { ground, phase }: how far its head had come, and the wave's phase there

// The wave's phase at the head. It moves on by 2π per wave of ground the head covers, so a spot the body
// slides over keeps its phase. It's kept per Snake, not worked out from the whole distance travelled, so a
// change of wave length (eating, a Bite) bends the body only a little, more toward the tail, instead of
// jumping by a share of every wave the Snake has ever travelled.
function headPhase(s, wave) {
  // How far along its path the head is: trail point i was the (pushed − 1 − i)th laid down.
  const t = s.trail;
  const ground = (t.pushed - 1) * SP + Math.hypot(s.x - t.x(0), s.y - t.y(0));
  let p = phases.get(s);
  if (!p) phases.set(s, (p = { ground, phase: 0 }));
  if (ground !== p.ground) {
    p.phase = (p.phase + (2 * Math.PI * (ground - p.ground)) / wave) % (2 * Math.PI);
  }
  p.ground = ground;
  return p.phase;
}

// Where the body is drawn at arc length d back from the head, as [x, y] (into `out` if given).
export function slitherPoint(s, d, out = [0, 0]) {
  const { sway, wave } = slitherSize(s, size);
  const len = bodyLength(s.L);
  pointAlong(s, d, B);
  out[0] = B[0];
  out[1] = B[1];

  const share = envelope(s, d, sway, wave);
  if (share === 0) return out;

  pointAlong(s, Math.max(0, d - SP), A);
  pointAlong(s, Math.min(len, d + SP), C);
  const cax = A[0] - C[0], cay = A[1] - C[1];
  const ca = Math.hypot(cax, cay);
  if (ca < 1e-6) return out;

  const off = sway * share * Math.sin(headPhase(s, wave) - (2 * Math.PI * d) / wave);
  // Sideways: across the line from the point behind to the point ahead.
  out[0] += (-cay / ca) * off;
  out[1] += (cax / ca) * off;
  return out;
}
