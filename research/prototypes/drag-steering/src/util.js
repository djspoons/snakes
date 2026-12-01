// PROTOTYPE helpers: seeded RNG, angle math, a circular trail buffer and a uniform spatial grid.
// No DOM, no renderer: the game logic runs headless from a seed.

export function mulberry32(seed) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.gauss = () => {
    const u = 1 - rng();
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return rng;
}

export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Newest point at index 0.
export class Trail {
  constructor(cap = 256) {
    this.cap = cap;
    this.xs = new Float32Array(cap);
    this.ys = new Float32Array(cap);
    this.head = -1;
    this.n = 0;
  }
  push(x, y) {
    if (this.n === this.cap) this._grow();
    this.head = (this.head + 1) % this.cap;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.n++;
  }
  _grow() {
    const cap = this.cap * 2;
    const xs = new Float32Array(cap);
    const ys = new Float32Array(cap);
    // copy oldest .. newest into 0..n-1
    for (let i = 0; i < this.n; i++) {
      const src = (this.head - (this.n - 1 - i) + this.cap) % this.cap;
      xs[i] = this.xs[src];
      ys[i] = this.ys[src];
    }
    this.xs = xs;
    this.ys = ys;
    this.head = this.n - 1;
    this.cap = cap;
  }
  idx(i) {
    return (this.head - i + this.cap * 2) % this.cap;
  }
  x(i) {
    return this.xs[this.idx(i)];
  }
  y(i) {
    return this.ys[this.idx(i)];
  }
  trim(n) {
    if (n < this.n) this.n = Math.max(0, n);
  }
}

// Uniform grid over a square [-half, half]^2. Items are integers.
export class Grid {
  constructor(half, cell) {
    this.half = half;
    this.cell = cell;
    this.dim = Math.ceil((half * 2) / cell) + 1;
    this.cells = Array.from({ length: this.dim * this.dim }, () => []);
    this.used = [];
  }
  _ci(x, y) {
    const cx = clamp(Math.floor((x + this.half) / this.cell), 0, this.dim - 1);
    const cy = clamp(Math.floor((y + this.half) / this.cell), 0, this.dim - 1);
    return cy * this.dim + cx;
  }
  clear() {
    for (const c of this.used) this.cells[c].length = 0;
    this.used.length = 0;
  }
  insert(item, x, y) {
    const c = this._ci(x, y);
    const arr = this.cells[c];
    if (arr.length === 0) this.used.push(c);
    arr.push(item);
  }
  // Calls fn(item) for every item in cells overlapping the square around (x, y).
  query(x, y, r, fn) {
    const d = this.dim;
    const x0 = clamp(Math.floor((x - r + this.half) / this.cell), 0, d - 1);
    const x1 = clamp(Math.floor((x + r + this.half) / this.cell), 0, d - 1);
    const y0 = clamp(Math.floor((y - r + this.half) / this.cell), 0, d - 1);
    const y1 = clamp(Math.floor((y + r + this.half) / this.cell), 0, d - 1);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const arr = this.cells[cy * d + cx];
        for (let i = 0; i < arr.length; i++) if (fn(arr[i]) === false) return;
      }
    }
  }
}
