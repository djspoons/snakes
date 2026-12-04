// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE: Power-ups, for the kids' playtest (issue "Power-ups prototype", map "Power-ups in the Arena").
// Throwaway: the real build comes after the spec change. Every number here is a starting value that the
// grown-ups' tuning settings change while playing (src/app/tuning.js), so they live in one mutable object.
//
// - Where and how often (decided on "Where and how often Power-ups appear"): one per AREA square units, at least
//   MIN, all placed when the Round is set up; the next one DELAY s after one is eaten; at least WALL from the wall
//   and HEADS from every head; it stays until eaten; of the Round's kinds (its `powerUps`), the one there are fewer
//   of. The owner's playtest: Super Speed from Round 3, Super Magnet from Round 5, none before.
// - What eating one does ("How long an ability lasts"): its ability for its time; the same kind again starts it
//   over; both kinds at once on their own timers. No magnet pulls a Power-up, and it adds no Length.
// - Placement draws from its own random generator, so the world's sequence (and with it every Round without
//   Power-ups) stays as the Round simulation measured it.

import { makeRng, TAU } from './util.js';
import { SPAWN_TRIES } from './rules.js';

export const KINDS = ['speed', 'magnet']; // Super Speed and Super Magnet

export const DEFAULTS = Object.freeze({
  size: 20, // a Power-up's radius: about 40 units across (60 across is the fallback if the kids miss them)
  speedTime: 10, // seconds Super Speed lasts
  magnetTime: 10, // seconds Super Magnet lasts
  warn: 2, // an ability's last seconds, when it blinks
  speedMult: 1.5, // Super Speed: always this much faster; Boost still doubles on top
  magnetReach: 3, // Super Magnet: the magnet reaches this many times as far
  magnetPull: 1.5, // and pulls this many times as fast
  area: 2_000_000, // one Power-up per this many square units of Arena …
  min: 2, // … but at least this many
  delay: 5, // seconds after one is eaten before the next appears
  wall: 200, // a new one is at least this far inside the wall …
  heads: 400, // … and at least this far from every head
  worth: 4, // to a Bot, a Power-up counts like Food worth this much Length …
  passive: 0.5, // … × its skill's weight
  easy: 1,
  medium: 1.5,
  good: 2,
});

export const tuning = { ...DEFAULTS };

// The kinds of Power-up a Round has (its powerUps; none or missing: no Power-ups).
const kindsOf = (w) => KINDS.filter((k) => w.round.powerUps?.includes(k));

// How many Power-ups a Round has: from its Arena's area, if it has any kind.
export function powerUpCount(w) {
  if (!kindsOf(w).length) return 0;
  const area = Math.PI * w.R * w.R;
  return Math.round(Math.max(tuning.min, area / tuning.area));
}

// Called once the world's Snakes and Food are placed.
export function setUpPowerUps(w, seed) {
  w.puRng = makeRng((seed ^ 0x5eed9) >>> 0);
  w.powerUps = []; // { x, y, kind }
  w.powerUpsDue = []; // times at which a new one appears
  const n = powerUpCount(w);
  // A spot that doesn't fit now (a crowded Swarm) is tried again at every step once the Round starts.
  for (let i = 0; i < n; i++) if (!place(w)) w.powerUpsDue.push(0);
}

// A spot clear of the wall and every head: up to SPAWN_TRIES tries. Returns false if none fits, to try again later.
function place(w) {
  const rng = w.puRng;
  for (let tries = 0; tries < SPAWN_TRIES; tries++) {
    const r = (w.R - tuning.wall) * Math.sqrt(rng());
    const a = rng() * TAU;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (w.snakes.some((s) => s.alive && Math.hypot(s.x - x, s.y - y) < tuning.heads)) continue;
    // Of the Round's kinds, the one there are fewer of, at random on a tie.
    const kinds = kindsOf(w);
    const n = kinds.map((k) => w.powerUps.filter((p) => p.kind === k).length);
    const fewest = kinds.filter((k, i) => n[i] === Math.min(...n));
    const kind = fewest.length > 1 ? fewest[Math.floor(rng() * fewest.length)] : fewest[0];
    w.powerUps.push({ x, y, kind });
    return true;
  }
  return false;
}

// Snake s eats any Power-up under its head (no magnet pulls them). Returns the Power-ups eaten.
export function eatPowerUps(w, s, headR) {
  for (let i = w.powerUps.length - 1; i >= 0; i--) {
    const p = w.powerUps[i];
    if (Math.hypot(s.x - p.x, s.y - p.y) >= headR + tuning.size) continue;
    w.powerUps.splice(i, 1);
    if (p.kind === 'speed') s.speedLeft = tuning.speedTime;
    else s.magnetLeft = tuning.magnetTime;
    w.powerUpsDue.push(w.t + tuning.delay);
    w.events.push({ type: 'power-up', snake: s, x: p.x, y: p.y, kind: p.kind });
  }
}

// Each step: a new Power-up for each one eaten DELAY s ago (if no spot fits, it tries again next step).
export function topUpPowerUps(w) {
  for (let i = w.powerUpsDue.length - 1; i >= 0; i--) {
    if (w.t >= w.powerUpsDue[i] && place(w)) w.powerUpsDue.splice(i, 1);
  }
}

// What a Power-up is worth to a Bot of this skill, against Food of worth 1.
export const powerUpWorth = (skill) => tuning.worth * (tuning[skill] ?? 1);
