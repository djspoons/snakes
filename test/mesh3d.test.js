// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The 3D model's crossing bump (spec 8.2): where a Snake crosses itself, the newer stretch goes over, and crossings
// stack, each stretch one level above the highest stretch under it.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crossingLift, headOverBody, neckUp, TAIL_REACH } from '../src/app/mesh3d.js';

// A trail (head first) of straight stretches through (0, 0) at the given angles, joined by wide half circles far
// from the centre, with points `step` apart. Returns the trail and each stretch's lift where it passes the centre.
function stretches(angles, r = 10, step = 2, len = 150) {
  const pts = [];
  const line = (a) => {
    for (let s = -len; s <= len; s += step) pts.push([Math.cos(a) * s, Math.sin(a) * s]);
  };
  const arc = ([x0, y0], [x1, y1]) => {
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, R = Math.hypot(x1 - x0, y1 - y0) / 2;
    const a0 = Math.atan2(y0 - my, x0 - mx), n = Math.ceil((Math.PI * R) / step);
    for (let k = 1; k < n; k++) pts.push([mx + R * Math.cos(a0 + (Math.PI * k) / n), my + R * Math.sin(a0 + (Math.PI * k) / n)]);
  };
  angles.forEach((a, q) => {
    if (q) arc(pts.at(-1), [-Math.cos(a) * len, -Math.sin(a) * len]);
    line(a);
  });
  const n = pts.length, X = new Float32Array(n), Y = new Float32Array(n), out = new Float32Array(n);
  pts.forEach(([x, y], i) => ((X[i] = x), (Y[i] = y)));
  crossingLift(X, Y, n, r, step, out);
  const atCentre = [];
  for (let i = 0; i < n; i++) if (Math.hypot(X[i], Y[i]) < step * 0.75) atCentre.push(out[i]);
  return atCentre;
}

describe('crossings stack (spec 8.2)', () => {
  test('two stretches: the newer one goes over by one level', () => {
    const [top, under] = stretches([0, 2.1]);
    assert.ok(Math.abs(top - 1) < 0.05 && under < 0.05, `levels ${top.toFixed(2)}, ${under.toFixed(2)}`);
  });

  test('three stretches through one place: each is a level above the one under it', () => {
    const lv = stretches([0, 2.1, 1.05]);
    assert.equal(lv.length, 3);
    for (const [k, want] of [2, 1, 0].entries()) assert.ok(Math.abs(lv[k] - want) < 0.05, `levels ${lv.map((v) => v.toFixed(2))}`);
  });
});

// The head at (0, 0) heading along +x (hr 13), its body (radius 10) straight back along -x, then round a wide turn,
// forward again, and its last stretch down across the head's line at right angles, `at` along it (× hr), ending
// `end` short of the line (× hr, 0 crosses it), itself lifted `raised` levels. How high the head lifts.
function headOver(at, end = -10, raised = 0, r = 10, hr = 13, step = 2) {
  const pts = [];
  for (let s = 0; s <= 300; s += step) pts.push([-s, 0]);
  const R = 150, cx = -300, cy = R;
  for (let k = 1; k < 60; k++) pts.push([cx - R * Math.sin((Math.PI * k) / 60), cy - R * Math.cos((Math.PI * k) / 60)]);
  for (let s = 0; s <= 300 + at * hr; s += step) pts.push([cx + s, 2 * R]);
  for (let s = 0; s <= 2 * R - end * hr; s += step) pts.push([at * hr, 2 * R - s]);
  const n = pts.length, X = new Float32Array(n), Y = new Float32Array(n), D = new Float32Array(n), L = new Float32Array(n);
  pts.forEach(([x, y], i) => ((X[i] = x), (Y[i] = y), (D[i] = i ? D[i - 1] + Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]) : 0)));
  crossingLift(X, Y, n, r, step, L);
  for (let i = 0; i < n; i++) L[i] += raised;
  return headOverBody(X, Y, L, D, new Float32Array(n).fill(r), n, 0, 0, 0, hr);
}

describe('the head goes over its own body (spec 8.2, rule 2)', () => {
  test('a stretch of body across the snout lifts the head a level, before the head itself reaches it', () => {
    const lift = headOver(1.2);
    assert.ok(Math.abs(lift - 1) < 0.05, `lift ${lift.toFixed(2)}`);
  });
  test('so does the end of a stretch that reaches under the back of the head from the side, short of the neck', () => {
    // its end is 21 from the neck's line, out of reach of the neck's own crossing check (2.1 r), but under the head
    const lift = headOver(-0.7, 1.62);
    assert.ok(Math.abs(lift - 1) < 0.05, `lift ${lift.toFixed(2)}`);
  });
  test('a stretch well ahead of the snout\'s tip does not', () => {
    assert.equal(headOver(1.5 + ((10 + 13 * 0.5) * 1.5 + 5) / 13), 0);
  });
  test('it rises without a jump as it nears a stretch that is itself lifted, to a level above it', () => {
    let last = headOver(4, -10, 1), jump = 0;
    assert.equal(last, 0);
    for (let at = 4; at >= 1.2; at -= 0.02) {
      const lift = headOver(at, -10, 1);
      jump = Math.max(jump, Math.abs(lift - last));
      last = lift;
    }
    assert.ok(Math.abs(last - 2) < 0.05, `ends at ${last.toFixed(2)}`);
    assert.ok(jump < 0.2, `jumps ${jump.toFixed(2)} of a level in a step of 0.02 hr`);
  });
});

test('the neck climbs gently to a lifted head, with no crook behind it (spec 8.2)', () => {
  const hr = 15, step = 3, n = 60, D = Float32Array.from({ length: n }, (_, i) => i * step), L = new Float32Array(n);
  neckUp(L, D, n, 1, hr);
  const drops = [...L].slice(1).map((l, i) => L[i] - l);
  assert.equal(L[0], 1, 'level with the head under it');
  assert.equal(L[n - 1], 0, 'and on the floor again farther back');
  assert.ok(Math.max(...drops) * (hr / step) < 0.4, 'losing less than 0.4 of a level in any head radius');
});

// A tail end lying along +x from the tail's tip at (0, 0), as points along its middle line after the body's last; the
// body (radius 10) coming straight in to the tip along +x, from a wide turn, from a newer stretch running alongside the
// tail end `off` from its middle line. How high that stretch is lifted beside the tail end, with the tail end's reach
// or with only the tube's.
function besideTail(off, wide, r = 10, step = 2) {
  const pts = [];
  for (let s = 0; s <= 200; s += step) pts.push([60 - s, off]);
  const R = (off + 300) / 2, cx = -140, cy = off - R;
  for (let k = 1; k < 100; k++) pts.push([cx - R * Math.sin((Math.PI * k) / 100), cy + R * Math.cos((Math.PI * k) / 100)]);
  for (let s = 0; s <= 140; s += step) pts.push([cx + s, -300]);
  const R2 = 150, cx2 = 0, cy2 = -150;
  for (let k = 1; k < 80; k++) pts.push([cx2 + R2 * Math.sin((Math.PI * k) / 80), cy2 - R2 * Math.cos((Math.PI * k) / 80)]);
  pts.push([0, 0]);
  const from = pts.length;
  for (let t = step; t <= 2.7 * r; t += step) pts.push([-t, 0]); // the tail end's middle line, the way the tail points
  const n = pts.length, X = new Float32Array(n), Y = new Float32Array(n), L = new Float32Array(n);
  pts.forEach(([x, y], i) => ((X[i] = x), (Y[i] = y)));
  crossingLift(X, Y, n, r, step, L, 4, wide ? TAIL_REACH(from, r) : null);
  let at = 0;
  for (let i = 0; i < 101; i++) if (Math.abs(X[i] + 12) < step) at = Math.max(at, L[i]);
  return at;
}

describe('a stretch of body crossing a tail end goes over it (spec 8.2)', () => {
  test('one passing 2.4 r from its middle line, over its edge (2 r out), rises a level', () => {
    assert.ok(besideTail(24, false) < 0.05, `the tube alone lifts it ${besideTail(24, false).toFixed(2)}`);
    assert.ok(Math.abs(besideTail(24, true) - 1) < 0.05, `lift ${besideTail(24, true).toFixed(2)}`);
  });
  test('one passing clear of it, past its edge and the body\'s own radius, does not', () => {
    assert.ok(besideTail(35, true) < 0.05, `lift ${besideTail(35, true).toFixed(2)}`);
  });
});
