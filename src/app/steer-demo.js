// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The settings card's pictures (spec 8.12): a finger steering a small Snake round a loop, once for each steering. With
// 'finger' the Snake follows the finger; with 'joystick' the finger pushes a joystick, well away from the Snake, the
// way the Snake goes. Drawn on a canvas, in a box W × H scaled to the canvas's size on the page.

import { HAND_PATH } from './symbols.js';
import { PLAYER_COLOR } from '../logic/rules.js';

const W = 128;
const H = 170;
const LOOP = 5; // seconds for the Snake to go round once
const STILL = 0.6; // the moment shown when the device asks for reduced motion
const ME = '#' + PLAYER_COLOR.toString(16).padStart(6, '0');
const EDGE = '#8a6a10';
const FOOD = ['#ff6b6b', '#4cc9f0', '#7bd389', '#b57bff', '#ff9f43'];
const R = 7.5; // the Snake's body radius
const LONG = 0.36; // its length, as a share of the loop
const STICK = { x: 54, y: 118, r: 22 }; // the joystick
const TAU = Math.PI * 2;

function drawDemo(g, steering, t) {
  const joystick = steering === 'joystick';
  // Where the Snake goes: a closed, slightly lopsided loop, in the upper half where the joystick needs the lower.
  const cy = H * (joystick ? 0.29 : 0.45);
  const ry = H * (joystick ? 0.16 : 0.27);
  const at = (u) => ({ x: W / 2 + W * 0.32 * Math.cos(TAU * u), y: cy + ry * (Math.sin(TAU * u) + 0.28 * Math.sin(2 * TAU * u)) });
  const dot = (x, y, r) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
  };

  g.clearRect(0, 0, W, H);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = FOOD[i % FOOD.length];
    dot((((i * 61 + 17) % 97) / 97) * W, (((i * 37 + 11) % 89) / 89) * H, 2);
    g.fill();
  }

  // The Snake, tail first: its edge, then its body over it.
  const u = (t / LOOP) % 1;
  for (const [color, more] of [[EDGE, 1.3], [ME, 0]]) {
    g.fillStyle = color;
    for (let i = 60; i >= 0; i--) {
      const back = i / 60;
      const p = at(u - LONG * back);
      dot(p.x, p.y, R * (back > 0.7 ? 1 - (0.45 * (back - 0.7)) / 0.3 : 1) + more);
      g.fill();
    }
  }
  const head = at(u);
  const next = at(u + 0.012);
  const angle = Math.atan2(next.y - head.y, next.x - head.x);
  g.save();
  g.translate(head.x, head.y);
  g.rotate(angle);
  g.fillStyle = ME;
  g.strokeStyle = EDGE;
  g.lineWidth = 1.3;
  g.beginPath();
  g.ellipse(3, 0, 11, 9, 0, 0, TAU);
  g.fill();
  g.stroke();
  for (const side of [-1, 1]) {
    g.fillStyle = '#fff';
    dot(5, side * 4.6, 3.1);
    g.fill();
    g.fillStyle = '#10131a';
    dot(6.2, side * 4.6, 1.6);
    g.fill();
  }
  g.restore();

  // The finger: on the joystick's rim, or ahead of the Snake.
  let finger = at(u + 0.15);
  g.lineWidth = 2;
  if (joystick) {
    finger = { x: STICK.x + STICK.r * Math.cos(angle), y: STICK.y + STICK.r * Math.sin(angle) };
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    dot(STICK.x, STICK.y, STICK.r);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    dot(STICK.x, STICK.y, 3);
    g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  dot(finger.x, finger.y, 9);
  g.stroke();
  g.save();
  g.translate(finger.x, finger.y);
  g.scale(0.4, 0.4);
  g.translate(-44, -6); // the drawn hand's fingertip
  g.fillStyle = '#fff';
  g.strokeStyle = '#1b2230';
  g.lineWidth = 4;
  const hand = new Path2D(HAND_PATH);
  g.fill(hand);
  g.stroke(hand);
  g.restore();
}

// Plays the pictures on these canvases, each naming its steering in data-steering, for as long as running() is true.
export function playDemos(canvases, running) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let from = null;
  const frame = (now) => {
    if (!running()) return;
    from ??= now;
    const t = still.matches ? STILL : STILL + (now - from) / 1000;
    for (const c of canvases) {
      const px = Math.round(c.clientWidth * devicePixelRatio);
      const high = Math.round((px * H) / W);
      // Both, since a new canvas is 300 by 150: one that needs exactly 300 across still needs its height.
      if (c.width !== px || c.height !== high) {
        c.width = px;
        c.height = high;
      }
      const g = c.getContext('2d');
      g.setTransform(c.width / W, 0, 0, c.width / W, 0, 0);
      drawDemo(g, c.dataset.steering, t);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
