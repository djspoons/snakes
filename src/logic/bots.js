// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Bots (spec section 5): each one gives the Player's exact controls (a wanted direction and Boost)
// from a brain with a reaction time, an aim error and blunders. Higher skill only sees, decides and
// aims better. The numbers are tuned and the Round table's Target Times depend on them, as does the
// order of every random draw: keep both when changing this file.

import { wrapAngle, clamp } from './util.js';
import { SPEED, BOOST_MULT, BOOST_MAX, BOT_FULL_FRAC, bodyLength, canBite } from './rules.js';
import { pointAlong, botLimit, REMAINS } from './world.js';
import { speedMult, has } from './power-ups.js';

// The levels (spec 5), each adding to the one before. react: reaction time, s. aim: standard deviation of the
// aim error, rad (normally distributed, so not a bound).
// blunder: chance of a careless move per decision. look: look-ahead distance for a clear path. view: how far
// Medium and up look for threats and prey. remains: how much more a piece of Remains counts than Food of the
// same worth. loose: Passive minds bodies only loosely. powerUp: how much a Power-up counts, × POWER_UP_WORTH (spec
// 5). Expert only (issue 123): simAttack: attacks as a Simulated Player too. flee: gets away from a longer Snake
// early. hunt: attacks a threat (THREAT_SHARE) first and weighs shorter Snakes as prey. chasePowerUps: Boosts to a Power-up.
const PROFILES = {
  passive: { react: 0.6, aim: 0.25, blunder: 0.12, look: 110, attack: false, boostFood: false, remains: 1.2, loose: 0.5, powerUp: 0.5 },
  easy: { react: 0.45, aim: 0.15, blunder: 0.05, look: 170, attack: false, boostFood: true, remains: 2.5, loose: 0, powerUp: 1 },
  // Medium: the richest patch nearby, keeps clear of longer Snakes (Boosting away), and opportunistic
  // attacks on a clearly shorter Snake crossing just ahead.
  medium: {
    react: 0.32, aim: 0.08, blunder: 0.025, look: 220, attack: true, boostFood: true, remains: 3, loose: 0,
    patch: true, keepClear: true, view: 350, powerUp: 1.5,
  },
  // Good: deliberate attacks with Boost, reads where Snakes are heading, races to fresh Remains.
  good: {
    react: 0.25, aim: 0.04, blunder: 0.01, look: 260, attack: true, boostFood: true, remains: 3.5, loose: 0,
    patch: true, keepClear: true, good: true, view: 450, powerUp: 2,
  },
  // Expert (issue 123): Good's play, sharper, plus what a strong kid does: gets away from longer Snakes early, cuts
  // down the longest Snake it can still Bite before it grows past, races to Power-ups, and attacks even as a
  // Simulated Player. It keeps a small blunder rate, so as a Bot it can be beaten.
  expert: {
    react: 0.2, aim: 0.03, blunder: 0.005, look: 300, attack: true, boostFood: true, remains: 4, loose: 0,
    patch: true, keepClear: true, good: true, view: 550, powerUp: 2.5, simAttack: true, flee: true, hunt: true, chasePowerUps: true,
  },
};

export const SKILLS = Object.keys(PROFILES);

// To a Bot, a Power-up in view counts like Food worth POWER_UP_WORTH × its level's powerUp (spec 5).
export const POWER_UP_WORTH = 4;

export const VARIATION = 0.15; // each Bot's react, aim and look are its level's × a random factor within ±VARIATION
export const REDECIDE_JITTER = 0.2; // each re-decision comes its reaction time × a random factor within ±REDECIDE_JITTER after the last
const OFFSETS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, 2.9]; // directions tried in turn, rad off the wanted one
const FRESH_REMAINS = 8; // seconds: Remains this young mean a fight just happened there (Good counts them double)
// Medium only: it attacks a Snake whose Length × CLEARLY_SHORTER ≤ its own, and passes over the body of one whose
// Length × CLEARLY_SHORTER < its own. Good attacks and passes over any strictly shorter Snake (canBite).
const CLEARLY_SHORTER = 1.1;
const SIMPLE_VIEW = 350; // how far Passive and Easy look for Food
const WALL_ZONE = 260; // within this of the wall, steer inward
const NECK_TARGET = 40; // Good watches the body this far behind its own head

// opts.simulatedPlayer: a Simulated Player steering the Player's Snake (Round simulation, ?sim=). Same
// skill, but it never attacks (except at Expert) and always heads for the Goal Length, Boosting when lined up on Food.
export function makeBrain(w, skill, opts = {}) {
  const p = PROFILES[skill] ?? PROFILES.easy;
  const vary = () => w.rng.range(1 - VARIATION, 1 + VARIATION);
  return {
    skill,
    react: p.react * vary(),
    aim: p.aim * vary(),
    blunder: p.blunder,
    look: p.look * vary(),
    p,
    simulatedPlayer: !!opts.simulatedPlayer,
    nextThink: 0,
    want: null,
    boostUntil: 0,
  };
}

// The control for this step: re-decides only every reaction time.
export function botControl(w, s, dt, grace) {
  const b = s.brain;
  if (w.t >= b.nextThink) {
    think(w, s, grace);
    b.nextThink = w.t + b.react * w.rng.range(1 - REDECIDE_JITTER, 1 + REDECIDE_JITTER);
  }
  return { angle: b.want, boost: w.t < b.boostUntil };
}

const speedOf = (o) => SPEED * (o.boosting ? BOOST_MULT : 1) * speedMult(o);

function think(w, s, grace) {
  const b = s.brain;
  const p = b.p;
  let target = null; // an absolute angle
  let targetDist = Infinity;

  // Medium and up: keep clear of longer Snakes, Boosting away. Expert also gets away early.
  if (p.keepClear) {
    const esc = escapeFrom(w, s, !!p.good) ?? (p.flee ? fleeEarly(w, s) : null);
    if (esc != null) {
      target = esc;
      targetDist = 0;
      if (s.boostBudget > 0.3 * BOOST_MAX) b.boostUntil = w.t + 0.4;
    }
  }

  // Attack: Medium and up, never during the start grace, never a Simulated Player below Expert. Expert attacks only a
  // threat here, a Snake almost as long as it; a shorter one is prey, weighed below with what there is to eat.
  // A Simulated Player with Super Bite attacks too, as a kid would (issue 305).
  const mayAttack = p.attack && !grace && (!b.simulatedPlayer || p.simAttack || has(s, 'bite'));
  if (target == null && mayAttack) {
    const a = p.hunt ? lineUp(w, s, b, threatTo(s, w, p.view)) : p.good ? deliberateAttack(w, s, b) : opportunisticAttack(w, s);
    if (a) [target, targetDist] = a;
  }

  // Eat: the best Food, Remains or Power-up in view, preferring what's ahead. A full Bot doesn't go after any
  // of them (it still eats what it runs over).
  const full = !s.isPlayer && s.L >= botLimit(w) * BOT_FULL_FRAC;
  if (target == null && !full) {
    if (p.patch) {
      const e = eatPatch(w, s, b);
      // Expert: a shorter Snake in view is worth going after when it beats the best there is to eat.
      const prey = p.hunt && mayAttack ? preyFor(w, s, p.view, e ? e[2] : 0) : null;
      const a = prey ? lineUp(w, s, b, prey) : null;
      if (a) [target, targetDist] = a;
      else if (e) [target, targetDist] = e;
    } else {
      let best = 0;
      let bestKind = 0;
      w.foodGrid.query(s.x, s.y, SIMPLE_VIEW, (i) => {
        const f = w.food[i];
        if (!f.alive) return;
        const dx = f.x - s.x;
        const dy = f.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d > SIMPLE_VIEW) return;
        const a = Math.atan2(dy, dx);
        const turn = Math.abs(wrapAngle(a - s.angle));
        const score = ((f.kind ? p.remains : 1) * f.v) / (d + 40) / (1 + 0.8 * turn);
        if (score > best) {
          best = score;
          target = a;
          targetDist = d;
          bestKind = f.kind;
        }
      });
      for (const pu of w.powerUps) {
        const dx = pu.x - s.x;
        const dy = pu.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d > SIMPLE_VIEW) continue;
        const a = Math.atan2(dy, dx);
        const turn = Math.abs(wrapAngle(a - s.angle));
        const score = (POWER_UP_WORTH * p.powerUp) / (d + 40) / (1 + 0.8 * turn);
        if (score > best) {
          best = score;
          target = a;
          targetDist = d;
          bestKind = 0;
        }
      }
      const lined = target != null && Math.abs(wrapAngle(target - s.angle)) < 0.3;
      if (b.simulatedPlayer) {
        // A Simulated Player Boosts whenever it's worth it: Food close ahead, or Remains a bit further.
        if (p.boostFood && lined && targetDist < (bestKind === REMAINS ? 260 : 140) && s.boostBudget > 0.5 * BOOST_MAX) {
          b.boostUntil = w.t + 0.35;
        }
      } else if (p.boostFood && lined && targetDist < 120 && s.boostBudget > 0.3 * BOOST_MAX && w.rng() < 0.3) {
        b.boostUntil = w.t + 0.35;
      }
    }
  }
  if (target == null) target = s.angle + w.rng.range(-0.6, 0.6);

  // Keep off the soft wall, as a sensible Player would.
  const dc = Math.hypot(s.x, s.y);
  if (dc > w.R - WALL_ZONE) {
    const inward = Math.atan2(-s.y, -s.x);
    const k = clamp((dc - (w.R - WALL_ZONE)) / 200, 0, 1);
    target = target + wrapAngle(inward - target) * k;
  }

  // Avoid bodies ahead, unless this is one of its careless moments.
  let chosen = target;
  if (w.rng() >= b.blunder) {
    const look = b.look * (1 + s.L / 300);
    const loose = p.loose > 0 && w.rng() < p.loose;
    let bestClear = -1;
    let bestA = target;
    for (const off of OFFSETS) {
      const a = target + off;
      const c = clearance(w, s, a, look, loose, p);
      if (c >= look) {
        bestA = a;
        bestClear = c;
        break;
      }
      if (c > bestClear) {
        bestClear = c;
        bestA = a;
      }
    }
    chosen = bestA;
  }
  b.want = wrapAngle(chosen + w.rng.gauss() * b.aim);
}

// Medium and Good keep clear of Snakes that would win a Head-on or could Bite them. Medium looks at
// where they are now: a longer head close by and coming its way. Good reads where they are heading:
// such a head's predicted spot near its own predicted head, or a Snake that could Bite it heading for
// the body just behind its head. Returns the angle to flee, else null.
// A Snake to keep clear of: about as long or longer, or one with Super Bite, which can Bite any body (issue 305).
const dangerTo = (o, s) => o.L >= s.L * 0.97 || has(o, 'bite');
const LOOKAHEAD = [0.25, 0.5, 0.8]; // seconds ahead Good reads where other Snakes are heading
function escapeFrom(w, s, predict) {
  if (!predict) {
    let worst = null;
    let worstD = Infinity;
    for (const o of w.snakes) {
      if (o === s || !o.alive || !dangerTo(o, s)) continue;
      const dx = s.x - o.x;
      const dy = s.y - o.y;
      const d = Math.hypot(dx, dy);
      const coming = (Math.cos(o.angle) * dx + Math.sin(o.angle) * dy) / (d || 1);
      if (d < 70 + 2 * (s.r + o.r) && coming > 0.3 && d < worstD) {
        worstD = d;
        worst = o;
      }
    }
    return worst ? fleeAngle(s, worst) : null;
  }
  const sp = speedOf(s);
  const neck = pointAlong(s, NECK_TARGET);
  let worst = null;
  let worstD = Infinity;
  for (const o of w.snakes) {
    if (o === s || !o.alive || !dangerTo(o, s)) continue;
    const d0 = Math.hypot(o.x - s.x, o.y - s.y);
    if (d0 > 400) continue;
    // Assume it may Boost if it has the budget.
    const os = SPEED * (o.boosting || o.boostBudget > 0.3 * BOOST_MAX ? BOOST_MULT : 1) * speedMult(o);
    const biter = canBite(o, s);
    const danger = 50 + 2 * (s.r + o.r);
    let dmin = d0;
    for (const T of LOOKAHEAD) {
      const qx = o.x + Math.cos(o.angle) * os * T;
      const qy = o.y + Math.sin(o.angle) * os * T;
      dmin = Math.min(dmin, Math.hypot(qx - (s.x + Math.cos(s.angle) * sp * T), qy - (s.y + Math.sin(s.angle) * sp * T)));
      if (biter) dmin = Math.min(dmin, Math.hypot(qx - neck[0], qy - neck[1]));
    }
    if (dmin < danger && dmin < worstD) {
      worstD = dmin;
      worst = o;
    }
  }
  return worst ? fleeAngle(s, worst) : null;
}

// Expert: gets away from a clearly longer Snake as soon as it is close and turned its way, well before it is a
// danger, as a strong kid does (issue 123).
export const FLEE_RANGE = 700; // a longer Snake's head within this …
export const FLEE_CONE = 1.0; // … heading within this angle, rad, of straight at it
export const FLEE_CLOSE = 275; // … or this close whatever its heading
function fleeEarly(w, s) {
  let worst = null;
  let worstD = Infinity;
  for (const o of w.snakes) {
    if (o === s || !o.alive || !canBite(o, s)) continue;
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d > FLEE_RANGE || d >= worstD) continue;
    const toward = Math.abs(wrapAngle(Math.atan2(dy, dx) - o.angle)) < FLEE_CONE;
    if (toward || d < FLEE_CLOSE) {
      worstD = d;
      worst = o;
    }
  }
  return worst ? fleeAngle(s, worst) : null;
}

// Away from the threat and off its line, half and half.
function fleeAngle(s, worst) {
  const away = Math.atan2(s.y - worst.y, s.x - worst.x);
  const side = Math.cos(worst.angle) * (s.y - worst.y) - Math.sin(worst.angle) * (s.x - worst.x) >= 0 ? 1 : -1;
  const off = worst.angle + (side * Math.PI) / 2;
  return away + wrapAngle(off - away) * 0.5;
}

// Medium: no lining up and no Boost, only a chance taken: a Bite on the body of a clearly shorter
// Snake lying across its path just ahead.
const OPPORTUNITY = 220; // Medium attacks only a Snake within this distance …
const OPPORTUNITY_CONE = 0.6; // … and within this angle, rad, of straight ahead
function opportunisticAttack(w, s) {
  const ahead = (x, y) => Math.abs(wrapAngle(Math.atan2(y - s.y, x - s.x) - s.angle)) < OPPORTUNITY_CONE;
  let best = null;
  let bestD = OPPORTUNITY;
  for (const o of w.snakes) {
    // With Super Bite, any Snake it can Bite will do (issue 305).
    if (o === s || !o.alive || !canBite(s, o) || (o.L * CLEARLY_SHORTER > s.L && !has(s, 'bite'))) continue;
    if (Math.hypot(o.x - s.x, o.y - s.y) > bestD + bodyLength(o.L)) continue;
    const len = Math.min(bodyLength(o.L), 320);
    for (let dd = 25; dd <= len; dd += 30) {
      const [x, y] = pointAlong(o, dd);
      const d = Math.hypot(x - s.x, y - s.y);
      if (d < bestD && ahead(x, y)) {
        bestD = d;
        best = [x, y];
      }
    }
  }
  if (!best) return null;
  return [Math.atan2(best[1] - s.y, best[0] - s.x), bestD];
}

// Good: line up a Bite on the body just behind the nearest shorter Snake's head, Boosting to close.
function deliberateAttack(w, s, b) {
  let victim = null;
  let vd = b.p.view;
  for (const o of w.snakes) {
    if (o === s || !o.alive || !canBite(s, o)) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < vd) {
      vd = d;
      victim = o;
    }
  }
  return lineUp(w, s, b, victim);
}

// Expert sorts the Snakes it can Bite in two (issue 123). A threat is at least THREAT_SHARE of its Length: it could
// soon grow past, so Expert attacks the longest in view ahead of anything to eat. A shorter one is prey: worth
// PREY_WORTH × its Length, like a piece of Food of that worth, so a tiny Snake loses to a Power-up and most lose to a
// rich patch of Remains.
export const THREAT_SHARE = 0.75;
export const PREY_WORTH = 0.5;
function threatTo(s, w, view) {
  let victim = null;
  for (const o of w.snakes) {
    if (o === s || !o.alive || !canBite(s, o) || o.L < THREAT_SHARE * s.L) continue;
    if (Math.hypot(o.x - s.x, o.y - s.y) < view && (!victim || o.L > victim.L)) victim = o;
  }
  return victim;
}
// The shorter Snake whose score, counted as eatPatch counts a piece, beats `beat`, or null.
function preyFor(w, s, view, beat) {
  let victim = null;
  let best = beat;
  for (const o of w.snakes) {
    if (o === s || !o.alive || !canBite(s, o) || o.L >= THREAT_SHARE * s.L) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d > view) continue;
    const turn = Math.abs(wrapAngle(Math.atan2(o.y - s.y, o.x - s.x) - s.angle));
    const score = (PREY_WORTH * o.L) / (d + 40) / (1 + 0.8 * turn);
    if (score > best) {
      best = score;
      victim = o;
    }
  }
  return victim;
}

// Lines up a Bite on the body just behind the victim's head, Boosting to close; null with no victim.
function lineUp(w, s, b, victim) {
  if (!victim) return null;
  // Trail points stay put, so any body point is a still target; nearer the head takes more Length.
  let ax;
  let ay;
  let best = Infinity;
  const len = bodyLength(victim.L);
  for (const dd of [30, 60, 100, 160, 240]) {
    if (dd > len) break;
    const [x, y] = pointAlong(victim, dd);
    const score = Math.hypot(x - s.x, y - s.y) + 0.4 * dd;
    if (score < best) {
      best = score;
      ax = x;
      ay = y;
    }
  }
  const target = Math.atan2(ay - s.y, ax - s.x);
  const dist = Math.hypot(ax - s.x, ay - s.y);
  if (dist < 280 && Math.abs(wrapAngle(target - s.angle)) < 0.35 && s.boostBudget > 0.4 * BOOST_MAX) b.boostUntil = w.t + 0.5;
  return [target, dist];
}

export const POWER_UP_DASH = 400; // Expert Boosts to a Power-up lined up within this (issue 123)

// Medium and Good: the richest patch in view (each piece counted with its neighbors). Good also
// races to fresh Remains, counted double.
const PATCH = 90;
function eatPatch(w, s, b) {
  const p = b.p;
  const view = p.view;
  const cells = new Map();
  const seen = [];
  w.foodGrid.query(s.x, s.y, view, (i) => {
    const f = w.food[i];
    if (!f.alive) return;
    const d = Math.hypot(f.x - s.x, f.y - s.y);
    if (d > view) return;
    let v = f.kind ? p.remains * f.v : f.v;
    if (p.good && f.kind && f.age < FRESH_REMAINS) v *= 2;
    const key = Math.floor(f.x / PATCH) * 4096 + Math.floor(f.y / PATCH);
    cells.set(key, (cells.get(key) ?? 0) + v);
    seen.push(i, key, d, v);
  });
  // A Power-up counts on its own, not with a patch: its entry's index is -1 - its place in w.powerUps.
  for (let k = 0; k < w.powerUps.length; k++) {
    const pu = w.powerUps[k];
    const d = Math.hypot(pu.x - s.x, pu.y - s.y);
    if (d <= view) seen.push(-1 - k, NaN, d, POWER_UP_WORTH * p.powerUp);
  }
  let best = 0;
  let target = null;
  let targetDist = Infinity;
  let targetFresh = false;
  let targetPowerUp = false;
  for (let k = 0; k < seen.length; k += 4) {
    const f = seen[k] >= 0 ? w.food[seen[k]] : w.powerUps[-1 - seen[k]];
    const patch = seen[k] >= 0 ? cells.get(seen[k + 1]) : 0;
    const d = seen[k + 2];
    const a = Math.atan2(f.y - s.y, f.x - s.x);
    const turn = Math.abs(wrapAngle(a - s.angle));
    const score = (seen[k + 3] + 0.5 * patch) / (d + 40) / (1 + 0.8 * turn);
    if (score > best) {
      best = score;
      target = a;
      targetDist = d;
      targetFresh = p.good && f.kind === REMAINS && f.age < FRESH_REMAINS;
      targetPowerUp = seen[k] < 0;
    }
  }
  if (target == null) return null;
  // Boost: Good races to fresh Remains; a Simulated Player Boosts when lined up on Food close ahead; otherwise
  // the Easy-level short bursts to grab Food just ahead.
  const aligned = Math.abs(wrapAngle(target - s.angle)) < 0.3;
  const budget = s.boostBudget / BOOST_MAX;
  if (p.chasePowerUps && targetPowerUp && aligned && budget > 0.3 && targetDist < POWER_UP_DASH) b.boostUntil = w.t + 0.4; // Expert races to a Power-up
  else if (aligned && budget > 0.5 && ((targetFresh && targetDist < 320) || (b.simulatedPlayer && targetDist < 160))) b.boostUntil = w.t + 0.4;
  else if (!b.simulatedPlayer && aligned && targetDist < 120 && budget > 0.3 && w.rng() < 0.3) b.boostUntil = w.t + 0.35;
  return [target, targetDist, best];
}

// How far a Bot can go in direction a before it would touch a body it minds (up to look).
function clearance(w, s, a, look, loose, p) {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const S = w.gridSnakes;
  for (let d = 20; d <= look; d += 20) {
    const px = s.x + ca * d;
    const py = s.y + sa * d;
    if (Math.hypot(px, py) > w.R - s.r - 10) return d * 1.5; // the wall is soft: a mild hazard
    let hit = false;
    w.bodyGrid.query(px, py, s.r + 30, (item) => {
      const B = S[item >> 16];
      if (B === s || !B.alive) return;
      if (loose && (item & 0xffff) > 20) return; // Passive Bots mind bodies only loosely
      // Good: a shorter body is a Bite, not an obstacle. Medium: only a clearly shorter one.
      if (p.good ? canBite(s, B) : p.attack && canBite(s, B) && (s.L > B.L * CLEARLY_SHORTER || has(s, 'bite'))) return;
      const t = B.trail;
      const i = item & 0xffff;
      // Medium and Good keep a wider berth from Snakes that could Bite them.
      const extra = p.keepClear && canBite(B, s) ? 20 : 8;
      if (Math.hypot(px - t.x(i), py - t.y(i)) < s.r + B.r + extra) {
        hit = true;
        return false;
      }
    });
    if (hit) return d - 20;
  }
  return look;
}
