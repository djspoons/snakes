// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.7, 4.8, 4.9 and 5: Bot profiles and variation, a full Bot stops going after Food, Bots hold
// back attacks during the start grace, replacement after 2 s, and where a Bot may appear.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, start, inGrace, botLimit, FOOD } from '../src/logic/world.js';
import {
  makeBrain, botControl, SKILLS, VARIATION, REDECIDE_JITTER, FLEE_RANGE, FLEE_CLOSE, POWER_UP_DASH, THREAT_SHARE,
} from '../src/logic/bots.js';
import { roundSettings } from '../src/logic/rounds.js';
import {
  bodyLength, SP, GRACE, BOT_REPLACE_DELAY, BOT_LIMIT_FRAC, BOT_FULL_FRAC, SPAWN_WALL_GAP, SPAWN_CLEAR_PLAYER,
  SPAWN_CLEAR_HEADS, SPAWN_CLEAR_BODIES,
} from '../src/logic/rules.js';
import { wrapAngle } from '../src/logic/util.js';
import { scene, place, bots, fixedBrain, events, run, handRound, setPowerUps, giveAbility, table, DT, NONE } from './helpers.js';
import { KINDS } from '../src/logic/power-ups.js';

describe('Bot levels (spec 5)', () => {
  test('five skills: Passive, Easy, Medium, Good, Expert (issue 123)', () => {
    assert.deepEqual(SKILLS, ['passive', 'easy', 'medium', 'good', 'expert']);
  });

  for (const skill of SKILLS) {
    test(`${skill}: each Bot's reaction, aim and look-ahead are its level's, varied by up to ±VARIATION; its blunder rate is the level's`, () => {
      const w = createWorld(handRound(), 11);
      const lo = { react: Infinity, aim: Infinity, look: Infinity };
      const hi = { react: 0, aim: 0, look: 0 };
      const level = makeBrain(w, skill).p;
      for (let i = 0; i < 300; i++) {
        const b = makeBrain(w, skill);
        assert.equal(b.skill, skill);
        assert.deepEqual(b.p, level, 'every Bot of a level has the same profile');
        assert.equal(b.blunder, level.blunder, 'the blunder rate is the level\'s');
        for (const k of ['react', 'aim', 'look']) {
          const f = b[k] / level[k];
          assert.ok(f >= 1 - VARIATION - 1e-12 && f <= 1 + VARIATION + 1e-12, `${k} × ${f}`);
          lo[k] = Math.min(lo[k], f);
          hi[k] = Math.max(hi[k], f);
        }
      }
      for (const k of ['react', 'aim', 'look']) {
        assert.ok(lo[k] < 1 - 0.8 * VARIATION && hi[k] > 1 + 0.8 * VARIATION, `${k} spreads over the range (${lo[k]}–${hi[k]})`);
      }
    });
  }

  test('each level reacts faster, aims better, blunders less, looks further and wants Remains and Power-ups more than the one before; only Medium and up have a view', () => {
    const w = createWorld(handRound(), 1);
    const P = SKILLS.map((skill) => makeBrain(w, skill).p);
    for (let i = 1; i < P.length; i++) {
      const name = `${SKILLS[i]} after ${SKILLS[i - 1]}`;
      assert.ok(P[i].react < P[i - 1].react, `${name}: reacts faster`);
      assert.ok(P[i].aim < P[i - 1].aim, `${name}: aims better`);
      assert.ok(P[i].blunder < P[i - 1].blunder, `${name}: blunders less`);
      assert.ok(P[i].look > P[i - 1].look, `${name}: looks further`);
      assert.ok(P[i].remains > P[i - 1].remains, `${name}: wants Remains more`);
      assert.ok(P[i].powerUp > P[i - 1].powerUp, `${name}: wants Power-ups more`);
    }
    assert.deepEqual(P.map((p) => p.view != null), [false, false, true, true, true]);
  });

  test('a Bot re-decides only every reaction time, give or take REDECIDE_JITTER of it', () => {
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
    const [min, max] = [react * (1 - REDECIDE_JITTER) - DT, react * (1 + REDECIDE_JITTER) + DT];
    for (const g of gaps) assert.ok(g >= min && g <= max, `re-decided after ${g} s (reaction ${react})`);
    assert.ok(gaps.length > 5);
  });
});

describe('a full Bot stops going after Food and Power-ups (spec 4.9, 5)', () => {
  // A Bot at (0, 0) heading +x, one piece of Food (or a Power-up) 150 to its left (at +90°), nothing else in its
  // view. After a decision, a hungry Bot wants to turn toward it; a full one doesn't (it wanders on).
  const GOAL = 100;
  const FULL_AT = GOAL * BOT_LIMIT_FRAC * BOT_FULL_FRAC;
  const offFood = (want) => Math.abs(wrapAngle(want - Math.PI / 2));
  function decide(skill, L, seed, what = 'Food') {
    const w = createWorld(handRound({ food: 0.01, goalLength: GOAL }), seed);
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
    if (what === 'Food') {
      pieces[0].x = 0;
      pieces[0].y = 150;
    } else setPowerUps(w, [{ x: 0, y: 150, kind: 'speed' }]);
    step(w, DT, NONE); // builds the Food grid
    b.brain = makeBrain(w, skill);
    b.brain.aim = 0;
    botControl(w, b, DT, inGrace(w));
    return { want: b.brain.want, limit: botLimit(w) };
  }

  for (const skill of SKILLS) {
    for (const what of ['Food', 'a Power-up']) {
      test(`${skill}: hungry below BOT_FULL_FRAC of the limit, it goes after ${what} in view; full from it, it doesn't`, () => {
        for (let seed = 1; seed <= 6; seed++) {
          const hungry = decide(skill, FULL_AT - 0.1, seed, what);
          assert.ok(offFood(hungry.want) < 0.5, `hungry just below ${FULL_AT}: wants ${hungry.want.toFixed(2)} rad, toward ${what}`);
          const full = decide(skill, FULL_AT, seed, what);
          assert.ok(offFood(full.want) > 0.5, `full at ${FULL_AT}: wants ${full.want.toFixed(2)} rad, not ${what}`);
        }
      });
    }
  }
});

describe('the start grace (spec 4.8)', () => {
  // A Good Bot (Length 40) with the Player (Length 10) lying 200 to its left, nothing else around. It
  // attacks by aiming at the Player's body, about +100° to +115°; holding back, it wanders on, well short
  // of turning that far.
  function decideAt(seconds, { simulatedPlayer = false, skill = 'good' } = {}) {
    const w = scene({ food: 0 });
    const b = bots(w)[0];
    run(w, Math.round(seconds / DT));
    place(w.player, { x: 0, y: 200, angle: 0, L: 10 });
    place(b, { x: 0, y: 0, angle: 0, L: 40 });
    b.brain = makeBrain(w, skill, { simulatedPlayer });
    b.brain.aim = 0;
    const grace = inGrace(w);
    botControl(w, b, DT, grace);
    return { want: b.brain.want, grace };
  }

  const attacking = (want) => want > 1.4 && want < 2.2;
  test('a Good Bot doesn\'t attack during the start grace (GRACE seconds), and does after', () => {
    for (const t of [0, GRACE / 2, GRACE - 0.1]) {
      const d = decideAt(t);
      assert.equal(d.grace, true);
      assert.ok(Math.abs(wrapAngle(d.want)) < 1, `at ${t} s it wanders (${d.want.toFixed(2)})`);
    }
    for (const t of [GRACE + 0.05, GRACE + 2]) {
      const d = decideAt(t);
      assert.equal(d.grace, false);
      assert.ok(attacking(d.want), `at ${t} s it turns on the Player's body (${d.want.toFixed(2)})`);
    }
  });

  test('a Simulated Player never attacks, except at Expert (spec 5, issue 123)', () => {
    const d = decideAt(GRACE + 2, { simulatedPlayer: true });
    assert.ok(Math.abs(wrapAngle(d.want)) < 1, `Good wants ${d.want.toFixed(2)}`);
    const x = decideAt(GRACE + 2, { simulatedPlayer: true, skill: 'expert' });
    assert.ok(attacking(x.want), `Expert turns on the Player's body (${x.want.toFixed(2)})`);
  });
});

describe('Super Bite and Super Scales (spec 5, issue 305)', () => {
  // As in the start grace above, past it: a Bot (Length 40) at the center heading +x, and the Player lying 200 to its
  // left, with the Lengths and abilities each case needs. Attacking aims at the Player's body, about +100° to +115°.
  function decide({ L, skill = 'good', simulatedPlayer = false, bot = [], player = [] }) {
    const w = scene({ food: 0 });
    const b = bots(w)[0];
    run(w, Math.round((GRACE + 2) / DT));
    place(w.player, { x: 0, y: 200, angle: 0, L });
    place(b, { x: 0, y: 0, angle: 0, L: 40 });
    for (const k of bot) giveAbility(b, k, Infinity);
    for (const k of player) giveAbility(w.player, k, Infinity);
    b.brain = makeBrain(w, skill, { simulatedPlayer });
    b.brain.aim = 0;
    b.brain.blunder = 0;
    botControl(w, b, DT, false);
    return b.brain.want;
  }
  const attacking = (want) => want > 1.4 && want < 2.2;

  // Good shows it: Medium attacks only a Snake lying across its path just ahead, and Expert gets away from a longer
  // Snake this close first (FLEE_CLOSE), since keeping clear comes before attacking.
  test('a Bot with Super Bite attacks a longer Snake; without it, it doesn\'t', () => {
    for (const skill of ['good']) {
      const without = decide({ L: 100, skill });
      assert.ok(!attacking(without), `${skill} without: wanders on (${without.toFixed(2)})`);
      const withBite = decide({ L: 100, skill, bot: ['bite'] });
      assert.ok(attacking(withBite), `${skill} with Super Bite: turns on the longer body (${withBite.toFixed(2)})`);
    }
  });

  test('no Bot attacks a Snake in Super Scales, even a shorter one', () => {
    for (const skill of ['good', 'expert']) {
      const want = decide({ L: 10, skill, player: ['scales'] });
      assert.ok(!attacking(want), `${skill}: lets it be (${want.toFixed(2)})`);
    }
  });

  test('a Simulated Player attacks while it has Super Bite, from Medium up', () => {
    for (const skill of ['good']) {
      const want = decide({ L: 10, skill, simulatedPlayer: true, bot: ['bite'] });
      assert.ok(attacking(want), `${skill}: turns on the body (${want.toFixed(2)})`);
    }
    const easy = decide({ L: 10, skill: 'easy', simulatedPlayer: true, bot: ['bite'] });
    assert.ok(!attacking(easy), `Easy never attacks (${easy.toFixed(2)})`);
  });
});

describe('what an Expert does beyond Good (spec 5, issue 123)', () => {
  // An Expert or Good Bot at the center heading +x, with no Food, past the start grace and with no blunders, and
  // the Player placed as each case needs. It returns the Bot's control after one decision.
  function decide(skill, player, { powerUps = [] } = {}) {
    const w = scene({ food: 0, powerUps: KINDS });
    const b = bots(w)[0];
    run(w, Math.round((GRACE + 1) / DT));
    setPowerUps(w, powerUps);
    place(b, { x: 0, y: 0, angle: 0, L: 40 });
    place(w.player, player);
    b.brain = makeBrain(w, skill);
    b.brain.aim = 0;
    b.brain.blunder = 0;
    return botControl(w, b, DT, false);
  }

  test('it gets away from a longer Snake heading its way while it is still far off (FLEE_RANGE)', () => {
    // A long Snake coming straight at it from ahead, just inside FLEE_RANGE: Expert turns back, Good carries on.
    const coming = { x: FLEE_RANGE - 50, y: 0, angle: Math.PI, L: 150 };
    const x = decide('expert', coming);
    assert.ok(Math.abs(wrapAngle(x.angle)) > Math.PI / 2, `Expert turns away (${x.angle.toFixed(2)})`);
    const g = decide('good', coming);
    assert.ok(Math.abs(wrapAngle(g.angle)) < 1, `Good carries on (${g.angle.toFixed(2)})`);
  });

  test('it lets a longer Snake be when it is beyond FLEE_RANGE, or past FLEE_CLOSE and heading elsewhere', () => {
    for (const [name, player] of [
      ['beyond FLEE_RANGE, coming its way', { x: FLEE_RANGE + 100, y: 0, angle: Math.PI, L: 150 }],
      ['within range but heading away', { x: (FLEE_RANGE + FLEE_CLOSE) / 2, y: 0, angle: 0, L: 150 }],
    ]) {
      const x = decide('expert', player);
      assert.ok(Math.abs(wrapAngle(x.angle)) < 1, `${name}: carries on (${x.angle.toFixed(2)})`);
    }
  });

  // The Bot is Length 40: a threat is shorter, but at least THREAT_SHARE of that; prey is well under it.
  const threatL = 40 * (1 + THREAT_SHARE) / 2;
  const preyL = 40 * THREAT_SHARE / 4;

  test('it attacks a threat, a Snake it can Bite of at least THREAT_SHARE its Length, ahead of a nearer shorter one; Good attacks the nearest', () => {
    // The Player, a threat, off to its right; a second, tiny Bot nearer, off to its left.
    const w = scene({ food: 0, bots: [{ skill: 'passive', count: 2, length: [10, 10] }] });
    const [b, tiny] = bots(w);
    run(w, Math.round((GRACE + 1) / DT));
    const wants = {};
    for (const skill of ['expert', 'good']) {
      place(b, { x: 0, y: 0, angle: 0, L: 40 });
      place(tiny, { x: 0, y: 120, angle: 0, L: 8 });
      place(w.player, { x: 0, y: -300, angle: 0, L: threatL });
      b.brain = makeBrain(w, skill);
      b.brain.aim = 0;
      b.brain.blunder = 0;
      wants[skill] = botControl(w, b, DT, false).angle;
    }
    assert.ok(wrapAngle(wants.expert) < 0, `Expert turns right, on the threat (${wants.expert.toFixed(2)})`);
    assert.ok(wrapAngle(wants.good) > 0, `Good turns left, on the nearer tiny Bot (${wants.good.toFixed(2)})`);
  });

  test('it attacks a threat ahead of a Power-up in view', () => {
    const x = decide('expert', { x: 0, y: -300, angle: 0, L: threatL }, { powerUps: [{ x: 200, y: 0, kind: 'speed' }] });
    assert.ok(wrapAngle(x.angle) < -0.3, `turns right, on the threat (${x.angle.toFixed(2)})`);
  });

  test('it weighs a tiny Snake as prey: a Power-up beats it, and it goes after it when there is nothing else to eat', () => {
    const prey = { x: 0, y: -200, angle: 0, L: preyL }; // the Player, off to its right
    const withPowerUp = decide('expert', prey, { powerUps: [{ x: 0, y: 200, kind: 'speed' }] });
    assert.ok(wrapAngle(withPowerUp.angle) > 0.3, `turns left, to the Power-up (${withPowerUp.angle.toFixed(2)})`);
    const alone = decide('expert', prey);
    assert.ok(wrapAngle(alone.angle) < -0.3, `with nothing else, turns right, on the prey (${alone.angle.toFixed(2)})`);
  });

  test('it Boosts to a Power-up lined up within POWER_UP_DASH, where Good only heads for it', () => {
    const far = { x: -800, y: 800, angle: 0, L: 10 }; // the Player, out of the way
    const powerUps = [{ x: POWER_UP_DASH * 0.75, y: 0, kind: 'speed' }];
    const x = decide('expert', far, { powerUps });
    assert.ok(Math.abs(wrapAngle(x.angle)) < 0.3 && x.boost, `Expert Boosts straight at it (${x.angle.toFixed(2)}, boost ${x.boost})`);
    const g = decide('good', far, { powerUps });
    assert.ok(Math.abs(wrapAngle(g.angle)) < 0.3 && !g.boost, `Good heads for it without Boost (${g.angle.toFixed(2)}, boost ${g.boost})`);
  });
});

describe('Bot replacement (spec 4.7)', () => {
  for (const skill of SKILLS) {
    test(`BOT_REPLACE_DELAY after a ${skill} Bot dies, a new ${skill} Bot appears with a Length from the replacement range`, () => {
      const w = scene({ bots: [{ skill, count: 1, length: [40, 40] }], replaceLength: [12, 18] }, 3);
      const b = bots(w)[0];
      place(w.player, { x: 0, y: 0, angle: 0, L: 60 });
      place(b, { x: 20, y: 0, angle: Math.PI, L: 40 });
      step(w, DT, NONE);
      assert.equal(b.alive, false);
      const died = w.t;
      const fresh = () => w.snakes.filter((s) => !s.isPlayer && s !== b);
      run(w, 600, NONE, () => w.t < died + BOT_REPLACE_DELAY - 0.03);
      assert.equal(fresh().length, 0, 'none yet just before the delay');
      run(w, 600, NONE, () => fresh().length === 0);
      const nb = fresh();
      assert.equal(nb.length, 1);
      const after = w.t - died;
      assert.ok(after >= BOT_REPLACE_DELAY - 1e-9 && after < BOT_REPLACE_DELAY + DT + 1e-9, `appeared ${after} s after`);
      assert.equal(nb[0].brain.skill, skill);
      assert.ok(nb[0].L >= 12 && nb[0].L <= 18, `Length ${nb[0].L}`);
      assert.equal(nb[0].alive, true);
    });
  }

  test('in played Rounds, every dead Bot is replaced BOT_REPLACE_DELAY later by one of the same skill, Length in range', () => {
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
        const due = d.t + BOT_REPLACE_DELAY;
        if (due > w.t) continue; // not due before the run ended
        const i = births.findIndex((b) => b.skill === d.skill && Math.abs(b.t - due) < DT + 1e-6);
        assert.ok(i >= 0, `Round ${n}: the ${d.skill} Bot that died at ${d.t.toFixed(3)} s was replaced at ${due.toFixed(3)} s`);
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
// The new body is its trail out to its body length behind the head (spec 4.1).
function spawnProblems(w, s, others) {
  const out = [];
  if (Math.hypot(s.x, s.y) > w.R - SPAWN_WALL_GAP + 1e-9) out.push(`head ${(w.R - Math.hypot(s.x, s.y)).toFixed(1)} from the wall`);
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
  if (s !== p && toPlayer < SPAWN_CLEAR_PLAYER) out.push(`body ${toPlayer.toFixed(1)} from the Player's head`);
  for (const o of others) {
    const toHead = Math.min(...body.map(([x, y]) => Math.hypot(x - o.x, y - o.y)));
    if (toHead <= SPAWN_CLEAR_HEADS) out.push(`Snake ${o.id}'s head ${toHead.toFixed(1)} from the body`);
    for (let i = 0; i < o.trail.n; i += 4) {
      const d = Math.hypot(s.x - o.trail.x(i), s.y - o.trail.y(i));
      if (d < SPAWN_CLEAR_BODIES) {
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
