// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The 3D model's crossing bump (spec 8.2): where a Snake crosses itself, the newer stretch goes over, and crossings
// stack, each stretch one level above the highest stretch under it.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crossingLift, snoutLift } from '../src/app/mesh3d.js';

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

// The head at (0, 0) heading along +x, its body straight back along -x, then round a wide turn, forward again and
// down across the head's line at right angles, `ahead` in front of the head's centre: how high the head lifts for its snout.
function snoutOver(ahead, r = 10, hr = 13, step = 2) {
  const pts = [];
  for (let s = 0; s <= 300; s += step) pts.push([-s, 0]);
  const R = 150, cx = -300, cy = R; // a half circle back round, to y = 2R
  for (let k = 1; k < 60; k++) pts.push([cx - R * Math.sin((Math.PI * k) / 60), cy - R * Math.cos((Math.PI * k) / 60)]);
  for (let s = 0; s <= 300 + ahead; s += step) pts.push([cx + s, 2 * R]); // forward again, then a sharp turn down
  for (let s = 0; s <= 2 * R + 100; s += step) pts.push([ahead, 2 * R - s]);
  const n = pts.length, X = new Float32Array(n), Y = new Float32Array(n), D = new Float32Array(n), L = new Float32Array(n);
  pts.forEach(([x, y], i) => ((X[i] = x), (Y[i] = y), (D[i] = i ? D[i - 1] + Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]) : 0)));
  crossingLift(X, Y, n, r, step, L);
  return snoutLift(X, Y, L, D, n, 0, 0, 0, r, hr);
}

describe('the snout goes over its own body (spec 8.2, rule 2)', () => {
  test('a stretch of body across the snout lifts the head a level, before the head itself reaches it', () => {
    const lift = snoutOver(13 * 1.2);
    assert.ok(Math.abs(lift - 1) < 0.05, `lift ${lift.toFixed(2)}`);
  });
  test('a stretch well ahead of the snout\'s tip does not', () => {
    assert.equal(snoutOver(13 * 1.5 + 10 * 1.1 + 13 * 0.8 + 5), 0);
  });
});
