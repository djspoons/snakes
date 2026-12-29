// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 6.1–6.4 and 12 "Rounds": the table loads, Rounds 1–10 are the table, the formula past it,
// the Special rotation, Target Time measured and estimated, time limits. The table's rows and Target Times
// live in docs/spec/rounds.json and the formula's constants in src/logic/rounds.js; the tests use both.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundSettings, targetTimeFor, measuredTargetTime, specialKind, TARGET_TIME_CALIBRATION, START_STEP, AIM_STEP, GOAL_STEP, BOT_RANGE_GROWTH,
  EXTRA_BOT_LENGTH, BOT_CAP, SMARTER_AFTER, SMARTER_FASTER_AFTER, LATE_BOTS_AFTER, LATE_BOT_CAP, LATE_BOT_LENGTH, TIME_LIMIT_STEP, TIME_LIMIT_MIN, SPECIAL_ROWS, GIANT_START, POWER_UP_MIXES, runRound,
} from '../src/logic/rounds.js';
import { KINDS } from '../src/logic/power-ups.js';
import { SIM_DT, POWER_UP_AREA, POWER_UP_MIN, arenaRadius } from '../src/logic/rules.js';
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
    const fields = ['round', 'kind', 'startLength', 'food', 'powerUps', 'density', 'bots'];
    const regular = ['goalLength', 'timeLimitFactor', 'aimSeconds', 'targetTime'];
    const special = ['bellSeconds', 'botLimitBase'];
    for (const r of table.rounds) {
      assert.ok(['regular', 'swarm', 'feast', 'giant'].includes(r.kind));
      const [has, hasNot] = r.kind === 'regular' ? [regular, special] : [special, regular];
      for (const f of [...fields, ...has]) assert.ok(f in r, `Round ${r.round} has ${f}`);
      for (const f of hasNot) assert.ok(!(f in r), `Round ${r.round} (${r.kind}) has no ${f}`);
      for (const [kind, n] of Object.entries(r.powerUps)) {
        assert.ok(KINDS.includes(kind), `Round ${r.round}: ${kind}`);
        assert.ok(Number.isInteger(n) && n > 0, `Round ${r.round}: ${n} ${kind}`);
      }
      for (const g of r.bots) {
        assert.ok(['passive', 'easy', 'medium', 'good'].includes(g.skill));
        assert.ok(Number.isInteger(g.count) && g.count > 0);
        assert.ok(g.length[0] <= g.length[1]);
      }
    }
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

  test('a Special Round runs to its bell: its time limit is its bellSeconds, with no Goal Length and no Target Time', () => {
    for (let n = 4; n <= 48; n += 4) {
      const r = roundSettings(table, n);
      assert.ok(r.bellSeconds > 0, `Round ${n} has a bell`);
      assert.equal(r.goalLength, undefined, `Round ${n} has no Goal Length`);
      const g = createGame(table, { startRound: n });
      const c = nextRound(g);
      assert.equal(c.special, true);
      assert.equal(c.limit, r.bellSeconds, `Round ${n} limit ${c.limit}`);
      assert.equal(c.target, null);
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

  test('a regular formula Round: its Arena area ÷ POWER_UP_AREA Power-ups, at least POWER_UP_MIN, in the shares of POWER_UP_MIXES in turn', () => {
    const regular = FORMULA.filter((n) => !specialKind(n));
    regular.forEach((n, i) => {
      const r = roundSettings(table, n);
      const R = arenaRadius(botCount(r), r.density);
      const total = Object.values(r.powerUps).reduce((a, x) => a + x, 0);
      assert.equal(total, Math.max(POWER_UP_MIN, Math.round((Math.PI * R * R) / POWER_UP_AREA)), `Round ${n} total`);
      const mix = POWER_UP_MIXES[i % POWER_UP_MIXES.length];
      const shares = Object.values(mix).reduce((a, x) => a + x, 0);
      for (const kind of KINDS) {
        const share = (total * (mix[kind] ?? 0)) / shares;
        assert.ok(Math.abs((r.powerUps[kind] ?? 0) - share) < 1, `Round ${n}: ${r.powerUps[kind]} ${kind}, share ${share}`);
      }
    });
  });

  test('a Special formula Round has its own Power-ups, the same each time it comes round', () => {
    for (const n of FORMULA) if (specialKind(n)) assert.deepEqual(roundSettings(table, n).powerUps, SPECIAL_ROWS[specialKind(n)].powerUps, `Round ${n}`);
  });

  test('a regular formula Round: Goal grows by GOAL_STEP a Round; timeLimitFactor falls by TIME_LIMIT_STEP, rounded to 0.01, never below TIME_LIMIT_MIN', () => {
    for (const n of FORMULA) {
      if (specialKind(n)) continue;
      const k = n - last.round;
      const r = roundSettings(table, n);
      assert.equal(r.kind, 'regular');
      assert.equal(r.goalLength, last.goalLength + GOAL_STEP * k, `Round ${n} goal`);
      const want = Math.max(TIME_LIMIT_MIN, Math.round((last.timeLimitFactor - TIME_LIMIT_STEP * k) * 100) / 100);
      close(r.timeLimitFactor, want, 1e-9, `Round ${n} limit ${r.timeLimitFactor}`);
    }
  });

  test('a regular formula Round: the last regular row\'s Bots with ranges × (1 + BOT_RANGE_GROWTH × k), extra Bots up to BOT_CAP, then late Bots up to LATE_BOT_CAP (spec 6.3)', () => {
    // Bots counted by Length range: getting smarter changes a Bot's skill but never its range.
    const byRange = (groups) => {
      const m = new Map();
      for (const g of groups) m.set(g.length.join('–'), (m.get(g.length.join('–')) ?? 0) + g.count);
      return m;
    };
    for (const n of FORMULA) {
      if (specialKind(n)) continue;
      const k = n - last.round;
      const r = roundSettings(table, n);
      const start = last.startLength + START_STEP * k;
      const extra = Math.max(0, Math.min(Math.floor((k + 1) / 2), BOT_CAP - botCount(last)));
      const before = botCount(last) + extra;
      const late = Math.max(0, Math.min(k - LATE_BOTS_AFTER, LATE_BOT_CAP - before));
      const want = [
        ...last.bots.map((g) => ({ count: g.count, length: g.length.map((x) => Math.round(x * (1 + BOT_RANGE_GROWTH * k))) })),
        { count: extra, length: EXTRA_BOT_LENGTH.map((f) => Math.round(f * start)) },
        { count: late, length: LATE_BOT_LENGTH.map((f) => Math.round(f * start)) },
      ];
      assert.deepEqual(byRange(r.bots), byRange(want.filter((g) => g.count > 0)), `Round ${n}: ${extra} extra and ${late} late Bots`);
      // Before any Bot gets smarter, the extra Bots alternate Medium then Good.
      if (k <= Math.min(SMARTER_AFTER, SMARTER_FASTER_AFTER)) {
        const skills = r.bots.filter((g) => g.length.join('–') === want[last.bots.length].length.join('–')).flatMap((g) => Array(g.count).fill(g.skill));
        const medium = Math.ceil(extra / 2);
        assert.deepEqual(skills.sort(), [...Array(medium).fill('medium'), ...Array(extra - medium).fill('good')].sort(), `Round ${n} extra skills`);
      }
    }
  });

  test('a regular formula Round: Bots get smarter, the shortest first, Medium to Good, then Good to Expert, then Easy to Medium, then Passive to Easy; late Bots are Expert (spec 6.3)', () => {
    // A last row of BOT_CAP Bots, so no extra Bots join, with skills and ranges that show the order.
    const third = BOT_CAP / 4;
    assert.ok(Number.isInteger(third), 'the hand row splits BOT_CAP into four skills');
    const handBots = [
      { skill: 'passive', count: third, length: [10, 20] },
      { skill: 'easy', count: third, length: [20, 30] },
      { skill: 'medium', count: third - 1, length: [40, 50] },
      { skill: 'medium', count: 1, length: [30, 40] }, // the shortest Medium: the first to get smarter
      { skill: 'good', count: third, length: [50, 60] },
    ];
    const hand = { ...table, rounds: table.rounds.map((r) => (r === last ? { ...r, bots: handBots } : r)) };
    // The skills after `steps` single steps, as the spec orders them, from third of each.
    const after = (steps) => {
      const c = { passive: third, easy: third, medium: third, good: third, expert: 0 };
      for (const [from, to] of [['medium', 'good'], ['good', 'expert'], ['easy', 'medium'], ['passive', 'easy']]) {
        const move = Math.min(steps, c[from]);
        c[from] -= move; c[to] += move; steps -= move;
      }
      return c;
    };
    let seen = 0; // how many step counts the formula Rounds cover, so the test can't pass vacuously
    for (const n of FORMULA) {
      if (specialKind(n)) continue;
      const k = n - last.round;
      const r = roundSettings(hand, n);
      const steps = Math.max(0, k - SMARTER_AFTER) + Math.max(0, k - SMARTER_FASTER_AFTER);
      const late = Math.max(0, Math.min(k - LATE_BOTS_AFTER, LATE_BOT_CAP - BOT_CAP));
      const want = after(steps);
      want.expert += late;
      const got = { passive: 0, easy: 0, medium: 0, good: 0, expert: 0 };
      for (const g of r.bots) got[g.skill] += g.count;
      assert.deepEqual(got, want, `Round ${n}: ${steps} steps smarter, ${late} late Bots`);
      if (steps >= 1 && steps < third) {
        const grown = [30, 40].map((x) => Math.round(x * (1 + BOT_RANGE_GROWTH * k)));
        assert.ok(r.bots.some((g) => g.skill === 'good' && g.length.join() === grown.join()), `Round ${n}: the shortest Medium went first`);
      }
      if (steps > 0) seen++;
    }
    assert.ok(seen > 0, 'some formula Round has Bots getting smarter');
  });

  test('a Special formula Round takes its kind\'s row in SPECIAL_ROWS, botLimitBase from the Start Length; a Giant starts at max(GIANT_START.min, GIANT_START.times × Start)', () => {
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
      assert.equal(r.botLimitBase, from + row.botLimitOverStart, `Round ${n} botLimitBase`);
      assert.deepEqual(r.bots, row.bots, `Round ${n} Bots`);
      for (const f of ['food', 'density', 'bellSeconds']) assert.equal(r[f], row[f], `Round ${n} ${f}`);
    }
  });
});

describe('Target Time and the time limit (spec 6.4)', () => {
  test('a regular table row\'s Target Time is its measured targetTime × TARGET_TIME_CALIBRATION', () => {
    for (const row of table.rounds) {
      if (row.kind === 'regular') close(targetTimeFor(table, roundSettings(table, row.round)), row.targetTime * TARGET_TIME_CALIBRATION);
    }
  });

  // Median in the ordinary sense: the middle value, or the mean of the two middle values when there is
  // an even number of them.
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const ratios = table.rounds.filter((r) => r.kind === 'regular').map((r) => r.targetTime / r.aimSeconds);

  test('the Target Time play reads is the median of the Good Simulated Player\'s clear times × TARGET_TIME_CALIBRATION, applied once (spec 13)', () => {
    const row = table.rounds.find((r) => r.kind === 'regular');
    for (const times of [[30], [40, 20, 31.24], [12.5, 25, 18, 50], [61.06, 61.04]]) {
      const r = { ...roundSettings(table, row.round), targetTime: measuredTargetTime(times) };
      // The simulation writes to 0.1 s.
      close(targetTimeFor(table, r), median(times) * TARGET_TIME_CALIBRATION, 0.05 * TARGET_TIME_CALIBRATION, `${times}: ${targetTimeFor(table, r)}`);
    }
    assert.equal(measuredTargetTime([]), null, 'no clears, no Target Time');
  });

  test('every regular formula Round\'s Target Time is estimated: aimSeconds × the median of targetTime ÷ aimSeconds over the regular rows, × TARGET_TIME_CALIBRATION (issue 123)', () => {
    for (const n of FORMULA) {
      const r = roundSettings(table, n);
      if (r.kind !== 'regular') continue;
      const want = r.aimSeconds * median(ratios) * TARGET_TIME_CALIBRATION;
      close(targetTimeFor(table, r), want, 1e-9, `Round ${n}: ${targetTimeFor(table, r)} vs ${want}`);
    }
  });

  test('time limit = timeLimitFactor × Target Time; untimed rows have none', () => {
    const g = createGame(table);
    for (let n = 1; n <= 30; n++) {
      const c = nextRound(g);
      assert.equal(c.n, n);
      const r = roundSettings(table, n);
      if (r.kind !== 'regular') continue;
      close(c.target, targetTimeFor(table, r));
      if (r.timeLimitFactor == null) assert.equal(c.limit, null, `Round ${n} untimed`);
      else close(c.limit, r.timeLimitFactor * c.target, 1e-9, `Round ${n} limit`);
    }
  });
});

describe('the Round simulation (spec 13)', () => {
  test('a run of a regular Round ends at its Goal Length; a run of a Special Round, with no Goal, ends at its bell (#27)', () => {
    // No Food, and one Passive Bot shorter than the Player, which can't Bite it or win a Head-on, so the
    // Player can't die and nothing depends on where Food or Bots go. The regular Round's Goal is reached at the start.
    const bots = [{ skill: 'passive', count: 1, length: [5, 5] }];
    const bell = 5;
    const regular = runRound(handRound({ startLength: 10, goalLength: 10, food: 0, bots }), 'good', 1, bell);
    assert.equal(regular.outcome, 'cleared');
    assert.ok(regular.time <= SIM_DT, `ended at ${regular.time} s, at the first step`);
    const special = handRound({ kind: 'swarm', startLength: 10, goalLength: undefined, botLimitBase: 10, bellSeconds: bell, food: 0, bots });
    const toBell = runRound(special, 'good', 1, bell);
    assert.equal(toBell.outcome, 'bell');
    close(toBell.time, bell, SIM_DT, `ended at ${toBell.time} s`);
  });
});
