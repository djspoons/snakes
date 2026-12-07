// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Rounds (spec section 6): the hand-written Round table (docs/spec/rounds.json, Rounds 1-10), the
// formula for later Rounds, Target Time, and one headless simulated Round played by a Simulated Player.

import { SIM_DT } from './rules.js';
import { createWorld, step, start, roundStatus, inGrace } from './world.js';
import { makeBrain, botControl } from './bots.js';
import { KINDS } from './power-ups.js';

// Target Time = the Good Simulated Player's median clear time × this factor (spec 6.4). Set on #27 so a
// fair, not perfect, run beats Target Time and earns a speed bonus.
export const TARGET_TIME_CALIBRATION = 1.25;

// Special Rounds: every 4th Round, in this rotation (spec 6.2).
export const SPECIAL_EVERY = 4;
export const SPECIAL_ROTATION = ['swarm', 'feast', 'giant'];

// ---- the formula for Rounds past the table (spec 6.3). k = n − the last regular table row's number.
// Every formula Round:
export const START_STEP = 5; // Start Length = that row's + START_STEP × k
export const AIM_STEP = 5; // aimSeconds = that row's + AIM_STEP × k
// A regular formula Round:
export const GOAL_STEP = 25; // Goal Length = that row's + GOAL_STEP × k …
export const GOAL_FASTER_AFTER = 10; // … + GOAL_FASTER_STEP × (k − GOAL_FASTER_AFTER) once k passes this
export const GOAL_FASTER_STEP = 0;
// Late extra Bots (experiment): one Expert Bot per Round past LATE_BOTS_AFTER, EXTRA_BOT_LENGTH × Start, up to LATE_BOT_CAP.
export const LATE_BOTS_AFTER = 10;
export const LATE_BOT_CAP = 20;
export const BOT_RANGE_GROWTH = 0.03; // that row's Bot groups, each Length range × (1 + BOT_RANGE_GROWTH × k), rounded
export const EXTRA_BOT_LENGTH = [0.6, 1.0]; // extra single Bots (⌊(k + 1) ÷ 2⌋ of them, Medium then Good), × the Start Length
export const BOT_CAP = 12; // extra Bots stop once the Round has this many in all
// Past that, Bots get smarter (issue 123): each regular formula Round makes k − SMARTER_AFTER Bots one level smarter,
// and k − SMARTER_FASTER_AFTER more, the shortest first, one step of SMARTER_STEPS at a time: Medium to Good until
// no Medium is left, then Good to Expert, then Easy to Medium, then Passive to Easy.
export const SMARTER_AFTER = 4;
export const SMARTER_FASTER_AFTER = 10;
export const SMARTER_STEPS = [['medium', 'good'], ['good', 'expert'], ['easy', 'medium'], ['passive', 'easy']];
export const TIME_LIMIT_STEP = 0.06; // timeLimitFactor = that row's − TIME_LIMIT_STEP × k, rounded to 0.01 …
export const TIME_LIMIT_MIN = 1.5; // … but never below this
// A Special formula Round: its row, built from the Start Length (Giant's from GIANT_START instead). It runs to
// its bell, bellSeconds after the first touch, with no Goal Length. botLimitBase = the Start Length +
// botLimitOverStart stands in for a Goal Length in the Bot Length limit only (spec 4.9), and nothing shows it.
export const SPECIAL_ROWS = {
  swarm: { botLimitOverStart: 55, food: 0.35, density: 7, bellSeconds: 49, bots: [{ skill: 'easy', count: 40, length: [3, 6] }] },
  feast: { botLimitOverStart: 125, food: 2.9, density: 1.4, bellSeconds: 25, bots: [{ skill: 'easy', count: 8, length: [10, 20] }] },
  giant: {
    botLimitOverStart: 175, food: 0, density: 5, bellSeconds: 42,
    bots: [{ skill: 'easy', count: 25, length: [20, 35] }, { skill: 'medium', count: 15, length: [20, 35] }],
  },
};
export const FORMULA_POWER_UPS = ['speed', 'magnet']; // every formula Round, regular and Special, has both kinds (spec 6.3)
export const GIANT_START = { min: 200, times: 4 }; // a Giant starts at max(min, times × the formula's Start Length)

// 'swarm', 'feast' or 'giant' for a Special Round, else null.
export const specialKind = (n) =>
  n % SPECIAL_EVERY === 0 ? SPECIAL_ROTATION[(n / SPECIAL_EVERY - 1) % SPECIAL_ROTATION.length] : null;

// The settings for Round n: the table row, or past the table the formula. A regular formula Round takes its
// Target Time from the table's formulaTargetTimes when the simulation ran it, else targetTime is null.
export function roundSettings(table, n) {
  const row = table.rounds.find((r) => r.round === n);
  if (row) return normalise({ ...row, fromFormula: false });
  const r = formulaRound(table, n);
  if (r.kind === 'regular') r.targetTime = table.formulaTargetTimes?.[n] ?? null;
  return normalise({ ...r, fromFormula: true });
}

// Target Time for play, in a regular Round: the measured one × calibration, or for a Round the simulation
// never ran, its aimSeconds scaled by the median targetTime ÷ aimSeconds of the simulated regular table rows,
// × calibration (spec 6.4). A Special Round has none: it runs to its bell.
export function targetTimeFor(table, r, calibration = TARGET_TIME_CALIBRATION) {
  if (r.kind !== 'regular') return null;
  if (r.targetTime != null) return r.targetTime * calibration;
  const known = [];
  for (const row of table.rounds) if (row.kind === 'regular' && row.targetTime) known.push(row.targetTime / row.aimSeconds);
  known.sort((a, b) => a - b);
  const mid = known.length >> 1;
  const ratio = !known.length ? 1 : known.length % 2 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
  return r.aimSeconds * ratio * calibration;
}

// The targetTime the Round simulation writes for a regular Round (spec 13): the median of the Good Simulated
// Player's clear times, rounded to 0.1 s, or null with no clears. Play applies the calibration (targetTimeFor).
export function measuredTargetTime(goodClearTimes) {
  if (!goodClearTimes.length) return null;
  const s = [...goodClearTimes].sort((x, y) => x - y);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return Math.round(median * 10) / 10;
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
  if (kind) {
    const row = SPECIAL_ROWS[kind];
    const from = kind === 'giant' ? Math.max(GIANT_START.min, start * GIANT_START.times) : start;
    return {
      round: n, kind, startLength: from, botLimitBase: from + row.botLimitOverStart, food: row.food, density: row.density,
      bellSeconds: row.bellSeconds, bots: row.bots.map((g) => ({ ...g, length: [...g.length] })),
      powerUps: [...FORMULA_POWER_UPS],
    };
  }
  const base = { round: n, startLength: start, food: last.food, density: last.density, aimSeconds: last.aimSeconds + AIM_STEP * k,
    powerUps: [...FORMULA_POWER_UPS],
  };
  const bots = last.bots.map((g) => ({ ...g, length: g.length.map((x) => Math.round(x * (1 + BOT_RANGE_GROWTH * k))) }));
  const extra = Math.floor((k + 1) / 2);
  let count = bots.reduce((a, g) => a + g.count, 0);
  for (let i = 0; i < extra && count < BOT_CAP; i++, count++) {
    const length = EXTRA_BOT_LENGTH.map((f) => Math.round(start * f));
    bots.push({ skill: i % 2 === 0 ? 'medium' : 'good', count: 1, length });
  }
  let smarter = Math.max(0, k - SMARTER_AFTER) + Math.max(0, k - SMARTER_FASTER_AFTER);
  for (const [from, to] of SMARTER_STEPS) {
    for (; smarter > 0; smarter--) {
      let g = null; // the shortest group still holding a Bot at `from`
      for (const x of bots) if (x.skill === from && x.count > 0 && (!g || x.length[1] < g.length[1])) g = x;
      if (!g) break;
      g.count--;
      bots.push({ skill: to, count: 1, length: [...g.length] });
    }
  }
  for (let i = 0; i < k - LATE_BOTS_AFTER && count < LATE_BOT_CAP; i++, count++) {
    bots.push({ skill: 'expert', count: 1, length: EXTRA_BOT_LENGTH.map((f) => Math.round(start * f)) });
  }
  return {
    ...base,
    kind: 'regular',
    goalLength: last.goalLength + GOAL_STEP * k + GOAL_FASTER_STEP * Math.max(0, k - GOAL_FASTER_AFTER),
    timeLimitFactor: Math.max(TIME_LIMIT_MIN, Math.round((last.timeLimitFactor - TIME_LIMIT_STEP * k) * 100) / 100),
    bots: bots.filter((g) => g.count > 0),
  };
}

// One simulated Round (spec 13): a Simulated Player at `skill` steers the Player's Snake from the first step
// until it reaches the Goal Length, dies, or capSeconds of simulated time pass. Time limits aren't
// applied: the run is the same up to any limit, so the caller judges time-outs against Target Time.
// A Special Round has no Goal Length: given its bell as capSeconds, it ends as play would, 'bell' or 'died'.
export function runRound(round, skill, seed, capSeconds) {
  const w = createWorld(round, seed);
  w.player.brain = makeBrain(w, skill, { simulatedPlayer: true });
  start(w);
  let bounces = 0;
  let bitten = 0;
  let cause = null;
  let powerUpsPlayer = 0; // Power-ups eaten by the Player …
  let powerUpsBots = 0; // … and by Bots
  let byAbility = null; // at the Player's death, whether the Snake that caused it had an ability (null: none did)
  const steps = Math.ceil(capSeconds / SIM_DT);
  let status = 'playing';
  for (let k = 0; k < steps && status === 'playing'; k++) {
    const ctl = botControl(w, w.player, SIM_DT, inGrace(w));
    step(w, SIM_DT, ctl);
    for (const e of w.events) {
      if (e.type === 'bounce' && e.snake.isPlayer) bounces++;
      if (e.type === 'bite' && e.snake.isPlayer) bitten++;
      if (e.type === 'death' && e.snake.isPlayer) {
        cause = e.cause;
        byAbility = e.byAbilities ? KINDS.some((k) => e.byAbilities[k] > 0) : null;
      }
      if (e.type === 'power-up') {
        if (e.snake.isPlayer) powerUpsPlayer++;
        else powerUpsBots++;
      }
    }
    status = roundStatus(w);
  }
  const botLs = w.snakes.filter((s) => !s.isPlayer && s.alive).map((s) => s.L).sort((a, b) => a - b);
  return {
    outcome: status === 'playing' ? (round.kind === 'regular' ? 'cap' : 'bell') : status,
    time: w.t,
    cause,
    playerL: w.player.L,
    botLongest: botLs.length ? botLs[botLs.length - 1] : 0,
    botMedian: botLs.length ? botLs[Math.floor(botLs.length / 2)] : 0,
    botsLongerThanPlayer: botLs.filter((L) => L > w.player.L).length,
    bounces,
    bitten,
    powerUpsPlayer,
    powerUpsBots,
    byAbility,
  };
}
