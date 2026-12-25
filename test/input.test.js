// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 4.2: how a finger becomes the Player's control. Input listens for pointer events on the canvas; here a
// stand-in element delivers them, and control(head) gives the { angle, boost } the world steps with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEAD_ZONE, JOYSTICK_R, JOYSTICK_DEAD_ZONE } from '../src/logic/rules.js';

// Input also listens on window (keys, blur); in Node there is none, so give it one that ignores listeners.
globalThis.window ??= { addEventListener() {} };
const { Input } = await import('../src/app/input.js');

// An Input on a stand-in canvas, and ways to put a finger down on it at (x, y), in CSS pixels, move it and lift it.
function fingers(steering = 'finger') {
  const on = {};
  const input = new Input({ addEventListener: (type, fn) => (on[type] = fn) });
  input.steering = steering;
  const down = (id, x, y) =>
    on.pointerdown({ pointerId: id, clientX: x, clientY: y, preventDefault() {}, target: { setPointerCapture() {} } });
  const move = (id, x, y) => on.pointermove({ pointerId: id, clientX: x, clientY: y, preventDefault() {} });
  const up = (id) => on.pointerup({ pointerId: id });
  return { input, down, move, up };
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

// The joystick (spec 4.2). Its fingers touch down far from the head, so a direction can only come from the joystick.
const near = (angle, dx, dy) => angle !== null && Math.abs(angle - Math.atan2(dy, dx)) < 1e-9;

test('with the joystick, a finger steers by how it has moved from where it touched down, wherever the head is (spec 4.2)', () => {
  const cases = [
    { name: 'just touched down', dx: 0, dy: 0, steers: false },
    { name: 'moved just less than the dead zone', dx: 0, dy: -(JOYSTICK_DEAD_ZONE - 0.5), steers: false },
    { name: 'moved just past it, up', dx: 0, dy: -(JOYSTICK_DEAD_ZONE + 0.5), steers: true },
    { name: 'moved to the ring, left', dx: -JOYSTICK_R, dy: 0, steers: true },
    { name: 'moved well past the ring, down and right', dx: 200, dy: 150, steers: true },
  ];
  for (const c of cases) {
    const { input, down, move } = fingers('joystick');
    down(1, 700, 600);
    move(1, 700 + c.dx, 600 + c.dy);
    const { angle } = input.control(head);
    if (c.steers) assert.ok(near(angle, c.dx, c.dy), `${c.name}: heads the way the finger moved (${angle})`);
    else assert.equal(angle, null, `${c.name}: no new direction`);
  }
});

test("the joystick's center stays where the finger touched down, however far it goes (spec 4.2)", () => {
  const { input, down, move } = fingers('joystick');
  down(1, 100, 600);
  move(1, 100 + 5 * JOYSTICK_R, 600);
  assert.ok(near(input.control(head).angle, 1, 0), 'heads right, from far past the ring');
  move(1, 100 + 2 * JOYSTICK_R, 600);
  assert.ok(near(input.control(head).angle, 1, 0), 'part of the way back, it still heads right');
  move(1, 100, 600 - JOYSTICK_R);
  assert.ok(near(input.control(head).angle, 0, -1), 'above where it touched down, it heads up');
});

test('with the joystick, a finger that takes over steering starts a new one where it is (spec 4.2)', () => {
  const { input, down, move, up } = fingers('joystick');
  down(1, 100, 600);
  move(1, 150, 600);
  down(2, 700, 500);
  assert.equal(input.control(head).boost, true, 'a second finger Boosts, as ever');
  up(1);
  assert.deepEqual({ ...input.control(head) }, { angle: null, boost: false }, 'the Snake keeps going straight');
  move(2, 700, 540);
  assert.ok(near(input.control(head).angle, 0, 1), 'until that finger moves');
});
