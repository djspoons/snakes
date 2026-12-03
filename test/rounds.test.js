// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 6.1–6.4 and 12 "Rounds": the table loads, Rounds 1–10 are the table, the formula past it,
// the Special rotation, Target Time measured and estimated, time limits. The table's rows and Target Times
// live in docs/spec/rounds.json and the formula's constants in src/logic/rounds.js; the tests use both.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundSettings, targetTimeFor, specialKind, TARGET_TIME_CALIBRATION, START_STEP, AIM_STEP, GOAL_STEP, BOT_RANGE_GROWTH,
  EXTRA_BOT_LENGTH, BOT_CAP, TIME_LIMIT_STEP, TIME_LIMIT_MIN, SPECIAL_ROWS, GIANT_START, runRound,
} from '../src/logic/rounds.js';
import { SIM_DT } from '../src/logic/rules.js';
import { createGame, nextRound } from '../src/logic/game.js';
import { table, handRound } from './helpers.js';

const close = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);
const botCount = (r) => r.bots.reduce((a, g) => a + g.count, 0);
// The formula builds every Round past the table from the last regular row (spec 6.3).
const last = [...table.rounds].reverse().find((r) => r.kind === 'regular');
const FORMULA = Array.from({ length: 30 }, (_, i) => last.round + 1 + i);

describe('the Round table (spec 6.1)', () => {
  test('rounds.json loads with Rounds 1–10 and every field a row needs', () => {
    assert.equal(table.rounds.length, 10);
    assert.deepEqual(table.rounds.map((r) => r.round), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const fields = ['round', 'kind', 'startLength', 'goalLength', 'food', 'density', 'bots', 'timeLimitFactor', 'aimSeconds', 'targetTime'];
    for (const r of table.rounds) {
      for (const f of fields) assert.ok(f in r, `Round ${r.round} has ${f}`);
      assert.ok(['regular', 'swarm', 'feast', 'giant'].includes(r.kind));
      for (const g of r.bots) {
        assert.ok(['passive', 'easy', 'medium', 'good'].includes(g.skill));
        assert.ok(Number.isInteger(g.count) && g.count > 0);
        assert.ok(g.length[0] <= g.length[1]);
      }
    }
    assert.equal(typeof table.formulaTargetTimes, 'object');
  });

  test('roundSettings for Rounds 1–10 is the table row as written, plus the replacement range', () => {
    for (const row of table.rounds) {
      const r = roundSettings(table, row.round);
      for (const [k, v] of Object.entries(row)) assert.deepEqual(r[k], v, `Round ${row.round} ${k}`);
    }
  });

  test('the replacement range is the Length range of the Round\'s shortest Bot group (spec 4.7)', () => {
    for (let n = 1; n <= 24; n++) {
      const r = roundSettings(table, n);
      const shortestMax = Math.min(...r.bots.map((g) => g.length[1]));
      const shortestMin = Math.min(...r.bots.map((g) => g.length[0]));
      const g = r.bots.find((x) => x.length[1] === shortestMax);
      assert.deepEqual(r.replaceLength, g.length, `Round ${n}`);
      assert.equal(r.replaceLength[0], shortestMin, `Round ${n}: the shortest group is shortest at both ends`);
    }
  });
});

describe('the Special rotation (spec 6.2)', () => {
  test('every 4th Round is Special, in the rotation Swarm, Feast, Giant, Swarm, …', () => {
    const expect = ['swarm', 'feast', 'giant'];
    for (let n = 1; n <= 60; n++) {
      if (n % 4) assert.equal(specialKind(n), null, `Round ${n}`);
      else assert.equal(specialKind(n), expect[(n / 4 - 1) % 3], `Round ${n}`);
    }
    assert.equal(roundSettings(table, 4).kind, 'swarm');
    assert.equal(roundSettings(table, 8).kind, 'feast');
    assert.equal(roundSettings(table, 12).kind, 'giant');
    assert.equal(roundSettings(table, 16).kind, 'swarm');
    assert.equal(roundSettings(table, 20).kind, 'feast');
    assert.equal(roundSettings(table, 24).kind, 'giant');
    for (let n = 1; n <= 40; n++) if (n % 4) assert.equal(roundSettings(table, n).kind, 'regular', `Round ${n}`);
  });

  test('Special Rounds are always timed', () => {
    for (let n = 4; n <= 48; n += 4) {
      const r = roundSettings(table, n);
      assert.ok(r.timeLimitFactor > 0, `Round ${n} has a time limit`);
      const g = createGame(table, { startRound: n });
      const c = nextRound(g);
      assert.equal(c.special, true);
      assert.ok(c.limit > 0, `Round ${n} limit ${c.limit}`);
    }
  });
});

describe('beyond Round 10: the formula (spec 6.3)', () => {
  test('every formula Round: Start Length and aimSeconds grow by START_STEP and AIM_STEP a Round; Food and density as the last regular row (regular)', () => {
    for (const n of FORMULA) {
      const k = n - last.round;
      const r = roundSettings(table, n);
      assert.equal(r.fromFormula, true);
      const kind = specialKind(n);
      if (kind !== 'giant') assert.equal(r.startLength, last.startLength + START_STEP * k, `Round ${n} start`);
      if (!kind) {
        assert.equal(r.aimSeconds, last.aimSeconds + AIM_STEP * k, `Round ${n} aimSeconds`);
        assert.equal(r.food, last.food);
        assert.equal(r.density, last.density);
      }
    }
  });

  test('a regular formula Round: Goal grows by GOAL_STEP a Round; timeLimitFactor falls by TIME_LIMIT_STEP, rounded to 0.1, never below TIME_LIMIT_MIN', () => {
    for (const n of FORMULA) {
      if (specialKind(n)) continue;
      const k = n - last.round;
      const r = roundSettings(table, n);
      assert.equal(r.kind, 'regular');
      assert.equal(r.goalLength, last.goalLength + GOAL_STEP * k, `Round ${n} goal`);
      const want = Math.max(TIME_LIMIT_MIN, Math.round((last.timeLimitFactor - TIME_LIMIT_STEP * k) * 10) / 10);
      close(r.timeLimitFactor, want, 1e-9, `Round ${n} limit ${r.timeLimitFactor}`);
    }
  });

  test('a regular formula Round: the last regular row\'s groups with ranges × (1 + BOT_RANGE_GROWTH × k), and extra Bots up to BOT_CAP', () => {
    for (const n of FORMULA) {
      if (specialKind(n)) continue;
      const k = n - last.round;
      const r = roundSettings(table, n);
      const start = last.startLength + START_STEP * k;
      last.bots.forEach((g, i) => {
        assert.equal(r.bots[i].skill, g.skill);
        assert.equal(r.bots[i].count, g.count);
        assert.deepEqual(r.bots[i].length, g.length.map((x) => Math.round(x * (1 + BOT_RANGE_GROWTH * k))), `Round ${n} group ${i}`);
      });
      const extra = r.bots.slice(last.bots.length);
      const want = Math.max(0, Math.min(Math.floor((k + 1) / 2), BOT_CAP - botCount(last)));
      assert.equal(extra.length, want, `Round ${n}: ${want} extra Bots`);
      extra.forEach((g, i) => {
        assert.equal(g.count, 1);
        assert.equal(g.skill, i % 2 === 0 ? 'medium' : 'good', 'alternating Medium then Good');
        assert.deepEqual(g.length, EXTRA_BOT_LENGTH.map((f) => Math.round(f * start)));
      });
      assert.ok(botCount(r) <= Math.max(BOT_CAP, botCount(last)));
    }
  });

  test('a Special formula Round takes its kind\'s row in SPECIAL_ROWS; a Giant starts at max(GIANT_START.min, GIANT_START.times × Start)', () => {
    for (const n of FORMULA) {
      const kind = specialKind(n);
      if (!kind) continue;
      const k = n - last.round;
      const start = last.startLength + START_STEP * k;
      const row = SPECIAL_ROWS[kind];
      const from = kind === 'giant' ? Math.max(GIANT_START.min, GIANT_START.times * start) : start;
      const r = roundSettings(table, n);
      assert.equal(r.kind, kind);
      assert.equal(r.startLength, from, `Round ${n} start`);
      assert.equal(r.goalLength, from + row.goalOverStart, `Round ${n} goal`);
      assert.deepEqual(r.bots, row.bots, `Round ${n} Bots`);
      for (const f of ['food', 'density', 'timeLimitFactor', 'aimSeconds']) assert.equal(r[f], row[f], `Round ${n} ${f}`);
    }
  });
});

describe('Target Time and the time limit (spec 6.4)', () => {
  test('a measured Target Time is the simulation\'s × TARGET_TIME_CALIBRATION: the table rows and the formula Rounds it ran', () => {
    for (const row of table.rounds) close(targetTimeFor(table, roundSettings(table, row.round)), row.targetTime * TARGET_TIME_CALIBRATION);
    for (const [n, p] of Object.entries(table.formulaTargetTimes)) {
      const r = roundSettings(table, +n);
      assert.equal(r.targetTime, p, `Round ${n}`);
      close(targetTimeFor(table, r), p * TARGET_TIME_CALIBRATION);
    }
  });

  // Median in the ordinary sense: the middle value, or the mean of the two middle values when there is
  // an even number of them.
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const ratios = (special) => table.rounds.filter((r) => (r.kind !== 'regular') === special && r.targetTime).map((r) => r.targetTime / r.aimSeconds);

  test('an estimated Target Time is aimSeconds × the median of targetTime ÷ aimSeconds over the same sort of rows, × TARGET_TIME_CALIBRATION', () => {
    // A copy of the table with no formula Rounds simulated, so every formula Round is estimated, whichever
    // Rounds the Round simulation last ran.
    const unsimulated = { ...table, formulaTargetTimes: {} };
    const median_ = { regular: median(ratios(false)), special: median(ratios(true)) };
    for (const n of FORMULA) {
      const r = roundSettings(unsimulated, n);
      assert.equal(r.targetTime, null, `Round ${n} was not simulated`);
      const want = r.aimSeconds * median_[r.kind === 'regular' ? 'regular' : 'special'] * TARGET_TIME_CALIBRATION;
      close(targetTimeFor(unsimulated, r), want, 1e-9, `Round ${n}: ${targetTimeFor(unsimulated, r)} vs ${want}`);
    }
  });

  test('time limit = timeLimitFactor × Target Time; untimed rows have none', () => {
    const g = createGame(table);
    for (let n = 1; n <= 30; n++) {
      const c = nextRound(g);
      assert.equal(c.n, n);
      const r = roundSettings(table, n);
      close(c.target, targetTimeFor(table, r));
      if (r.timeLimitFactor == null) assert.equal(c.limit, null, `Round ${n} untimed`);
      else close(c.limit, r.timeLimitFactor * c.target, 1e-9, `Round ${n} limit`);
    }
  });
});

describe('the Round simulation (spec 13)', () => {
  test('playing on to the bell, a run ignores the Goal Length and ends at the bell; the run to the Goal ends at the Goal (#27)', () => {
    // The Goal is reached from the start. No Food, and one Passive Bot shorter than the Player, which can't
    // Bite it or win a Head-on, so the Player can't die and nothing depends on where Food or Bots go.
    const round = handRound({ startLength: 10, goalLength: 10, food: 0, bots: [{ skill: 'passive', count: 1, length: [5, 5] }] });
    const bell = 5;
    const run = runRound(round, 'good', 1, bell, { bell });
    assert.equal(run.outcome, 'cleared');
    assert.ok(run.time <= SIM_DT, `ended at ${run.time} s, at the first step`);
    assert.equal(run.bell.outcome, 'bell');
    close(run.bell.time, bell, SIM_DT, `ended at ${run.bell.time} s`);
  });

  test("playing on to the bell doesn't change the run to the Goal, whichever ends first (#27)", () => {
    // Round 8 (a Feast) from a few seeds, with a bell well before and well after where the run to the Goal ends.
    const round = roundSettings(table, 8);
    for (const seed of [1, 2]) {
      const toGoal = runRound(round, 'medium', seed, 60);
      for (const bell of [toGoal.time / 2, toGoal.time + 10]) {
        const { bell: atBell, ...rest } = runRound(round, 'medium', seed, 60, { bell });
        assert.deepEqual(rest, toGoal, `seed ${seed}, bell at ${bell.toFixed(1)} s`);
        assert.ok(['bell', 'died'].includes(atBell.outcome), `seed ${seed}: ${atBell.outcome}`);
        if (atBell.outcome === 'bell') close(atBell.time, bell, SIM_DT, `seed ${seed}, bell at ${bell.toFixed(1)} s`);
        else assert.ok(atBell.time <= bell, `seed ${seed}: died after the bell, at ${atBell.time} s`);
      }
    }
  });
});
