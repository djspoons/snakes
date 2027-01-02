// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Skins (spec 8.2): each is a folder, skins/<name>/, with skin.json and two pictures, body.png and head.png. The
// build folds them into main.js (the pictures as data URLs), so offline play is as before.
//
// - skinColors: a Skin's colors for a Snake of a given color. Each is fixed ("#rrggbb", or "ink", "white",
//   "black"), or the Snake's own color mixed toward those in turn, each by a set amount. A region's pattern colors
//   are a list of up to three.
// - layersOf: a picture's layers, one for each pattern color it may show.
// - stripeMap: from the body pattern, which of its pixels are a stripe down the whole body, the one piece the collar
//   doesn't cut off. Worked out here, at load; a Skin never supplies it.
//
// Pure, so the tests run it in Node. skin-folders.js holds the Skins themselves and loads their pictures.

export const INK = [23, 16, 14];
export const PERIOD = 136; // units along the body per repeat of the body pattern
export const BELLY_HALF = 0.28; // the belly spans v = 0.5 ± this, round the tube
export const BODY_W = 512, BODY_H = 256, HEAD_N = 256;
// the head pattern's layout: the head seen flat from above, u (forward, × hr) across the picture, v (to the side) down
export const PATTERN_U = [-1.3, 1.5], PATTERN_V = [-1.1, 1.1];
export const STRIPE = 255; // the stripe map's value on a stripe down the whole body (0 elsewhere)

const NAMED = { ink: INK, white: [255, 255, 255], black: [0, 0, 0] };
const hex = (s) => NAMED[s] ?? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// The Skin's colors, 0..255, for a Snake whose own color is `color` (0xrrggbb). The pattern colors of the back, the
// belly and the head are lists, one color a layer; a Skin with one may give it alone, and a head with none takes the
// back's.
export const PATTERNS = ['backPattern', 'bellyPattern', 'headPattern'];
export function skinColors(skin, color) {
  const own = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  const colorOf = (c) => (c.fixed ? hex(c.fixed) : c.own.reduce((col, [toward, k]) => mix(col, hex(toward), k), own));
  const out = {};
  for (const [name, c] of Object.entries(skin.colors)) out[name] = PATTERNS.includes(name) ? [c].flat().map(colorOf) : colorOf(c);
  out.headPattern ??= out.backPattern;
  return out;
}

// A picture's layers, each as gray bytes, row by row, from its RGBA bytes: red, green and blue, for a region's first,
// second and third pattern color, each painted over the one before. A grayscale picture has one layer.
export function layersOf(rgba) {
  const layers = [0, 1, 2].map((c) => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + c]));
  const [r, g, b] = layers;
  return r.every((v, i) => v === g[i] && v === b[i]) ? [r] : layers;
}

// Whether a piece is a stripe down the whole body: it runs unbroken from one end of the repeat to the other, straight
// and as wide all the way but for a ragged edge, up to STRIPE_RAGGED rows a side. It looks the same wherever the
// collar's edge cuts it, so it runs on under the collar to the head.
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

// The stripe map of a body pattern (its layers, each BODY_W × BODY_H, row by row; above 0 is on): STRIPE on every pixel
// of a stripe down the whole body, and on the blank pixel beside it each way round the body, so its blurred edge goes
// with it; 0 elsewhere. A piece is a joined patch of on pixels, whatever their layers, in one region (the back or the belly,
// by the row's middle; the picture's first and last rows meet on the spine, so a piece can run over it).
export function stripeMap(layers, W = BODY_W, H = BODY_H) {
  const on = layers[0].map((_, i) => (layers.some((l) => l[i]) ? 1 : 0));
  const region = (y) => (Math.abs((y + 0.5) / H - 0.5) < BELLY_HALF ? 1 : 0);
  const seen = new Uint8Array(W * H);
  const out = new Uint8Array(W * H);
  const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!on[s] || seen[s]) continue;
    const rg = region(Math.floor(s / W));
    seen[s] = 1;
    stack.push(s);
    const members = [];
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p - x) / W;
      members.push(p);
      for (const [nx, ny] of [[(x + 1) % W, y], [(x + W - 1) % W, y], [x, (y + 1) % H], [x, (y + H - 1) % H]]) {
        if (region(ny) !== rg) continue;
        const q = ny * W + nx;
        if (on[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    // a stripe of several colors: each layer of it must be one by itself, or the collar's edge could cut what's drawn inside it
    const inLayers = () => layers.every((l) => { const m = members.filter((p) => l[p]); return !m.length || isStripe(m, W, H); });
    if (!isStripe(members, W, H) || !inLayers()) continue;
    for (const p of members) {
      const x = p % W, y = (p - x) / W;
      out[p] = STRIPE;
      for (const q of [((y + 1) % H) * W + x, ((y + H - 1) % H) * W + x]) if (!on[q]) out[q] = STRIPE;
    }
  }
  return out;
}
