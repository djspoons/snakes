// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Rounds (spec section 6): the hand-written Round table (docs/spec/rounds.json, Rounds 1-10), the
// formula for later Rounds, Target Time, and one headless simulated Round played by a Simulated Player.

import { SIM_DT } from './rules.js';
import { createWorld, step, start, roundStatus, inGrace } from './world.js';
import { makeBrain, botControl } from './bots.js';

// Target Time = the Good Simulated Player's median clear time × this factor (spec 6.4).
export const TARGET_TIME_CALIBRATION = 1.0;

// Special Rounds: every 4th Round, in this rotation (spec 6.2).
export const SPECIAL_EVERY = 4;
export const SPECIAL_ROTATION = ['swarm', 'feast', 'giant'];
const FEAST_TIME_LIMIT_FACTOR = 1.5;

// Beyond the table, extra Bots stop once a regular Round has this many.
const BOT_CAP = 12;

// 'swarm', 'feast' or 'giant' for a Special Round, else null.
export const specialKind = (n) =>
  n % SPECIAL_EVERY === 0 ? SPECIAL_ROTATION[(n / SPECIAL_EVERY - 1) % SPECIAL_ROTATION.length] : null;

// The settings for Round n: the table row, or past the table the formula. A formula Round takes its
// Target Time from the table's formulaTargetTimes when the simulation ran it, else targetTime is null.
export function roundSettings(table, n) {
  const row = table.rounds.find((r) => r.round === n);
  if (row) return normalise({ ...row, fromFormula: false });
  return normalise({ ...formulaRound(table, n), targetTime: table.formulaTargetTimes?.[n] ?? null, fromFormula: true });
}

// Target Time for play: the measured one, or for a Round the simulation never ran, its aimSeconds scaled
// by the median targetTime ÷ aimSeconds of the simulated table rows of the same sort (spec 6.4).
export function targetTimeFor(table, r, calibration = TARGET_TIME_CALIBRATION) {
  if (r.targetTime != null) return r.targetTime * calibration;
  const special = r.kind !== 'regular';
  const known = [];
  for (const row of table.rounds) if ((row.kind !== 'regular') === special && row.targetTime) known.push(row.targetTime / row.aimSeconds);
  known.sort((a, b) => a - b);
  const mid = known.length >> 1;
  const ratio = !known.length ? 1 : known.length % 2 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
  return r.aimSeconds * ratio * calibration;
}

// Replacement Bots take the Length range of the Round's shortest Bot group (spec 4.7).
function normalise(r) {
  const shortest = r.bots.reduce((a, g) => (g.length[1] < a.length[1] ? g : a));
  return { replaceLength: shortest.length, ...r };
}

// Spec 6.3: built from the last regular table row, with k = n − that row's number.
function formulaRound(table, n) {
  const last = [...table.rounds].reverse().find((r) => r.kind === 'regular');
  const k = n - last.round;
  const start = last.startLength + 5 * k;
  const kind = specialKind(n);
  const base = { round: n, startLength: start, food: last.food, density: last.density, aimSeconds: last.aimSeconds + 5 * k, targetTime: null };
  if (kind === 'swarm') {
    return { ...base, kind, goalLength: start + 55, food: 0.35, density: 7, timeLimitFactor: 2, aimSeconds: 22, bots: [{ skill: 'easy', count: 40, length: [3, 6] }] };
  }
  if (kind === 'feast') {
    return {
      ...base, kind, goalLength: start + 125, food: 3.5, density: 1.4, timeLimitFactor: FEAST_TIME_LIMIT_FACTOR, aimSeconds: 22,
      bots: [{ skill: 'easy', count: 8, length: [10, 20] }],
    };
  }
  if (kind === 'giant') {
    const big = Math.max(200, start * 4);
    return {
      ...base, kind, startLength: big, goalLength: big + 175, food: 0, density: 5, timeLimitFactor: 2.5, aimSeconds: 50,
      bots: [{ skill: 'easy', count: 25, length: [20, 35] }, { skill: 'medium', count: 15, length: [20, 35] }],
    };
  }
  const bots = last.bots.map((g) => ({ ...g, length: g.length.map((x) => Math.round(x * (1 + 0.05 * k))) }));
  const extra = Math.floor((k + 1) / 2);
  let count = bots.reduce((a, g) => a + g.count, 0);
  for (let i = 0; i < extra && count < BOT_CAP; i++, count++) {
    bots.push({ skill: i % 2 === 0 ? 'medium' : 'good', count: 1, length: [Math.round(start * 0.8), Math.round(start * 1.2)] });
  }
  return {
    ...base,
    kind: 'regular',
    goalLength: last.goalLength + 20 * k,
    timeLimitFactor: Math.max(1.3, Math.round((last.timeLimitFactor - 0.3 * k) * 10) / 10),
    bots,
  };
}

// One simulated Round (spec 13): a Simulated Player at `skill` steers the Player's Snake from the first step
// until it reaches the Goal Length, dies, or capSeconds of simulated time pass. Time limits aren't
// applied: the run is the same up to any limit, so the caller judges time-outs against Target Time.
// opts go to createWorld (asPrototype, for scripts/diff-check.mjs).
export function runRound(round, skill, seed, capSeconds, opts) {
  const w = createWorld(round, seed, opts);
  w.player.brain = makeBrain(w, skill, { simulatedPlayer: true });
  start(w);
  let bounces = 0;
  let bitten = 0;
  let cause = null;
  const steps = Math.ceil(capSeconds / SIM_DT);
  let status = 'playing';
  for (let k = 0; k < steps && status === 'playing'; k++) {
    const ctl = botControl(w, w.player, SIM_DT, inGrace(w));
    step(w, SIM_DT, ctl);
    for (const e of w.events) {
      if (e.type === 'bounce' && e.snake.isPlayer) bounces++;
      if (e.type === 'bite' && e.snake.isPlayer) bitten++;
      if (e.type === 'death' && e.snake.isPlayer) cause = e.cause;
    }
    status = roundStatus(w);
  }
  const botLs = w.snakes.filter((s) => !s.isPlayer && s.alive).map((s) => s.L).sort((a, b) => a - b);
  return {
    outcome: status === 'playing' ? 'cap' : status,
    time: w.t,
    cause,
    playerL: w.player.L,
    botLongest: botLs.length ? botLs[botLs.length - 1] : 0,
    botMedian: botLs.length ? botLs[Math.floor(botLs.length / 2)] : 0,
    botsLongerThanPlayer: botLs.filter((L) => L > w.player.L).length,
    bounces,
    bitten,
  };
}
