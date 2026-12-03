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

// ---- the formula for Rounds past the table (spec 6.3). k = n − the last regular table row's number.
// Every formula Round:
export const START_STEP = 5; // Start Length = that row's + START_STEP × k
export const AIM_STEP = 5; // aimSeconds = that row's + AIM_STEP × k
// A regular formula Round:
export const GOAL_STEP = 20; // Goal Length = that row's + GOAL_STEP × k
export const BOT_RANGE_GROWTH = 0.05; // that row's Bot groups, each Length range × (1 + BOT_RANGE_GROWTH × k), rounded
export const EXTRA_BOT_LENGTH = [0.8, 1.2]; // extra single Bots (⌊(k + 1) ÷ 2⌋ of them, Medium then Good), × the Start Length
export const BOT_CAP = 12; // extra Bots stop once the Round has this many in all
export const TIME_LIMIT_STEP = 0.3; // timeLimitFactor = that row's − TIME_LIMIT_STEP × k, rounded to 0.1 …
export const TIME_LIMIT_MIN = 1.3; // … but never below this
// A Special formula Round: its row, built from the Start Length (Giant's from GIANT_START instead).
export const SPECIAL_ROWS = {
  swarm: { goalOverStart: 55, food: 0.35, density: 7, timeLimitFactor: 2, aimSeconds: 22, bots: [{ skill: 'easy', count: 40, length: [3, 6] }] },
  feast: { goalOverStart: 125, food: 3.5, density: 1.4, timeLimitFactor: 1.5, aimSeconds: 22, bots: [{ skill: 'easy', count: 8, length: [10, 20] }] },
  giant: {
    goalOverStart: 175, food: 0, density: 5, timeLimitFactor: 2.5, aimSeconds: 50,
    bots: [{ skill: 'easy', count: 25, length: [20, 35] }, { skill: 'medium', count: 15, length: [20, 35] }],
  },
};
export const GIANT_START = { min: 200, times: 4 }; // a Giant starts at max(min, times × the formula's Start Length)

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
  const start = last.startLength + START_STEP * k;
  const kind = specialKind(n);
  const base = { round: n, startLength: start, food: last.food, density: last.density, aimSeconds: last.aimSeconds + AIM_STEP * k, targetTime: null };
  if (kind) {
    const row = SPECIAL_ROWS[kind];
    const from = kind === 'giant' ? Math.max(GIANT_START.min, start * GIANT_START.times) : start;
    return {
      ...base, kind, ...(kind === 'giant' ? { startLength: from } : {}), goalLength: from + row.goalOverStart, food: row.food, density: row.density,
      timeLimitFactor: row.timeLimitFactor, aimSeconds: row.aimSeconds, bots: row.bots.map((g) => ({ ...g, length: [...g.length] })),
    };
  }
  const bots = last.bots.map((g) => ({ ...g, length: g.length.map((x) => Math.round(x * (1 + BOT_RANGE_GROWTH * k))) }));
  const extra = Math.floor((k + 1) / 2);
  let count = bots.reduce((a, g) => a + g.count, 0);
  for (let i = 0; i < extra && count < BOT_CAP; i++, count++) {
    const length = EXTRA_BOT_LENGTH.map((f) => Math.round(start * f));
    bots.push({ skill: i % 2 === 0 ? 'medium' : 'good', count: 1, length });
  }
  return {
    ...base,
    kind: 'regular',
    goalLength: last.goalLength + GOAL_STEP * k,
    timeLimitFactor: Math.max(TIME_LIMIT_MIN, Math.round((last.timeLimitFactor - TIME_LIMIT_STEP * k) * 10) / 10),
    bots,
  };
}

// One simulated Round (spec 13): a Simulated Player at `skill` steers the Player's Snake from the first step
// until it reaches the Goal Length, dies, or capSeconds of simulated time pass. Time limits aren't
// applied: the run is the same up to any limit, so the caller judges time-outs against Target Time.
// opts.bell: also play on to a bell this many seconds in, ignoring the Goal Length, as a Special Round that runs
// to the bell would (#27). The Goal and the bell are judged in the same run, so it plays until both are decided,
// and the result gets a `bell` field: the run as it stood at the bell, with outcome 'bell', or 'died' if the
// Snake died first. The result without it is the same with or without a bell.
export function runRound(round, skill, seed, capSeconds, { bell = null } = {}) {
  const w = createWorld(round, seed);
  w.player.brain = makeBrain(w, skill, { simulatedPlayer: true });
  start(w);
  const tally = { bounces: 0, bitten: 0, cause: null };
  const goalSteps = Math.ceil(capSeconds / SIM_DT);
  const bellSteps = bell == null ? 0 : Math.ceil(bell / SIM_DT);
  let toGoal = null;
  let toBell = null;
  let status = 'playing';
  for (let k = 0; ; k++) {
    if (!toGoal && (status !== 'playing' || k >= goalSteps)) toGoal = result(w, status === 'playing' ? 'cap' : status, tally);
    if (bell != null && !toBell && (status === 'died' || k >= bellSteps)) toBell = result(w, status === 'died' ? 'died' : 'bell', tally);
    if (toGoal && (bell == null || toBell)) break;
    const ctl = botControl(w, w.player, SIM_DT, inGrace(w));
    step(w, SIM_DT, ctl);
    for (const e of w.events) {
      if (e.type === 'bounce' && e.snake.isPlayer) tally.bounces++;
      if (e.type === 'bite' && e.snake.isPlayer) tally.bitten++;
      if (e.type === 'death' && e.snake.isPlayer) tally.cause = e.cause;
    }
    status = roundStatus(w);
  }
  return bell == null ? toGoal : { ...toGoal, bell: toBell };
}

// The run as it stands now.
function result(w, outcome, { bounces, bitten, cause }) {
  const botLs = w.snakes.filter((s) => !s.isPlayer && s.alive).map((s) => s.L).sort((a, b) => a - b);
  return {
    outcome,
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
