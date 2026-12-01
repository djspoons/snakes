// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.7, 4.8, 4.9 and 5: Bot profiles and variation, a full Bot stops going after Food, Bots hold
// back attacks during the start grace, replacement after 2 s, and where a Bot may appear.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace, botLimit, FOOD } from '../src/logic/world.js';
import { makeBrain, botControl, SKILLS } from '../src/logic/bots.js';
import { roundSettings } from '../src/logic/rounds.js';
import { bodyLength, SP } from '../src/logic/rules.js';
import { wrapAngle } from '../src/logic/util.js';
import { scene, place, bots, fixedBrain, events, run, handRound, table, DT, NONE } from './helpers.js';

describe('Bot levels (spec 5)', () => {
  test('four skills: Passive, Easy, Medium, Good', () => {
    assert.deepEqual(SKILLS, ['passive', 'easy', 'medium', 'good']);
  });

  const SPEC = {
    passive: { react: 0.6, aim: 0.25, blunder: 0.12, look: 110, remains: 1.2 },
    easy: { react: 0.45, aim: 0.15, blunder: 0.05, look: 170, remains: 2.5 },
    medium: { react: 0.32, aim: 0.08, blunder: 0.025, look: 220, remains: 3, view: 350 },
    good: { react: 0.25, aim: 0.04, blunder: 0.01, look: 260, remains: 3.5, view: 450 },
  };

  for (const [skill, spec] of Object.entries(SPEC)) {
    test(`${skill}: the level's numbers, with reaction, aim and look-ahead varying ±15% per Bot`, () => {
      const w = createWorld(handRound(), 11);
      const lo = { react: Infinity, aim: Infinity, look: Infinity };
      const hi = { react: 0, aim: 0, look: 0 };
      for (let i = 0; i < 300; i++) {
        const b = makeBrain(w, skill);
        assert.equal(b.skill, skill);
        assert.equal(b.p.react, spec.react);
        assert.equal(b.p.aim, spec.aim);
        assert.equal(b.p.look, spec.look);
        assert.equal(b.p.remains, spec.remains);
        if (spec.view) assert.equal(b.p.view, spec.view);
        assert.equal(b.blunder, spec.blunder, 'the blunder rate is the level\'s');
        for (const k of ['react', 'aim', 'look']) {
          const f = b[k] / spec[k];
          assert.ok(f >= 0.85 - 1e-12 && f <= 1.15 + 1e-12, `${k} × ${f}`);
          lo[k] = Math.min(lo[k], f);
          hi[k] = Math.max(hi[k], f);
        }
      }
      for (const k of ['react', 'aim', 'look']) assert.ok(lo[k] < 0.88 && hi[k] > 1.12, `${k} spreads over the range (${lo[k]}–${hi[k]})`);
    });
  }

  test('higher skill reacts faster, aims better, blunders less and looks further', () => {
    const order = ['passive', 'easy', 'medium', 'good'].map((k) => SPEC[k]);
    for (let i = 1; i < order.length; i++) {
      assert.ok(order[i].react < order[i - 1].react);
      assert.ok(order[i].aim < order[i - 1].aim);
      assert.ok(order[i].blunder < order[i - 1].blunder);
      assert.ok(order[i].look > order[i - 1].look);
    }
  });

  test('a Bot re-decides only every reaction time', () => {
    const w = scene({ food: 0 });
    const b = bots(w)[0];
    place(w.player, { x: -900, y: 900, angle: 0, L: 10 });
    place(b, { x: 0, y: 0, angle: 0, L: 40 });
    b.brain = makeBrain(w, 'passive');
    const thinks = [];
    let last = null;
    run(w, 600, NONE, () => {
      if (b.brain.nextThink !== last) {
        thinks.push(w.t);
        last = b.brain.nextThink;
      }
    });
    const gaps = thinks.slice(1).map((t, i) => t - thinks[i]);
    const react = b.brain.react;
    for (const g of gaps) assert.ok(g >= react * 0.8 - DT && g <= react * 1.2 + DT, `re-decided after ${g} s (reaction ${react})`);
    assert.ok(gaps.length > 5);
  });
});

describe('a full Bot stops going after Food (spec 4.9)', () => {
  // A Bot at (0, 0) heading +x, one piece of Food 150 to its left, nothing else in its view. After a
  // decision, a hungry Bot wants to turn toward the Food (about +90°); a full one wanders on (within
  // 0.6 rad of straight ahead).
  function decide(skill, L, seed) {
    const w = createWorld(handRound({ food: 0.01, goalLength: 100 }), seed);
    for (const s of w.snakes) if (!s.isPlayer) s.brain = fixedBrain({ skill: s.brain.skill });
    start(w);
    const b = bots(w)[0];
    place(w.player, { x: -900, y: 900, angle: 0, L: 10 });
    place(b, { x: 0, y: 0, angle: 0, L });
    const pieces = w.food.filter((f) => f.alive && f.kind === FOOD);
    for (const f of pieces) {
      f.x = 900;
      f.y = -600;
    }
    pieces[0].x = 0;
    pieces[0].y = 150;
    step(w, DT, NONE); // builds the Food grid
    b.brain = makeBrain(w, skill);
    b.brain.aim = 0;
    botControl(w, b, DT, inGrace(w));
    return { want: b.brain.want, limit: botLimit(w) };
  }

  for (const skill of SKILLS) {
    test(`${skill}: hungry below 95% of the limit, full from 95%`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const hungry = decide(skill, 85.4, seed);
        assert.equal(hungry.limit, 90);
        assert.ok(hungry.want > 1.0, `hungry at 85.4 (95% of 90 is 85.5): wants ${hungry.want.toFixed(2)} rad, toward the Food`);
        const full = decide(skill, 85.5, seed);
        assert.ok(Math.abs(wrapAngle(full.want)) <= 0.6 + 1e-9, `full at 85.5: wants ${full.want.toFixed(2)} rad, not the Food`);
      }
    });
  }
});

describe('the start grace (spec 4.8)', () => {
  // A Good Bot (Length 40) with the Player (Length 10) lying 200 to its left, nothing else around. It
  // attacks by aiming at the Player's body, about +100° to +115°; holding back, it wanders on.
  function decideAt(seconds, { simulatedPlayer = false } = {}) {
    const w = scene({ food: 0 });
    const b = bots(w)[0];
    run(w, Math.round(seconds / DT));
    place(w.player, { x: 0, y: 200, angle: 0, L: 10 });
    place(b, { x: 0, y: 0, angle: 0, L: 40 });
    b.brain = makeBrain(w, 'good', { simulatedPlayer });
    b.brain.aim = 0;
    const grace = inGrace(w);
    botControl(w, b, DT, grace);
    return { want: b.brain.want, grace };
  }

  test('a Good Bot doesn\'t attack in the first 3 s, and does after', () => {
    for (const t of [0, 1, 2.9]) {
      const d = decideAt(t);
      assert.equal(d.grace, true);
      assert.ok(Math.abs(wrapAngle(d.want)) <= 0.6 + 1e-9, `at ${t} s it wanders (${d.want.toFixed(2)})`);
    }
    for (const t of [3.05, 5]) {
      const d = decideAt(t);
      assert.equal(d.grace, false);
      assert.ok(d.want > 1.4 && d.want < 2.2, `at ${t} s it turns on the Player's body (${d.want.toFixed(2)})`);
    }
  });

  test('a Simulated Player never attacks (spec 5)', () => {
    const d = decideAt(5, { simulatedPlayer: true });
    assert.ok(Math.abs(wrapAngle(d.want)) <= 0.6 + 1e-9, `wants ${d.want.toFixed(2)}`);
  });

  test('collisions still count during the grace', () => {
    const w = scene();
    const b = bots(w)[0];
    place(w.player, { x: 0, y: 0, angle: 0, L: 60 });
    place(b, { x: 20, y: 0, angle: Math.PI, L: 40 });
    assert.equal(inGrace(w), true);
    step(w, DT, NONE);
    assert.equal(b.alive, false);
    assert.equal(events(w, 'death')[0].cause, 'headon');
  });
});

describe('Bot replacement (spec 4.7)', () => {
  for (const skill of SKILLS) {
    test(`2 s after a ${skill} Bot dies, a new ${skill} Bot appears with a Length from the replacement range`, () => {
      const w = scene({ bots: [{ skill, count: 1, length: [40, 40] }], replaceLength: [12, 18] }, 3);
      const b = bots(w)[0];
      place(w.player, { x: 0, y: 0, angle: 0, L: 60 });
      place(b, { x: 20, y: 0, angle: Math.PI, L: 40 });
      step(w, DT, NONE);
      assert.equal(b.alive, false);
      const died = w.t;
      const fresh = () => w.snakes.filter((s) => !s.isPlayer && s !== b);
      run(w, 600, NONE, () => w.t < died + 1.97);
      assert.equal(fresh().length, 0, 'none yet at 1.97 s');
      run(w, 600, NONE, () => fresh().length === 0);
      const nb = fresh();
      assert.equal(nb.length, 1);
      assert.ok(w.t - died >= 2 - 1e-9 && w.t - died < 2 + DT + 1e-9, `appeared ${w.t - died} s after`);
      assert.equal(nb[0].brain.skill, skill);
      assert.ok(nb[0].L >= 12 && nb[0].L <= 18, `Length ${nb[0].L}`);
      assert.equal(nb[0].alive, true);
    });
  }

  test('in played Rounds, every dead Bot is replaced 2 s later by one of the same skill, Length in range', () => {
    let checked = 0;
    for (const n of [3, 4, 5, 12]) {
      const r = roundSettings(table, n);
      const w = createWorld(r, 50 + n);
      w.player.brain = makeBrain(w, 'good', { simulatedPlayer: true });
      start(w);
      const deaths = [];
      const seen = new Set(w.snakes.map((s) => s.id));
      const births = [];
      for (let k = 0; k < 40 * 60; k++) {
        step(w, DT, w.player.alive ? botControl(w, w.player, DT, inGrace(w)) : NONE);
        for (const e of events(w, 'death')) if (!e.snake.isPlayer) deaths.push({ t: w.t, skill: e.snake.brain.skill });
        for (const s of w.snakes) {
          if (!seen.has(s.id)) {
            seen.add(s.id);
            births.push({ t: w.t, skill: s.brain.skill, L: s.L });
          }
        }
      }
      for (const d of deaths) {
        if (d.t + 2 > w.t) continue; // not due before the run ended
        const i = births.findIndex((b) => b.skill === d.skill && Math.abs(b.t - (d.t + 2)) < DT + 1e-6);
        assert.ok(i >= 0, `Round ${n}: the ${d.skill} Bot that died at ${d.t.toFixed(3)} s was replaced at ${(d.t + 2).toFixed(3)} s`);
        const b = births.splice(i, 1)[0];
        assert.ok(b.L >= r.replaceLength[0] && b.L <= r.replaceLength[1], `Round ${n}: Length ${b.L} in ${r.replaceLength}`);
        checked++;
      }
      assert.equal(births.length, 0, `Round ${n}: no Bot appeared without one dying`);
    }
    assert.ok(checked > 20, `${checked} replacements checked`);
  });
});

// Spec 4.7 "Where a Bot appears". `others` are the Snakes it must keep clear of (alive, not itself).
// The new body is its trail out to 40 + 8 × Length behind the head (spec 4.1).
function spawnProblems(w, s, others) {
  const out = [];
  if (Math.hypot(s.x, s.y) > w.R - 200 + 1e-9) out.push(`head ${(w.R - Math.hypot(s.x, s.y)).toFixed(1)} from the wall`);
  const body = [[s.x, s.y]];
  const m = Math.min(s.trail.n, Math.floor(bodyLength(s.L) / SP));
  for (let i = 0; i < m; i++) body.push([s.trail.x(i), s.trail.y(i)]);
  // Laid out straight behind the head.
  const dirx = Math.cos(s.angle);
  const diry = Math.sin(s.angle);
  for (const [x, y] of body) {
    const along = (s.x - x) * dirx + (s.y - y) * diry;
    const side = Math.abs(-(s.x - x) * diry + (s.y - y) * dirx);
    if (side > 0.01 || along < -0.01) { // trail points are stored as 32-bit floats
      out.push('body not straight behind the head');
      break;
    }
  }
  const p = w.player;
  const toPlayer = Math.min(...body.map(([x, y]) => Math.hypot(x - p.x, y - p.y)));
  if (s !== p && toPlayer < 500) out.push(`body ${toPlayer.toFixed(1)} from the Player's head`);
  for (const o of others) {
    const toHead = Math.min(...body.map(([x, y]) => Math.hypot(x - o.x, y - o.y)));
    if (toHead <= 150) out.push(`Snake ${o.id}'s head ${toHead.toFixed(1)} from the body`);
    for (let i = 0; i < o.trail.n; i += 4) {
      const d = Math.hypot(s.x - o.trail.x(i), s.y - o.trail.y(i));
      if (d < 80) {
        out.push(`head ${d.toFixed(1)} from Snake ${o.id}'s body`);
        break;
      }
    }
  }
  return out;
}

describe('where a Bot appears (spec 4.7, 4.8)', () => {
  test('at the start of Rounds 1–16, every Bot is in an open spot, pointing somewhere random', () => {
    const problems = [];
    const angles = [];
    for (let n = 1; n <= 16; n++) {
      for (let seed = 1; seed <= 5; seed++) {
        const w = createWorld(roundSettings(table, n), seed);
        assert.equal(w.snakes[0], w.player);
        const S = w.snakes;
        for (let j = 1; j < S.length; j++) {
          angles.push(S[j].angle);
          for (const pr of spawnProblems(w, S[j], S.slice(0, j))) problems.push(`Round ${n} seed ${seed} Bot ${j}: ${pr}`);
        }
      }
    }
    assert.deepEqual(problems, []);
    // Random directions: spread round the circle.
    const quad = [0, 0, 0, 0];
    for (const a of angles) quad[Math.floor((((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 2))]++;
    for (const q of quad) assert.ok(q > angles.length * 0.18, `directions spread: ${quad}`);
  });

  test('the Player starts with no Bot near it: every Bot body at least 500 from (0, 0)', () => {
    for (let n = 1; n <= 16; n++) {
      const w = createWorld(roundSettings(table, n), 99);
      for (const s of bots(w)) {
        const m = Math.min(s.trail.n, Math.floor(bodyLength(s.L) / SP));
        for (let i = 0; i < m; i++) assert.ok(Math.hypot(s.trail.x(i), s.trail.y(i)) >= 500, `Round ${n}`);
      }
    }
  });

  test('replacement Bots appear in open spots too, judged against the Snakes alive at that moment', () => {
    const problems = [];
    let checked = 0;
    for (const n of [3, 4, 9, 12, 16]) {
      const w = createWorld(roundSettings(table, n), 70 + n);
      w.player.brain = makeBrain(w, 'good', { simulatedPlayer: true });
      start(w);
      const seen = new Set(w.snakes.map((s) => s.id));
      for (let k = 0; k < 40 * 60; k++) {
        step(w, DT, w.player.alive ? botControl(w, w.player, DT, inGrace(w)) : NONE);
        const fresh = w.snakes.filter((s) => !seen.has(s.id));
        for (const s of fresh) {
          seen.add(s.id);
          // Snakes that appeared in this same step before it count as already there.
          const idx = w.snakes.indexOf(s);
          const others = w.snakes.filter((o, i) => o !== s && o.alive && (seen.has(o.id) || i < idx));
          checked++;
          for (const pr of spawnProblems(w, s, others)) problems.push(`Round ${n} t=${w.t.toFixed(2)}: ${pr}`);
        }
      }
    }
    assert.ok(checked > 20, `${checked} replacements checked`);
    assert.deepEqual(problems, []);
  });
});
