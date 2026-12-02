// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.2: how a finger becomes the Player's control. Input listens for pointer events on the canvas; here a
// stand-in element delivers them, and control(head) gives the { angle, boost } the world steps with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEAD_ZONE } from '../src/logic/rules.js';

// Input also listens on window (keys, blur); in Node there is none, so give it one that ignores listeners.
globalThis.window ??= { addEventListener() {} };
const { Input } = await import('../src/app/input.js');

// An Input on a stand-in canvas, and a way to put a finger down on it at (x, y), in CSS pixels.
function fingers() {
  const on = {};
  const input = new Input({ addEventListener: (type, fn) => (on[type] = fn) });
  const down = (id, x, y) =>
    on.pointerdown({ pointerId: id, clientX: x, clientY: y, preventDefault() {}, target: { setPointerCapture() {} } });
  return { input, down };
}

const head = { x: 400, y: 300 };

test('a finger within DEAD_ZONE points of the head leaves the direction alone; further out, the head turns toward it (spec 4.2)', () => {
  const cases = [
    { name: 'just inside, to the left', dx: -(DEAD_ZONE - 0.5), dy: 0, steers: false },
    { name: 'just inside, diagonally', dx: (DEAD_ZONE - 0.5) / Math.SQRT2, dy: (DEAD_ZONE - 0.5) / Math.SQRT2, steers: false },
    { name: 'on the head', dx: 0, dy: 0, steers: false },
    { name: 'just outside, to the left', dx: -(DEAD_ZONE + 0.5), dy: 0, steers: true },
    { name: 'just outside, below', dx: 0, dy: DEAD_ZONE + 0.5, steers: true },
    { name: 'far off, up and to the right', dx: 300, dy: -200, steers: true },
  ];
  for (const c of cases) {
    const { input, down } = fingers();
    down(1, head.x + c.dx, head.y + c.dy);
    const { angle } = input.control(head);
    if (c.steers) assert.ok(Math.abs(angle - Math.atan2(c.dy, c.dx)) < 1e-9, `${c.name}: heads toward the finger (${angle})`);
    else assert.equal(angle, null, `${c.name}: no new direction`);
  }
});

test('with no finger on the glass there is no new direction: the Snake keeps going straight (spec 4.2)', () => {
  const { input } = fingers();
  assert.equal(input.control(head).angle, null);
});
