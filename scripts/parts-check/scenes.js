// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The motion set (spec 12): short scripted scenes, each built to show one kind of motion, played the same way every
// run. A Snake here is shaped like the game's (x, y, angle, L, r, trail), so the game's drawing code draws it as it
// would a real one; a script says how it steers, Bounces, wants to eat and grows, step by step.

import { SP, SPEED, radiusFor, bodyLength, turnRateFor, PLAYER_COLOR } from '../../src/logic/rules.js';

export const DT = 1 / 60;

export function scripted({ L = 60, x = 0, y = 0, angle = 0, prio = 0, script }) {
  const xs = [], ys = [];
  const s = {
    x, y, angle, wantAngle: angle, L, r: radiusFor(L), color: PLAYER_COLOR, isPlayer: true, alive: true, t: 0, want: false, prio,
    trail: { n: 0, pushed: 0, x: (i) => xs[i], y: (i) => ys[i] },
  };
  const need = () => Math.ceil(bodyLength(s.L) / SP) + 4;
  for (let i = 0; i < need(); i++) { xs.push(x - Math.cos(angle) * (i + 1) * SP); ys.push(y - Math.sin(angle) * (i + 1) * SP); }
  s.trail.n = s.trail.pushed = xs.length;
  // where the tail's tip is, on the trail (for a camera that watches the tail)
  s.tailAt = () => { const k = Math.min(xs.length - 1, Math.round(bodyLength(s.L) / SP)); return [xs[k], ys[k]]; };
  let since = 0;
  s.step = (dt) => {
    const c = script(s.t, s);
    s.t += dt;
    if (c.L) { s.L = c.L; s.r = radiusFor(s.L); }
    const om = (c.turn || 0) * turnRateFor(s.L);
    s.angle += om * dt + (c.bounce || 0);
    s.wantAngle = s.angle + om * 0.25;
    const d = SPEED * dt;
    s.x += Math.cos(s.angle) * d;
    s.y += Math.sin(s.angle) * d;
    since += d;
    while (since >= SP) { since -= SP; xs.unshift(s.x - Math.cos(s.angle) * since); ys.unshift(s.y - Math.sin(s.angle) * since); s.trail.pushed++; }
    const n = Math.min(xs.length, need());
    xs.length = ys.length = n;
    s.trail.n = n;
    s.want = !!c.want;
  };
  return s;
}

// true on the one step that passes `at`; a chomp every `every` seconds, open for `len`
const once = (t, at) => t <= at && t + DT > at;
const chomp = (t, every, len = 0.35, from = 0) => t > from && (t - from) % every < len;
const deg = (d) => (d * Math.PI) / 180;

// Each scene: its Snakes (prio: who is drawn on top, the Player highest, then longer over shorter), how long it runs,
// and where the camera looks (default: the first Snake's head).
export const SCENES = [
  { name: 'turn', secs: 4, snakes: () => [scripted({ L: 60, script: (t) => ({
    turn: t < 0.5 ? 0 : t < 1.4 ? 1 : t < 2.3 ? -1 : Math.sin((t - 2.3) * 7), want: chomp(t, 1.3, 0.3, 0.6) }) })] },
  { name: 'mouth', secs: 3, snakes: () => [scripted({ L: 60, script: (t) => ({ turn: 0.25 * Math.sin(t * 2), want: chomp(t, 0.6, 0.3) }) })] },
  // a Bounce turns the Snake by up to 90° (spec 4): one each, from a glancing one to the most
  ...[30, 45, 60, 75, 90].map((a) => ({ name: `bounce-${a}`, secs: 1.6, snakes: () => [scripted({ L: 60, script: (t) => ({ bounce: once(t, 0.5) ? deg(a) : 0 }) })] })),
  { name: 'curl', secs: 4, snakes: () => [scripted({ L: 12, script: (t) => ({ turn: t < 0.3 ? 0 : 1, want: chomp(t, 0.9, 0.3, 1) }) })] },
  { name: 'cross-self', secs: 5, snakes: () => [scripted({ L: 60, script: (t) => ({
    turn: t > 0.6 && t < 3.3 ? -1 : t > 3.6 ? 0.8 : 0, want: chomp(t, 0.7, 0.35, 2.2) }) })] },
  // round and round, so the body crosses the same place two and three times (stacked crossings)
  { name: 'circle', secs: 6, snakes: () => [scripted({ L: 90, script: (t) => ({ turn: t < 0.3 ? 0 : 1, want: chomp(t, 1.1, 0.3, 1) }) })] },
  // a 90° Bounce, then straight on round the same way, back over its own body
  { name: 'bounce-cross', secs: 4, snakes: () => [scripted({ L: 70, script: (t) => ({ bounce: once(t, 0.8) ? deg(90) : 0, turn: t < 0.8 ? 0.3 * Math.sin(t * 4) : t > 0.9 && t < 3.4 ? 1 : 0 }) })] },
  // two 90° Bounces in quick succession (a U-turn), then turning hard back across its own body: the one move that
  // brings the body back over a Part on the back, which folds flat under it (spec 8.2)
  { name: 'double-bounce', secs: 3, snakes: () => [scripted({ L: 60, script: (t) => ({ bounce: once(t, 0.5) || once(t, 0.75) ? deg(90) : 0, turn: t > 0.8 ? 1 : 0, want: chomp(t, 0.9, 0.3, 1.2) }) })] },
  { name: 'crossed', secs: 4, zoom: 1.6, cam: () => [0, 0], snakes: () => [
    scripted({ L: 40, x: -120, y: 0, angle: 0, prio: 1, script: (t) => ({ turn: 0.15 * Math.sin(t * 3) }) }),
    scripted({ L: 70, x: -100, y: -300, angle: Math.PI / 2, prio: 2, script: (t) => ({ want: chomp(t, 1.0, 0.3) }) }),
    scripted({ L: 20, x: 120, y: 300, angle: -Math.PI / 2, prio: 0, script: (t) => ({ turn: 0.1, want: chomp(t, 0.8, 0.3) }) }),
  ] },
  // biting: the jaw goes under the body bitten. A smaller Snake bites a bigger one's body ...
  { name: 'bite-bigger', secs: 3, zoom: 1.6, cam: () => [-40, -80], snakes: () => [
    scripted({ L: 90, x: -100, y: -60, angle: 0, prio: 1, script: () => ({}) }),
    scripted({ L: 30, x: -20, y: -330, angle: Math.PI / 2, prio: 0, script: (t) => ({ want: t > 1.2 && t < 2.4 }) }),
  ] },
  // ... and the Player bites a smaller one's
  { name: 'bite-smaller', secs: 3, zoom: 1.6, cam: () => [100, 80], snakes: () => [
    scripted({ L: 30, x: 60, y: 120, angle: 0, prio: 0, script: () => ({}) }),
    scripted({ L: 60, x: 140, y: -150, angle: Math.PI / 2, prio: 1, script: (t) => ({ want: t > 1.4 && t < 2.6 }) }),
  ] },
  // the tail end (spec 8.2): a Bounce's corner running down the body to the tail, which swings round it; the tail
  // passing under its own body as a tight turn straightens out; and a small Snake's tail wagging with the Slither. The
  // camera watches the tail.
  { name: 'bounce-tail', secs: 2.8, zoom: 1.8, cam: (sn) => sn[0].tailAt(), snakes: () => [scripted({ L: 30, script: (t) => ({ bounce: once(t, 0.3) ? deg(90) : 0 }) })] },
  { name: 'tail-under', secs: 4.5, zoom: 1.8, cam: (sn) => sn[0].tailAt(), snakes: () => [scripted({ L: 30, script: (t) => ({ turn: t > 0.3 && t < 3 ? 1 : 0 }) })] },
  { name: 'tail-wag', secs: 3, cam: (sn) => sn[0].tailAt(), snakes: () => [scripted({ L: 10, script: (t) => ({ turn: 0.4 * Math.sin(t * 2.5) }) })] },
  { name: 'grow', secs: 4, snakes: () => [scripted({ L: 10, script: (t) => ({ L: 10 + t * 60, turn: 0.6 * Math.sin(t * 1.5), want: chomp(t, 0.8, 0.3) }) })] },
];
