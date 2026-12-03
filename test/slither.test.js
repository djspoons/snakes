// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 8.2: the Slither, the sideways wave drawn along a Snake's body behind its neck (issue #95). It's drawn
// only, so these tests compare where the body is drawn (slitherPoint) with where it is (pointAlong, the trail
// that collisions use).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointAlong } from '../src/logic/world.js';
import {
  SP, SPEED, NECK, HIT_SCALE, SLITHER_RAMP, BITE_DEATH, SIZE_FROM, radiusFor, headRadius, turnRateFor, bodyLength,
} from '../src/logic/rules.js';
import { slitherPoint, slitherSize, taperAt } from '../src/app/slither.js';
import { scene, place, placeAlong, setLength, run, NONE, DT } from './helpers.js';

// A world with only the Player in it, its body laid straight behind (0, 0), heading along +x.
function solo(L) {
  const w = scene();
  w.snakes = w.snakes.filter((s) => s.isPlayer);
  place(w.player, { x: 0, y: 0, angle: 0, L });
  return w;
}

// How far the body is drawn off the trail at arc length d.
function sway(s, d) {
  const [tx, ty] = pointAlong(s, d);
  const [x, y] = slitherPoint(s, d);
  return Math.hypot(x - tx, y - ty);
}

// Arc lengths along the whole body, every half unit.
function along(s, from = 0) {
  const ds = [];
  for (let d = from; d <= bodyLength(s.L); d += 0.5) ds.push(d);
  return ds;
}

// Lengths from small to past full size; each body is long enough for whole waves behind the ramp.
const LENGTHS = [40, 120, 250, 400];

test('the neck is drawn on the trail, straight toward where the Snake heads (spec 8.2)', () => {
  for (const L of LENGTHS) {
    const s = solo(L).player;
    const neck = NECK * headRadius(s);
    for (let d = 0; d <= neck; d += 0.5) assert.equal(sway(s, d), 0, `Length ${L}, ${d} behind the head`);
  }
});

test('the body sways up to the hidden collision margin of its drawn width, never past it (spec 8.2, 4.6, 4.1)', () => {
  // A head of radius h hits a trail point closer than HIT_SCALE × (h + r), and looks to touch the body when
  // closer than h + (drawn width) to where it's drawn; the drawn width is r, less along the tail's taper.
  // Swaying at most the difference, for the smallest head there can be, means a head never hits a body it
  // visibly hasn't touched.
  const smallestHead = headRadius({ r: radiusFor(0) });
  for (const L of LENGTHS) {
    const s = solo(L).player;
    const margin = (d) => Math.max(0, smallestHead + taperAt(s, d) * s.r - HIT_SCALE * (smallestHead + s.r));
    for (const d of along(s)) {
      assert.ok(sway(s, d) <= margin(d) + 1e-9, `Length ${L}: sways ${sway(s, d)} at ${d}, past the margin ${margin(d)}`);
    }
    // Where the body is drawn full width, it sways all of that margin: sampling every half unit lands within
    // a quarter unit of a crest, within 1 − cos(2π × 0.25 / wave) of its height, far less than 1%.
    const full = along(s).filter((d) => taperAt(s, d) === 1);
    const most = Math.max(...full.map((d) => sway(s, d)));
    assert.ok(most >= margin(0) * 0.99, `Length ${L}: sways only ${most} of ${margin(0)}`);
  }
});

// A path given as stretches from the head back, each { length, curve } with curve the signed curvature
// (1 / radius), the head at (0, 0) heading +x; the last stretch goes on for ever. Returns path(d) -> [x, y]
// by arc length d back from the head, for placeAlong.
function stretches(list) {
  const STEP = 0.25;
  const xs = [0], ys = [0];
  let x = 0, y = 0, heading = 0, at = 0;
  for (let k = 0; at < 20000; k++) {
    let left = at;
    const st = list.find(({ length }) => (left -= length) < 0) ?? list[list.length - 1];
    heading += st.curve * STEP;
    x -= Math.cos(heading) * STEP;
    y -= Math.sin(heading) * STEP;
    xs.push(x);
    ys.push(y);
    at += STEP;
  }
  return (d) => {
    const i = Math.min(xs.length - 2, Math.floor(d / STEP));
    const k = d / STEP - i;
    return [xs[i] + (xs[i + 1] - xs[i]) * k, ys[i] + (ys[i + 1] - ys[i]) * k];
  };
}

// The sharpest bend of the drawn body over the whole Snake, and where it is: the circle through drawn points
// SP either side along it. The trail is straight pieces SP long that turn at their ends, so points closer
// together than SP would see a whole end's turn over too short a stretch and read it too tight.
function sharpest(s) {
  let most = 0;
  let at = 0;
  for (const d of along(s, SP).slice(0, -2 * SP)) {
    const [ax, ay] = slitherPoint(s, d - SP);
    const [bx, by] = slitherPoint(s, d);
    const [cx, cy] = slitherPoint(s, d + SP);
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    const k = (2 * Math.abs(cross)) / (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy));
    if (k > most) [most, at] = [k, d];
  }
  return [most, at];
}

test('every bend of a straight Snake\'s drawn body is within its turning circle, at every point of the wave (spec 8.2, 4.2)', () => {
  // The Snake drives straight between looks, so the wave slides along its body through a whole cycle. Lengths
  // from the shortest a Bite leaves (BITE_DEATH), where the neck ramp and the tail's easing overlap.
  for (const L of [BITE_DEATH, 5, SIZE_FROM, ...LENGTHS]) {
    const w = solo(L);
    const s = w.player;
    const tightest = turnRateFor(s.L) / SPEED; // 1 / the turning circle's radius, without Boost
    const { wave } = slitherSize(s);
    const looks = 12;
    for (let look = 0; look < looks; look++) {
      const [most, at] = sharpest(s);
      assert.ok(most <= tightest, `Length ${L}, look ${look}: bends at ${most} at ${at}, tighter than the turning circle's ${tightest}`);
      run(w, Math.ceil(wave / looks / (SPEED * DT)), NONE); // on about a twelfth of a wave
    }
  }
});

test('turning into or out of a turn, and S-turns, bend the drawn body at most 1.7 × as tight as the turning circle (spec 8.2, 4.2)', () => {
  for (const L of [40, 120, 250]) {
    const s = solo(L).player;
    const tight = turnRateFor(L) / SPEED; // the turning circle's curvature
    const half = Math.PI / tight; // half a circle at full lock
    const cases = {
      'turning in, body behind straight': [{ length: 150, curve: tight }, { length: 1, curve: 0 }],
      'coming out of a turn': [{ length: 150, curve: 0 }, { length: 1, curve: tight }],
      'a short sharp turn a little way back': [{ length: 60, curve: 0 }, { length: 80, curve: tight * 0.8 }, { length: 1, curve: 0 }],
      'a brief turn at full lock': [{ length: 60, curve: 0 }, { length: 12, curve: tight }, { length: 1, curve: 0 }],
      'a brief turn near the head': [{ length: 30, curve: 0 }, { length: 12, curve: tight }, { length: 1, curve: 0 }],
      'a brief turn further back': [{ length: 150, curve: 0 }, { length: 24, curve: tight }, { length: 1, curve: 0 }],
      'S-turns at full lock': [0, 1, 2, 3].map((k) => ({ length: half, curve: k % 2 ? -tight : tight })),
      'quick S-turns at full lock': [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ length: half / 2, curve: k % 2 ? -tight : tight })),
      'gentle S-turns': [0, 1, 2, 3].map((k) => ({ length: 3 * half, curve: (k % 2 ? -tight : tight) / 3 })),
    };
    const { wave } = slitherSize(s);
    for (const [name, list] of Object.entries(cases)) {
      const path = stretches(list);
      // A new Snake for each case, so its wave starts where a new Snake's does; then twelve looks a twelfth
      // of a wave apart, as if it had come that much further along this path each time.
      const snake = solo(L).player;
      for (let look = 0; look < 12; look++) {
        placeAlong(snake, { L, path, angle: 0, travelled: (look * wave) / 12 });
        const [most, at] = sharpest(snake);
        // Spec 8.2: next to a turn, a bend may be up to 1.7 × as tight as the turning circle.
        assert.ok(most <= tight * 1.7, `Length ${L}, ${name}, look ${look}: bends at ${most} at ${at}, tighter than ${tight}`);
      }
    }
  }
});

test('the wave is pinned to the ground: a spot the body slides over keeps its sway (spec 8.2)', () => {
  const w = solo(120);
  const s = w.player;
  const { wave } = slitherSize(s);
  const d = NECK * headRadius(s) + SLITHER_RAMP * wave + 20; // past the ramp, so the sway is full here
  const before = slitherPoint(s, d);
  const x0 = s.x;
  run(w, 30, NONE); // straight ahead, half a second
  const moved = s.x - x0;
  const after = slitherPoint(s, d + moved);
  // Trail points are stored as 32-bit floats, good to about a thousandth of a unit near the origin.
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.01, `${before} moved to ${after}`);
  // And the body did slide: the trail point under that spot is a different one.
  assert.ok(moved > 0);
});

test('growing or shrinking by one Length doesn\'t jump the wave, however far the Snake has come (spec 8.2)', () => {
  // A new Length gives a new wave length, so the body eases a little, more the further back from the head
  // (the tail tip by about a tenth of the sway). But the front of the body, from the neck to a wave past
  // the ramp, must stay nearly put, not be thrown across its sway by a share of every wave travelled.
  for (const dL of [1, -1]) {
    const s = solo(120).player;
    place(s, { x: 0, y: 0, angle: 0, L: 120, travelled: 50000 });
    const { wave } = slitherSize(s);
    const front = along(s).filter((d) => d <= NECK * headRadius(s) + (SLITHER_RAMP + 1) * wave);
    const before = front.map((d) => slitherPoint(s, d));
    setLength(s, 120 + dL);
    const { sway } = slitherSize(s);
    for (const [k, d] of front.entries()) {
      const [x, y] = slitherPoint(s, d);
      const moved = Math.hypot(x - before[k][0], y - before[k][1]);
      assert.ok(moved < sway / 10, `Length ${120 + dL}: ${d} behind the head moved ${moved}`);
    }
  }
});

test('a body already curving as tightly as the Snake can turn doesn\'t sway (spec 8.2)', () => {
  const w = solo(120);
  const s = w.player;
  const R = SPEED / turnRateFor(120); // the turning circle
  // The body along a circle of that radius, head at (0, 0) heading +x, curving to the left behind it.
  placeAlong(s, { L: 120, angle: 0, path: (d) => [R * Math.sin(-d / R), R - R * Math.cos(d / R)] });
  for (const d of along(s)) assert.ok(sway(s, d) < 1e-9, `sways ${sway(s, d)} at ${d} behind the head`);
});
