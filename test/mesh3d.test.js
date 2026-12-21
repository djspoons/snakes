// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The 3D model's crossing bump (spec 8.2): where a Snake crosses itself, the newer stretch goes over, and crossings
// stack, each stretch one level above the highest stretch under it.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crossingLift } from '../src/app/mesh3d.js';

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
