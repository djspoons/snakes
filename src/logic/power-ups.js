// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Power-ups (spec section 4.10): items in the Arena that give any Snake that eats one an ability for a while,
// Super Speed, Super Magnet, Fangs or Scales. canBite in rules.js applies Fangs and Scales. A Snake's abilities are seconds left by kind, in s.abilities.
//
// Placement draws from its own random generator, not the world's, so a Round without Power-ups plays exactly
// as it did before Power-ups. As in world.js, keep the order of every draw: the Target Times were measured with it.

import { makeRng, TAU } from './util.js';
import {
  SPAWN_TRIES, POWER_UP_R, POWER_UP_DELAY, POWER_UP_WALL_GAP, POWER_UP_CLEAR_HEADS, POWER_UP_GAP,
  SUPER_SPEED_MULT, SUPER_SPEED_TIME, SUPER_MAGNET_REACH, SUPER_MAGNET_PULL, SUPER_MAGNET_TIME, FANGS_TIME, SCALES_TIME,
} from './rules.js';

// The kinds, as a Round's powerUps counts name them: Super Speed, Super Magnet, Fangs and Scales.
export const KINDS = ['speed', 'magnet', 'fangs', 'scales'];

// How long each kind's ability lasts.
export const ABILITY_TIME = { speed: SUPER_SPEED_TIME, magnet: SUPER_MAGNET_TIME, fangs: FANGS_TIME, scales: SCALES_TIME };

// A new Snake's abilities: none.
export const noAbilities = () => ({ speed: 0, magnet: 0, fangs: 0, scales: 0 });

// Whether Snake s has this kind's ability now. Death ends every ability (a new Snake, such as a replacement Bot,
// starts with none, and so does every Snake in a new Round).
export const has = (s, kind) => s.alive && s.abilities[kind] > 0;

// The end of a Round ends every ability (spec 4.10): the Arena stays on screen, frozen, behind the Round's card
// or the end screen, with no ability showing.
export function endAbilities(w) {
  for (const s of w.snakes) for (const k of KINDS) s.abilities[k] = 0;
}

// What Super Speed and Super Magnet multiply, for a Snake with or without them.
export const speedMult = (s) => (has(s, 'speed') ? SUPER_SPEED_MULT : 1);
export const magnetReachMult = (s) => (has(s, 'magnet') ? SUPER_MAGNET_REACH : 1);
export const magnetPullMult = (s) => (has(s, 'magnet') ? SUPER_MAGNET_PULL : 1);

// The Round's Power-ups, one kind for each: its powerUps counts ({ speed: 2, fangs: 1 }; none or missing: no
// Power-ups) dealt out a kind at a time, so in a crowded Arena no one kind gets all the spots.
export function mixOf(round) {
  const left = { ...round.powerUps };
  const mix = [];
  while (KINDS.some((k) => left[k] > 0)) for (const k of KINDS) if (left[k]-- > 0) mix.push(k);
  return mix;
}

// Places every Power-up when the Round is set up, once its Snakes and Food are placed.
export function setUpPowerUps(w, seed) {
  w.powerUpRng = makeRng((seed ^ 0x5eed9) >>> 0);
  w.powerUps = []; // { x, y, kind }
  w.powerUpsDue = []; // { t, kind }: when a new one appears, and its kind
  // A spot that doesn't fit now (a crowded Swarm) is tried again at every step once the Round starts.
  for (const kind of mixOf(w.round)) if (!place(w, kind)) w.powerUpsDue.push({ t: 0, kind });
}

// A spot at least POWER_UP_WALL_GAP inside the wall, POWER_UP_CLEAR_HEADS from every live head and POWER_UP_GAP
// from every Power-up already in the Arena, in up to SPAWN_TRIES tries, for one of this kind. Returns whether one fit.
function place(w, kind) {
  const rng = w.powerUpRng;
  for (let tries = 0; tries < SPAWN_TRIES; tries++) {
    const r = (w.R - POWER_UP_WALL_GAP) * Math.sqrt(rng());
    const a = rng() * TAU;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (w.snakes.some((s) => s.alive && Math.hypot(s.x - x, s.y - y) < POWER_UP_CLEAR_HEADS)) continue;
    if (w.powerUps.some((p) => Math.hypot(p.x - x, p.y - y) < POWER_UP_GAP)) continue;
    w.powerUps.push({ x, y, kind });
    return true;
  }
  return false;
}

// Snake s, with head radius headR, eats every Power-up under its head. No magnet pulls one, and it adds no
// Length: it gives its ability for the full time, the same kind again starting it over.
export function eatPowerUps(w, s, headR) {
  for (let i = w.powerUps.length - 1; i >= 0; i--) {
    const p = w.powerUps[i];
    if (Math.hypot(s.x - p.x, s.y - p.y) >= headR + POWER_UP_R) continue;
    w.powerUps.splice(i, 1);
    s.abilities[p.kind] = ABILITY_TIME[p.kind];
    w.powerUpsDue.push({ t: w.t + POWER_UP_DELAY, kind: p.kind });
    w.events.push({ type: 'power-up', snake: s, x: p.x, y: p.y, kind: p.kind });
  }
}

// Each step: a new Power-up of the same kind for each one eaten POWER_UP_DELAY ago, if a spot fits (else it tries next step).
export function topUpPowerUps(w) {
  for (let i = w.powerUpsDue.length - 1; i >= 0; i--) {
    if (w.t >= w.powerUpsDue[i].t && place(w, w.powerUpsDue[i].kind)) w.powerUpsDue.splice(i, 1);
  }
}

// Snake winner just won a Head-on against loser (spec 4.10, issue 236): it takes every ability the loser had, for the
// time the loser had left. For a kind the winner has already, it keeps the longer of the two times: times don't add up.
export function stealAbilities(w, winner, loser) {
  const kinds = KINDS.filter((k) => loser.abilities[k] > 0);
  for (const k of kinds) {
    winner.abilities[k] = Math.max(winner.abilities[k], loser.abilities[k]);
    loser.abilities[k] = 0;
  }
  if (kinds.length) w.events.push({ type: 'steal', snake: winner, from: loser, kinds, x: winner.x, y: winner.y });
}

// A step's time off every ability Snake s has.
export function runDown(s, dt) {
  for (const k of KINDS) s.abilities[k] = Math.max(0, s.abilities[k] - dt);
}
