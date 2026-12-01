// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 6.1–6.4 and 12 "Rounds": the table loads, Rounds 1–10 are the table, the formula past it,
// the Special rotation, Target Time measured and estimated, time limits.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { roundSettings, targetTimeFor, specialKind, TARGET_TIME_CALIBRATION } from '../src/logic/rounds.js';
import { createGame, nextRound } from '../src/logic/game.js';
import { table } from './helpers.js';

const close = (a, b, eps = 1e-9, msg) => assert.ok(Math.abs(a - b) <= eps, msg ?? `${a} ≠ ${b} (±${eps})`);
const botCount = (r) => r.bots.reduce((a, g) => a + g.count, 0);
const countBy = (r) => {
  const c = {};
  for (const g of r.bots) c[g.skill] = (c[g.skill] ?? 0) + g.count;
  return c;
};

// Spec 6.1, "The table at v1".
const SPEC_TABLE = [
  { n: 1, kind: 'regular', start: 10, goal: 80, bots: { passive: 8 }, limit: null, target: 25.6 },
  { n: 2, kind: 'regular', start: 10, goal: 95, bots: { passive: 8, easy: 2 }, limit: null, target: 34.4 },
  { n: 3, kind: 'regular', start: 15, goal: 115, bots: { passive: 4, easy: 5, medium: 3 }, long: [30, 40], limit: null, target: 38.9 },
  { n: 4, kind: 'swarm', start: 15, goal: 70, bots: { easy: 40 }, range: [3, 6], limit: 2, target: 24.3 },
  { n: 5, kind: 'regular', start: 20, goal: 140, bots: { passive: 3, easy: 6, medium: 4, good: 1 }, long: [45, 55], limit: null, target: 43.8 },
  { n: 6, kind: 'regular', start: 25, goal: 170, bots: { passive: 3, easy: 6, medium: 4, good: 1 }, long: [55, 65], limit: null, target: 50.7 },
  { n: 7, kind: 'regular', start: 30, goal: 210, bots: { passive: 4, easy: 7, medium: 4 }, long: [80, 100], limit: null, target: 58.8 },
  { n: 8, kind: 'feast', start: 30, goal: 155, bots: { easy: 5, medium: 2, good: 1 }, limit: 1.5, target: 19.0 },
  { n: 9, kind: 'regular', start: 35, goal: 250, bots: { passive: 7, easy: 7, medium: 3, good: 1 }, long: [80, 100], limit: 2.5, target: 64.5 },
  { n: 10, kind: 'regular', start: 40, goal: 290, bots: { passive: 2, easy: 3, medium: 3, good: 1 }, long: [90, 110], limit: 2.2, target: 88.9 },
];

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

  for (const row of SPEC_TABLE) {
    test(`Round ${row.n} is the spec's row: ${row.kind}, ${row.start} → ${row.goal}, its Bots, time limit and Target Time`, () => {
      const r = roundSettings(table, row.n);
      assert.equal(r.fromFormula, false);
      assert.equal(r.kind, row.kind);
      assert.equal(r.startLength, row.start);
      assert.equal(r.goalLength, row.goal);
      assert.deepEqual(countBy(r), row.bots);
      assert.equal(r.timeLimitFactor, row.limit);
      assert.equal(r.targetTime, row.target);
      if (row.long) assert.ok(r.bots.some((g) => g.skill === 'medium' && g.count === 1 && g.length[0] === row.long[0] && g.length[1] === row.long[1]), `one Medium ${row.long.join('–')} long`);
      if (row.range) assert.ok(r.bots.every((g) => g.length[0] === row.range[0] && g.length[1] === row.range[1]));
    });
  }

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
  test('every formula Round: Start 40 + 5k, aimSeconds 95 + 5k, Food and density as Round 10 (regular)', () => {
    for (let n = 11; n <= 40; n++) {
      const k = n - 10;
      const r = roundSettings(table, n);
      assert.equal(r.fromFormula, true);
      const kind = specialKind(n);
      if (kind !== 'giant') assert.equal(r.startLength, 40 + 5 * k, `Round ${n} start`);
      if (!kind) {
        assert.equal(r.aimSeconds, 95 + 5 * k, `Round ${n} aimSeconds`);
        assert.equal(r.food, 1);
        assert.equal(r.density, 0.7);
      }
    }
  });

  test('a regular formula Round: Goal 290 + 20k; time limit max(1.3, 2.2 − 0.3k), rounded to 0.1', () => {
    for (let n = 11; n <= 40; n++) {
      if (specialKind(n)) continue;
      const k = n - 10;
      const r = roundSettings(table, n);
      assert.equal(r.kind, 'regular');
      assert.equal(r.goalLength, 290 + 20 * k, `Round ${n} goal`);
      close(r.timeLimitFactor, Math.max(1.3, Math.round((2.2 - 0.3 * k) * 10) / 10), 1e-9, `Round ${n} limit ${r.timeLimitFactor}`);
    }
  });

  test('a regular formula Round: Round 10\'s groups with ranges × (1 + 0.05k) rounded, and extra Bots', () => {
    const ten = table.rounds.find((r) => r.round === 10);
    for (let n = 11; n <= 40; n++) {
      if (specialKind(n)) continue;
      const k = n - 10;
      const r = roundSettings(table, n);
      const start = 40 + 5 * k;
      ten.bots.forEach((g, i) => {
        assert.equal(r.bots[i].skill, g.skill);
        assert.equal(r.bots[i].count, g.count);
        assert.deepEqual(r.bots[i].length, g.length.map((x) => Math.round(x * (1 + 0.05 * k))), `Round ${n} group ${i}`);
      });
      const extra = r.bots.slice(ten.bots.length);
      const want = Math.min(Math.floor((k + 1) / 2), 12 - 9);
      assert.equal(extra.length, want, `Round ${n}: ${want} extra Bots`);
      extra.forEach((g, i) => {
        assert.equal(g.count, 1);
        assert.equal(g.skill, i % 2 === 0 ? 'medium' : 'good', 'alternating Medium then Good');
        assert.deepEqual(g.length, [Math.round(0.8 * start), Math.round(1.2 * start)]);
      });
      assert.ok(botCount(r) <= 12);
    }
  });

  test('Special formula Rounds: Swarm, Feast and Giant rows', () => {
    for (let n = 12; n <= 48; n += 4) {
      const k = n - 10;
      const start = 40 + 5 * k;
      const r = roundSettings(table, n);
      const kind = specialKind(n);
      if (kind === 'swarm') {
        assert.equal(r.goalLength, start + 55);
        assert.deepEqual(r.bots, [{ skill: 'easy', count: 40, length: [3, 6] }]);
        assert.equal(r.food, 0.35);
        assert.equal(r.density, 7);
        assert.equal(r.timeLimitFactor, 2);
        assert.equal(r.aimSeconds, 22);
      } else if (kind === 'feast') {
        assert.equal(r.goalLength, start + 125);
        assert.deepEqual(r.bots, [{ skill: 'easy', count: 8, length: [10, 20] }]);
        assert.equal(r.food, 3.5);
        assert.equal(r.density, 1.4);
        assert.equal(r.timeLimitFactor, 1.5);
        assert.equal(r.aimSeconds, 22);
      } else {
        const G = Math.max(200, 4 * start);
        assert.equal(r.startLength, G);
        assert.equal(r.goalLength, G + 175);
        assert.deepEqual(countBy(r), { easy: 25, medium: 15 });
        for (const g of r.bots) assert.deepEqual(g.length, [20, 35]);
        assert.equal(r.food, 0);
        assert.equal(r.density, 5);
        assert.equal(r.timeLimitFactor, 2.5);
        assert.equal(r.aimSeconds, 50);
      }
    }
  });

  // The worked examples table in spec 6.3.
  const EXAMPLES = [
    { n: 11, start: 45, goal: 310, bots: 10, limit: 1.9 },
    { n: 12, start: 200, goal: 375, bots: 40, limit: 2.5 },
    { n: 13, start: 55, goal: 350, bots: 11, limit: 1.3 },
    { n: 15, start: 65, goal: 390, bots: 12, limit: 1.3 },
    { n: 16, start: 70, goal: 125, bots: 40, limit: 2 },
  ];
  for (const ex of EXAMPLES) {
    test(`worked example, Round ${ex.n}: ${ex.bots} Bots, ${ex.limit} × Target`, () => {
      const r = roundSettings(table, ex.n);
      assert.equal(botCount(r), ex.bots);
      close(r.timeLimitFactor, ex.limit);
    });
    test(`worked example, Round ${ex.n}: ${ex.start} → ${ex.goal}`, () => {
      const r = roundSettings(table, ex.n);
      assert.equal(r.startLength, ex.start);
      assert.equal(r.goalLength, ex.goal);
    });
  }
});

describe('Target Time and the time limit (spec 6.4)', () => {
  test('the calibration factor is 1.0', () => {
    assert.equal(TARGET_TIME_CALIBRATION, 1.0);
  });

  test('a measured Target Time is used as it is: the table rows and the formula Rounds the simulation ran', () => {
    for (const row of table.rounds) close(targetTimeFor(table, roundSettings(table, row.round)), row.targetTime);
    for (const [n, p] of Object.entries(table.formulaTargetTimes)) {
      const r = roundSettings(table, +n);
      assert.equal(r.targetTime, p, `Round ${n}`);
      close(targetTimeFor(table, r), p);
    }
  });

  // Median in the ordinary sense: the middle value, or the mean of the two middle values when there is
  // an even number of them. The table has 8 regular rows and 2 Special rows, both even.
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const ratios = (special) => table.rounds.filter((r) => (r.kind !== 'regular') === special && r.targetTime).map((r) => r.targetTime / r.aimSeconds);

  test('an estimated Target Time scales its aimSeconds by a ratio taken from the same sort of rows', () => {
    // Whatever the median convention, the ratio is one of (or between) the rows' own ratios, and it
    // differs between regular and Special Rounds.
    const reg = ratios(false);
    const spe = ratios(true);
    for (const n of [17, 18, 19, 21, 30]) {
      const r = roundSettings(table, n);
      assert.equal(r.targetTime, null, `Round ${n} was never simulated`);
      const ratio = targetTimeFor(table, r) / r.aimSeconds;
      assert.ok(ratio >= Math.min(...reg) && ratio <= Math.max(...reg), `Round ${n} ratio ${ratio}`);
    }
    for (const n of [20, 24, 28]) {
      const r = roundSettings(table, n);
      assert.equal(r.targetTime, null);
      const ratio = targetTimeFor(table, r) / r.aimSeconds;
      assert.ok(ratio >= Math.min(...spe) && ratio <= Math.max(...spe), `Round ${n} ratio ${ratio}`);
    }
  });

  test(
    'an estimated Target Time is aimSeconds × the median of targetTime ÷ aimSeconds over the same sort of rows',
    () => {
      const reg = median(ratios(false));
      const spe = median(ratios(true));
      for (const n of [17, 18, 19, 21, 30]) {
        const r = roundSettings(table, n);
        close(targetTimeFor(table, r), r.aimSeconds * reg, 1e-9, `Round ${n}: ${targetTimeFor(table, r)} vs ${r.aimSeconds * reg}`);
      }
      for (const n of [20, 24, 28]) {
        const r = roundSettings(table, n);
        close(targetTimeFor(table, r), r.aimSeconds * spe, 1e-9, `Round ${n}: ${targetTimeFor(table, r)} vs ${r.aimSeconds * spe}`);
      }
    },
  );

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
    const g2 = createGame(table, { startRound: 9 });
    close(nextRound(g2).limit, 2.5 * 64.5);
    close(nextRound(g2).limit, 2.2 * 88.9);
    close(nextRound(g2).limit, 1.9 * 87.3);
  });
});
