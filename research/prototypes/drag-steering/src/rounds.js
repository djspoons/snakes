// PROTOTYPE Rounds: the hand-written Round table (rounds.json, Rounds 1-10) plus a small formula for
// later Rounds, and one headless simulated Round played by a Par Bot. No DOM, no renderer.
// Decisions: "What makes it progressively harder" (djspoons/snakes issue 8) and
// "How Bots behave at each skill level" (issue 15). All numbers are a first draft to tune.

import { createWorld, step, start, roundStatus, SIM_DT, GRACE } from './sim.js';
import { makeBrain, botControl } from './bots.js';
import { defaults } from './config.js';

// Par Time = median clear time of the Good Par Bot × this factor. 1.0 until playtests calibrate it.
export const PAR_TIME_CALIBRATION = 1.0;

// Special Rounds: every 4th Round, in this rotation.
export const SPECIAL_EVERY = 4;
export const SPECIAL_ROTATION = ['swarm', 'feast', 'giant'];
export const SPECIAL_TIME_LIMIT_PAR = 1.5;

// Beyond the table: Bot count stops at this cap (set by the Arena and iPad performance in the end).
const BOT_CAP = 12;

export const specialKind = (n) => (n % SPECIAL_EVERY === 0 ? SPECIAL_ROTATION[(n / SPECIAL_EVERY - 1) % SPECIAL_ROTATION.length] : null);

// The settings for Round n: the table row for n <= table length, else the formula. A formula Round takes
// its Par Time from `formulaParTimes` (written by the simulation for the Rounds it ran), else null.
export function roundSettings(table, n) {
  const row = table.rounds.find((r) => r.round === n);
  if (row) return normalise({ ...row, fromFormula: false });
  return normalise({ ...formulaRound(table, n), parTime: table.formulaParTimes?.[n] ?? null });
}

// Par Time for play: the simulated one, or for a Round the simulation never ran, an estimate from its aimed
// clear time scaled like the simulated Rounds of the same sort (regular or Special). Times `calibration`.
export function parTimeFor(table, r, calibration = 1) {
  if (r.parTime != null) return r.parTime * calibration;
  const special = r.kind !== 'regular';
  const known = [];
  for (const row of table.rounds) if ((row.kind !== 'regular') === special && row.parTime) known.push(row.parTime / row.aimSeconds);
  known.sort((a, b) => a - b);
  const ratio = known.length ? known[Math.floor(known.length / 2)] : 1;
  return r.aimSeconds * ratio * calibration;
}

// Replacement Bots are small: by default the Length range of the Round's shortest Bot group.
function normalise(r) {
  const shortest = r.bots.reduce((a, g) => (g.length[1] < a.length[1] ? g : a));
  return { replaceLength: shortest.length, ...r };
}

// Rounds after the table keep rising slowly from the last regular Round: Start +5 and Goal +20 per Round,
// one more Bot every other Round (Medium, then Good, alternating) up to the cap, the time limit tightening
// 0.3× Par per Round down to 1.3× Par. Special Rounds scale to where the Game is but stay easier.
function formulaRound(table, n) {
  const last = [...table.rounds].reverse().find((r) => r.kind === 'regular');
  const k = n - last.round;
  const start = last.startLength + 5 * k;
  const kind = specialKind(n);
  const aim = last.aimSeconds + 5 * k;
  const base = { round: n, startLength: start, food: 1, density: last.density, aimSeconds: aim, parTime: null };
  if (kind === 'swarm') {
    // A packed crowd of tiny Bots and little Food: growing means eating the swarm.
    return { ...base, kind, goalLength: start + 55, food: 0.35, density: 7, timeLimitPar: 2, aimSeconds: 22, bots: [{ skill: 'easy', count: 40, length: [3, 6] }] };
  }
  if (kind === 'feast') {
    return { ...base, kind, goalLength: start + 125, food: 3.5, density: 1.4, timeLimitPar: SPECIAL_TIME_LIMIT_PAR, aimSeconds: 22, bots: [{ skill: 'easy', count: 8, length: [10, 20] }] };
  }
  if (kind === 'giant') {
    // No Food: growing means ploughing through a packed crowd of small Bots (5 per million square units) and
    // eating their Remains, a long way. The Bots are 20-35 long so each one is worth eating; replacements too.
    const big = Math.max(200, start * 4);
    return {
      ...base, kind, startLength: big, goalLength: big + 175, food: 0, density: 5, timeLimitPar: 2.5, aimSeconds: 50,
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
    timeLimitPar: Math.max(1.3, Math.round((last.timeLimitPar - 0.3 * k) * 10) / 10),
    bots,
  };
}

// One simulated Round: a Par Bot at `skill` steers the Player's Snake from the start until it reaches the
// Goal Length, dies, or `capSeconds` of simulated time pass. Time limits are not applied here: the run
// is the same up to any limit, so the caller judges "time out" afterwards against Par Time.
export function runRound(round, skill, seed, capSeconds) {
  const cfg = defaults(); // the play prototype's rules: size decides, Boost budget, 4 rad/s
  const w = createWorld(cfg, seed, round);
  w.player.brain = makeBrain(w, skill, { par: true });
  start(w);
  let bounces = 0;
  let bitten = 0;
  let cause = null;
  const steps = Math.ceil(capSeconds / SIM_DT);
  let status = 'playing';
  for (let k = 0; k < steps && status === 'playing'; k++) {
    const ctl = botControl(w, w.player, SIM_DT, w.t - w.startT < GRACE);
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
