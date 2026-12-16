// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The chomp (spec 8.2): how soon anything a Snake's mouth could close on reaches its lips. Judged by time, not
// distance: from the Snake's speed toward it (with Boost and Super Speed) plus, for Food and Remains in the magnet's
// reach, the magnet's pull. Things it could close on: Food, Remains, Power-ups, and a body it can Bite. Never a
// body it would Bounce off. Drawing only: nothing here changes the game.

import { magnetReach, REMAINS } from './world.js';
import {
  SPEED, BOOST_MULT, MAGNET_SPEED, HIT_SCALE, NECK, SP, MAX_R, BITE_IMMUNE_REACH, FOOD_R, REMAINS_R, POWER_UP_R,
  MOUTH_LEAD, headRadius, canBite,
} from './rules.js';
import { speedMult, magnetPullMult } from './power-ups.js';

// Seconds until the soonest thing reaches Snake s's lips: 0 if something already touches them, Infinity if nothing
// is coming within `horizon` seconds. onPulled(i, k), if given, is called for each piece w.food[i] the magnet is
// pulling in, with k from 0 (at the magnet's edge) to 1 (at the lips).
export function timeToMouth(w, s, horizon = MOUTH_LEAD, onPulled = null) {
  const hr = headRadius(s);
  const ca = Math.cos(s.angle);
  const sa = Math.sin(s.angle);
  const v = SPEED * (s.boosting ? BOOST_MULT : 1) * speedMult(s);
  const mag = magnetReach(s);
  const pull = MAGNET_SPEED * magnetPullMult(s);
  let best = Infinity;
  // how soon a thing at (dx, dy) from the head, `gap` from the lips, arrives, closing at `closing`
  const arrive = (gap, closing) => {
    if (gap <= 0) best = 0;
    else if (closing > 0) best = Math.min(best, gap / closing);
  };

  const R = mag + REMAINS_R + v * horizon;
  w.foodGrid.query(s.x, s.y, R, (i) => {
    const f = w.food[i];
    if (!f.alive) return;
    const dx = f.x - s.x;
    const dy = f.y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > R * R) return; // the grid hands back whole cells
    const d = Math.sqrt(d2) || 1e-6;
    const fr = f.kind === REMAINS ? REMAINS_R : FOOD_R;
    const pulled = d < mag + fr;
    const closing = (v * (dx * ca + dy * sa)) / d;
    if (pulled) arrive(d - hr - fr, closing + pull);
    // not pulled yet: the head's own speed to the magnet's edge, then helped by the pull the rest of the way
    else if (mag > hr && closing > 0) arrive((d - mag - fr) / closing + (mag - hr) / (closing + pull), 1);
    else arrive(d - hr - fr, closing);
    if (pulled && onPulled) onPulled(i, Math.max(0, Math.min(1, (mag + fr - d) / Math.max(1, mag - hr))));
  });

  // a Power-up isn't pulled in, so only one the head's path runs through arrives: when the head reaches its edge
  for (const p of w.powerUps ?? []) {
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const reach = hr + POWER_UP_R;
    const along = dx * ca + dy * sa;
    const across2 = dx * dx + dy * dy - along * along;
    if (dx * dx + dy * dy <= reach * reach) arrive(0, 0);
    else if (along > 0 && across2 < reach * reach) arrive(along - Math.sqrt(reach * reach - across2), v);
  }

  // bodies it can Bite: the hit distance as in a collision (spec 4.6), past the neck, not where it's immune
  const S = w.gridSnakes;
  w.bodyGrid.query(s.x, s.y, hr + MAX_R + 4 + v * horizon, (item) => {
    const B = S[item >> 16];
    if (!B || B === s || !B.alive || !canBite(s, B)) return;
    const i = item & 0xffff;
    if (i >= B.trail.n) return; // cut off by a Bite since the grid was built
    if (i * SP < headRadius(B) * NECK) return;
    const t = B.trail;
    const bx = t.x(i);
    const by = t.y(i);
    const reach = (hr + B.r) * HIT_SCALE;
    const imm = s.immune.get(B.id);
    if (imm && imm.until > w.t && Math.hypot(bx - imm.x, by - imm.y) < reach * BITE_IMMUNE_REACH) return;
    // like a Power-up: only a point the head's path runs through arrives, when the head reaches its hit distance
    const dx = bx - s.x;
    const dy = by - s.y;
    const along = dx * ca + dy * sa;
    const across2 = dx * dx + dy * dy - along * along;
    if (dx * dx + dy * dy <= reach * reach) arrive(0, 0);
    else if (along > 0 && across2 < reach * reach) arrive(along - Math.sqrt(reach * reach - across2), v);
  });
  return best;
}
