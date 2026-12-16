// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE (issue 186, "Does the 3D look hold 60 fps on the iPad Air?"): Snakes drawn in 3D, as decided on map 188.
// Throwaway: it answers the frame-rate question and is not meant to merge as it is.
//
// - The ground stays flat; each Snake is drawn as if seen at an angle: the back lifted up the screen, the belly
//   dropped below it, an ink outline and a soft shadow on the floor.
// - A Skin says how a Snake looks. Plain takes the Snake's own colour: today's 34-unit bands on the back, a belly
//   of the colour mixed with white, with thin scales. Tiger (?skin=tiger) has colours of its own, to show a second
//   Skin is just data.
// - The body is one mesh per Snake from one small texture per Skin and colour, built from tail to head so where a
//   Snake crosses itself the part nearer the head goes over. The neck is a second mesh, so the lower jaw goes under
//   it and the upper head over it.
// - The head is baked once per Skin into one texture: 16 directions × 4 mouth openings, each part (lower jaw,
//   upper head) as an ink-and-details picture plus a grey picture tinted with the Skin's colour, so any colour
//   costs nothing more.

import { Container, Mesh, MeshGeometry, Sprite, Texture, Rectangle } from 'pixi.js';
import { slitherPoint, taperAt } from './slither.js';
import { bodyLength, headRadius } from '../logic/rules.js';

const INK = '#17100e';
const LIFT = 0.3; // the back, up the screen, × radius
const DROP = 0.42; // the belly, down the screen, × radius
const OUT = 4.5; // the outline, both sides together, in units (a little thinner than the prototype's 6)
const EDGE = 3.3; // the line between back and belly

const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mul = (c, k) => c.map((v) => v * k);
const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const css = (c, a = 1) => `rgba(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')},${a})`;
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// ---- Skins: how a Snake looks. `colors` gives the back and belly from the Snake's colour (or the Skin's own).
export const SKINS = {
  plain: { pat: 'bands', colors: (c) => { const back = rgb(c); return { back, belly: mixc(back, [255, 255, 255], 0.45) }; } },
  tiger: { pat: 'tiger', colors: () => ({ back: [214, 34, 30], belly: [242, 160, 40] }) },
};

// ---- the body's texture: the back's pattern (two repeats, along the body), the belly with its scales, solid ink
// and the shadow
const PERIOD = 136; // units per repeat: two pairs of 34-unit bands
const TPX = 2; // texture pixels per unit along the body
const TH = 32; // the back's rows across the body
const AW = PERIOD * TPX * 2;
const ROW = { skin: [0, TH], belly: [TH, TH + 16], ink: [TH + 16, TH + 20], shadow: [TH + 20, TH + 24] };
const AH = TH + 24;
const SCALE_GAP = 6; // units between the belly's scale lines

function makeAtlas(skin, back, belly) {
  const c = document.createElement('canvas');
  c.width = AW;
  c.height = AH;
  const g = c.getContext('2d');
  const img = g.createImageData(AW, TH);
  const light = mixc(back, [255, 255, 255], 0.28);
  for (let x = 0; x < AW; x++) {
    for (let y = 0; y < TH; y++) {
      const d = (x / TPX) % PERIOD;
      const v = ((y + 0.5) / TH) * 2 - 1;
      const a = Math.abs(v);
      let col = back;
      if (skin.pat === 'bands') col = Math.floor(d / 34) % 2 ? light : back;
      else if (skin.pat === 'tiger') {
        const side = v >= 0 ? 0 : 9.5;
        const xx = ((((d + side + a * 14) % PERIOD) + PERIOD) % PERIOD) / 17;
        const idx = Math.floor(xx);
        const ph = xx - idx;
        const R = rand(idx * 31 + (v >= 0 ? 7 : 3));
        R();
        const w = 0.5 + R() * 0.3;
        const reach = 0.02 + R() * 0.3;
        if (ph < w * Math.max(0, (a - reach) / (1 - reach)) ** 0.7 + (a > 0.9 ? 0.1 : 0)) col = [23, 16, 14];
      }
      col = mul(col, 1 - 0.22 * a ** 3);
      if (v > -0.65 && v < -0.15) col = mixc(col, [255, 255, 255], 0.12); // a soft highlight along the top
      const i = (y * AW + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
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

// ---- the head (the prototype's split head, drawn at the origin facing angle a, mouth open 0..1)
const HEAD_OUTLINE = [[-1.1, 0.82], [-0.4, 1.0], [0.2, 0.95], [0.8, 0.62], [1.25, 0.3], [1.42, 0], [1.25, -0.3], [0.8, -0.62], [0.2, -0.95], [-0.4, -1.0], [-1.1, -0.82], [-1.25, 0]];
const JAW_OUTLINE = [[-0.75, 0.72], [0.2, 0.78], [0.9, 0.5], [1.3, 0.22], [1.38, 0], [1.3, -0.22], [0.9, -0.5], [0.2, -0.78], [-0.75, -0.72], [-0.9, 0]];
function chaikin(pts, n) { for (let it = 0; it < n; it++) { const o = []; for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } pts = o; } return pts; }
const HEAD_RING = chaikin(HEAD_OUTLINE, 3);

// hr: the head's drawing radius; between() switches to the upper head's canvas and returns its context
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

function drawHead(ctx, p, hr, a, open, between, ink = INK_OPTS.a) {
  const s = { x: 0, y: 0, a };
  const ca = Math.cos(a), sa = Math.sin(a);
  const lw = (hr / 16) * ink.k; // line widths were in units for a head of about 16
  const inner = ink.shade ? css(mul(p.back, ink.shade)) : INK; // the ridge, brows and halves' lines
  const HINGE = -0.55, th = open * 0.62, bob = -open * 0.12 * hr, UT = hr * 0.5, JT = hr * 0.6, RID = hr * 0.5;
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
  const marks = p.pat === 'tiger';
  // lower jaw: a plain wall in the belly colour (no scales: they didn't sit right on it); its top is the mouth while open
  solid(JAW_OUTLINE, Lw, JT, p.belly, '#7a1024', null);
  smooth([[0, 0.25], [0.8, 0.15], [0.95, 0], [0.8, -0.15], [0, -0.25]].map(([u, v]) => Lw(u, v))); ctx.fillStyle = '#e0607a'; ctx.fill();
  for (const [u, v] of [[0.95, 0.4], [0.6, 0.6], [0.95, -0.4], [0.6, -0.6]]) tooth(Lw(u - 0.08, v), Lw(u + 0.08, v * 0.94), Lw(u, v * 0.9, -hr * 0.2));
  ctx = between();
  if (open > 0.02) { smooth([[0.1, 0.75], [0.8, 0.5], [1.2, 0.22], [1.3, 0], [1.2, -0.22], [0.8, -0.5], [0.1, -0.75]].map(([u, v]) => U(u, v, UT))); ctx.fillStyle = '#9c1830'; ctx.fill(); }
  for (const sd of [-1, 1]) tooth(U(0.88, sd * 0.42, UT * 0.75), U(1.05, sd * 0.3, UT * 0.75), U(0.95, sd * 0.37, UT * 0.75 + hr * 0.38));
  // upper head: side wall, then the two halves of the top
  solid(HEAD_OUTLINE, U, UT, mul(p.back, 0.82), css(p.back), marks ? () => {
    for (const [u0, v0] of [[-0.75, 0.9], [-0.3, 1.0], [-0.75, -0.9], [-0.3, -1.0]]) { ctx.beginPath(); ctx.moveTo(...U(u0 - 0.1, v0, 1)); ctx.lineTo(...U(u0 + 0.12, v0 * 0.98, 1)); ctx.lineTo(...U(u0 + 0.02, v0, UT * 0.85)); ctx.closePath(); ctx.fillStyle = INK; ctx.fill(); }
  } : null, true);
  const L3 = norm([-0.35, 0.2, 0.9]);
  const shadeOf = (sd) => { const n = norm([-sa * sd * 0.55, ca * sd * 0.55, 1]), lam = Math.max(0, dot(n, L3)); return Math.min(1, 0.45 + 0.75 * lam * lam); };
  if (ink.smooth) {
    // one top, shaded across from one side to the other with a soft light along the ridge, and no lines on it
    const a1 = U(0.1, 1), a2 = U(0.1, -1), g = ctx.createLinearGradient(a1[0], a1[1], a2[0], a2[1]);
    const s1 = shadeOf(1), s2 = shadeOf(-1), top = Math.min(1, Math.max(s1, s2) + 0.12);
    g.addColorStop(0, css(mul(p.back, s1 * 0.85))); g.addColorStop(0.3, css(mul(p.back, s1))); g.addColorStop(0.5, css(mul(p.back, top)));
    g.addColorStop(0.7, css(mul(p.back, s2))); g.addColorStop(1, css(mul(p.back, s2 * 0.85)));
    ctx.beginPath(); HEAD_RING.forEach(([u, v], k) => { const qq = U(u, v); k ? ctx.lineTo(...qq) : ctx.moveTo(...qq); }); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
  } else for (const sd of [1, -1]) {
    const side = HEAD_RING.filter(([, v]) => v * sd > 0.0001);
    const pts = [[-1.25, 0], ...(sd > 0 ? side : side.reverse()), [1.42, 0]];
    const n = norm([-sa * sd * 0.55, ca * sd * 0.55, 1]), lam = Math.max(0, dot(n, L3));
    ctx.beginPath(); pts.forEach(([u, v], k) => { const qq = U(u, v); k ? ctx.lineTo(...qq) : ctx.moveTo(...qq); }); ctx.closePath();
    ctx.fillStyle = css(mul(p.back, Math.min(1, 0.45 + 0.75 * lam * lam))); ctx.fill();
    if (!ink.noTop) { ctx.lineWidth = 2.4 * lw; ctx.strokeStyle = inner; ctx.stroke(); }
  }
  if (!ink.noTop) { ctx.beginPath(); ctx.moveTo(...U(-1.2, 0)); ctx.lineTo(...U(1.38, 0)); ctx.strokeStyle = inner; ctx.lineWidth = 2 * lw; ctx.stroke(); }
  const poly = (pts, fill) => { ctx.beginPath(); pts.forEach(([u, v], i) => { const qq = U(u, v); i ? ctx.lineTo(...qq) : ctx.moveTo(...qq); }); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
  if (marks) for (const sd of [-1, 1]) { poly([[-1.1, sd * 0.5], [-0.65, sd * 0.62], [-0.3, sd * 0.4], [-0.75, sd * 0.42]], INK); poly([[0.45, sd * 0.25], [0.85, sd * 0.32], [1.0, sd * 0.2], [0.7, sd * 0.15]], INK); }
  for (const sd of [-1, 1]) {
    const f = U(0.55, sd * 0.62), b = U(-0.25, sd * 0.86), o1 = U(0.12, sd * 0.45), o2 = U(0.2, sd * 1.12);
    ctx.beginPath(); ctx.moveTo(...b); ctx.quadraticCurveTo(...o1, ...f); ctx.quadraticCurveTo(...o2, ...b); ctx.closePath();
    ctx.fillStyle = '#fff6d8'; ctx.fill(); ctx.lineWidth = 2 * lw; ctx.strokeStyle = INK; ctx.stroke();
    // the pupil (a slit, with a glint) is drawn live over the baked head, so it can look where the Snake wants to go
    const w1 = U(-0.35, sd * 0.78), w2 = U(0.1, sd * 0.62), w3 = U(0.6, sd * 0.5); if (!ink.noBrow) { ctx.strokeStyle = inner; ctx.lineWidth = 2.6 * lw; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(...w1); ctx.quadraticCurveTo(...w2, ...w3); ctx.stroke(); }
  }
  for (const sd of [-1, 1]) { const qq = U(1.12, sd * 0.15); ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(qq[0], qq[1], hr * 0.06, 0, 7); ctx.fill(); }
}

// PROTOTYPE: the head's lines, ?ink=a (as first built), b (lighter), c (thin, near the body's), d (lighter, with
// the inner lines in a dark shade of the Snake's colour)
export const INK_OPTS = {
  a: { k: 1 }, b: { k: 0.65 }, c: { k: 0.45 }, d: { k: 0.65, shade: 0.4 },
  e: { k: 0.65, shade: 0.4, noTop: true }, // no lines on top: the two halves' shading gives the shape
  f: { k: 0.65, shade: 0.4, noTop: true, noBrow: true }, // and no brows
  g: { k: 0.65, shade: 0.4, noTop: true, noBrow: true, smooth: true }, // one top shaded smoothly across, lit along the ridge
};

// ---- baking the heads: per Skin, one texture of DIRS × OPENS frames; each frame has four cells: the jaw's details,
// the jaw's tint, the upper head's details, the upper head's tint
// PROTOTYPE: ?dirs=16|32|48|64 (default 32). Between baked directions the picture is turned the rest of the way,
// which also tips its up-the-screen parts (the lift, the side walls) a little; more directions keep that tip small.
const DIRS = (() => { const d = Number(new URLSearchParams(globalThis.location?.search ?? '').get('dirs')); return [16, 32, 48, 64].includes(d) ? d : 32; })();
const OPENS = 4; // shut, then up to 0.7 open (the prototype's widest)
const REF = 22; // the head's drawing radius in a frame, in pixels
const CELL = Math.ceil(REF * 5.6); // the frame spans ±2.8 head radii, room for an open mouth facing up
const COLS = 32; // 32 × 124 px = 3968 px wide; 64 directions make it 3968 × 3968, under the 4096 limit

function bakeHeads(skin, ink) {
  const n = DIRS * OPENS * 4;
  const rows = Math.ceil(n / COLS);
  const atlas = document.createElement('canvas');
  atlas.width = COLS * CELL;
  atlas.height = rows * CELL;
  const ag = atlas.getContext('2d');
  const tmp = [0, 1, 2, 3].map(() => { const c = document.createElement('canvas'); c.width = c.height = CELL; return c; });
  const white = { pat: skin.pat, back: [255, 255, 255], belly: [255, 255, 255] };
  const black = { pat: skin.pat, back: [0, 0, 0], belly: [0, 0, 0] };
  const draw = (p, jawC, upC, a, open) => {
    for (const c of [jawC, upC]) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CELL, CELL); g.setTransform(1, 0, 0, 1, CELL / 2, CELL / 2); }
    drawHead(jawC.getContext('2d'), p, REF, a, open, () => upC.getContext('2d'), ink);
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

// ---- one Snake's drawing
export function createSnake3D(skinName, { jawLayer, ink = 'g' } = {}) {
  const inkOpt = Object.hasOwn(INK_OPTS, ink) ? INK_OPTS[ink] : INK_OPTS.g;
  const skin = Object.hasOwn(SKINS, skinName) ? SKINS[skinName] : SKINS.plain;
  const atlases = new Map(); // colour → body texture
  let heads = null;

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
    if (jawLayer) jawLayer.addChild(jaw); else c.addChild(jaw);
    const pupils = [0, 1].map(() => { const s = new Sprite(pupilTex()); s.anchor.set(0.5); return s; });
    c.addChild(body, neck, upD, upT, ...pupils);
    return { c, jaw, body, neck, jawD, jawT, upD, upT, pupils, chompT: 1, near: 0, want: false, open: 0, color: -1, bufs: [mkBuf(), mkBuf()] };
  }

  // the chomp: open over 0.16 s, hold, snap shut
  function chomp(v) { if (v.chompT > 0.5) v.chompT = 0; }
  // v.want: Food is being pulled toward the mouth, so it opens (over 0.16 s) and stays open while Food keeps coming
  function stepChomp(v, dt) {
    v.chompT = Math.min(1, v.chompT + dt / 0.36);
    v.near = Math.max(0, Math.min(1, v.near + (v.want ? dt / 0.16 : -dt / 0.1)));
    const x = v.chompT;
    const c = x < 0.45 ? Math.sin(((x / 0.45) * Math.PI) / 2) : x < 0.6 ? 1 : Math.max(0, 1 - (x - 0.6) / 0.15);
    v.open = Math.max(c, Math.sin((v.near * Math.PI) / 2));
  }

  const pts = [];
  const at = [0, 0];
  function draw(v, s, dt) {
    if (!heads) heads = bakeHeads(skin, inkOpt);
    if (v.color !== s.color) {
      v.color = s.color;
      if (!atlases.has(s.color)) { const cols = skin.colors(s.color); atlases.set(s.color, { tex: makeAtlas(skin, cols.back, cols.belly), cols }); }
      const A = atlases.get(s.color);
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
    if (jawLayer) {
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
      spr.texture = heads[f + k];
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

  return { view, draw, chomp, step: stepChomp };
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

// ---- mesh building (as the prototype)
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
