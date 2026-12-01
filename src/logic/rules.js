// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every tuned number of the rules, in one place (spec section 4). The Round table's Target Times were
// measured with exactly these values: change one and rerun the Round simulation (npm run round-sim).

import { clamp } from './util.js';

// ---- the simulation (spec 3)
export const SIM_DT = 1 / 60; // one fixed step, in seconds
export const MAX_FRAME = 0.1; // the most frame time one frame may add to the step accumulator

// ---- Snakes and Length (spec 4.1)
export const SP = 4; // trail point spacing, world units
export const BODY_BASE = 40; // body length = BODY_BASE + BODY_PER_L × Length
export const BODY_PER_L = 8;
export const MIN_R = 8; // body radius at Length 10 and below
export const MAX_R = 17; // body radius at FULL_LENGTH and above
export const SIZE_FROM = 10; // radius and turn rate are measured from this Length, whatever the Start Length
export const FULL_LENGTH = 250;
export const HEAD_SCALE = 1.15; // head radius = body radius × this

// ---- steering (spec 4.2)
export const TURN = 4; // rad/s for a small Snake
export const TURN_SLOWDOWN = 1.5; // turn rate = TURN ÷ (1 + TURN_SLOWDOWN × t)
export const SPEED = 150; // world units per second
export const BOOST_MULT = 2;
export const DEAD_ZONE = 15; // screen points around the head where the steering finger changes nothing

// ---- the Boost budget (spec 4.3)
export const BOOST_MAX = 1; // seconds of Boost stored at most
export const BOOST_RECHARGE = 5; // seconds to refill 1 s of Boost

// ---- the Arena (spec 4.4)
export const ARENA_MIN_R = 1350;
export const ARENA_MAX_R = 3400;

// ---- Food and Remains (spec 4.5)
export const FOOD_R = 5;
export const FOOD_AREA = 15000; // one piece of Food per this many square units, × the Round's food factor
export const FOOD_WALL_GAP = 40;
export const FOOD_TOP_UP = 25; // most new pieces per step
export const REMAINS_R = 8;
export const REMAINS_VALUE = 2; // the least a piece of Remains is worth
export const REMAINS_FRAC = 0.6; // share of lost Length dropped as Remains
export const REMAINS_MAX_PIECES = 60;
export const REMAINS_LIFE = 45; // seconds
export const REMAINS_FADE = 5; // fading out over the last seconds of its life
export const MAGNET_SPEED = 260; // units per second

// ---- collisions (spec 4.6)
export const HIT_SCALE = 0.75; // every collision distance × this (a 25% collision margin)
export const HEAD_ON_TIE = 0.5; // Lengths within this of each other: both die
export const NECK = 1.5; // trail points within NECK × head radius of the head aren't body
export const BITE_DEATH = 3; // a Bite leaving less than this kills instead
export const BITE_IMMUNE = 0.6; // seconds the biter passes over the rest of that body

// ---- death and replacement (spec 4.7)
export const BOT_REPLACE_DELAY = 2;
export const SPAWN_WALL_GAP = 200;
export const SPAWN_TRIES = 40;
export const SPAWN_CLEAR_PLAYER = 500;
export const SPAWN_CLEAR_HEADS = 150;
export const SPAWN_CLEAR_BODIES = 80;

// ---- the start grace (spec 4.8)
export const GRACE = 3; // seconds after the first touch with no Bot attacks

// ---- the Bot Length limit (spec 4.9)
export const BOT_LIMIT_FRAC = 0.9; // of the Round's Goal Length
export const BOT_FULL_FRAC = 0.95; // of its limit

// ---- colours (spec 5)
export const PLAYER_COLOR = 0xffd23f;
export const BOT_COLORS = [0x4cc9f0, 0xf72585, 0x7bd389, 0xff8c42, 0xb388ff, 0x2ec4b6, 0xff5d73, 0x9ad1ff, 0xe0aaff, 0x80ffdb];
export const FOOD_COLORS = [0xff6b6b, 0x4ecdc4, 0xffe66d, 0x95e06c, 0xc77dff, 0x5ab0ff, 0xff9f1c];

// ---- derived rules

export const bodyLength = (L) => BODY_BASE + Math.max(0, L) * BODY_PER_L;

// How far a Length is from SIZE_FROM to FULL_LENGTH, 0 to 1.
const sizeT = (L) => clamp((L - SIZE_FROM) / Math.max(1, FULL_LENGTH - SIZE_FROM), 0, 1);

export const radiusFor = (L) => MIN_R + (MAX_R - MIN_R) * sizeT(L);
export const headRadius = (s) => s.r * HEAD_SCALE;
export const turnRateFor = (L) => TURN / (1 + TURN_SLOWDOWN * sizeT(L));

// Size decides: a hitter strictly longer than the Snake it hits Bites; otherwise it bounces.
export const canBite = (a, b) => a.L > b.L;

// The Arena radius for a Round's starting Bot count and density (Bots per million square units).
export const arenaRadius = (botCount, density) =>
  Math.round(Math.min(ARENA_MAX_R, Math.max(ARENA_MIN_R, Math.sqrt(botCount / (Math.PI * density * 1e-6)))));
