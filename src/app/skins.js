// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Skins (spec 8.2): each is a folder, skins/<name>/, with skin.json and two pictures, body.png and head.png. The
// build folds them into main.js (the pictures as data URLs), so offline play is as before.
//
// - skinColors: a Skin's colours for a Snake of a given colour. Each is fixed ("#rrggbb", or "ink", "white",
//   "black"), or the Snake's own colour mixed toward those in turn, each by a set amount. A region's pattern colours
//   are a list of up to three.
// - layersOf: a picture's layers, one for each pattern colour it may show.
// - frontMap: from the body pattern, where each of its pieces begins along the body, so the collar can hide a
//   piece whole (rule 15). Worked out here, at load; a Skin never supplies it.
//
// Pure, so the tests run it in Node. skin-folders.js holds the Skins themselves and loads their pictures.

export const INK = [23, 16, 14];
export const PERIOD = 136; // units along the body per repeat of the body pattern
export const BELLY_HALF = 0.28; // the belly spans v = 0.5 ± this, round the tube
export const FRONT_PAD = 40; // the front map holds -FRONT_PAD .. PERIOD + FRONT_PAD units
export const BODY_W = 512, BODY_H = 256, HEAD_N = 256;
// the head pattern's layout: the head seen flat from above, u (forward, × hr) across the picture, v (to the side) down
export const PATTERN_U = [-1.3, 1.5], PATTERN_V = [-1.1, 1.1];
export const FRONT_MARGIN = 3; // pixels on each side of a piece (1 leaves a ghost edge)
export const NO_PIECE = 255; // the front map's value where no piece is

const NAMED = { ink: INK, white: [255, 255, 255], black: [0, 0, 0] };
const hex = (s) => NAMED[s] ?? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// The Skin's colours, 0..255, for a Snake whose own colour is `color` (0xrrggbb). The pattern colours of the back, the
// belly and the head are lists, one colour a layer; a Skin with one may give it alone, and a head with none takes the
// back's.
export const PATTERNS = ['backPattern', 'bellyPattern', 'headPattern'];
export function skinColors(skin, color) {
  const own = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  const colour = (c) => (c.fixed ? hex(c.fixed) : c.own.reduce((col, [toward, k]) => mix(col, hex(toward), k), own));
  const out = {};
  for (const [name, c] of Object.entries(skin.colors)) out[name] = PATTERNS.includes(name) ? [c].flat().map(colour) : colour(c);
  out.headPattern ??= out.backPattern;
  return out;
}

// A picture's layers, each as grey bytes, row by row, from its RGBA bytes: red, green and blue, for a region's first,
// second and third pattern colour, each painted over the one before. A greyscale picture has one layer.
export function layersOf(rgba) {
  const layers = [0, 1, 2].map((c) => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + c]));
  const [r, g, b] = layers;
  return r.every((v, i) => v === g[i] && v === b[i]) ? [r] : layers;
}

// Whether a piece is a stripe down the whole body: it runs unbroken from one end of the repeat to the other, straight
// and as wide all the way but for a ragged edge, up to STRIPE_RAGGED rows a side. It looks the same wherever the
// collar cuts it, so it needs no front, and the collar never hides it (rule 15).
export const STRIPE_RAGGED = 6;
function isStripe(members, W, H) {
  const across = new Uint16Array(H); // how many columns the piece fills in each row
  for (const p of members) across[Math.floor(p / W)]++;
  // how many rows in a row pass, from row y on, stepping by dy; the first and last rows meet on the spine
  const run = (y, dy, passes) => { let n = 0; while (n < H && passes(across[(y + n * dy + 2 * H) % H])) n++; return n; };
  const full = (n) => n === W, ragged = (n) => n > 0 && n < W;
  const mid = across.findIndex(full);
  if (mid < 0) return false;
  const below = run(mid, 1, full), above = run(mid - 1, -1, full);
  const edges = [run(mid + below, 1, ragged), run(mid - 1 - above, -1, ragged)];
  // nothing past the two edges: a hole through the middle, or a second band, makes it a piece like any other
  const rows = across.filter((n) => n > 0).length;
  return Math.max(...edges) <= STRIPE_RAGGED && below + above + edges[0] + edges[1] === rows;
}

// The front map of a body pattern (its layers, each BODY_W × BODY_H, row by row; above 0 is on): each piece, a joined
// patch of on pixels, whatever their layers, in one region (the back or the belly, by the row's middle; the picture's first and last rows meet on the
// spine, so a piece can run over it), filled with where it begins along the
// body, its edge nearest the head, as a byte: 0..254 over -FRONT_PAD .. PERIOD + FRONT_PAD units. A piece that runs
// over the repeat's end begins before it (a negative start). Each piece reaches FRONT_MARGIN pixels further along
// the body on both sides, so its blurred edge goes with it; where two meet, the earlier start wins. NO_PIECE elsewhere.
export function frontMap(layers, W = BODY_W, H = BODY_H) {
  const on = layers[0].map((_, i) => (layers.some((l) => l[i]) ? 1 : 0));
  const U = W / PERIOD;
  const region = (y) => (Math.abs((y + 0.5) / H - 0.5) < BELLY_HALF ? 1 : 0);
  const label = new Int32Array(W * H).fill(-1);
  const starts = [];
  const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!on[s] || label[s] >= 0) continue;
    const id = starts.length, rg = region(Math.floor(s / W));
    let lo = W, hiR = W, left = false, right = false;
    label[s] = id;
    stack.push(s);
    const members = [];
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p - x) / W;
      members.push(p);
      if (x === 0) left = true;
      if (x === W - 1) right = true;
      if (x < lo) lo = x;
      if (x >= W / 2 && x < hiR) hiR = x;
      for (const [nx, ny] of [[(x + 1) % W, y], [(x + W - 1) % W, y], [x, (y + 1) % H], [x, (y + H - 1) % H]]) {
        if (region(ny) !== rg) continue;
        const q = ny * W + nx;
        if (on[q] && label[q] < 0) { label[q] = id; stack.push(q); }
      }
    }
    // a stripe of several colours: each layer of it must be one by itself, or the collar could cut what's drawn inside
    const inLayers = () => layers.every((l) => { const m = members.filter((p) => l[p]); return !m.length || isStripe(m, W, H); });
    if (isStripe(members, W, H) && inLayers()) starts.push({ stripe: true });
    // across the repeat's end: the part on the left begins where the part on the right does, a repeat earlier
    else starts.push(left && right ? { wrap: true, right: hiR, left: hiR - W } : { wrap: false, at: lo });
    for (const p of members) label[p] = id;
  }
  const byte = (px) => Math.round(Math.max(0, Math.min(1, (px / U + FRONT_PAD) / (PERIOD + 2 * FRONT_PAD))) * 254);
  const startOf = (id, x) => { const s = starts[id]; return s.wrap ? (x >= W / 2 ? s.right : s.left) : s.at; };
  const out = new Uint8Array(W * H).fill(NO_PIECE);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const id = label[y * W + x];
      if (id < 0 || starts[id].stripe) continue;
      const start = startOf(id, x);
      for (let d = -FRONT_MARGIN; d <= FRONT_MARGIN; d++) {
        // a margin pixel past the repeat's end belongs to the next (or last) repeat's copy of the piece
        const raw = x + d, shift = raw < 0 ? W : raw >= W ? -W : 0;
        const e = byte(start + shift);
        const q = y * W + raw + shift;
        if (e < out[q]) out[q] = e;
      }
    }
  }
  return out;
}
