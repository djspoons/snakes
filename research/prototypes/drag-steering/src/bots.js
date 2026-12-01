// PROTOTYPE Bots: just enough behaviour to give the Player something to eat around, dodge and die on.
// They use the Player's exact controls (a wanted direction + Boost), with reaction time, aim error and blunders.
// A rough take on "How Bots behave at each skill level" (djspoons/snakes issue 15).
// Passive, Easy and Medium are what the free-play prototype uses. Good and the Par Bot are used by the
// Round simulation (scripts/round-sim.js) and the Round loop prototype (prototypes/round-loop).

import { wrapAngle, clamp } from './util.js';
import { pointAlong, bodyLength, botLimit, BOT_FULL_FRAC } from './sim.js';

const PROFILES = {
  passive: { react: 0.6, aim: 0.25, blunder: 0.12, look: 110, attack: false, boostFood: false, remains: 1.2, loose: 0.5 },
  easy: { react: 0.45, aim: 0.15, blunder: 0.05, look: 170, attack: false, boostFood: true, remains: 2.5, loose: 0 },
  // Medium adds: picks the richest patch nearby, keeps clear of longer Snakes where they are now (Boosting
  // away from a threat), and attacks opportunistically: a Bite on a clearly shorter Snake crossing its path.
  medium: {
    react: 0.32, aim: 0.08, blunder: 0.025, look: 220, attack: true, boostFood: true, remains: 3, loose: 0,
    patch: true, keepClear: true, view: 350,
  },
  // Good adds: deliberate attacks with Boost, reading where Snakes are heading (keeps clear of the
  // predicted heads of longer Snakes, Boosting away), racing to fresh Remains.
  good: {
    react: 0.25, aim: 0.04, blunder: 0.01, look: 260, attack: true, boostFood: true, remains: 3.5, loose: 0,
    patch: true, keepClear: true, good: true, view: 450,
  },
};

export const SKILL_NAMES = Object.keys(PROFILES);

const OFFSETS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, 2.9];
const FRESH_REMAINS = 8; // s: Remains this young count as "a fight just happened here"

// opts.par: this brain is a Par Bot steering the Player's Snake. Same skill logic, but it never hunts
// other Snakes and always heads for the Goal Length: greedy for Food and Remains, Boosting when worth it.
export function makeBrain(w, skill, opts = {}) {
  const p = PROFILES[skill] ?? PROFILES.easy;
  const vary = () => w.rng.range(0.85, 1.15);
  return {
    skill,
    react: p.react * vary(),
    aim: p.aim * vary(),
    blunder: p.blunder,
    look: p.look * vary(),
    p,
    par: !!opts.par,
    nextThink: 0,
    want: null,
    boostUntil: 0,
  };
}

export function botControl(w, s, dt, grace) {
  const b = s.brain;
  if (w.t >= b.nextThink) {
    think(w, s, grace);
    b.nextThink = w.t + b.react * w.rng.range(0.8, 1.2);
  }
  return { angle: b.want, boost: w.t < b.boostUntil };
}

const speedOf = (w, o) => w.cfg.speed * (o.boosting ? w.cfg.boostMult : 1);
// The same test as the size-decides rule in sim.js: a hitter longer than the body it hits (by the margin) Bites.
const canBite = (w, a, b) => w.cfg.rule === 'size' && a.L > b.L * (1 + w.cfg.sizeMargin / 100);

function think(w, s, grace) {
  const b = s.brain;
  const p = b.p;
  let target = null; // absolute angle
  let targetDist = Infinity;

  // Medium and Good: keep clear of longer Snakes, Boosting away. Good reads where they are heading.
  if (p.keepClear) {
    const esc = escapeFrom(w, s, !!p.good);
    if (esc != null) {
      target = esc;
      targetDist = 0;
      if (s.boostBudget > 0.3 * w.cfg.boostMax) b.boostUntil = w.t + 0.4;
    }
  }

  // Attack (Medium and Good, never during the start grace, never for a Par Bot).
  if (target == null && p.attack && !grace && !b.par) {
    if (p.good) {
      const a = deliberateAttack(w, s, b);
      if (a) [target, targetDist] = a;
    } else {
      const a = opportunisticAttack(w, s);
      if (a) [target, targetDist] = a;
    }
  }

  // Eat: best Food or Remains in view, preferring what's ahead. A Bot near its Length limit is full and
  // doesn't go after Food (it still eats what it runs over).
  const full = !s.isPlayer && s.L >= botLimit(w) * BOT_FULL_FRAC;
  if (target == null && !full) {
    if (p.patch) {
      const e = eatPatch(w, s, b);
      if (e) [target, targetDist] = e;
    } else {
      let best = 0;
      let bestKind = 0;
      w.foodGrid.query(s.x, s.y, 350, (i) => {
        const f = w.food[i];
        if (!f.alive) return;
        const dx = f.x - s.x;
        const dy = f.y - s.y;
        const d = Math.hypot(dx, dy);
        if (d > 350) return;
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
      if (b.par) {
        // Par Bot: Boost whenever it's worth it (lined up on Food close ahead, or Remains a bit further).
        if (p.boostFood && target != null && targetDist < (bestKind ? 260 : 140) && Math.abs(wrapAngle(target - s.angle)) < 0.3 && s.boostBudget > 0.5 * w.cfg.boostMax) {
          b.boostUntil = w.t + 0.35;
        }
      } else if (p.boostFood && target != null && targetDist < 120 && Math.abs(wrapAngle(target - s.angle)) < 0.3 && s.boostBudget > 0.3 * w.cfg.boostMax && w.rng() < 0.3) {
        b.boostUntil = w.t + 0.35;
      }
    }
  }
  if (target == null) target = s.angle + w.rng.range(-0.6, 0.6);

  // Keep off the soft wall, as a sensible Player would.
  const dc = Math.hypot(s.x, s.y);
  if (dc > w.R - 260) {
    const inward = Math.atan2(-s.y, -s.x);
    const k = clamp((dc - (w.R - 260)) / 200, 0, 1);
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

// Medium and Good keep clear of Snakes that would win a Head-on or could Bite them. Medium looks at where
// they are now: a longer Snake's head close by and coming its way. Good reads where Snakes are heading: the
// predicted head of such a Snake near our predicted head, or a Snake that could Bite us heading for the body
// just behind our head. Returns the angle to flee (away from it and off its line), else null.
const LOOKAHEAD = [0.25, 0.5, 0.8];
function escapeFrom(w, s, predict) {
  if (!predict) {
    let worst = null;
    let worstD = Infinity;
    for (const o of w.snakes) {
      if (o === s || !o.alive || o.L < s.L * 0.97) continue;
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
  const sp = speedOf(w, s);
  const neck = pointAlong(s, 40);
  let worst = null;
  let worstD = Infinity;
  for (const o of w.snakes) {
    if (o === s || !o.alive || o.L < s.L * 0.97) continue;
    const d0 = Math.hypot(o.x - s.x, o.y - s.y);
    if (d0 > 400) continue;
    // Assume it may Boost if it has the budget.
    const os = w.cfg.speed * (o.boosting || o.boostBudget > 0.3 * w.cfg.boostMax ? w.cfg.boostMult : 1);
    const biter = canBite(w, o, s);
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

function fleeAngle(s, worst) {
  const away = Math.atan2(s.y - worst.y, s.x - worst.x);
  const side = Math.cos(worst.angle) * (s.y - worst.y) - Math.sin(worst.angle) * (s.x - worst.x) >= 0 ? 1 : -1;
  const off = worst.angle + side * Math.PI / 2;
  return away + wrapAngle(off - away) * 0.5;
}

// Medium, opportunistic: no lining up and no Boost, only a chance taken. Under size decides, a Bite on the
// body of a clearly shorter Snake that lies across its path just ahead; under hitter dies, cutting in front of
// a clearly shorter Snake that is ahead and crossing its path.
function opportunisticAttack(w, s) {
  const size = w.cfg.rule === 'size';
  const ahead = (x, y, cone) => Math.abs(wrapAngle(Math.atan2(y - s.y, x - s.x) - s.angle)) < cone;
  let best = null;
  let bestD = size ? 220 : 300;
  for (const o of w.snakes) {
    if (o === s || !o.alive || o.L * 1.1 > s.L) continue;
    if (Math.hypot(o.x - s.x, o.y - s.y) > bestD + bodyLength(o.L)) continue;
    if (size) {
      const len = Math.min(bodyLength(o.L), 320);
      for (let dd = 25; dd <= len; dd += 30) {
        const [x, y] = pointAlong(o, dd);
        const d = Math.hypot(x - s.x, y - s.y);
        if (d < bestD && ahead(x, y, 0.6)) {
          bestD = d;
          best = [x, y];
        }
      }
    } else {
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      const crossing = Math.abs(Math.sin(wrapAngle(o.angle - s.angle))) > 0.5;
      if (d < bestD && crossing && ahead(o.x, o.y, 1.0)) {
        const lead = 60 + 0.5 * d;
        bestD = d;
        best = [o.x + Math.cos(o.angle) * lead, o.y + Math.sin(o.angle) * lead];
      }
    }
  }
  if (!best) return null;
  return [Math.atan2(best[1] - s.y, best[0] - s.x), bestD];
}

// Good, deliberate: under size decides, line up a Bite on the body just behind a clearly shorter
// Snake's head; under hitter dies, cut off ahead of where a shorter Snake is heading. Boost to close.
function deliberateAttack(w, s, b) {
  const view = b.p.view;
  const size = w.cfg.rule === 'size';
  let victim = null;
  let vd = view;
  for (const o of w.snakes) {
    if (o === s || !o.alive) continue;
    if (size ? !canBite(w, s, o) : o.L * 1.05 > s.L) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < vd) {
      vd = d;
      victim = o;
    }
  }
  if (!victim) return null;
  let ax;
  let ay;
  if (size) {
    // Trail points stay put, so any body point is a still target; nearer the head takes more Length.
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
  } else {
    const T = vd / (w.cfg.speed * 1.5);
    const lead = speedOf(w, victim) * T + 60;
    ax = victim.x + Math.cos(victim.angle) * lead;
    ay = victim.y + Math.sin(victim.angle) * lead;
  }
  const target = Math.atan2(ay - s.y, ax - s.x);
  const dist = Math.hypot(ax - s.x, ay - s.y);
  if (dist < 280 && Math.abs(wrapAngle(target - s.angle)) < 0.35 && s.boostBudget > 0.4 * w.cfg.boostMax) b.boostUntil = w.t + 0.5;
  return [target, dist];
}

// Medium and Good: pick the richest patch in view (Food counted with its neighbours). Good also races to
// fresh Remains.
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
  let best = 0;
  let target = null;
  let targetDist = Infinity;
  let targetFresh = false;
  for (let k = 0; k < seen.length; k += 4) {
    const f = w.food[seen[k]];
    const d = seen[k + 2];
    const a = Math.atan2(f.y - s.y, f.x - s.x);
    const turn = Math.abs(wrapAngle(a - s.angle));
    const score = (seen[k + 3] + 0.5 * cells.get(seen[k + 1])) / (d + 40) / (1 + 0.8 * turn);
    if (score > best) {
      best = score;
      target = a;
      targetDist = d;
      targetFresh = p.good && f.kind === 1 && f.age < FRESH_REMAINS;
    }
  }
  if (target == null) return null;
  // Boost: Good races to fresh Remains; a Par Bot Boosts whenever lined up on Food close ahead; otherwise
  // the Easy-level short bursts to grab Food just ahead.
  const aligned = Math.abs(wrapAngle(target - s.angle)) < 0.3;
  const budget = s.boostBudget / w.cfg.boostMax;
  if (aligned && budget > 0.5 && ((targetFresh && targetDist < 320) || (b.par && targetDist < 160))) b.boostUntil = w.t + 0.4;
  else if (!b.par && aligned && targetDist < 120 && budget > 0.3 && w.rng() < 0.3) b.boostUntil = w.t + 0.35;
  return [target, targetDist];
}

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
      if (loose && (item & 0xffff) > 20) return; // Passive Bots only loosely mind bodies
      // Good: a shorter body is a Bite, not an obstacle; Medium: only a clearly shorter one.
      if (p.good ? canBite(w, s, B) : p.attack && canBite(w, s, B) && s.L > B.L * 1.1) return;
      const t = B.trail;
      const i = item & 0xffff;
      // Medium and Good keep a wider berth from Snakes that could Bite them.
      const extra = p.keepClear && canBite(w, B, s) ? 20 : 8;
      if (Math.hypot(px - t.x(i), py - t.y(i)) < s.r + B.r + extra) {
        hit = true;
        return false;
      }
    });
    if (hit) return d - 20;
  }
  return look;
}
