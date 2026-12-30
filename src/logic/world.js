// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// One Round's world: the Arena, every Snake, Food and Remains, and the fixed step that moves them
// (spec sections 3 and 4). Headless: no DOM and no renderer, and everything random comes from the
// world's seeded generator, so the same seed and the same Player controls give the same Round.
//
// The order of random draws matters: the Round table's Target Times were measured with this exact
// sequence (scripts/round-sim.js), so keep the order of every w.rng() call when changing this file.

import { makeRng, wrapAngle, clamp, segDist, Trail, Grid, TAU } from './util.js';
import {
  SP, MAX_R, SPEED, BOOST_MULT, BOOST_MAX, BOOST_RECHARGE, FOOD_AREA, FOOD_WALL_GAP, FOOD_TOP_UP,
  FOOD_R, REMAINS_R, REMAINS_VALUE, REMAINS_FRAC, REMAINS_MAX_PIECES, REMAINS_DEATH_MIN, REMAINS_JITTER,
  REMAINS_LIFE, MAGNET_REACH, MAGNET_PAD, MAGNET_SPEED,
  HIT_SCALE, HEAD_ON_TIE, NECK, BITE_DEATH, BITE_IMMUNE, BITE_IMMUNE_REACH, BOT_REPLACE_DELAY, SPAWN_WALL_GAP,
  SPAWN_TRIES, SPAWN_CLEAR_PLAYER, SPAWN_CLEAR_HEADS, SPAWN_CLEAR_BODIES, GRACE, BOT_LIMIT_FRAC,
  BODY_BASE, BODY_PER_L, PLAYER_COLOR, BOT_COLORS, FOOD_COLORS,
  bodyLength, radiusFor, headRadius, turnRateFor, canBite, arenaRadius,
} from './rules.js';
import { makeBrain, botControl } from './bots.js';
import { setUpPowerUps, eatPowerUps, stealAbilities, topUpPowerUps, noAbilities, runDown, speedMult, magnetReachMult, magnetPullMult } from './power-ups.js';

export const FOOD = 0; // a piece's kind: ordinary Food
export const REMAINS = 1; // or Remains

const BODY_CELL = 48;
const FOOD_CELL = 64;
const GRID_PAD = 60;

// The Bot Length limit for this Round (spec 4.9). A Special Round has no Goal Length; its botLimitBase stands in.
export const botLimit = (w) => (w.round.goalLength ?? w.round.botLimitBase) * BOT_LIMIT_FRAC;

// What eating a piece worth v adds: all of it for the Player, less and less for a Bot near its limit.
function growth(w, s, v) {
  if (s.isPlayer) return v;
  return v * Math.max(0, 1 - s.L / botLimit(w));
}

// A world for one Round (the settings from rounds.js: roundSettings). It waits for start(w), the
// Player's first touch; until then step() changes nothing.
export function createWorld(round, seed = 1) {
  const rng = makeRng(seed);
  const botCount = round.bots.reduce((n, g) => n + g.count, 0);
  const R = arenaRadius(botCount, round.density);
  const area = Math.PI * R * R;
  const w = {
    rng,
    R,
    t: 0,
    started: false,
    startT: 0,
    snakes: [],
    nextId: 1,
    food: [], // a pool: dead pieces are reused (freeFood holds their indices)
    freeFood: [],
    foodAlive: 0,
    ordinaryAlive: 0,
    foodTarget: Math.round((area / FOOD_AREA) * round.food),
    bodyGrid: new Grid(R + GRID_PAD, BODY_CELL),
    foodGrid: new Grid(R + GRID_PAD, FOOD_CELL),
    pendingBots: [],
    gridSnakes: [], // the Snakes as they were when the body grid was built (grid items index into it)
    events: [], // what happened in the last step: eat, death, bite, bounce, power-up
    player: null,
    round,
    botCount,
  };
  w.player = addSnake(w, { x: 0, y: 0, angle: 0, L: round.startLength, isPlayer: true });
  for (const g of round.bots) {
    for (let i = 0; i < g.count; i++) spawnBot(w, { skill: g.skill, L: w.rng.range(g.length[0], g.length[1]) });
  }
  while (w.ordinaryAlive < w.foodTarget) spawnFood(w, randomInArena(w, FOOD_WALL_GAP), 1, FOOD);
  setUpPowerUps(w, seed);
  return w;
}

// The Player's first touch: the Round begins and the start grace starts counting.
export function start(w) {
  if (!w.started) {
    w.started = true;
    w.startT = w.t;
  }
}

// Whether Bots are still holding back their attacks (spec 4.8).
export const inGrace = (w) => w.t - w.startT < GRACE;

// The Round so far: 'playing', 'cleared' (Goal Length reached) or 'died'. A Special Round has no Goal Length,
// so it is never cleared. A time limit or a bell is judged by the caller.
export function roundStatus(w) {
  if (!w.player.alive) return 'died';
  if (w.round.goalLength != null && w.player.L >= w.round.goalLength) return 'cleared';
  return 'playing';
}

function randomInArena(w, margin) {
  const r = (w.R - margin) * Math.sqrt(w.rng());
  const a = w.rng() * TAU;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}

function addSnake(w, { x, y, angle, L, isPlayer = false, skill = null }) {
  const s = {
    id: w.nextId++,
    isPlayer,
    x,
    y,
    px: x, // where the head was at the start of the step (a bounce uses it)
    py: y,
    angle,
    wantAngle: angle,
    L,
    boostBudget: BOOST_MAX, // seconds of Boost stored
    boostArmed: true, // after running dry, Boost waits for the gesture to be let go
    boosting: false,
    abilities: noAbilities(), // seconds left of each Power-up's ability (spec 4.10)
    r: radiusFor(L),
    trail: new Trail(512),
    alive: true,
    color: isPlayer ? PLAYER_COLOR : BOT_COLORS[w.nextId % BOT_COLORS.length],
    brain: null,
    immune: new Map(), // Snake id → { until, x, y }: after a Bite, this head passes over that body near the cut at (x, y)
    born: w.t,
  };
  if (!isPlayer) s.brain = makeBrain(w, skill);
  // The body lies straight behind the head.
  const n = Math.ceil(bodyLength(L) / SP) + 1;
  for (let i = n - 1; i >= 0; i--) s.trail.push(x - Math.cos(angle) * SP * (i + 1), y - Math.sin(angle) * SP * (i + 1));
  w.snakes.push(s);
  return s;
}

// A Bot in an open spot (spec 4.7): up to SPAWN_TRIES random tries, keeping the last if none fits.
function spawnBot(w, { skill, L }) {
  let p;
  let angle;
  const len = bodyLength(L);
  for (let tries = 0; tries < SPAWN_TRIES; tries++) {
    p = randomInArena(w, SPAWN_WALL_GAP);
    angle = w.rng() * TAU;
    const tx = p.x - Math.cos(angle) * len;
    const ty = p.y - Math.sin(angle) * len;
    const pl = w.player;
    const farFromPlayer = !pl || segDist(pl.x, pl.y, p.x, p.y, tx, ty) > SPAWN_CLEAR_PLAYER;
    // Clear of every other Snake both ways: no head near the new body, and the new head not on a body
    // (otherwise a Bot can appear lying across another Snake, which looks like passing through it).
    const farFromOthers = w.snakes.every((s) => {
      if (!s.alive) return true;
      if (segDist(s.x, s.y, p.x, p.y, tx, ty) <= SPAWN_CLEAR_HEADS) return false;
      for (let i = 0; i < s.trail.n; i += 4) {
        if (Math.hypot(p.x - s.trail.x(i), p.y - s.trail.y(i)) < SPAWN_CLEAR_BODIES) return false;
      }
      return true;
    });
    if (farFromPlayer && farFromOthers) break;
  }
  return addSnake(w, { x: p.x, y: p.y, angle, L, skill });
}

export function spawnFood(w, p, v, kind) {
  let i;
  if (w.freeFood.length) i = w.freeFood.pop();
  else {
    i = w.food.length;
    w.food.push({ x: 0, y: 0, v: 0, kind: FOOD, alive: false, age: 0, ver: 0, color: 0 });
  }
  const f = w.food[i];
  f.x = p.x;
  f.y = p.y;
  f.v = v;
  f.kind = kind;
  f.alive = true;
  f.age = 0;
  f.ver++; // the renderer redraws a piece whose ver changed
  f.color = FOOD_COLORS[Math.floor(w.rng() * FOOD_COLORS.length)];
  w.foodAlive++;
  if (kind === FOOD) w.ordinaryAlive++;
  return f;
}

function removeFood(w, i) {
  const f = w.food[i];
  if (!f.alive) return;
  f.alive = false;
  f.ver++;
  w.foodAlive--;
  if (f.kind === FOOD) w.ordinaryAlive--;
  w.freeFood.push(i);
}

// The point at arc length d back from the head along the body, as [x, y]. Pass `out` to fill an array
// instead of making a new one.
export function pointAlong(s, d, out = [0, 0]) {
  const t = s.trail;
  const d0 = Math.hypot(s.x - t.x(0), s.y - t.y(0));
  if (d <= d0 || t.n < 2) {
    const k = d0 > 0 ? d / d0 : 0;
    out[0] = s.x + (t.x(0) - s.x) * k;
    out[1] = s.y + (t.y(0) - s.y) * k;
    return out;
  }
  const f = (d - d0) / SP;
  const i = Math.min(Math.floor(f), t.n - 2);
  const k = Math.min(1, f - i);
  out[0] = t.x(i) + (t.x(i + 1) - t.x(i)) * k;
  out[1] = t.y(i) + (t.y(i + 1) - t.y(i)) * k;
  return out;
}

// One fixed step. playerControl: { angle: number | null, boost: boolean }.
export function step(w, dt, playerControl) {
  w.events.length = 0;
  if (!w.started) return;
  w.t += dt;

  // 1. Every Snake gets its control and moves.
  const grace = inGrace(w);
  for (const s of w.snakes) {
    if (!s.alive) continue;
    const c = s.isPlayer ? playerControl : botControl(w, s, dt, grace);
    move(w, s, c, dt);
  }

  // The spatial grids, rebuilt from where everything is now.
  w.bodyGrid.clear();
  w.gridSnakes = w.snakes.slice();
  for (let si = 0; si < w.gridSnakes.length; si++) {
    const s = w.gridSnakes[si];
    if (!s.alive) continue;
    const t = s.trail;
    for (let i = 0; i < t.n; i += 2) w.bodyGrid.insert((si << 16) | i, t.x(i), t.y(i));
  }
  w.foodGrid.clear();
  for (let i = 0; i < w.food.length; i++) {
    const f = w.food[i];
    if (f.alive) w.foodGrid.insert(i, f.x, f.y);
  }

  // 2. Collisions. 3. Eating.
  collide(w);
  eat(w, dt);

  // 4. Remains age and fade; ordinary Food tops up; dead Bots are replaced.
  for (let i = 0; i < w.food.length; i++) {
    const f = w.food[i];
    if (!f.alive) continue;
    f.age += dt;
    if (f.kind === REMAINS && f.age > REMAINS_LIFE) removeFood(w, i);
  }
  for (let k = 0; k < FOOD_TOP_UP && w.ordinaryAlive < w.foodTarget; k++) spawnFood(w, randomInArena(w, FOOD_WALL_GAP), 1, FOOD);
  topUpPowerUps(w);

  const alive = w.snakes.filter((s) => s.alive);
  if (alive.length !== w.snakes.length) w.snakes = alive;
  for (let i = w.pendingBots.length - 1; i >= 0; i--) {
    const pb = w.pendingBots[i];
    if (w.t >= pb.at) {
      w.pendingBots.splice(i, 1);
      const rl = w.round.replaceLength;
      spawnBot(w, { skill: pb.skill, L: w.rng.range(rl[0], rl[1]) });
    }
  }
}

function move(w, s, c, dt) {
  if (c.angle != null) {
    s.wantAngle = c.angle;
    const d = wrapAngle(c.angle - s.angle);
    const m = turnRateFor(s.L) * dt;
    s.angle = wrapAngle(s.angle + clamp(d, -m, m));
  }
  // Boost costs no Length: it runs on a budget (a leaky bucket) that drains while Boosting and refills
  // while not. Run it dry and Boost stays off until the gesture is let go (spec 4.3).
  const wantBoost = !!c.boost;
  if (!wantBoost) s.boostArmed = true;
  s.boosting = wantBoost && s.boostArmed && s.boostBudget > 0;
  if (s.boosting) {
    s.boostBudget -= dt;
    if (s.boostBudget <= 0) {
      s.boostBudget = 0;
      s.boostArmed = false;
    }
  } else {
    s.boostBudget = Math.min(BOOST_MAX, s.boostBudget + dt / BOOST_RECHARGE);
  }
  // Super Speed counts if the Snake had it at the start of the step; its abilities then run down (spec 4.10).
  const speed = SPEED * (s.boosting ? BOOST_MULT : 1) * speedMult(s);
  runDown(s, dt);
  s.r = radiusFor(s.L);
  s.px = s.x;
  s.py = s.y;
  let nx = s.x + Math.cos(s.angle) * speed * dt;
  let ny = s.y + Math.sin(s.angle) * speed * dt;
  // The soft wall (spec 4.4): the head is held inside, and a heading outward bends to slide along it.
  const lim = w.R - s.r;
  const dist = Math.hypot(nx, ny);
  if (dist > lim) {
    const ux = nx / dist;
    const uy = ny / dist;
    nx = ux * lim;
    ny = uy * lim;
    let hx = Math.cos(s.angle);
    let hy = Math.sin(s.angle);
    const out = hx * ux + hy * uy;
    if (out > 0) {
      hx -= out * ux;
      hy -= out * uy;
      if (Math.hypot(hx, hy) < 1e-3) {
        hx = -uy;
        hy = ux;
      }
      s.angle = Math.atan2(hy, hx);
    }
  }
  s.x = nx;
  s.y = ny;
  // The trail grows in fixed steps toward the head and is cut to the body length.
  const t = s.trail;
  let lx = t.x(0);
  let ly = t.y(0);
  let dd = Math.hypot(s.x - lx, s.y - ly);
  while (dd >= SP) {
    const k = SP / dd;
    lx += (s.x - lx) * k;
    ly += (s.y - ly) * k;
    t.push(lx, ly);
    dd -= SP;
  }
  t.trim(Math.ceil(bodyLength(s.L) / SP) + 1);
}

// Spec 4.6. Every hit is found first, from where the Snakes are after moving, then Head-ons are
// resolved, then body hits.
function collide(w) {
  const m = HIT_SCALE;
  const S = w.gridSnakes;
  const headOns = [];
  for (let a = 0; a < S.length; a++) {
    const A = S[a];
    if (!A.alive) continue;
    for (let b = a + 1; b < S.length; b++) {
      const B = S[b];
      if (!B.alive) continue;
      const d = Math.hypot(A.x - B.x, A.y - B.y);
      if (d < (headRadius(A) + headRadius(B)) * m) headOns.push([A, B]);
    }
  }
  const bodyHits = [];
  for (let a = 0; a < S.length; a++) {
    const A = S[a];
    if (!A.alive) continue;
    const hr = headRadius(A);
    let best = null;
    let bestD = Infinity;
    w.bodyGrid.query(A.x, A.y, hr + MAX_R + 4, (item) => {
      const bi = item >> 16;
      if (bi === a) return; // its own body is harmless
      const B = S[bi];
      if (!B.alive) return;
      const i = item & 0xffff;
      if (i * SP < headRadius(B) * NECK) return; // the neck counts only as a Head-on
      const t = B.trail;
      const reach = (hr + B.r) * m;
      // After a Bite the biter passes over that body near the cut for a moment, while still longer, so the
      // head can slide off the cut without nibbling. The rest of the body Bites as usual.
      const imm = A.immune.get(B.id);
      if (imm && imm.until > w.t && canBite(A, B) && Math.hypot(t.x(i) - imm.x, t.y(i) - imm.y) < reach * BITE_IMMUNE_REACH) return;
      const d = Math.hypot(A.x - t.x(i), A.y - t.y(i));
      if (d < reach && d < bestD) {
        bestD = d;
        best = { A, B, i };
      }
    });
    if (best) bodyHits.push(best);
  }

  for (const [A, B] of headOns) {
    if (!A.alive || !B.alive) continue;
    if (Math.abs(A.L - B.L) < HEAD_ON_TIE) {
      kill(w, A, 'headon', B);
      kill(w, B, 'headon', A);
    } else {
      // The longer Snake wins, and takes the shorter one's abilities for the time it had left (spec 4.10).
      const [win, lose] = A.L > B.L ? [A, B] : [B, A];
      kill(w, lose, 'headon', win);
      stealAbilities(w, win, lose);
    }
  }
  // A Bite removes the body from the cut back. A later hit this step on a point at or past an earlier
  // cut on the same Snake hit a section that is gone, so it is no hit at all.
  const cut = new Map();
  for (const { A, B, i } of bodyHits) {
    if (!A.alive || !B.alive) continue;
    if (cut.has(B) && i >= cut.get(B)) continue;
    if (canBite(A, B)) {
      if (bite(w, A, B, i)) cut.set(B, i);
    } else bounce(w, A, B, i, m);
  }
}

// A head that isn't longer than the body it hit is pushed back out on the side it came from, and its
// heading loses its part into the body, so it slides along it like the wall. No immunity: steering back
// in bounces again.
function bounce(w, A, B, i, m) {
  const t = B.trail;
  const px = t.x(i);
  const py = t.y(i);
  let nx = A.x - px;
  let ny = A.y - py;
  let d = Math.hypot(nx, ny);
  if (d < 1e-6) {
    // The head is exactly on the point: use the body's perpendicular there, against the heading.
    const j = Math.min(i + 1, t.n - 1);
    const k = Math.max(i - 1, 0);
    const tx = t.x(k) - t.x(j);
    const ty = t.y(k) - t.y(j);
    nx = -ty;
    ny = tx;
    if (nx * Math.cos(A.angle) + ny * Math.sin(A.angle) > 0) {
      nx = -nx;
      ny = -ny;
    }
    d = Math.hypot(nx, ny) || 1;
  }
  nx /= d;
  ny /= d;
  // If the head has already crossed the body's center line during this step, the side it is on now is
  // the wrong one: mirror the push direction back to the side where the step began.
  const j = Math.min(i + 1, t.n - 1);
  const k = Math.max(i - 1, 0);
  let qx = t.y(j) - t.y(k);
  let qy = t.x(k) - t.x(j);
  const ql = Math.hypot(qx, qy);
  if (ql > 1e-6) {
    qx /= ql;
    qy /= ql;
    const now = nx * qx + ny * qy;
    const before = (A.px - px) * qx + (A.py - py) * qy;
    if (now * before < 0) {
      nx -= 2 * now * qx;
      ny -= 2 * now * qy;
    }
  }
  const push = (headRadius(A) + B.r) * m + 1;
  const ox = A.x;
  const oy = A.y;
  A.x = px + nx * push;
  A.y = py + ny * push;
  // Squeezed between two bodies, the push out of one can carry the head across the other: then the head
  // stays where it began the step instead (spec 12, never pass through).
  if (pushCrosses(w, A, B, ox, oy)) {
    A.x = A.px;
    A.y = A.py;
  }
  // Like the soft wall: only the part of the heading into the body is taken away, so the head turns to
  // slide along it, never more than 90°. "Into the body" is across the body's line there; past the end of
  // the tail, where the head isn't beside the body, it is toward the point that was hit.
  let ux = nx;
  let uy = ny;
  let beside = false;
  if (ql > 1e-6) {
    const side = nx * qx + ny * qy;
    if (Math.abs(side) > 0.5) {
      ux = Math.sign(side) * qx;
      uy = Math.sign(side) * qy;
      beside = true;
    }
  }
  let hx = Math.cos(A.angle);
  let hy = Math.sin(A.angle);
  const dot = hx * ux + hy * uy;
  if (dot < 0) {
    hx -= dot * ux;
    hy -= dot * uy;
    if (Math.hypot(hx, hy) < 1e-3) {
      // Head-on: nothing is left. Beside the body, slide along it toward its tail; onto the end of the tail,
      // turn a quarter, like the wall.
      hx = beside ? t.x(j) - t.x(k) : 0;
      hy = beside ? t.y(j) - t.y(k) : 0;
      if (Math.hypot(hx, hy) < 1e-6) {
        hx = -uy;
        hy = ux;
      }
    }
    A.angle = Math.atan2(hy, hx);
  }
  w.events.push({ type: 'bounce', snake: A, by: B, x: A.x, y: A.y });
}

// Whether moving A's head from (ox, oy) to where it is now crosses the center line of the body of another
// Snake, past its neck, that A can't Bite (other than B, which it was pushed off).
function pushCrosses(w, A, B, ox, oy) {
  const S = w.gridSnakes;
  const mx = (ox + A.x) / 2;
  const my = (oy + A.y) / 2;
  const reach = Math.hypot(A.x - ox, A.y - oy) / 2 + 2 * SP;
  let crosses = false;
  w.bodyGrid.query(mx, my, reach, (item) => {
    if (crosses) return;
    const C = S[item >> 16];
    if (C === A || C === B || !C.alive || canBite(A, C)) return;
    const t = C.trail;
    const i0 = Math.ceil((headRadius(C) * NECK) / SP);
    const c = item & 0xffff;
    for (let i = Math.max(i0, c - 2); i < Math.min(t.n - 1, c + 2); i++) {
      if (segmentsCross(ox, oy, A.x, A.y, t.x(i), t.y(i), t.x(i + 1), t.y(i + 1))) {
        crosses = true;
        return;
      }
    }
  });
  return crosses;
}

function segmentsCross(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y) {
  const d1 = (q2x - q1x) * (p1y - q1y) - (q2y - q1y) * (p1x - q1x);
  const d2 = (q2x - q1x) * (p2y - q1y) - (q2y - q1y) * (p2x - q1x);
  const d3 = (p2x - p1x) * (q1y - p1y) - (p2y - p1y) * (q1x - p1x);
  const d4 = (p2x - p1x) * (q2y - p1y) - (p2y - p1y) * (q2x - p1x);
  return d1 * d2 < 0 && d3 * d4 <= 0; // through a body point counts: the head went across
}

// Remains for lostL Length, spread along the body from arc length fromD to toD (spec 4.5).
function dropRemains(w, s, fromD, toD, lostL) {
  const total = lostL * REMAINS_FRAC;
  const count = Math.max(1, Math.min(REMAINS_MAX_PIECES, Math.round(total / REMAINS_VALUE)));
  const worth = Math.max(REMAINS_VALUE * count, Math.ceil(total));
  const value = Math.floor(worth / count);
  const extra = worth % count;
  for (let k = 0; k < count; k++) {
    const d = fromD + ((toD - fromD) * (k + 0.5)) / count;
    const [x, y] = pointAlong(s, d);
    const jx = w.rng.range(-s.r * REMAINS_JITTER, s.r * REMAINS_JITTER);
    const jy = w.rng.range(-s.r * REMAINS_JITTER, s.r * REMAINS_JITTER);
    spawnFood(w, { x: x + jx, y: y + jy }, value + (k < extra ? 1 : 0), REMAINS);
  }
}

function kill(w, s, cause, by) {
  if (!s.alive) return;
  dropRemains(w, s, 0, bodyLength(s.L), Math.max(s.L, REMAINS_DEATH_MIN));
  s.alive = false;
  // byAbilities: the abilities of the Snake that caused it, as they were at this moment; it may eat a Power-up later
  // in the step. The raw timers: a Snake that died in the same Head-on still had its ability.
  w.events.push({ type: 'death', snake: s, cause, by, byAbilities: by ? { ...by.abilities } : null, x: s.x, y: s.y });
  if (!s.isPlayer) w.pendingBots.push({ at: w.t + BOT_REPLACE_DELAY, skill: s.brain.skill });
}

// The trail runs a little past the end of the body (it's cut to whole points), so a hit can land at or past the
// tail. Cutting there would leave B as long as before or longer: that is no Bite, and the hit counts for nothing.
// Returns whether B was bitten.
function bite(w, A, B, i) {
  const cutD = i * SP + Math.hypot(B.x - B.trail.x(0), B.y - B.trail.y(0));
  const newL = (cutD - BODY_BASE) / BODY_PER_L;
  if (newL >= B.L) return false;
  A.immune.set(B.id, { until: w.t + BITE_IMMUNE, x: B.trail.x(i), y: B.trail.y(i) });
  if (newL < BITE_DEATH) {
    kill(w, B, 'bite', A);
    return true;
  }
  const lost = B.L - newL;
  dropRemains(w, B, cutD, bodyLength(B.L), lost);
  B.L = newL;
  B.r = radiusFor(B.L);
  B.trail.trim(Math.ceil(bodyLength(B.L) / SP) + 1);
  w.events.push({ type: 'bite', by: A, snake: B, x: A.x, y: A.y, lost });
  return true;
}

function eat(w, dt) {
  for (const s of w.snakes) {
    if (!s.alive) continue;
    const hr = headRadius(s);
    const magnet = magnetReach(s);
    const pull = MAGNET_SPEED * magnetPullMult(s);
    w.foodGrid.query(s.x, s.y, magnet + REMAINS_R, (i) => {
      const f = w.food[i];
      if (!f.alive) return;
      const fr = f.kind === REMAINS ? REMAINS_R : FOOD_R;
      const dx = s.x - f.x;
      const dy = s.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d < hr + fr) {
        s.L += growth(w, s, f.v);
        removeFood(w, i);
        w.events.push({ type: 'eat', snake: s, x: f.x, y: f.y, kind: f.kind, color: f.color });
      } else if (d < magnet + fr) {
        const k = Math.min(1, (pull * dt) / d);
        f.x += dx * k;
        f.y += dy * k;
        f.ver++;
      }
    });
    eatPowerUps(w, s, hr);
  }
}

// How far Snake s's magnet reaches, to a piece's edge (spec 4.5), with Super Magnet if it has it (spec 4.10).
export const magnetReach = (s) => (headRadius(s) * MAGNET_REACH + MAGNET_PAD) * magnetReachMult(s);
