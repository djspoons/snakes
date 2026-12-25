// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Touch input (spec 4.2 and 4.3): turns fingers into the same control a Bot gives, { angle, boost }.
// Two steerings, the Player's choice (spec 8.12): 'finger', where the head turns toward the steering finger, and
// 'joystick', where it turns the way the finger has moved from where it touched down. Boost, with either: a second
// finger held anywhere, or Space / Shift on a keyboard.

import { DEAD_ZONE, JOYSTICK_R, JOYSTICK_DEAD_ZONE } from '../logic/rules.js';

export class Input {
  constructor(el) {
    this.pointers = new Map(); // pointer id → { x, y }
    this.steerId = null;
    this.steering = 'finger'; // or 'joystick'
    this.stick = null; // the joystick's center while a finger steers, { x, y }
    this.keyBoost = false;
    // What the last press anywhere on the page was made with: 'touch', 'mouse' (a mouse or trackpad) or 'pen';
    // null before the first. Round 2's Boost demo goes by it (spec 8.5). Forgetting fingers doesn't forget it.
    this.lastPointer = null;
    this.onFirstTouch = null; // called when a new finger becomes the steering finger
    this._control = { angle: null, boost: false };
    this._extra = [];

    const opts = { passive: false };
    el.addEventListener('pointerdown', (e) => this._down(e), opts);
    el.addEventListener('pointermove', (e) => this._move(e), opts);
    el.addEventListener('pointerup', (e) => this._up(e), opts);
    el.addEventListener('pointercancel', (e) => this._up(e), opts);
    el.addEventListener('lostpointercapture', (e) => this._up(e), opts);
    window.addEventListener('pointerdown', (e) => (this.lastPointer = e.pointerType), { capture: true, passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.key === 'Shift') {
        this.keyBoost = true;
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.key === 'Shift') this.keyBoost = false;
    });
    window.addEventListener('blur', () => this.reset());
  }

  // Forgets every finger on the glass: only a finger that touches down afterwards counts.
  reset() {
    this.pointers.clear();
    this._steerWith(null);
    this.keyBoost = false;
  }

  _down(e) {
    e.preventDefault();
    try {
      e.target.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.steerId == null) {
      this._steerWith(e.pointerId);
      this.onFirstTouch?.();
    }
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    p.x = e.clientX;
    p.y = e.clientY;
    if (e.pointerId !== this.steerId) return;
    // A finger past the joystick's ring pulls its center along, so it never has to travel far to turn back.
    const dx = p.x - this.stick.x;
    const dy = p.y - this.stick.y;
    const d = Math.hypot(dx, dy);
    if (d > JOYSTICK_R) {
      this.stick.x = p.x - (dx / d) * JOYSTICK_R;
      this.stick.y = p.y - (dy / d) * JOYSTICK_R;
    }
  }

  // This finger steers from now on: the joystick's center is where it is.
  _steerWith(id) {
    this.steerId = id;
    this.stick = id == null ? null : { ...this.pointers.get(id) };
  }

  _up(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (e.pointerId === this.steerId) {
      // Another finger still down takes over steering, from where it is now. With the joystick, that's its new center,
      // so the Snake keeps going straight until the finger moves.
      const next = this.pointers.keys().next();
      this._steerWith(next.done ? null : next.value);
    }
  }

  // head: where the Player's head is on screen, in CSS pixels.
  control(head) {
    const finger = this.steerId != null ? this.pointers.get(this.steerId) : null;
    let angle = null;
    if (finger) {
      const joystick = this.steering === 'joystick';
      const from = joystick ? this.stick : head;
      const dx = finger.x - from.x;
      const dy = finger.y - from.y;
      if (Math.hypot(dx, dy) > (joystick ? JOYSTICK_DEAD_ZONE : DEAD_ZONE)) angle = Math.atan2(dy, dx);
    }
    this._control.angle = angle;
    this._control.boost = this.keyBoost || (finger != null && this.pointers.size >= 2);
    return this._control;
  }

  // What the finger rings need: the steering finger, every other finger, and the joystick's center if that steers.
  view() {
    this._extra.length = 0;
    for (const [id, p] of this.pointers) if (id !== this.steerId) this._extra.push(p);
    return {
      finger: this.steerId != null ? this.pointers.get(this.steerId) : null,
      extra: this._extra,
      stick: this.steering === 'joystick' ? this.stick : null,
    };
  }
}
