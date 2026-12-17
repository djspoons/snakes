// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Snakes drawn in 3D (spec 8.2, 11): the ground stays flat, and each Snake is drawn as if seen at a slight angle
// from the bottom of the screen: its back lifted up the screen, its belly dropped below it, an ink outline and a soft
// shadow on the floor.
//
// - A Skin says how a Snake looks (CONTEXT.md). Every Snake wears one; Plain, in the Snake's own colour, is the only
//   one so far. A new Skin is data here: its colours and its back's pattern.
// - The body is one mesh per Snake, from one small texture per Skin and colour, built in pieces from tail to head, so
//   where a Snake crosses itself the part nearer the head goes over. The neck is a second mesh, so the lower jaw goes
//   under it and the upper head over it.
// - The head is baked once per Skin into one texture: DIRS directions × OPENS mouth openings, each part (lower jaw,
//   upper head) as a details picture plus a grey picture tinted with the Skin's colours, so any colour costs nothing
//   more. The pupils are drawn live over it, so they can look where the Snake wants to go.

import { Container, Mesh, MeshGeometry, Sprite, Texture, Rectangle } from 'pixi.js';
import { slitherPoint, taperAt } from './slither.js';
import { bodyLength, headRadius, MOUTH_OPEN, MOUTH_SHUT } from '../logic/rules.js';

const INK = '#17100e';
const LIFT = 0.3; // the back, up the screen, × radius
const DROP = 0.42; // the belly, down the screen, × radius
const OUT = 4.5; // the outline, both sides together, in units
const EDGE = 3.3; // the line between back and belly

const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mul = (c, k) => c.map((v) => v * k);
const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const css = (c, a = 1) => `rgba(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')},${a})`;
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---- Skins: how a Snake looks. `colors` gives the back and belly from the Snake's colour (or the Skin's own, which
// a Skin may set for all of a Snake's colours); `pat` the back's pattern.
export const SKINS = {
  plain: { pat: 'bands', colors: (c) => { const back = rgb(c); return { back, belly: mixc(back, [255, 255, 255], 0.45) }; } },
  // Tiger, from a kid's drawing: a red back with black tiger stripes, an orange belly, orange ears and eyes. It sets
  // all its own colours.
  tiger: { pat: 'tiger', res: 3, ears: true, eye: [245, 150, 30], colors: () => ({ back: [214, 34, 30], belly: [242, 160, 40] }) },
};
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// ---- the body's texture: the back's pattern (two repeats, along the body), the belly with its scales, solid ink
// and the shadow
const PERIOD = 136; // units per repeat: two pairs of 34-unit bands
const TPX = 2; // texture pixels per unit along the body
const TH = 32; // the back's rows across the body
const AW = PERIOD * TPX * 2;
const ROW = { skin: [0, TH], belly: [TH, TH + 16], ink: [TH + 16, TH + 20], shadow: [TH + 20, TH + 24] };
const AH = TH + 24;
const SCALE_GAP = 6; // units between the belly's scale lines

// Tiger stripes on the back, as in the drawing: smooth black strokes, like a brush's, each thick where it starts and
// tapering to a point, gently curved, and slanting back toward the tail. Neighbours run side by side at much the same
// slant, so the red between them is a flowing band too, and no two touch. Most come up from the belly (from an edge
// of the back, where a flank meets the belly), taking turns from one edge and the other: long ones cross the spine
// onto the other flank, and short ones stop before it. Now and then a short one sits on the spine alone,
// pointed at both ends. Both edges of the back are flanks, so the pattern looks the same from either side of the
// Snake. Drawn in the back's rows of the atlas (x along the body, in units × TPX; y across it, the spine in the
// middle), every PERIOD units the same, so the pattern wraps where the texture repeats.
const STRIPES = 11; // places for stripes every PERIOD units
const ACROSS = 12; // units across half the back, for the strokes' shapes (about a mid-size Snake's)
function tigerStripes(g) {
  const R = rand(4242);
  const gap = PERIOD / STRIPES;
  const kinds = ['long', 'long', 'short', 'long', 'long', 'short', 'spine', 'long', 'short', 'long', 'long'];
  const SLOPE = 0.62 * gap; // units along the body per unit across (v), the same for every stroke, so they run side by side
  g.save();
  g.beginPath(); g.rect(0, 0, AW, TH); g.clip();
  g.fillStyle = INK;
  const X = (u) => u * TPX, Y = (v) => ((v + 1) / 2) * TH; // v from -1 (one edge of the back) through 0 (the spine) to 1
  // a stroke from v0 to v1 across, starting at x0 along; widest at its start (or in its middle, if `both`), w wide;
  // bowed sideways by `bow` units at its middle. Its width is measured square to it, in units (v × ACROSS).
  const stroke = (x0, v0, v1, w, bow, both = false, slope = SLOPE) => {
    const N = 24, mid = [];
    for (let i = 0; i <= N; i++) {
      const f = i / N, v = v0 + (v1 - v0) * f;
      mid.push([x0 + slope * (v - v0) + bow * Math.sin(Math.PI * f), v * ACROSS, f]);
    }
    const left = [], right = [];
    for (let i = 0; i <= N; i++) {
      const a = mid[Math.max(0, i - 1)], b = mid[Math.min(N, i + 1)], f = mid[i][2];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const half = (w / 2) * (both ? Math.sin(Math.PI * f) ** 0.7 : Math.max(0, 1 - f ** 1.7) * (0.85 + 0.15 * Math.sin(Math.PI * Math.min(1, f * 1.6))));
      left.push([mid[i][0] - (dy / l) * half, mid[i][1] + (dx / l) * half]);
      right.push([mid[i][0] + (dy / l) * half, mid[i][1] - (dx / l) * half]);
    }
    const pts = [...left, ...right.reverse()].map(([x, y]) => [X(x), Y(y / ACROSS)]);
    // a smooth outline: curves through the midpoints between the points
    g.beginPath();
    const m0 = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    g.moveTo(...m0);
    for (let i = 1; i <= pts.length; i++) {
      const p = pts[i % pts.length], q = pts[(i + 1) % pts.length];
      g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    g.closePath();
    g.fill();
  };
  let side = 1;
  for (let k = 0; k < STRIPES; k++) {
    const kind = kinds[k];
    const x = (k + (R() - 0.5) * 0.15) * gap; // where its line crosses the spine, in units along the body
    const w = gap * (0.6 + R() * 0.15); // how thick it is, square to it
    const bow = (R() - 0.5) * gap * 0.25; // its curve
    const reach = R();
    const e = side * 1.15; // its edge, just past the back's (the outline covers it)
    for (const rep of [-1, 0, 1, 2]) {
      // placed by where its line crosses the spine, so the lines are evenly spaced, whichever edge they start from
      const x0 = x + rep * PERIOD + SLOPE * e;
      if (kind === 'long') stroke(x0, e, -side * (0.45 + reach * 0.4), w, bow);
      else if (kind === 'short') stroke(x0, e, side * (0.05 + reach * 0.3), w * 0.9, bow * 0.6);
      else stroke(x0 + SLOPE * (-0.6 * side - e), -0.6 * side, 0.6 * side, w * 0.7, bow * 0.5, true);
    }
    side = -side;
  }
  g.restore();
}

function makeAtlas(skin, back, belly) {
  const K = skin.res ?? 1; // texture pixels per atlas pixel: a Skin with fine lines on its back draws it sharper
  const c = document.createElement('canvas');
  c.width = AW * K;
  c.height = AH * K;
  const g = c.getContext('2d');
  const img = g.createImageData(AW * K, TH * K);
  const light = mixc(back, [255, 255, 255], 0.28);
  for (let x = 0; x < AW * K; x++) {
    for (let y = 0; y < TH * K; y++) {
      const d = (x / K / TPX) % PERIOD;
      const v = ((y + 0.5) / (TH * K)) * 2 - 1;
      const a = Math.abs(v);
      let col = back;
      if (skin.pat === 'bands') col = Math.floor(d / 34) % 2 ? light : back; // bands every 34 units
      col = mul(col, 1 - 0.22 * a ** 3);
      if (v > -0.65 && v < -0.15) col = mixc(col, [255, 255, 255], 0.12); // a soft highlight along the top
      const i = (y * AW * K + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  g.scale(K, K);
  if (skin.pat === 'tiger') tigerStripes(g);
  g.fillStyle = css(belly);
  g.fillRect(0, ROW.belly[0], AW, 16);
  g.fillStyle = css(mixc(belly, [23, 16, 14], 0.55));
  for (let x = 0; x < AW; x += SCALE_GAP * TPX) g.fillRect(Math.round(x), ROW.belly[0], 1.2, 16);
  g.fillStyle = INK;
  g.fillRect(0, ROW.ink[0], AW, 4);
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.fillRect(0, ROW.shadow[0], AW, 4);
  return Texture.from(c);
}

// ---- the head: an upper head of two halves meeting at a raised ridge over a fixed lower jaw, drawn at the origin
// facing angle a, its mouth open 0..1
const HEAD_OUTLINE = [[-1.1, 0.82], [-0.4, 1.0], [0.2, 0.95], [0.8, 0.62], [1.25, 0.3], [1.42, 0], [1.25, -0.3], [0.8, -0.62], [0.2, -0.95], [-0.4, -1.0], [-1.1, -0.82], [-1.25, 0]];
const JAW_OUTLINE = [[-0.75, 0.72], [0.2, 0.78], [0.9, 0.5], [1.3, 0.22], [1.38, 0], [1.3, -0.22], [0.9, -0.5], [0.2, -0.78], [-0.75, -0.72], [-0.9, 0]];
function chaikin(pts, n) { for (let it = 0; it < n; it++) { const o = []; for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } pts = o; } return pts; }
const HEAD_RING = chaikin(HEAD_OUTLINE, 3);

// a point on the upper head, at (u, v) in head radii (u forward, v across) and dz pixels down from its top, for a
// head of radius hr facing (ca, sa) with the mouth this open; relative to the head's centre
function upperAt(hr, ca, sa, open, u, v, dz = 0) {
  const HINGE = -0.55, th = open * 0.62, bob = -open * 0.12 * hr, UT = hr * 0.5, RID = hr * 0.5;
  dz -= RID * Math.max(0, 1 - Math.abs(v)) * Math.max(0, Math.min(1, (1.42 - u) / 0.6, (u + 1.25) / 0.4));
  const du = u - HINGE, uu = HINGE + du * Math.cos(th), lift = du * Math.sin(th) * hr;
  return [(ca * uu - sa * v) * hr, (sa * uu + ca * v) * hr - UT + hr * 0.1 - lift * 1.15 + bob + dz];
}
// where the pupils sit in the eye (u, ±v), and how far they move toward where the Snake wants to go
const PUPIL_U = 0.18, PUPIL_V = 0.76, LOOK_U = 0.1, LOOK_V = 0.13;
// the middle of the mouth, ahead of the head's centre, × head radius
export const MOUTH = 0.55;

// Ears, as in the drawing: two pointed ears at the back of the upper head, red outside and orange in front, inked.
// Each is a solid in head space, so it turns with the head as one piece: a flattened cone, its base an ellipse on
// the head (wide across, thin front to back) and its point up and out, put through the head's own projection. Its
// thickness keeps it from vanishing edge-on. The orange front face shows only while it faces the camera, which
// looks from the bottom of the screen (height goes up the screen one for one, as in upperAt).
function ears(ctx, U, hr, lw, ca, sa, skin) {
  const list = [-1, 1].map((sd) => {
    const c = [-0.72, sd * 0.6]; // the base's centre, in head radii (forward, across)
    const A = norm2([-0.25, sd]), B = [A[1] * sd, -A[0] * sd]; // across the ear (its outer end a little back), and forward
    return { sd, c, A, B, y: U(c[0], c[1])[1] };
  });
  list.sort((e1, e2) => e1.y - e2.y); // the one further from the camera first
  const RA = 0.42, RB = 0.3, H = hr * 0.58, TIP = [-0.1, 0.14]; // base radii, height, and how far the point leans back and out
  for (const { sd, c, A, B } of list) {
    const at = (ka, kb, h = 0, up = 0) => U(c[0] + A[0] * ka + B[0] * kb + TIP[0] * up, c[1] + A[1] * ka + B[1] * kb + TIP[1] * sd * up, -h);
    // the outline: the base ellipse and a small round cap at the top, wrapped together; the cap rounds the tip
    const base = [], cap = [], RC = 0.24;
    for (let k = 0; k < 18; k++) { const t = (k / 18) * Math.PI * 2; base.push(at(Math.cos(t) * RA, Math.sin(t) * RB)); }
    const tip = at(0, 0, H, 1);
    // the cap is wide across the ear and thin front to back, so the top is round from the front and the ear
    // tapers like a cat's seen side-on
    for (let k = 0; k < 14; k++) { const t = (k / 14) * Math.PI * 2; cap.push(at(Math.cos(t) * RC, Math.sin(t) * RC * 0.35, H, 1)); }
    const hull = convexHull([...base, ...cap]);
    const shade = Math.min(1, 0.62 + 0.4 * Math.max(0, face(ca, sa, B)) + 0.12); // a little darker as it turns away
    ctx.beginPath(); hull.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath();
    ctx.fillStyle = css(mul(skin.colors().back, shade)); ctx.fill();
    // inked up its sides and over its top, but not where it meets the head, so it grows out of the head; the
    // base's own outline is left out
    const onCap = hull.map((q) => cap.includes(q));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 2.2 * lw; ctx.strokeStyle = INK;
    ctx.beginPath();
    for (let i = 0; i < hull.length; i++) {
      const j = (i + 1) % hull.length;
      if (onCap[i] || onCap[j]) { ctx.moveTo(...hull[i]); ctx.lineTo(...hull[j]); }
    }
    ctx.stroke();
    // the front face: its normal points forward (B) and tilts 35° up; it faces the camera while that normal points
    // down the screen or up out of it more than away
    const k = Math.max(0, Math.min(1, face(ca, sa, B) * 2.5));
    if (k > 0) {
      // the same shape, smaller, on the ear's front: a flat ellipse low on the front, wrapped with a round cap
      // under the ear's own, so its top is rounded too; it shrinks to nothing as the front turns away
      const inner = [], ct = at(0, RB * 0.55, H * 0.72, 0.75), cb = at(0, RB * 0.75, 0, 0);
      for (let i = 0; i < 14; i++) { const t = (i / 14) * Math.PI * 2; inner.push(at(Math.cos(t) * RA * 0.6, RB * 0.75 + Math.sin(t) * RB * 0.15)); }
      for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; inner.push(at(Math.cos(t) * RC * 0.55, RB * 0.55 + Math.sin(t) * RC * 0.15, H * 0.72, 0.75)); }
      const m = [(ct[0] + cb[0]) / 2, (ct[1] + cb[1]) / 2];
      const ih = convexHull(inner.map(([x, y]) => [m[0] + (x - m[0]) * k, m[1] + (y - m[1]) * k]));
      ctx.beginPath(); ih.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath();
      ctx.fillStyle = css(skin.eye); ctx.fill(); ctx.lineWidth = 1.3 * lw; ctx.stroke();
    }
  }
}
// A cat's nose, as in the drawing, in place of a snake's nostrils: a rounded black pad, wide at the top and coming
// to a soft point at the tip of the snout, and a short line from it down the front of the snout to the lip.
function catNose(ctx, U, hr, lw, UT) {
  const l = U(0.98, 0.26), r = U(0.98, -0.26), t = U(1.38, 0), c = U(1.08, 0);
  ctx.beginPath(); ctx.moveTo(...l);
  ctx.quadraticCurveTo(...c, ...r);
  ctx.quadraticCurveTo(...U(1.26, -0.16), ...t);
  ctx.quadraticCurveTo(...U(1.26, 0.16), ...l);
  ctx.closePath(); ctx.fillStyle = INK; ctx.fill();
  ctx.beginPath(); ctx.moveTo(...t); ctx.lineTo(...U(1.4, 0, UT * 0.55)); ctx.strokeStyle = INK; ctx.lineWidth = 1.6 * lw; ctx.lineCap = 'round'; ctx.stroke();
}
// how much an ear's front face (normal forward along B, tilted 35° up) faces the camera at the bottom of the screen
const face = (ca, sa, B) => (sa * B[0] + ca * B[1]) * Math.cos(0.61) + Math.sin(0.61);
const norm2 = (v) => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
function convexHull(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// hr: the head's drawing radius; between() switches to the upper head's canvas and returns its context
function drawHead(ctx, p, hr, a, open, between) {
  const s = { x: 0, y: 0, a };
  const ca = Math.cos(a), sa = Math.sin(a);
  const lw = (hr / 16) * 0.65; // line widths, for a head of radius 16
  const UT = hr * 0.5, JT = hr * 0.6; // the upper head's and the lower jaw's side walls
  const U = (u, v, dz = 0) => upperAt(hr, ca, sa, open, u, v, dz);
  const Lw = (u, v, dz = 0) => [s.x + (ca * u - sa * v) * hr, s.y + (sa * u + ca * v) * hr + hr * 0.08 + dz];
  const smooth = (pts) => { ctx.beginPath(); for (let i = 0; i <= pts.length; i++) { const q = pts[i % pts.length], b = pts[(i + 1) % pts.length]; const m = [(q[0] + b[0]) / 2, (q[1] + b[1]) / 2]; i ? ctx.quadraticCurveTo(q[0], q[1], m[0], m[1]) : ctx.moveTo(m[0], m[1]); } ctx.closePath(); };
  const solid = (shape, F, t0, side, top, deco, even = false) => {
    const layers = 6, hgt = (u) => (even ? t0 : t0 * Math.max(0.4, Math.min(1, 1.15 - Math.max(0, u - 0.1) * 0.55)));
    const Fz = (u, v, k) => F(u, v, (hgt(u) * k) / layers);
    ctx.lineJoin = 'round'; ctx.lineWidth = 4.5 * lw; ctx.strokeStyle = INK;
    for (let k = layers; k >= 0; k--) { smooth(shape.map(([u, v]) => Fz(u, v, k))); ctx.stroke(); }
    for (let k = layers; k >= 1; k--) { smooth(shape.map(([u, v]) => Fz(u, v, k))); ctx.fillStyle = css(mul(side, 0.86 + 0.1 * (1 - k / layers))); ctx.fill(); }
    if (deco) deco();
    smooth(shape.map(([u, v]) => F(u, v, 0))); ctx.lineWidth = 2.4 * lw; ctx.stroke(); ctx.fillStyle = top; ctx.fill();
  };
  const tooth = (b1, b2, t) => { ctx.beginPath(); ctx.moveTo(...b1); ctx.lineTo(...t); ctx.lineTo(...b2); ctx.closePath(); ctx.fillStyle = '#fff8e8'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2 * lw; ctx.stroke(); };
  // lower jaw: a plain wall in the belly colour (no scales: they didn't sit right on it); its top is the mouth while open
  solid(JAW_OUTLINE, Lw, JT, p.belly, '#7a1024', null);
  smooth([[0, 0.25], [0.8, 0.15], [0.95, 0], [0.8, -0.15], [0, -0.25]].map(([u, v]) => Lw(u, v))); ctx.fillStyle = '#e0607a'; ctx.fill();
  for (const [u, v] of [[0.95, 0.4], [0.6, 0.6], [0.95, -0.4], [0.6, -0.6]]) tooth(Lw(u - 0.08, v), Lw(u + 0.08, v * 0.94), Lw(u, v * 0.9, -hr * 0.2));
  ctx = between();
  if (open > 0.02) { smooth([[0.1, 0.75], [0.8, 0.5], [1.2, 0.22], [1.3, 0], [1.2, -0.22], [0.8, -0.5], [0.1, -0.75]].map(([u, v]) => U(u, v, UT))); ctx.fillStyle = '#9c1830'; ctx.fill(); }
  for (const sd of [-1, 1]) tooth(U(0.88, sd * 0.42, UT * 0.75), U(1.05, sd * 0.3, UT * 0.75), U(0.95, sd * 0.37, UT * 0.75 + hr * 0.38));
  // upper head: side wall, then the two halves of the top
  const tiger = p.skin.pat === 'tiger';
  const poly = (pts, z = 0) => { ctx.beginPath(); pts.forEach(([u, v], i) => { const q = U(u, v, z); i ? ctx.lineTo(...q) : ctx.moveTo(...q); }); ctx.closePath(); ctx.fillStyle = INK; ctx.fill(); };
  solid(HEAD_OUTLINE, U, UT, mul(p.back, 0.82), css(p.back), tiger ? () => {
    // stripes down the side wall, from its top edge
    for (const [u0, v0] of [[-0.95, 0.88], [-0.5, 0.99], [0.45, 0.8], [-0.95, -0.88], [-0.5, -0.99], [0.45, -0.8]]) {
      ctx.beginPath(); ctx.moveTo(...U(u0 - 0.13, v0, 1)); ctx.lineTo(...U(u0 + 0.13, v0 * 0.98, 1)); ctx.lineTo(...U(u0 + 0.08, v0, UT * 0.85)); ctx.closePath(); ctx.fillStyle = INK; ctx.fill();
    }
  } : null, true);
  const L3 = norm([-0.35, 0.2, 0.9]);
  const shadeOf = (sd) => { const n = norm([-sa * sd * 0.55, ca * sd * 0.55, 1]), lam = Math.max(0, dot(n, L3)); return Math.min(1, 0.45 + 0.75 * lam * lam); };
  // the top: no lines on it, shaded across from one side to the other with a soft light along the ridge
  const a1 = U(0.1, 1), a2 = U(0.1, -1), g = ctx.createLinearGradient(a1[0], a1[1], a2[0], a2[1]);
  const s1 = shadeOf(1), s2 = shadeOf(-1), top = Math.min(1, Math.max(s1, s2) + 0.12);
  g.addColorStop(0, css(mul(p.back, s1 * 0.85))); g.addColorStop(0.3, css(mul(p.back, s1))); g.addColorStop(0.5, css(mul(p.back, top)));
  g.addColorStop(0.7, css(mul(p.back, s2))); g.addColorStop(1, css(mul(p.back, s2 * 0.85)));
  ctx.beginPath(); HEAD_RING.forEach(([u, v], k) => { const qq = U(u, v); k ? ctx.lineTo(...qq) : ctx.moveTo(...qq); }); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
  if (tiger) {
    // the drawing's face: blades coming in from the back of the head and from behind the eyes, a diamond between the
    // eyes, and a line from each eye toward the nose
    for (const sd of [-1, 1]) {
      poly([[-1.22, sd * 0.12], [-1.12, sd * 0.55], [-0.2, sd * 0.22]]);
      poly([[-1.0, sd * 0.68], [-0.7, sd * 0.95], [-0.35, sd * 0.45]]);
      poly([[0.5, sd * 0.66], [0.62, sd * 0.48], [1.15, sd * 0.26], [0.98, sd * 0.4]]);
    }
    poly([[-1.15, 0.16], [-0.35, 0], [-1.15, -0.16]]);
    poly([[0.22, 0], [0.55, 0.2], [0.9, 0], [0.55, -0.2]]);
  }
  // the eyes (the pupils are drawn live over them: see draw) and the nostrils; a Skin's eyes may be coloured, with
  // white at the back
  for (const sd of [-1, 1]) {
    const f = U(0.55, sd * 0.62), b = U(-0.25, sd * 0.86), o1 = U(0.12, sd * 0.45), o2 = U(0.2, sd * 1.12);
    ctx.beginPath(); ctx.moveTo(...b); ctx.quadraticCurveTo(...o1, ...f); ctx.quadraticCurveTo(...o2, ...b); ctx.closePath();
    ctx.fillStyle = '#fff6d8'; ctx.fill();
    if (p.skin.eye) {
      ctx.save(); ctx.clip();
      const c = U(0.22, sd * 0.74);
      ctx.beginPath(); ctx.ellipse(c[0], c[1], hr * 0.34, hr * 0.34, 0, 0, 7); ctx.fillStyle = css(p.skin.eye); ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(...b); ctx.quadraticCurveTo(...o1, ...f); ctx.quadraticCurveTo(...o2, ...b); ctx.closePath();
    }
    ctx.lineWidth = 2 * lw; ctx.strokeStyle = INK; ctx.stroke();
  }
  if (p.skin.ears) ears(ctx, U, hr, lw, ca, sa, p.skin);
  if (tiger) catNose(ctx, U, hr, lw, UT);
  else for (const sd of [-1, 1]) { const qq = U(1.12, sd * 0.15); ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(qq[0], qq[1], hr * 0.06, 0, 7); ctx.fill(); }
}

// ---- baking the heads: per Skin, one texture of DIRS × OPENS frames; each frame has four cells: the jaw's details,
// the jaw's tint, the upper head's details, the upper head's tint
// Between baked directions the picture is turned the rest of the way, which also tips its up-the-screen parts (the
// lift, the side walls) a little; with 32 directions that tip is too small to see (16 showed a slight jerk).
const DIRS = 32;
const OPENS = 4; // shut, then up to 0.7 open
const REF = 22; // the head's drawing radius in a frame, in pixels
const CELL = Math.ceil(REF * 5.6); // the frame spans ±2.8 head radii, room for an open mouth facing up
const COLS = 32; // 32 × 124 px = 3968 px wide, under the 4096 px a texture may be

function bakeHeads(skin) {
  const n = DIRS * OPENS * 4;
  const rows = Math.ceil(n / COLS);
  const atlas = document.createElement('canvas');
  atlas.width = COLS * CELL;
  atlas.height = rows * CELL;
  const ag = atlas.getContext('2d');
  const tmp = [0, 1, 2, 3].map(() => { const c = document.createElement('canvas'); c.width = c.height = CELL; return c; });
  const white = { skin, back: [255, 255, 255], belly: [255, 255, 255] };
  const black = { skin, back: [0, 0, 0], belly: [0, 0, 0] };
  const draw = (p, jawC, upC, a, open) => {
    for (const c of [jawC, upC]) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CELL, CELL); g.setTransform(1, 0, 0, 1, CELL / 2, CELL / 2); }
    drawHead(jawC.getContext('2d'), p, REF, a, open, () => upC.getContext('2d'));
  };
  let k = 0;
  const put = (c) => { ag.drawImage(c, (k % COLS) * CELL, Math.floor(k / COLS) * CELL); k++; };
  // the tint layer: where the white and black renders differ, grey (the white render) with that much opacity
  const split = (wC, kC) => {
    const W = wC.getContext('2d').getImageData(0, 0, CELL, CELL);
    const K = kC.getContext('2d').getImageData(0, 0, CELL, CELL);
    const out = new ImageData(CELL, CELL);
    for (let i = 0; i < W.data.length; i += 4) {
      const d = Math.max(W.data[i] - K.data[i], W.data[i + 1] - K.data[i + 1], W.data[i + 2] - K.data[i + 2]) / 255;
      const al = Math.max(0, Math.min(1, d / Math.max(1e-3, W.data[i] / 255))) * (W.data[i + 3] / 255);
      out.data[i] = W.data[i]; out.data[i + 1] = W.data[i + 1]; out.data[i + 2] = W.data[i + 2]; out.data[i + 3] = Math.round(al * 255);
    }
    const c = document.createElement('canvas'); c.width = c.height = CELL; c.getContext('2d').putImageData(out, 0, 0); return c;
  };
  for (let o = 0; o < OPENS; o++) {
    for (let di = 0; di < DIRS; di++) {
      const a = (di / DIRS) * Math.PI * 2;
      const open = (o / (OPENS - 1)) * 0.7;
      draw(white, tmp[0], tmp[1], a, open);
      draw(black, tmp[2], tmp[3], a, open);
      put(tmp[2]); // jaw details
      put(split(tmp[0], tmp[2])); // jaw tint
      put(tmp[3]); // upper details
      put(split(tmp[1], tmp[3])); // upper tint
    }
  }
  const base = Texture.from(atlas);
  const frames = [];
  for (let i = 0; i < n; i++) frames.push(new Texture({ source: base.source, frame: new Rectangle((i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL) }));
  return frames;
}

// the pupil: a slit ellipse 0.09 × 0.15 head radii with a glint, drawn on its own so it can move
let PUPIL_TEX = null;
function pupilTex() {
  if (PUPIL_TEX) return PUPIL_TEX;
  const c = document.createElement('canvas'); c.width = 36; c.height = 60;
  const g = c.getContext('2d');
  g.fillStyle = INK; g.beginPath(); g.ellipse(18, 30, 17, 29, 0, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(12, 20, 8, 0, 7); g.fill();
  return (PUPIL_TEX = Texture.from(c));
}

// The ?skin= testing aid (spec section 14): the Player's Snake wears that Skin.
const PLAYER_SKIN = new URLSearchParams(globalThis.location?.search ?? '').get('skin');

// ---- drawing Snakes. jawLayer: the layer every lower jaw goes in, under every body and under Food.
export function createSnakes3D({ jawLayer }) {
  const atlases = new Map(); // Skin and colour → body texture and colours
  const heads = new Map(); // Skin → baked head frames
  // the Skin a Snake wears: Plain, until Snakes can wear others
  const skinOf = (s) => {
    const name = s.skin ?? (s.isPlayer ? PLAYER_SKIN : null);
    return name && Object.hasOwn(SKINS, name) ? name : 'plain';
  };

  function view() {
    const c = new Container();
    const geo = () => { const g = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array(6) }); g.batchMode = 'no-batch'; return g; };
    const body = new Mesh({ geometry: geo(), texture: Texture.WHITE });
    const neck = new Mesh({ geometry: geo(), texture: Texture.WHITE });
    const sp = () => { const s = new Sprite(); s.anchor.set(0.5); return s; };
    const jawD = sp(), jawT = sp(), upD = sp(), upT = sp();
    // the lower jaw goes in a layer under every Snake's body, so a big Snake's jaw goes under the Snake it Bites
    const jaw = new Container();
    jaw.addChild(jawD, jawT);
    jawLayer.addChild(jaw);
    const pupils = [0, 1].map(() => { const s = new Sprite(pupilTex()); s.anchor.set(0.5); return s; });
    c.addChild(body, neck, upD, upT, ...pupils);
    // near: how far the mouth has gone toward open, 0..1; open: how open it's drawn; ha: the angle the head is drawn at
    return { c, jaw, body, neck, jawD, jawT, upD, upT, pupils, near: 0, open: 0, ha: null, look: '', bufs: [mkBuf(), mkBuf()] };
  }

  // The chomp (spec 8.2): while `want` (something is within the lead), the mouth opens over MOUTH_OPEN seconds and
  // stays open; once not, it shuts over MOUTH_SHUT seconds. Run every frame, on screen or not, so a mouth that comes
  // on screen is already where it should be.
  function step(v, want, dt) {
    v.near = Math.max(0, Math.min(1, v.near + (want ? dt / MOUTH_OPEN : -dt / MOUTH_SHUT)));
    v.open = Math.sin((v.near * Math.PI) / 2);
  }

  // a view handed to another Snake starts afresh, its mouth shut
  function reset(v) {
    v.near = 0;
    v.open = 0;
    v.ha = null;
    v.jaw.visible = false;
  }

  const pts = [];
  const at = [0, 0];
  function draw(v, s, dt) {
    const name = skinOf(s);
    const skin = SKINS[name];
    if (!heads.has(name)) heads.set(name, bakeHeads(skin));
    const frames = heads.get(name);
    const look = `${name}:${s.color}`;
    if (v.look !== look) {
      v.look = look;
      if (!atlases.has(look)) { const cols = skin.colors(s.color); atlases.set(look, { tex: makeAtlas(skin, cols.back, cols.belly), cols }); }
      const A = atlases.get(look);
      v.body.texture = A.tex;
      v.neck.texture = A.tex;
      v.jawT.tint = (A.cols.belly[0] << 16) | (A.cols.belly[1] << 8) | (A.cols.belly[2] | 0);
      v.upT.tint = (A.cols.back[0] << 16) | (A.cols.back[1] << 8) | (A.cols.back[2] | 0);
      v.cols = A.cols;
    }
    // points along the drawn body, from the head back
    const r = s.r;
    const hr = headRadius(s);
    const len = bodyLength(s.L);
    const stepD = Math.max(3, r * 0.42);
    let n = 0;
    for (let d = hr * 0.7; d <= len; d += stepD) {
      slitherPoint(s, d, at);
      const p = pts[n] ?? (pts[n] = { x: 0, y: 0, tx: 1, ty: 0, d: 0, r: 0 });
      p.x = at[0]; p.y = at[1]; p.d = d; p.r = r * taperAt(s, d);
      n++;
    }
    roundCorners(pts, n, r, stepD);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1;
      pts[i].tx = dx / l; pts[i].ty = dy / l;
    }
    if (n === 0) { pts[0] = { x: s.x, y: s.y, tx: Math.cos(s.angle), ty: Math.sin(s.angle), d: 0, r }; n = 1; }
    buildBody(v, pts, n, r, stepD, hr);
    // a Snake crossing itself: its jaw goes over its own body (in its own container, under the neck) while the head
    // is over it; otherwise in the layer under every body, so it goes under the Snake it Bites and under Food
    {
      const reach = hr * 1.3 + r, far = hr * 3;
      let over = false;
      for (let i = 0; i < n && !over; i++) {
        const p = pts[i];
        if (p.d > far && (p.x - s.x) ** 2 + (p.y - s.y) ** 2 < reach * reach) over = true;
      }
      const home = over ? v.c : jawLayer;
      if (v.jaw.parent !== home) {
        if (over) v.c.addChildAt(v.jaw, v.c.getChildIndex(v.body) + 1); else jawLayer.addChild(v.jaw);
      }
    }
    v.jaw.visible = true;
    // the head swings round to a sudden new heading (a Bounce) over a few frames instead of in one; ordinary
    // steering, a little at a time, it follows exactly
    if (v.ha == null) v.ha = s.angle;
    const turn = Math.atan2(Math.sin(s.angle - v.ha), Math.cos(s.angle - v.ha));
    const ease = Math.max(0, Math.min(1, (Math.abs(turn) - 0.1) / 0.4));
    v.ha = ease > 0 ? v.ha + turn * Math.min(1, dt / (0.05 * ease)) : s.angle;
    // the head: the nearest baked direction, turned the rest of the way; the nearest mouth opening
    const a = ((v.ha % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const di = Math.round((a / (Math.PI * 2)) * DIRS) % DIRS;
    const off = a - (di / DIRS) * Math.PI * 2;
    const rest = Math.atan2(Math.sin(off), Math.cos(off)); // the shortest way round, so 355° turns -5°, not 355°
    const o = Math.min(OPENS - 1, Math.round(v.open * (OPENS - 1)));
    const f = (o * DIRS + di) * 4;
    const size = (CELL * (hr * 1.2)) / REF;
    const parts = [v.jawD, v.jawT, v.upD, v.upT];
    for (let k = 0; k < 4; k++) {
      const spr = parts[k];
      spr.texture = frames[f + k];
      spr.position.set(s.x, s.y);
      spr.rotation = rest; // the rest of the way to the true angle (at most half a step: 5.6° with 32 directions), so the head turns smoothly
      spr.width = spr.height = size;
    }
    // the pupils: placed on the baked head's eyes (same direction and opening as the frame), turned and scaled the
    // same way, and moved toward where the Snake wants to go
    const ab = (di / DIRS) * Math.PI * 2, cb = Math.cos(ab), sb = Math.sin(ab), ob = (o / (OPENS - 1)) * 0.7;
    const kk = (hr * 1.2) / REF, cr = Math.cos(rest), sr = Math.sin(rest);
    const wa = s.wantAngle ?? s.angle, rel = Math.atan2(Math.sin(wa - v.ha), Math.cos(wa - v.ha));
    const lu = PUPIL_U + LOOK_U * Math.cos(rel), lv = LOOK_V * Math.sin(rel);
    for (let k = 0; k < 2; k++) {
      const [px, py] = upperAt(REF, cb, sb, ob, lu, (k ? 1 : -1) * PUPIL_V + lv);
      const pp = v.pupils[k];
      pp.position.set(s.x + (px * cr - py * sr) * kk, s.y + (px * sr + py * cr) * kk);
      pp.rotation = ab + rest;
      pp.width = REF * 0.18 * kk;
      pp.height = REF * 0.3 * kk;
    }
  }

  return { view, draw, step, reset };
}

// Sharp corners in the trail (a Bounce turns the head at once) drawn as curves: points within about a body width
// of a corner are pulled toward their neighbours' middle a few times. Drawing only; the trail is unchanged.
const nearCorner = [];
function roundCorners(pts, n, r, stepD) {
  const W = Math.max(2, Math.ceil((r * 1.6) / stepD));
  let any = false;
  for (let i = 0; i < n; i++) nearCorner[i] = 0;
  // measured two points either side, so a corner that falls between two points (it slides along as the Snake
  // moves) is still found every frame; found on one frame and missed on the next, the body flickered
  for (let i = 1; i < n - 1; i++) {
    const a = pts[Math.max(0, i - 2)], b = pts[i], c = pts[Math.min(n - 1, i + 2)];
    const x1 = b.x - a.x, y1 = b.y - a.y, x2 = c.x - b.x, y2 = c.y - b.y;
    if (x1 * x2 + y1 * y2 < 0.87 * Math.hypot(x1, y1) * Math.hypot(x2, y2)) { // a turn of 30° or more
      for (let j = Math.max(1, i - W); j <= Math.min(n - 2, i + W); j++) nearCorner[j] = 1;
      any = true;
    }
  }
  if (!any) return;
  for (let it = 0; it < 8; it++) {
    for (let i = 1; i < n - 1; i++) {
      if (!nearCorner[i]) continue;
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      b.x += ((a.x + c.x) / 2 - b.x) * 0.6;
      b.y += ((a.y + c.y) / 2 - b.y) * 0.6;
    }
  }
}

// ---- mesh building
function mkBuf() { return { P: new Float32Array(0), UV: new Float32Array(0), IX: new Uint32Array(0), nv: 0, ni: 0 }; }
let B = null;
function room(quads) {
  const needV = (B.nv + quads * 4) * 2, needI = B.ni + quads * 6;
  if (needV > B.P.length) { const p = new Float32Array((needV * 1.5) | 0), u = new Float32Array((needV * 1.5) | 0); p.set(B.P); u.set(B.UV); B.P = p; B.UV = u; }
  if (needI > B.IX.length) { const ix = new Uint32Array((needI * 1.5) | 0); ix.set(B.IX); B.IX = ix; }
}
function strip(pts, i0, i1, dyK, k, extra, row, along, dx = 0) {
  if (i1 <= i0) return;
  room(i1 - i0);
  const { P, UV, IX } = B;
  const v0 = (row[0] + 0.5) / AH, v1 = (row[1] - 0.5) / AH, mid = (row[0] + row[1]) / 2 / AH;
  for (let i = i1; i > i0; i--) {
    const a = pts[i], b = pts[i - 1];
    const u0 = along ? ((((b.d % PERIOD) + PERIOD) % PERIOD) * TPX) / AW : 0.5, u1 = along ? u0 + ((a.d - b.d) * TPX) / AW : 0.5;
    const ha = (a.r * 2 * k + extra) / 2, hb = (b.r * 2 * k + extra) / 2;
    const ax = a.x + dx * a.r, ay = a.y + dyK * a.r, bx = b.x + dx * b.r, by = b.y + dyK * b.r;
    const o = B.nv * 2, nv = B.nv;
    P[o] = bx - b.ty * hb; P[o + 1] = by + b.tx * hb; P[o + 2] = bx + b.ty * hb; P[o + 3] = by - b.tx * hb;
    P[o + 4] = ax + a.ty * ha; P[o + 5] = ay - a.tx * ha; P[o + 6] = ax - a.ty * ha; P[o + 7] = ay + a.tx * ha;
    UV[o] = u0; UV[o + 1] = along ? v0 : mid; UV[o + 2] = u0; UV[o + 3] = along ? v1 : mid;
    UV[o + 4] = u1; UV[o + 5] = along ? v1 : mid; UV[o + 6] = u1; UV[o + 7] = along ? v0 : mid;
    IX[B.ni] = nv; IX[B.ni + 1] = nv + 1; IX[B.ni + 2] = nv + 2; IX[B.ni + 3] = nv; IX[B.ni + 4] = nv + 2; IX[B.ni + 5] = nv + 3;
    B.nv += 4; B.ni += 6;
  }
}
function cap(p, dyK, k, extra, row, dx = 0, u = 0.5, fwd = false) {
  const N = 8, h = (p.r * 2 * k + extra) / 2, cx = p.x + dx * p.r, cy = p.y + dyK * p.r, base = fwd ? Math.atan2(p.ty, p.tx) : Math.atan2(-p.ty, -p.tx), v = (row[0] + row[1]) / 2 / AH;
  room(N);
  const { P, UV, IX } = B;
  for (let j = 0; j < N; j++) {
    const a0 = base - Math.PI / 2 + (Math.PI * j) / N, a1 = base - Math.PI / 2 + (Math.PI * (j + 1)) / N, o = B.nv * 2, nv = B.nv;
    P[o] = cx; P[o + 1] = cy; P[o + 2] = cx + Math.cos(a0) * h; P[o + 3] = cy + Math.sin(a0) * h;
    P[o + 4] = cx + Math.cos(a1) * h; P[o + 5] = cy + Math.sin(a1) * h; P[o + 6] = cx; P[o + 7] = cy;
    for (let q = 0; q < 8; q += 2) { UV[o + q] = u; UV[o + q + 1] = v; }
    IX[B.ni] = nv; IX[B.ni + 1] = nv + 1; IX[B.ni + 2] = nv + 2; IX[B.ni + 3] = nv; IX[B.ni + 4] = nv + 2; IX[B.ni + 5] = nv + 3;
    B.nv += 4; B.ni += 6;
  }
}
// a round joint at each sharp bend in pts[i0..i1] (a Bounce can kink the body), so the strips' square corners don't show
const uOf = (p) => ((((p.d % PERIOD) + PERIOD) % PERIOD) * TPX + 1) / AW;
// Only the wedge on the outside of the bend, between the two pieces' sides: a whole round cap there reached back
// across the body behind it, and its outline showed as a black crescent over that body.
function joints(pts, i0, i1, dyK, k, extra, row, along) {
  for (let i = Math.max(1, i0); i <= Math.min(i1, pts.length - 2); i++) {
    const p = pts[i];
    if (!p.sharp) continue;
    const a = pts[i - 1], c = pts[i + 1];
    if (!c) continue;
    const x1 = p.x - a.x, y1 = p.y - a.y, x2 = c.x - p.x, y2 = c.y - p.y;
    const side = x1 * y2 - y1 * x2 > 0 ? -1 : 1; // the outside of the bend
    const t1 = Math.atan2(y1, x1) + (side * Math.PI) / 2;
    const sweep = Math.atan2(Math.sin(Math.atan2(y2, x2) - Math.atan2(y1, x1)), Math.cos(Math.atan2(y2, x2) - Math.atan2(y1, x1)));
    wedge(p, dyK, k, extra, row, along ? uOf(p) : 0.5, t1, sweep);
  }
}
function wedge(p, dyK, k, extra, row, u, t1, sweep) {
  const N = Math.max(2, Math.ceil(Math.abs(sweep) / 0.3)), h = (p.r * 2 * k + extra) / 2, cx = p.x, cy = p.y + dyK * p.r, v = (row[0] + row[1]) / 2 / AH;
  room(N);
  const { P, UV, IX } = B;
  for (let j = 0; j < N; j++) {
    const a0 = t1 + (sweep * j) / N, a1 = t1 + (sweep * (j + 1)) / N, o = B.nv * 2, nv = B.nv;
    P[o] = cx; P[o + 1] = cy; P[o + 2] = cx + Math.cos(a0) * h; P[o + 3] = cy + Math.sin(a0) * h;
    P[o + 4] = cx + Math.cos(a1) * h; P[o + 5] = cy + Math.sin(a1) * h; P[o + 6] = cx; P[o + 7] = cy;
    for (let q = 0; q < 8; q += 2) { UV[o + q] = u; UV[o + q + 1] = v; }
    IX[B.ni] = nv; IX[B.ni + 1] = nv + 1; IX[B.ni + 2] = nv + 2; IX[B.ni + 3] = nv; IX[B.ni + 4] = nv + 2; IX[B.ni + 5] = nv + 3;
    B.nv += 4; B.ni += 6;
  }
}
function upload(mesh) {
  const g = mesh.geometry;
  B.IX.fill(0, B.ni);
  if (g.positions !== B.P) { g.positions = B.P; g.uvs = B.UV; } else { g.getAttribute('aPosition').buffer.update(); g.getAttribute('aUV').buffer.update(); }
  if (g.indices !== B.IX) g.indices = B.IX; else g.indexBuffer.update();
}
function buildBody(v, pts, n, r, stepD, hr) {
  const last = n - 1, tail = pts[last];
  B = v.bufs[0]; B.nv = 0; B.ni = 0;
  // the shadow starts behind the head: the lower jaw is in a layer under every body, so a shadow reaching up to
  // the head fell on the Snake's own jaw (darkest on a big Snake, whose shadow is far below it)
  let s0 = 0;
  while (s0 < last && pts[s0].d < hr * 1.4) s0++;
  if (s0 < last) {
    strip(pts, s0, last, 0.75, 1, 0, ROW.shadow, false, 0.35); cap(tail, 0.75, 1, 0, ROW.shadow, 0.35);
    cap(pts[s0], 0.75, 1, 0, ROW.shadow, 0.35, 0.5, true);
  }
  // pieces from the tail to the head, each with all its layers; fills repaint a stretch of the piece before it
  const CH = Math.max(3, Math.round((r * 3) / stepD));
  const OV = Math.ceil((r * 2 + 10) / stepD);
  const OVB = Math.max(1, OV - Math.ceil((r * (LIFT + DROP)) / stepD) - 2);
  // sharp bends: where the body turns more than about 20° from one point to the next
  for (let i = 1; i < last; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const x1 = b.x - a.x, y1 = b.y - a.y, x2 = c.x - b.x, y2 = c.y - b.y;
    b.sharp = x1 * x2 + y1 * y2 < 0.94 * Math.hypot(x1, y1) * Math.hypot(x2, y2);
  }
  pts[0].sharp = pts[last].sharp = false;
  const piece = (start, end) => {
    const fillEnd = Math.min(last, end + OV), bellyEnd = Math.min(last, end + OVB);
    strip(pts, start, end, DROP, 0.9, OUT, ROW.ink, false); strip(pts, start, end, -LIFT, 1, OUT, ROW.ink, false);
    joints(pts, start, end, DROP, 0.9, OUT, ROW.ink, false); joints(pts, start, end, -LIFT, 1, OUT, ROW.ink, false);
    if (end === last) { cap(tail, DROP, 0.9, OUT, ROW.ink); cap(tail, -LIFT, 1, OUT, ROW.ink); }
    strip(pts, start, bellyEnd, DROP, 0.9, 0, ROW.belly, true);
    joints(pts, start, bellyEnd, DROP, 0.9, 0, ROW.belly, true);
    if (end === last) cap(tail, DROP, 0.9, 0, ROW.belly);
    strip(pts, start, fillEnd, -LIFT, 1, EDGE, ROW.ink, false);
    joints(pts, start, fillEnd, -LIFT, 1, EDGE, ROW.ink, false);
    if (end === last) cap(tail, -LIFT, 1, EDGE, ROW.ink);
    strip(pts, start, fillEnd, -LIFT, 1, 0, ROW.skin, true);
    joints(pts, start, fillEnd, -LIFT, 1, 0, ROW.skin, true);
    if (end === last) cap(tail, -LIFT, 1, 0, ROW.skin, 0, ((((tail.d % PERIOD) + PERIOD) % PERIOD) * TPX + 1) / AW); // the back's own round end, over the edge line's
  };
  const NE = Math.min(last, Math.ceil((r * 3) / stepD));
  for (let end = last; end > NE; end -= CH) piece(Math.max(NE, end - CH), end);
  upload(v.body);
  B = v.bufs[1]; B.nv = 0; B.ni = 0;
  piece(0, NE);
  upload(v.neck);
}
