// PROTOTYPE game logic, renderer-independent: no DOM, no PixiJS. Runs headless from a seed.
// Implements the Core rules resolution (djspoons/snakes issue 6) closely enough to judge feel.

import { mulberry32, wrapAngle, clamp, Trail, Grid, TAU } from './util.js';
import { botControl, makeBrain } from './bots.js';

export const SP = 4; // trail point spacing, world units
const BODY_BASE = 40;
const BODY_PER_L = 8;
export const FOOD_R = 5;
export const REMAINS_R = 8;
const REMAINS_VALUE = 2;
const REMAINS_FRAC = 0.6;
export const REMAINS_LIFE = 45;
const MIN_R = 8;
const MAX_R = 17;
export const SIM_DT = 1 / 60;
export const GRACE = 3; // s after the first touch with no Bot attacks
const BITE_IMMUNE = 0.6;
// A bounce gives no immunity: a head that turns straight back into the body bounces again (it slides along
// it). An earlier 0.25 s immunity let a Boosting head steer back in and cross the body unchecked.

export const bodyLength = (L) => BODY_BASE + Math.max(0, L) * BODY_PER_L;
export const radiusFor = (L, cfg) =>
  MIN_R + (MAX_R - MIN_R) * clamp((L - cfg.startLength) / Math.max(1, cfg.fullLength - cfg.startLength), 0, 1);
export const headRadius = (s) => s.r * 1.15;

// Prototype guard, not a rule: in free play, Length stops growing at twice "full size" so the worst case is
// bounded. Round worlds have no such guard (Goal Lengths keep rising); there the Bot Length limit bounds Bots.
export const maxLength = (cfg) => cfg.fullLength * 2;

// Bot Length limit (Rounds only; djspoons/snakes issue 17): no Bot ends a Round longer than the Goal
// Length. A Bot's limit is 90% of the Goal, approached with diminishing returns: each piece of Food or
// Remains adds its value × (1 − Length / limit), so the Length number still ticks up but never reaches
// the limit. From 95% of its limit a Bot is "full" and stops going after Food (bots.js). The Player and
// free play grow by the normal rules.
export const BOT_LIMIT_FRAC = 0.9;
export const BOT_FULL_FRAC = 0.95;
export const botLimit = (w) => (w.round ? w.round.goalLength * BOT_LIMIT_FRAC : Infinity);
function growth(w, s, v) {
  if (s.isPlayer || !w.round) return v;
  return v * Math.max(0, 1 - s.L / botLimit(w));
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function turnRate(s, cfg) {
  const t = clamp((s.L - cfg.startLength) / Math.max(1, cfg.fullLength - cfg.startLength), 0, 1);
  return cfg.turn / (1 + (cfg.falloff - 1) * t);
}

const BOT_COLORS = [0x4cc9f0, 0xf72585, 0x7bd389, 0xff8c42, 0xb388ff, 0x2ec4b6, 0xff5d73, 0x9ad1ff, 0xe0aaff, 0x80ffdb];
export const PLAYER_COLOR = 0xffd23f;
const FOOD_COLORS = [0xff6b6b, 0x4ecdc4, 0xffe66d, 0x95e06c, 0xc77dff, 0x5ab0ff, 0xff9f1c];

// `round` is optional (see rounds.js): without it this is the play prototype's free-play world, unchanged.
// With it, the Arena, Bot mix, Food and the Player's Start Length come from that Round.
export function createWorld(cfg, seed = 1, round = null) {
  if (round) return createRoundWorld(cfg, seed, round);
  const rng = mulberry32(seed);
  const R = cfg.worst ? 3000 : Math.min(3400, 1800 + 60 * cfg.bots);
  const area = Math.PI * R * R;
  const w = {
    cfg,
    rng,
    R,
    t: 0,
    started: false,
    startT: 0,
    snakes: [],
    nextId: 1,
    food: [],
    freeFood: [],
    foodAlive: 0,
    ordinaryAlive: 0,
    foodTarget: Math.round((area / 15000) * (cfg.worst ? 2.2 : cfg.food)),
    bodyGrid: new Grid(R + 60, 48),
    foodGrid: new Grid(R + 60, 64),
    pendingBots: [],
    gridSnakes: [],
    events: [],
    player: null,
    round: null,
    botCount: cfg.worst ? 30 : cfg.bots,
    maxL: maxLength(cfg),
  };
  // Player near the middle, facing right.
  w.player = addSnake(w, { x: 0, y: 0, angle: 0, L: cfg.startLength, isPlayer: true });
  for (let i = 0; i < w.botCount; i++) spawnBot(w, true);
  while (w.ordinaryAlive < w.foodTarget) spawnFood(w, randomInArena(w, 40), 1, 0);
  return w;
}

// A world for one Round. The Round starts at once (no waiting for a first touch); the ~3 s
// no-attack grace still runs from the start. Clear and failure are judged by roundStatus().
// A Round's Arena is sized for its Bot density (the Round's `density`, in Bots per million square units; 0.7 if
// unset), so a Round feels as busy as intended whatever its Bot count. Small Rounds stop at a minimum radius
// so the wall isn't always in view. Food scales with the Arena's area, so Food per screen stays the same.
export const ARENA_DENSITY = 0.7;
export const ARENA_MIN_R = 1350;
export const arenaRadius = (botCount, density = ARENA_DENSITY) =>
  Math.round(Math.min(3400, Math.max(ARENA_MIN_R, Math.sqrt(botCount / (Math.PI * density * 1e-6)))));

function createRoundWorld(cfg, seed, round) {
  const rng = mulberry32(seed);
  const botCount = round.bots.reduce((n, g) => n + g.count, 0);
  const R = arenaRadius(botCount, round.density);
  const area = Math.PI * R * R;
  const w = {
    cfg,
    rng,
    R,
    t: 0,
    started: false,
    startT: 0,
    snakes: [],
    nextId: 1,
    food: [],
    freeFood: [],
    foodAlive: 0,
    ordinaryAlive: 0,
    foodTarget: Math.round((area / 15000) * round.food),
    bodyGrid: new Grid(R + 60, 48),
    foodGrid: new Grid(R + 60, 64),
    pendingBots: [],
    gridSnakes: [],
    events: [],
    player: null,
    round,
    botCount,
    maxL: Infinity,
  };
  w.player = addSnake(w, { x: 0, y: 0, angle: 0, L: round.startLength, isPlayer: true });
  for (const g of round.bots) {
    for (let i = 0; i < g.count; i++) spawnBot(w, true, { skill: g.skill, L: w.rng.range(g.length[0], g.length[1]) });
  }
  while (w.ordinaryAlive < w.foodTarget) spawnFood(w, randomInArena(w, 40), 1, 0);
  return w;
}

// Round outcome so far: 'playing', 'cleared' (Goal Length reached) or 'died'. Time limits are judged
// by the caller against Par Time, since the limit is a multiple of it.
export function roundStatus(w) {
  if (!w.player.alive) return 'died';
  if (w.player.L >= w.round.goalLength) return 'cleared';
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
    angle,
    wantAngle: angle,
    L,
    boostBudget: w.cfg.boostMax, // seconds of Boost left
    boostArmed: true, // after running dry, Boost waits for the gesture to be let go
    r: 0,
    trail: new Trail(512),
    alive: true,
    boosting: false,
    color: isPlayer ? PLAYER_COLOR : BOT_COLORS[w.nextId % BOT_COLORS.length],
    brain: isPlayer ? null : makeBrain(w, skill),
    immune: new Map(),
    born: w.t,
  };
  s.r = radiusFor(L, w.cfg);
  // Lay the body out straight behind the head.
  const n = Math.ceil(bodyLength(L) / SP) + 1;
  for (let i = n - 1; i >= 0; i--) {
    s.trail.push(x - Math.cos(angle) * SP * (i + 1), y - Math.sin(angle) * SP * (i + 1));
  }
  w.snakes.push(s);
  return s;
}

const SKILLS = ['passive', 'passive', 'easy', 'easy', 'medium'];

// `pick` ({ skill, L }) is used by Round worlds only; free play picks Length and skill at random as before.
function spawnBot(w, initial, pick = null) {
  const cfg = w.cfg;
  let L;
  if (pick) L = pick.L;
  else if (cfg.worst) L = maxLength(cfg);
  else if (initial) L = w.rng() < 0.2 ? w.rng.range(60, 150) : w.rng.range(cfg.startLength, 60);
  else L = w.rng.range(cfg.startLength, cfg.startLength + 20);
  // Somewhere open: head and the whole (straight) body well away from the Player and other heads.
  let p;
  let angle;
  const len = bodyLength(L);
  for (let tries = 0; tries < 40; tries++) {
    p = randomInArena(w, 200);
    angle = w.rng() * TAU;
    const tx = p.x - Math.cos(angle) * len;
    const ty = p.y - Math.sin(angle) * len;
    const pl = w.player;
    const farFromPlayer = !pl || segDist(pl.x, pl.y, p.x, p.y, tx, ty) > 500;
    // Clear of every other Snake both ways: no head near the new body, and the new head not on a body
    // (otherwise a Bot can appear lying across another Snake, which then seems to pass through it).
    const farFromOthers = w.snakes.every((s) => {
      if (!s.alive || segDist(s.x, s.y, p.x, p.y, tx, ty) <= 150) return !s.alive;
      for (let i = 0; i < s.trail.n; i += 4) if (Math.hypot(p.x - s.trail.x(i), p.y - s.trail.y(i)) < 80) return false;
      return true;
    });
    if (farFromPlayer && farFromOthers) break;
  }
  const skill = pick ? pick.skill : SKILLS[Math.floor(w.rng() * SKILLS.length)];
  return addSnake(w, { x: p.x, y: p.y, angle, L, skill });
}

function spawnFood(w, p, v, kind) {
  let i;
  if (w.freeFood.length) i = w.freeFood.pop();
  else {
    i = w.food.length;
    w.food.push({ x: 0, y: 0, v: 0, kind: 0, alive: false, age: 0, ver: 0, color: 0 });
  }
  const f = w.food[i];
  f.x = p.x;
  f.y = p.y;
  f.v = v;
  f.kind = kind;
  f.alive = true;
  f.age = 0;
  f.ver++;
  f.color = FOOD_COLORS[Math.floor(w.rng() * FOOD_COLORS.length)];
  w.foodAlive++;
  if (kind === 0) w.ordinaryAlive++;
  return f;
}

function removeFood(w, i) {
  const f = w.food[i];
  if (!f.alive) return;
  f.alive = false;
  f.ver++;
  w.foodAlive--;
  if (f.kind === 0) w.ordinaryAlive--;
  w.freeFood.push(i);
}

// Position at arc length `d` back from the head along the body.
export function pointAlong(s, d) {
  const t = s.trail;
  const d0 = Math.hypot(s.x - t.x(0), s.y - t.y(0));
  if (d <= d0 || t.n < 2) {
    const k = d0 > 0 ? d / d0 : 0;
    return [s.x + (t.x(0) - s.x) * k, s.y + (t.y(0) - s.y) * k];
  }
  const f = (d - d0) / SP;
  const i = Math.min(Math.floor(f), t.n - 2);
  const k = Math.min(1, f - i);
  return [t.x(i) + (t.x(i + 1) - t.x(i)) * k, t.y(i) + (t.y(i + 1) - t.y(i)) * k];
}

// control: { angle: number|null, boost: boolean }
export function step(w, dt, playerControl) {
  w.events.length = 0;
  if (!w.started) return;
  const cfg = w.cfg;
  w.t += dt;

  // Bots decide (same controls as the Player).
  for (const s of w.snakes) {
    if (!s.alive) continue;
    const c = s.isPlayer ? playerControl : botControl(w, s, dt, w.t - w.startT < GRACE);
    move(w, s, c, dt);
  }

  // Rebuild grids.
  w.bodyGrid.clear();
  w.gridSnakes = w.snakes.slice(); // grid items index into this snapshot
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

  collide(w);
  eat(w, dt);

  // Remains fade away; ordinary Food tops up.
  for (let i = 0; i < w.food.length; i++) {
    const f = w.food[i];
    if (!f.alive) continue;
    f.age += dt;
    if (f.kind === 1 && f.age > REMAINS_LIFE) removeFood(w, i);
  }
  for (let k = 0; k < 25 && w.ordinaryAlive < w.foodTarget; k++) spawnFood(w, randomInArena(w, 40), 1, 0);

  // Replace dead Bots.
  const alive = w.snakes.filter((s) => s.alive);
  if (alive.length !== w.snakes.length) w.snakes = alive;
  for (let i = w.pendingBots.length - 1; i >= 0; i--) {
    const pb = w.pendingBots[i];
    if (w.t >= pb.at) {
      w.pendingBots.splice(i, 1);
      // In a Round, a replacement is a small Bot that keeps the skill of the one that died.
      const r = w.round;
      spawnBot(w, false, r ? { skill: pb.skill, L: w.rng.range(r.replaceLength[0], r.replaceLength[1]) } : null);
    }
  }
}

function move(w, s, c, dt) {
  const cfg = w.cfg;
  const R = w.R;
  if (c.angle != null) {
    s.wantAngle = c.angle;
    const d = wrapAngle(c.angle - s.angle);
    const m = turnRate(s, cfg) * dt;
    s.angle = wrapAngle(s.angle + clamp(d, -m, m));
  }
  // Boost costs no Length. It runs on a budget of Boost time (a leaky bucket): it drains while
  // Boosting and recharges while not, up to a maximum. Run it dry and it stops until the gesture is let go.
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
    s.boostBudget = Math.min(cfg.boostMax, s.boostBudget + dt / cfg.boostRecharge);
  }
  const speed = cfg.speed * (s.boosting ? cfg.boostMult : 1);
  s.r = radiusFor(s.L, cfg);
  s.px = s.x; // where the head was, so a bounce knows which side it came from
  s.py = s.y;
  let nx = s.x + Math.cos(s.angle) * speed * dt;
  let ny = s.y + Math.sin(s.angle) * speed * dt;
  // Soft wall: slide along the edge, direction bends to follow it.
  const lim = R - s.r;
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
  // Extend the trail in fixed steps toward the head.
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

function collide(w) {
  const cfg = w.cfg;
  const m = 1 - cfg.hitMargin / 100;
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
      if (bi === a) return; // own body is harmless
      const B = S[bi];
      if (!B.alive) return;
      const i = item & 0xffff;
      if (i * SP < headRadius(B) * 1.5) return; // head region: counted as Head-on
      // After a Bite the biter passes over the rest of that body for a moment, but only while it is still
      // big enough to Bite it.
      const imm = A.immune.get(B.id);
      if (imm && imm > w.t && A.L > B.L * (1 + cfg.sizeMargin / 100)) return;
      const t = B.trail;
      const d = Math.hypot(A.x - t.x(i), A.y - t.y(i));
      if (d < (hr + B.r) * m && d < bestD) {
        bestD = d;
        best = { A, B, i };
      }
    });
    if (best) bodyHits.push(best);
  }

  for (const [A, B] of headOns) {
    if (!A.alive || !B.alive) continue;
    if (Math.abs(A.L - B.L) < 0.5) {
      kill(w, A, 'headon', B);
      kill(w, B, 'headon', A);
    } else if (A.L > B.L) kill(w, B, 'headon', A);
    else kill(w, A, 'headon', B);
  }
  for (const { A, B, i } of bodyHits) {
    if (!A.alive || !B.alive) continue;
    if (cfg.rule === 'hitter') kill(w, A, 'body', B);
    else if (A.L > B.L * (1 + cfg.sizeMargin / 100)) bite(w, A, B, i);
    else bounce(w, A, B, i, m);
  }
}

// Size decides: a hitter that isn't longer than the body it hits (by the margin, 0 by default) bounces off it instead of dying.
function bounce(w, A, B, i, m) {
  const t = B.trail;
  const px = t.x(i);
  const py = t.y(i);
  let nx = A.x - px;
  let ny = A.y - py;
  let d = Math.hypot(nx, ny);
  if (d < 1e-6) {
    // Degenerate: use the perpendicular of B's body there, on A's side.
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
  // Push out on the side the head came from. If it has already crossed the body's centre line (it can
  // at the head end, which only counts as Head-on), the side it is on now is the wrong one.
  if (A.px != null) {
    const j = Math.min(i + 1, t.n - 1);
    const k = Math.max(i - 1, 0);
    let qx = t.y(j) - t.y(k); // perpendicular to the body here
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
  }
  const push = (headRadius(A) + B.r) * m + 1;
  A.x = px + nx * push;
  A.y = py + ny * push;
  let hx = Math.cos(A.angle);
  let hy = Math.sin(A.angle);
  const dot = hx * nx + hy * ny;
  if (dot < 0) {
    hx -= 2 * dot * nx;
    hy -= 2 * dot * ny;
    A.angle = Math.atan2(hy, hx);
  }
  w.events.push({ type: 'bounce', snake: A, by: B, x: A.x, y: A.y });
}

function dropRemains(w, s, fromD, toD, lostL) {
  const total = lostL * REMAINS_FRAC;
  const count = Math.max(1, Math.min(60, Math.round(total / REMAINS_VALUE)));
  const v = Math.max(REMAINS_VALUE, total / count);
  for (let k = 0; k < count; k++) {
    const d = fromD + ((toD - fromD) * (k + 0.5)) / count;
    const [x, y] = pointAlong(s, d);
    const jx = w.rng.range(-s.r * 0.6, s.r * 0.6);
    const jy = w.rng.range(-s.r * 0.6, s.r * 0.6);
    spawnFood(w, { x: x + jx, y: y + jy }, v, 1);
  }
}

function kill(w, s, cause, by) {
  if (!s.alive) return;
  dropRemains(w, s, 0, bodyLength(s.L), Math.max(s.L, 4));
  s.alive = false;
  w.events.push({ type: 'death', snake: s, cause, by, x: s.x, y: s.y });
  if (!s.isPlayer) w.pendingBots.push({ at: w.t + 2, skill: s.brain.skill });
}

function bite(w, A, B, i) {
  const cutD = i * SP + Math.hypot(B.x - B.trail.x(0), B.y - B.trail.y(0));
  const newL = (cutD - BODY_BASE) / BODY_PER_L;
  A.immune.set(B.id, w.t + BITE_IMMUNE);
  if (newL < 3) {
    kill(w, B, 'bite', A);
    return;
  }
  const lost = B.L - newL;
  dropRemains(w, B, cutD, bodyLength(B.L), lost);
  B.L = newL;
  B.r = radiusFor(B.L, w.cfg);
  B.trail.trim(Math.ceil(bodyLength(B.L) / SP) + 1);
  w.events.push({ type: 'bite', by: A, snake: B, x: A.x, y: A.y, lost });
}

function eat(w, dt) {
  for (const s of w.snakes) {
    if (!s.alive) continue;
    const hr = headRadius(s);
    const magnet = hr * 3 + 10;
    w.foodGrid.query(s.x, s.y, magnet + REMAINS_R, (i) => {
      const f = w.food[i];
      if (!f.alive) return;
      const fr = f.kind ? REMAINS_R : FOOD_R;
      const dx = s.x - f.x;
      const dy = s.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d < hr + fr) {
        s.L = Math.min(w.maxL, s.L + growth(w, s, f.v));
        removeFood(w, i);
        w.events.push({ type: 'eat', snake: s, x: f.x, y: f.y, kind: f.kind, color: f.color });
      } else if (d < magnet + fr) {
        // gentle pull toward the mouth
        const k = Math.min(1, (260 * dt) / d);
        f.x += dx * k;
        f.y += dy * k;
        f.ver++;
      }
    });
  }
}

export function start(w) {
  if (!w.started) {
    w.started = true;
    w.startT = w.t;
  }
}
