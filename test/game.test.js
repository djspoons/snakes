// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 6.5, 7 and 12 "Game": the points for a Round, what failing does, Score sums, the Best Score, in terms of
// the named constants. Which Rounds are Special is what play gets: each Round's kind from roundSettings.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, nextRound, finishRound, SPEED_POINTS } from '../src/logic/game.js';
import { loadBest, saveBest, BEST_KEY, BEST_FORMAT } from '../src/logic/best.js';
import { roundSettings } from '../src/logic/rounds.js';
import { table } from './helpers.js';

const ROUNDS = Array.from({ length: 60 }, (_, i) => i + 1);
const kindOf = (n) => roundSettings(table, n).kind;
const REGULAR = ROUNDS.filter((n) => kindOf(n) === 'regular');
const SPECIAL = ROUNDS.filter((n) => kindOf(n) !== 'regular');

// A Game at Round n.
const at = (n) => {
  const g = createGame(table, { startRound: n });
  nextRound(g);
  return g;
};
// Spec 7, as the clear card shows it: whole Lengths gained, and SPEED_POINTS for each second between the
// clear time rounded up and Target Time rounded down.
const gainedFrom = (start, length) => Math.max(0, Math.floor(length) - start);
const clearPoints = (c, time, length) => gainedFrom(c.r.startLength, length) + SPEED_POINTS * Math.max(0, Math.floor(c.target) - Math.ceil(time));
// The first regular Round, the last one in the table, and the first past it.
const SOME_REGULAR = [REGULAR[0], REGULAR.filter((r) => r <= table.rounds.length).at(-1), REGULAR.find((r) => r > table.rounds.length)];

describe('points for a clear (spec 7)', () => {
  test('the Length gained, plus SPEED_POINTS for each whole second the clear time (rounded up) beats Target Time (rounded down)', () => {
    for (const n of SOME_REGULAR) {
      const T = at(n).current.target;
      const goal = roundSettings(table, n).goalLength;
      // From no time at all, through whole and part seconds under Target Time, to Target Time and past it;
      // at the Goal Length and a little past it (the last piece eaten can overshoot).
      const cases = [[0, goal], [T / 2, goal], [Math.floor(T) - 3, goal], [Math.floor(T) - 2.5, goal + 2.6], [Math.floor(T) - 0.01, goal], [T, goal], [T + 9, goal + 1]];
      for (const [time, length] of cases) {
        const g = at(n);
        const p = finishRound(g, 'cleared', time, length);
        const gained = gainedFrom(g.current.r.startLength, length);
        assert.equal(p.gained, gained);
        assert.equal(p.total, clearPoints(g.current, time, length), `Round ${n}: ${time} s against Target Time ${T}, Length ${length}`);
        assert.equal(p.total - p.gained, p.speed);
        assert.ok(Number.isInteger(p.total));
      }
    }
  });

  test('the speed bonus is 0 from Target Time on, and grows by SPEED_POINTS a second below it', () => {
    const n = REGULAR[0];
    const T = Math.floor(at(n).current.target);
    const goal = roundSettings(table, n).goalLength;
    const speed = (time) => finishRound(at(n), 'cleared', time, goal).speed;
    assert.equal(speed(T), 0);
    assert.equal(speed(T + 0.4), 0);
    assert.equal(speed(T + 30), 0);
    assert.equal(speed(T - 1), SPEED_POINTS);
    assert.equal(speed(T - 0.5), 0, 'the clear time rounds up: half a second under shows as no time under');
    assert.equal(speed(T - 1.5), SPEED_POINTS, '… and a second and a half as one');
    assert.equal(speed(T - 10), 10 * SPEED_POINTS);
  });
});

describe('points for a Special Round (spec 6.2, 7)', () => {
  test('the Length gained × 1 + how many Special Rounds there have been, at the bell or at a death, with no speed bonus', () => {
    SPECIAL.slice(0, 6).forEach((n, k) => {
      for (const outcome of ['bell', 'died']) {
        for (const grown of [0, 1, 37, 142.7]) {
          const g = at(n);
          const c = g.current;
          const p = finishRound(g, outcome, outcome === 'bell' ? c.limit : 3, c.r.startLength + grown);
          assert.equal(p.mult, 1 + (k + 1), `Round ${n} is Special Round ${k + 1}`);
          assert.equal(p.gained, Math.floor(grown));
          assert.equal(p.speed, 0);
          assert.equal(p.total, Math.floor(grown) * p.mult, `Round ${n} ${outcome}, grown ${grown}`);
          assert.equal(g.score, p.total);
        }
      }
    });
  });

  test('a Special Round that ends shorter than it started earns 0, never less', () => {
    const n = SPECIAL[0];
    const g = at(n);
    const p = finishRound(g, 'died', 5, g.current.r.startLength - 4);
    assert.equal(p.total, 0);
    assert.equal(g.score, 0);
  });
});

describe('clearing and failing (spec 6.5, 6.2)', () => {
  for (const n of SOME_REGULAR) {
    for (const outcome of ['died', 'timeout']) {
      test(`failing regular Round ${n} (${outcome}) ends the Game and adds nothing`, () => {
        const g = at(n);
        assert.equal(g.current.special, false);
        assert.equal(finishRound(g, outcome, 30, g.current.r.goalLength - 1), null);
        assert.equal(g.over, true);
        assert.equal(g.score, 0);
      });
    }
  }

  for (const n of SPECIAL.slice(0, 5)) {
    for (const outcome of ['bell', 'died']) {
      test(`Special Round ${n} ending (${outcome}) never ends the Game: it goes on to Round ${n + 1}`, () => {
        const g = at(n);
        assert.equal(g.current.special, true);
        finishRound(g, outcome, 10, g.current.r.startLength + 20);
        assert.equal(g.over, false);
        assert.equal(nextRound(g).n, n + 1);
      });
    }
  }

  test('a clear scores and the Game goes on', () => {
    const g = at(REGULAR[0]);
    const c = g.current;
    const p = finishRound(g, 'cleared', c.target / 2, c.r.goalLength);
    assert.equal(p.total, clearPoints(c, c.target / 2, c.r.goalLength));
    assert.equal(g.score, p.total);
    assert.equal(g.over, false);
  });

  test('the Score is the sum of the points of every Round that scores', () => {
    // Clear regular Rounds at these fractions of Target Time (one slower than it); end Special Rounds at the
    // bell and then at a death, alternately, having grown 40; once four clears and two Special Rounds are
    // behind it, die in the next regular Round.
    const fractions = [0.5, 1.2, 0, 0.9];
    const g = createGame(table);
    let sum = 0;
    let clears = 0;
    let specials = 0;
    const outcomes = [];
    while (!g.over) {
      assert.ok(outcomes.length < ROUNDS.length, 'the Game ends');
      const c = nextRound(g);
      let outcome, time, length;
      if (c.special) {
        outcome = specials % 2 ? 'died' : 'bell';
        time = c.limit / 2;
        length = c.r.startLength + 40;
      } else {
        outcome = clears < fractions.length || specials < 2 ? 'cleared' : 'died';
        time = c.target * fractions[clears % fractions.length];
        length = outcome === 'cleared' ? c.r.goalLength : c.r.startLength + 10;
      }
      const p = finishRound(g, outcome, time, length);
      outcomes.push(outcome);
      if (c.special) {
        specials++;
        assert.equal(p.total, 40 * (1 + specials));
        sum += p.total;
      } else if (outcome === 'cleared') {
        assert.equal(p.total, clearPoints(c, time, length));
        sum += p.total;
        clears++;
      } else assert.equal(p, null);
      assert.equal(g.score, sum);
      if (outcome === 'died' && !c.special) assert.equal(g.over, true, 'dying in a regular Round ends the Game');
    }
    assert.ok(outcomes.includes('bell') && outcomes.filter((o) => o === 'died').length >= 2);
    assert.deepEqual(g.history.map((h) => h.outcome), outcomes);
    assert.deepEqual(g.history.map((h) => h.round), outcomes.map((_, i) => i + 1));
  });

  test('Rounds come in order from the start Round; the first one is marked first of the Game', () => {
    const g = createGame(table, { startRound: 7 });
    const a = nextRound(g);
    assert.equal(a.n, 7);
    assert.equal(a.firstOfGame, true);
    finishRound(g, 'cleared', 10, a.r.goalLength);
    const b = nextRound(g);
    assert.equal(b.n, 8);
    assert.equal(b.firstOfGame, false);
    assert.equal(b.kind, kindOf(8));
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

  test('during a Game: saved at a Round that adds points and beats it, and again at the Game end only if the total still beats it', () => {
    // Which Round goes in `round` (the next Round after a Round that scores, the failed one at the end) is
    // chosen by the caller; here the logic is fed what spec 7 says. The stored Best sits between Round 1's
    // points and Rounds 1 and 2's.
    const first = finishRound(at(1), 'cleared', 0, roundSettings(table, 1).goalLength).total;
    const s = store(JSON.stringify({ format: 1, score: first + 1, round: 3 }));
    const g = createGame(table);
    let c = nextRound(g);
    finishRound(g, 'cleared', 0, c.r.goalLength);
    assert.equal(saveBest(s, g.score, 2), false);
    c = nextRound(g);
    finishRound(g, 'cleared', 0, c.r.goalLength);
    assert.equal(saveBest(s, g.score, 3), true);
    assert.deepEqual(loadBest(s), { score: g.score, round: 3, known: true });
    c = nextRound(g);
    while (!c.special) {
      finishRound(g, 'cleared', 0, c.r.goalLength);
      c = nextRound(g);
    }
    finishRound(g, 'died', 5, c.r.startLength + 20); // a Special Round scores even at a death
    assert.equal(saveBest(s, g.score, c.n + 1), true);
    const best = g.score;
    c = nextRound(g);
    finishRound(g, 'died', 5, c.r.startLength);
    assert.equal(g.over, true);
    assert.equal(saveBest(s, g.score, c.n), false, 'the total no longer beats the Best it set itself');
    assert.equal(loadBest(s).score, best);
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
