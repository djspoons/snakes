// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 6.5, 7 and 12 "Game": points for a clear, what failing does, Score sums, the Best Score.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { roundPoints, createGame, nextRound, finishRound, CLEAR_POINTS, SPEED_POINTS } from '../src/logic/game.js';
import { loadBest, saveBest, BEST_KEY, BEST_FORMAT } from '../src/logic/best.js';
import { table } from './helpers.js';

describe('points for a clear (spec 7)', () => {
  test('100 plus round(50 × max(0, 1 − clear time ÷ Target Time))', () => {
    assert.equal(CLEAR_POINTS, 100);
    assert.equal(SPEED_POINTS, 50);
    const cases = [[0, 40, 150], [10, 40, 138], [20, 40, 125], [30, 40, 113], [39, 40, 101], [40, 40, 100], [80, 40, 100], [25.6, 25.6, 100], [12.8, 25.6, 125]];
    for (const [t, target, total] of cases) {
      const p = roundPoints(t, target);
      assert.equal(p.clear, 100);
      assert.equal(p.speed, Math.round(50 * Math.max(0, 1 - t / target)));
      assert.equal(p.total, total, `${t} s against Target Time ${target}`);
    }
  });

  test('clearing always counts for more than speed: the bonus never exceeds 50, never goes below 0', () => {
    for (let t = 0; t <= 200; t += 0.7) {
      const p = roundPoints(t, 50);
      assert.ok(p.speed >= 0 && p.speed <= 50 && p.speed < p.clear);
      assert.ok(Number.isInteger(p.speed));
    }
  });
});

describe('clearing and failing (spec 6.5, 6.2)', () => {
  const at = (n) => {
    const g = createGame(table, { startRound: n });
    nextRound(g);
    return g;
  };

  for (const n of [1, 3, 10, 11]) {
    for (const outcome of ['died', 'timeout']) {
      test(`failing regular Round ${n} (${outcome}) ends the Game and adds nothing`, () => {
        const g = at(n);
        assert.equal(g.current.special, false);
        assert.equal(finishRound(g, outcome, 30, 50), null);
        assert.equal(g.over, true);
        assert.equal(g.score, 0);
      });
    }
  }

  for (const n of [4, 8, 12, 16, 20]) {
    for (const outcome of ['died', 'timeout']) {
      test(`failing Special Round ${n} (${outcome}) earns 0 and the Game goes on to Round ${n + 1}`, () => {
        const g = at(n);
        assert.equal(g.current.special, true);
        assert.equal(finishRound(g, outcome, 10, 20), null);
        assert.equal(g.over, false);
        assert.equal(g.score, 0);
        assert.equal(nextRound(g).n, n + 1);
      });
    }
  }

  test('a clear scores and the Game goes on, regular or Special', () => {
    for (const n of [1, 4]) {
      const g = at(n);
      const p = finishRound(g, 'cleared', g.current.target / 2, 100);
      assert.equal(p.total, 125);
      assert.equal(g.score, 125);
      assert.equal(g.over, false);
    }
  });

  test('the Score is the sum of the points of every clear', () => {
    const g = createGame(table);
    const script = [
      ['cleared', 0.5], // Round 1
      ['cleared', 1.2], // Round 2: slower than Target Time, 100
      ['cleared', 0], // Round 3: 150
      ['timeout', 2], // Round 4, Special: 0, goes on
      ['cleared', 0.9], // Round 5
      ['died', 0.3], // Round 6: Game over
    ];
    let sum = 0;
    for (const [outcome, f] of script) {
      const c = nextRound(g);
      const p = finishRound(g, outcome, c.target * f, 50);
      if (outcome === 'cleared') {
        const want = 100 + Math.round(50 * Math.max(0, 1 - f));
        assert.equal(p.total, want);
        sum += want;
      } else assert.equal(p, null);
      assert.equal(g.score, sum);
    }
    assert.equal(g.over, true);
    assert.equal(g.score, 125 + 100 + 150 + 105);
    assert.deepEqual(g.history.map((h) => h.outcome), script.map((s) => s[0]));
    assert.deepEqual(g.history.map((h) => h.round), [1, 2, 3, 4, 5, 6]);
  });

  test('Rounds come in order from the start Round; the first one is marked first of the Game', () => {
    const g = createGame(table, { startRound: 7 });
    const a = nextRound(g);
    assert.equal(a.n, 7);
    assert.equal(a.firstOfGame, true);
    finishRound(g, 'cleared', 10, 100);
    const b = nextRound(g);
    assert.equal(b.n, 8);
    assert.equal(b.firstOfGame, false);
    assert.equal(b.kind, 'feast');
  });
});

// A stand-in for localStorage.
function store(initial) {
  const m = new Map();
  if (initial !== undefined) m.set(BEST_KEY, initial);
  return {
    m,
    writes: 0,
    getItem(k) {
      return m.has(k) ? m.get(k) : null;
    },
    setItem(k, v) {
      this.writes++;
      m.set(k, String(v));
    },
  };
}

describe('the Best Score (spec 7)', () => {
  test('saved under snakes.bestScore as {"format": 1, "score", "round"}', () => {
    assert.equal(BEST_KEY, 'snakes.bestScore');
    assert.equal(BEST_FORMAT, 1);
    const s = store();
    assert.equal(saveBest(s, 375, 4), true);
    assert.deepEqual(JSON.parse(s.m.get('snakes.bestScore')), { format: 1, score: 375, round: 4 });
    assert.deepEqual(loadBest(s), { score: 375, round: 4, known: true });
  });

  test('no Best yet: shown as none, and the first Score above 0 is saved', () => {
    const s = store();
    assert.deepEqual(loadBest(s), { score: 0, round: 0, known: true });
    assert.equal(saveBest(s, 0, 1), false, 'a Score of 0 is not a Best');
    assert.equal(saveBest(s, 125, 2), true);
  });

  test('saved only when it beats the stored Best: not when equal or lower', () => {
    const s = store(JSON.stringify({ format: 1, score: 300, round: 4 }));
    assert.equal(saveBest(s, 299, 9), false);
    assert.equal(saveBest(s, 300, 9), false);
    assert.equal(s.writes, 0);
    assert.deepEqual(loadBest(s), { score: 300, round: 4, known: true });
    assert.equal(saveBest(s, 301, 5), true);
    assert.deepEqual(loadBest(s), { score: 301, round: 5, known: true });
  });

  test('during a Game: saved at a clear that beats it, and again at the Game end only if the total still beats it', () => {
    // Which Round goes in `round` (the next Round at a clear, the failed one at the end) is chosen by
    // the caller; here the logic is fed what spec 7 says.
    const s = store(JSON.stringify({ format: 1, score: 200, round: 3 }));
    const g = createGame(table);
    nextRound(g);
    finishRound(g, 'cleared', 0, 50); // 150
    assert.equal(saveBest(s, g.score, 2), false);
    nextRound(g);
    finishRound(g, 'cleared', 0, 50); // 300
    assert.equal(saveBest(s, g.score, 3), true);
    assert.deepEqual(loadBest(s), { score: 300, round: 3, known: true });
    nextRound(g);
    finishRound(g, 'died', 5, 20);
    assert.equal(g.over, true);
    assert.equal(saveBest(s, g.score, 3), false, 'the total no longer beats the Best it set itself');
  });

  const UNREADABLE = {
    'missing format': JSON.stringify({ score: 900, round: 9 }),
    'an unknown format': JSON.stringify({ format: 2, score: 900, round: 9, extra: 'x' }),
    'format as a string': JSON.stringify({ format: '1', score: 900, round: 9 }),
    'not JSON': '{format: 1, score: 9',
    'plain text': 'hello',
    'JSON null': 'null',
    'a JSON number': '900',
  };
  for (const [what, raw] of Object.entries(UNREADABLE)) {
    test(`an unreadable value (${what}) shows as no Best and is never overwritten`, () => {
      const s = store(raw);
      const b = loadBest(s);
      assert.equal(b.known, false);
      assert.equal(b.score, 0, 'treated as no Best for display');
      assert.equal(saveBest(s, 5000, 20), false);
      assert.equal(s.writes, 0);
      assert.equal(s.m.get(BEST_KEY), raw, 'left untouched');
    });
  }

  test('storage that throws on read: no Best, nothing saved, no error', () => {
    const s = {
      writes: 0,
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        this.writes++;
      },
    };
    assert.deepEqual(loadBest(s), { score: 0, round: 0, known: false });
    assert.equal(saveBest(s, 100, 2), false);
    assert.equal(s.writes, 0);
  });

  test('storage that throws on write (private mode, quota): plays on, reports not saved', () => {
    const s = {
      getItem: () => null,
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    assert.doesNotThrow(() => saveBest(s, 100, 2));
    assert.equal(saveBest(s, 100, 2), false);
  });
});
