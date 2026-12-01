// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// A Game (spec sections 6.5 and 7): which Round comes next, its Target Time and time limit, and the Score.
// Headless: no DOM, no renderer.

import { roundSettings, targetTimeFor, TARGET_TIME_CALIBRATION } from './rounds.js';

export const CLEAR_POINTS = 100; // every clear, so clearing always counts for more than speed
export const SPEED_POINTS = 50; // the speed bonus for a clear in no time, shrinking to 0 at Target Time

export function roundPoints(time, target) {
  const speed = Math.round(SPEED_POINTS * Math.max(0, 1 - time / target));
  return { clear: CLEAR_POINTS, speed, total: CLEAR_POINTS + speed };
}

// opts.startRound: grown-ups' testing only (?round=N).
export function createGame(table, { startRound = 1, calibration = TARGET_TIME_CALIBRATION } = {}) {
  return { table, calibration, startRound, round: startRound - 1, score: 0, over: false, current: null, history: [] };
}

// Moves the Game on to its next Round and returns what play needs to know about it.
export function nextRound(g) {
  g.round++;
  const r = roundSettings(g.table, g.round);
  const target = targetTimeFor(g.table, r, g.calibration);
  g.current = {
    n: g.round,
    r,
    kind: r.kind,
    special: r.kind !== 'regular',
    target,
    limit: r.timeLimitFactor ? r.timeLimitFactor * target : null,
    firstOfGame: g.round === g.startRound,
  };
  return g.current;
}

// outcome: 'cleared', 'died' or 'timeout'. A clear scores; failing a regular Round ends the Game;
// failing a Special Round earns nothing and the Game goes on. Returns the points, or null.
export function finishRound(g, outcome, time, length) {
  const c = g.current;
  let points = null;
  if (outcome === 'cleared') {
    points = roundPoints(time, c.target);
    g.score += points.total;
  } else if (!c.special) g.over = true;
  g.history.push({ round: c.n, kind: c.kind, outcome, time, target: c.target, limit: c.limit, length, points });
  return points;
}
