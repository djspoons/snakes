// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Small helpers for the headless game logic: a seeded random number generator, angle maths, the trail
// buffer every Snake's body lives in, and a uniform spatial grid. No DOM and no renderer.

// mulberry32: a fast seeded generator. Same seed, same sequence, so a Round can be replayed exactly.
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  // A normally distributed number (mean 0, spread 1), for Bot aim errors.
  rng.gauss = () => {
    const u = 1 - rng();
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return rng;
}

export const TAU = Math.PI * 2;

// An angle brought into [-π, π).
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Distance from point p to the segment a–b.
export function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

// A Snake's trail: points along its body, newest (nearest the head) at index 0. A ring buffer of typed
// arrays, so moving a Snake allocates nothing; it doubles in size when a Snake outgrows it. Its size is
// always a power of two, so a point is found with a bit mask: the simulation reads points millions of times.
export class Trail {
  constructor(cap = 256) {
    let c = 1;
    while (c < cap) c *= 2;
    this.cap = c;
    this.mask = c - 1;
    this.xs = new Float32Array(c);
    this.ys = new Float32Array(c);
    this.head = -1;
    this.n = 0;
    this.pushed = 0; // points ever pushed, so a point keeps its place in the count as newer ones arrive
  }
  push(x, y) {
    if (this.n === this.cap) this._grow();
    this.head = (this.head + 1) & this.mask;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.n++;
    this.pushed++;
  }
  _grow() {
    const cap = this.cap * 2;
    const xs = new Float32Array(cap);
    const ys = new Float32Array(cap);
    // Copy oldest .. newest into 0 .. n-1.
    for (let i = 0; i < this.n; i++) {
      const src = (this.head - (this.n - 1 - i)) & this.mask;
      xs[i] = this.xs[src];
      ys[i] = this.ys[src];
    }
    this.xs = xs;
    this.ys = ys;
    this.head = this.n - 1;
    this.cap = cap;
    this.mask = cap - 1;
  }
  // Where point i is in xs and ys, for 0 <= i < cap.
  idx(i) {
    return (this.head - i) & this.mask;
  }
  x(i) {
    return this.xs[(this.head - i) & this.mask];
  }
  y(i) {
    return this.ys[(this.head - i) & this.mask];
  }
  // Keeps only the newest n points.
  trim(n) {
    if (n < this.n) this.n = Math.max(0, n);
  }
}

// A uniform grid over the square [-half, half]². Items are integers. It is rebuilt every step, so it is
// kept cheap to clear and fill: each cell's items are a linked list in typed arrays, which allocates nothing
// and costs nothing per empty cell. A query gives a cell's items in the order they were inserted.
export class Grid {
  constructor(half, cell) {
    this.half = half;
    this.cell = cell;
    this.dim = Math.ceil((half * 2) / cell) + 1;
    const cells = this.dim * this.dim;
    this.first = new Int32Array(cells).fill(-1); // per cell: its first entry, or -1 when empty
    this.last = new Int32Array(cells); // per cell: its last entry, where the next one is linked on
    this.used = new Int32Array(cells); // the cells with entries, so clear() visits only those
    this.nUsed = 0;
    this.items = new Int32Array(1024); // per entry: the item …
    this.next = new Int32Array(1024); // … and the next entry in its cell, or -1
    this.n = 0;
  }
  // The cell a point falls in; points outside the square go to the nearest edge cell. Every body point goes through
  // here every step, so it works in whole numbers: | 0 instead of Math.floor and clamp, which is much faster. The two
  // round differently only below 0, and those points go to cell 0 either way.
  _ci(x, y) {
    const d = this.dim;
    let cx = ((x + this.half) / this.cell) | 0;
    let cy = ((y + this.half) / this.cell) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= d) cx = d - 1;
    if (cy < 0) cy = 0;
    else if (cy >= d) cy = d - 1;
    return cy * d + cx;
  }
  clear() {
    for (let k = 0; k < this.nUsed; k++) this.first[this.used[k]] = -1;
    this.nUsed = 0;
    this.n = 0;
  }
  insert(item, x, y) {
    const k = this.n++;
    if (k === this.items.length) {
      const items = new Int32Array(k * 2);
      const next = new Int32Array(k * 2);
      items.set(this.items);
      next.set(this.next);
      this.items = items;
      this.next = next;
    }
    this.items[k] = item;
    this.next[k] = -1;
    const c = this._ci(x, y);
    if (this.first[c] === -1) {
      this.first[c] = k;
      this.used[this.nUsed++] = c;
    } else this.next[this.last[c]] = k;
    this.last[c] = k;
  }
  // Calls fn(item) for every item in the cells overlapping the square of half-size r around (x, y).
  // fn may return false to stop early.
  query(x, y, r, fn) {
    const d = this.dim;
    const x0 = clamp(Math.floor((x - r + this.half) / this.cell), 0, d - 1);
    const x1 = clamp(Math.floor((x + r + this.half) / this.cell), 0, d - 1);
    const y0 = clamp(Math.floor((y - r + this.half) / this.cell), 0, d - 1);
    const y1 = clamp(Math.floor((y + r + this.half) / this.cell), 0, d - 1);
    const { first, next, items } = this;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let k = first[cy * d + cx]; k !== -1; k = next[k]) if (fn(items[k]) === false) return;
      }
    }
  }
}
