// PROTOTYPE Game model, headless: which Round comes next, Par Time and time limit, Score, Best Score.
// No DOM and no renderer (storage is passed in), so scripts/game-check.js can run it in Node.
// Decisions: "A game from start to death" (djspoons/snakes issue 7) and
// "What makes it progressively harder" (issue 8). The point numbers are first drafts to tune.

import { roundSettings, parTimeFor } from '../../drag-steering/src/rounds.js';

export const CLEAR_POINTS = 100; // every clear, so clearing always counts for more than speed
export const SPEED_POINTS = 50; // the speed bonus at a clear in no time, shrinking to 0 at Par Time

export function roundPoints(time, par) {
  const speed = Math.round(SPEED_POINTS * Math.max(0, 1 - time / par));
  return { clear: CLEAR_POINTS, speed };
}

// opts.startRound (grown-ups' testing only), opts.calibration (Par Time factor, 1.0 until playtests set it).
export function createGame(table, { startRound = 1, calibration = 1 } = {}) {
  return { table, calibration, startRound, round: startRound - 1, score: 0, over: false, current: null, history: [] };
}

// Moves the Game on to its next Round and returns that Round's settings for play.
export function nextRound(g) {
  g.round++;
  const r = roundSettings(g.table, g.round);
  const par = parTimeFor(g.table, r, g.calibration);
  g.current = {
    n: g.round,
    r,
    kind: r.kind,
    special: r.kind !== 'regular',
    par,
    limit: r.timeLimitPar ? r.timeLimitPar * par : null,
    firstOfGame: g.round === g.startRound,
  };
  return g.current;
}

// outcome: 'cleared' | 'died' | 'timeout'. A cleared Round scores; failing a regular Round ends the Game;
// failing a Special Round earns nothing and the Game goes on. Returns the points (null if none).
export function finishRound(g, outcome, time, length, extra = {}) {
  const c = g.current;
  let points = null;
  if (outcome === 'cleared') {
    points = roundPoints(time, c.par);
    g.score += points.clear + points.speed;
  } else if (!c.special) g.over = true;
  g.history.push({
    round: c.n,
    kind: c.kind,
    outcome,
    time,
    par: c.par,
    limit: c.limit,
    start: c.r.startLength,
    goal: c.r.goalLength,
    length,
    points,
    ...extra,
  });
  return points;
}

// Best Score: { format: 1, score, round } under one key. The key is the prototype's own, prefixed with its
// name since every prototype shares one origin, so playtest scores don't carry into the real game.
// An unknown format is left untouched and treated as no Best.
export const BEST_KEY = 'round-loop.bestScore';

export function loadBest(storage) {
  try {
    const v = JSON.parse(storage.getItem(BEST_KEY));
    if (v && v.format === 1 && Number.isFinite(v.score)) return { score: v.score, round: v.round, known: true };
    return { score: 0, round: 0, known: !v };
  } catch {
    return { score: 0, round: 0, known: false };
  }
}

// Saves only when `score` beats what's stored. Returns true when it did.
export function saveBest(storage, score, round) {
  const best = loadBest(storage);
  if (!best.known || score <= best.score) return false;
  try {
    storage.setItem(BEST_KEY, JSON.stringify({ format: 1, score, round }));
    return true;
  } catch {
    return false;
  }
}
