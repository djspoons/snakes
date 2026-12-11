// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// A Game (spec sections 6.5 and 7): which Round comes next, its Target Time and time limit or bell, the Score and the
// Lives. Headless: no DOM, no renderer.

import { roundSettings, targetTimeFor, TARGET_TIME_CALIBRATION, SPECIAL_EVERY } from './rounds.js';

export const SPEED_POINTS = 10; // the speed bonus, for each whole second a clear beats Target Time by
export const LIVES_START = 2; // the Lives a new Game has in reserve (#124)
export const LIFE_EVERY = 10; // a Life is earned when each Round that's a multiple of this ends and scores (#124)

// The Lives a Game earns before Round n: one at the end of each earlier Round that's a multiple of LIFE_EVERY.
const livesEarnedBefore = (n) => Math.floor((n - 1) / LIFE_EVERY);

// Length gained: the Length a Round ends with less its Start Length, in whole Lengths, never below 0.
export const lengthGained = (startLength, length) => Math.max(0, Math.floor(length) - startLength);

// The speed bonus counts the seconds the clear card shows: the clear time rounded up, against Target Time
// rounded down (#27).
export const speedBonus = (time, target) => SPEED_POINTS * Math.max(0, Math.floor(target) - Math.ceil(time));

// A Special Round's points are its Length gained × 1 + which Special it is: ×2 at Round 4, ×3 at 8, … (#27).
export const specialMultiplier = (n) => 1 + n / SPECIAL_EVERY;

// What play needs to know about Round n, from its settings r: its Target Time and time limit, or for a
// Special Round, its bell (the time limit) and multiplier.
export function playRound(table, r, calibration = TARGET_TIME_CALIBRATION) {
  const special = r.kind !== 'regular';
  const target = targetTimeFor(table, r, calibration);
  return {
    n: r.round,
    r,
    kind: r.kind,
    special,
    target,
    limit: special ? r.bellSeconds : r.timeLimitFactor ? r.timeLimitFactor * target : null,
    mult: special ? specialMultiplier(r.round) : null,
  };
}

// The points for a Round that ended (spec 7), or null for a failed regular Round. c: from playRound.
// outcome: 'cleared', 'died' or 'timeout' in a regular Round; 'bell' or 'died' in a Special Round, which
// scores either way. length: the Player's Length at the end (at a death, the Length it died at).
export function roundPoints(c, outcome, time, length) {
  const gained = lengthGained(c.r.startLength, length);
  if (c.special) return { gained, speed: 0, mult: c.mult, total: gained * c.mult };
  if (outcome !== 'cleared') return null;
  const speed = speedBonus(time, c.target);
  return { gained, speed, mult: null, total: gained + speed };
}

// opts.startRound: grown-ups' testing only (?round=N). Such a Game starts with the Lives a Game played from Round 1
// would have earned by then.
export function createGame(table, { startRound = 1, calibration = TARGET_TIME_CALIBRATION } = {}) {
  return {
    table, calibration, startRound, round: startRound - 1, score: 0, lives: LIVES_START + livesEarnedBefore(startRound),
    over: false, retry: false, current: null, history: [],
  };
}

// Moves the Game on to the Round it plays next, and returns what play needs to know about it: the next Round, or after
// a failure that spent a Life, the same Round again, started fresh. A retry of the Game's first Round is still its
// first Round.
export function nextRound(g) {
  if (g.retry) g.retry = false;
  else g.round++;
  g.current = { ...playRound(g.table, roundSettings(g.table, g.round), g.calibration), firstOfGame: g.round === g.startRound };
  return g.current;
}

// A clear, or a Special Round's end at the bell or at a death, adds its points to the Score, and in a Round that's a
// multiple of LIFE_EVERY earns a Life. Failing a regular Round spends a Life, so the Round is played again, or with
// none in reserve ends the Game; a Special Round never fails. Returns the points, or null.
export function finishRound(g, outcome, time, length) {
  const c = g.current;
  const points = roundPoints(c, outcome, time, length);
  if (points) {
    g.score += points.total;
    if (c.n % LIFE_EVERY === 0) g.lives++;
  } else if (g.lives > 0) {
    g.lives--;
    g.retry = true;
  } else g.over = true;
  g.history.push({ round: c.n, kind: c.kind, outcome, time, target: c.target, limit: c.limit, length, points });
  return points;
}
