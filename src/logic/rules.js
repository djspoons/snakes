// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every tuned number of the rules, in one place. The spec (section 4) names these constants and says what
// they do; their values live only here. The Round table's Target Times were measured with exactly these
// values: change one and rerun the Round simulation (npm run round-sim).
//
// Distances are in world units (about 1 point on screen at the base zoom), times in seconds, angles in radians.

import { clamp } from './util.js';

// ---- the simulation (spec 3)
export const SIM_DT = 1 / 60; // one fixed step, in seconds
export const MAX_FRAME = 0.1; // the most frame time one frame may add to the step accumulator

// ---- Snakes and Length (spec 4.1)
export const SP = 4; // spacing of a Snake's trail points
export const BODY_BASE = 40; // body length = BODY_BASE + BODY_PER_L × Length
export const BODY_PER_L = 8;
export const MIN_R = 8; // body radius at Length SIZE_FROM and below
export const MAX_R = 17; // body radius at FULL_LENGTH and above
export const SIZE_FROM = 10; // radius and turn rate are measured from this Length, whatever the Start Length
export const FULL_LENGTH = 250; // the Length at which a Snake is full size: widest, and slowest to turn
export const HEAD_SCALE = 1.15; // head radius = body radius × this

// ---- steering (spec 4.2)
export const TURN = 4; // turn rate of a small Snake, rad/s
export const TURN_SLOWDOWN = 1.5; // turn rate = TURN ÷ (1 + TURN_SLOWDOWN × t), t from 0 at SIZE_FROM to 1 at FULL_LENGTH
export const SPEED = 150; // world units per second
export const BOOST_MULT = 2; // speed while Boosting = SPEED × this
export const DEAD_ZONE = 15; // screen points around the head where the steering finger changes nothing
export const JOYSTICK_R = 70; // radius of the joystick's drawn ring, in screen points; a finger further out steers just the same
export const JOYSTICK_DEAD_ZONE = 10; // screen points around the joystick's center where the finger changes nothing

// ---- the Boost budget (spec 4.3)
export const BOOST_MAX = 1; // seconds of Boost the budget holds at most, and starts each Round with
export const BOOST_RECHARGE = 5; // seconds without Boosting to refill 1 s of Boost

// ---- the Arena (spec 4.4)
export const ARENA_MIN_R = 1350; // the smallest Arena radius, whatever the Round's Bots and density
export const ARENA_MAX_R = 3400; // the largest

// ---- Food and Remains (spec 4.5)
export const FOOD_R = 5; // radius of a piece of Food (worth 1 Length)
export const FOOD_AREA = 15000; // one piece of Food per this many square units, × the Round's food factor
export const FOOD_WALL_GAP = 40; // Food is placed at least this far inside the wall
export const FOOD_TOP_UP = 25; // most new pieces of Food added per step while the count is below its target
export const REMAINS_R = 8; // radius of a piece of Remains
export const REMAINS_VALUE = 2; // the least a piece of Remains is worth; pieces = dropped Length ÷ this, rounded
export const REMAINS_FRAC = 0.6; // share of lost Length dropped as Remains
export const REMAINS_MAX_PIECES = 60; // most pieces one loss drops
export const REMAINS_DEATH_MIN = 4; // a death drops Remains for the whole Length, counted as at least this
export const REMAINS_JITTER = 0.6; // each piece lands up to this × the body radius off the body, in x and in y
export const REMAINS_LIFE = 45; // seconds a piece of Remains lasts
export const REMAINS_FADE = 5; // seconds of fading out at the end of its life
export const MAGNET_REACH = 3; // a piece within (head radius × MAGNET_REACH + MAGNET_PAD) + its own radius is pulled in
export const MAGNET_PAD = 10;
export const MAGNET_SPEED = 260; // how fast a pulled piece moves toward the head, units per second

// ---- collisions (spec 4.6)
export const HIT_SCALE = 0.75; // every collision distance × this (a 25% collision margin)
export const HEAD_ON_TIE = 0.5; // Lengths within this of each other: both die
export const NECK = 1.5; // trail points within NECK × head radius of the head aren't body
export const BITE_DEATH = 3; // a Bite leaving less than this kills instead
export const BITE_IMMUNE = 0.6; // seconds the biter passes over that body near the cut
export const BITE_IMMUNE_REACH = 2; // … over its trail points within this × the hit distance of where it was cut

// The chomp (spec 8.2): a Snake's mouth opens once anything it could close on is within MOUTH_LEAD seconds of its
// lips, fully over MOUTH_OPEN seconds, and shuts over MOUTH_SHUT seconds once nothing is.
export const MOUTH_LEAD = 0.3;
export const MOUTH_OPEN = 0.16;
export const MOUTH_SHUT = 0.1;

// ---- death and replacement (spec 4.7)
export const BOT_REPLACE_DELAY = 2; // seconds after a Bot dies until its replacement appears
export const SPAWN_WALL_GAP = 200; // a Bot's head appears at least this far inside the wall
export const SPAWN_TRIES = 40; // random spots tried for a new Bot; the last one is kept if none fits
export const SPAWN_CLEAR_PLAYER = 500; // a spot fits only if no point of the new body is this close to the Player's head
export const SPAWN_CLEAR_HEADS = 150; // … no live Snake's head is this close to the new body
export const SPAWN_CLEAR_BODIES = 80; // … and the new head is this far from every 4th trail point of every other Snake

// ---- the start grace (spec 4.8)
export const GRACE = 3; // seconds after the first touch with no Bot attacks

// ---- the Bot Length limit (spec 4.9)
export const BOT_LIMIT_FRAC = 0.9; // of the Round's Goal Length
export const BOT_FULL_FRAC = 0.95; // of its limit: from here a Bot is full and stops going after Food

// ---- Power-ups (spec 4.10), playtested in the Power-ups prototype (issue 88), and applied in power-ups.js.
export const POWER_UP_R = 26; // radius of a Power-up, for eating it and drawing it (#195: 30% bigger than the prototype's 20)
export const POWER_UP_AREA = 2_000_000; // one Power-up per this many square units of Arena, if the Round has any kind …
export const POWER_UP_MIN = 2; // … but at least this many
export const POWER_UP_DELAY = 5; // seconds after one is eaten until the next appears
export const POWER_UP_WALL_GAP = 200; // a Power-up appears at least this far inside the wall …
export const POWER_UP_CLEAR_HEADS = 400; // … at least this far from every live Snake's head …
export const POWER_UP_GAP = 600; // … and at least this far from every other Power-up, center to center
export const SUPER_SPEED_MULT = 1.5; // speed with Super Speed = SPEED × this, and Boost multiplies on top
export const SUPER_SPEED_TIME = 10; // seconds Super Speed lasts
export const SUPER_MAGNET_REACH = 3; // with Super Magnet, the magnet reaches this many times as far …
export const SUPER_MAGNET_PULL = 1.5; // … and pulls this many times as fast
export const SUPER_MAGNET_TIME = 10; // seconds Super Magnet lasts
export const SUPER_BITE_TIME = 10; // seconds Super Bite lasts (issue 305: a placeholder for play testing)
export const SUPER_SCALES_TIME = 10; // seconds Super Scales last (issue 305: a placeholder for play testing)

// ---- colors (spec 5)
export const PLAYER_COLOR = 0xffd23f; // the Player's Snake, always
// Bots take these in turn.
export const BOT_COLORS = [0x4cc9f0, 0xf72585, 0x7bd389, 0xff8c42, 0xb388ff, 0x2ec4b6, 0xff5d73, 0x9ad1ff, 0xe0aaff, 0x80ffdb];
// Each piece of Food takes one at random.
export const FOOD_COLORS = [0xff6b6b, 0x4ecdc4, 0xffe66d, 0x95e06c, 0xc77dff, 0x5ab0ff, 0xff9f1c];
// The Arena's floor per Round kind: regular, then each Special Round's tint.
export const ARENA_TINT = { regular: 0x111723, swarm: 0x0d2a24, feast: 0x2e2210, giant: 0x241536 };

// ---- the Slither (spec 8.2): drawn only, collisions use the trail
export const SLITHER_BEND = 0.35; // the Slither's bends are this × as sharp as the Snake's tightest turn (without Boost)
export const SLITHER_RAMP = 0.4; // behind the neck, the sway grows to full over this many waves

// ---- derived rules

export const bodyLength = (L) => BODY_BASE + Math.max(0, L) * BODY_PER_L;

// How far a Length is from SIZE_FROM to FULL_LENGTH, 0 to 1.
const sizeT = (L) => clamp((L - SIZE_FROM) / Math.max(1, FULL_LENGTH - SIZE_FROM), 0, 1);

export const radiusFor = (L) => MIN_R + (MAX_R - MIN_R) * sizeT(L);
export const headRadius = (s) => s.r * HEAD_SCALE;
export const turnRateFor = (L) => TURN / (1 + TURN_SLOWDOWN * sizeT(L));

// Size decides: a hitter strictly longer than the Snake it hits Bites; otherwise it bounces. Two abilities change
// that while they last (spec 4.10): a Snake with Super Bite Bites any body, and nothing Bites a Snake in Super Scales.
const holds = (s, kind) => s.alive !== false && (s.abilities?.[kind] ?? 0) > 0;
export const canBite = (a, b) => !holds(b, 'scales') && (a.L > b.L || holds(a, 'bite'));

// The Arena radius for a Round's starting Bot count and density (Bots per million square units).
export const arenaRadius = (botCount, density) =>
  Math.round(Math.min(ARENA_MAX_R, Math.max(ARENA_MIN_R, Math.sqrt(botCount / (Math.PI * density * 1e-6)))));
