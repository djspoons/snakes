// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Snakes drawn as solid 3D models (spec 8.2, 11): every Snake is the same model, wearing the Plain Skin (from its
// folder, skins/plain/, by way of skin-folders.js) in its own colour; with
// ?skin= the Player's wears a hidden one, Tiger or Wolf. The floor stays flat, seen from straight above; a point at a
// height h above it is drawn K × h up the screen.
//
// - The body is a tube built on the GPU by instancing: one instance per stretch between two points along the drawn
//   body. The CPU writes 8 numbers per point: where, how high, how wide, how far from the head, which way, how lifted.
// - The head is one model, sent to the GPU once and shared by every Snake. The vertex shader turns it to the
//   heading, turns the upper head open on the hinge at its back, tips it with the neck's slope and lifts it with the
//   neck, from a few numbers per head. The top of the neck just behind the head bends open with it. Its Parts (teeth, eyes, nostrils) are fixed Parts from the Parts library (below).
// - Where a Snake crosses itself, the part nearer the head rises over the part farther back (the crossing bump). A
//   grid of cells as wide as the reach finds those places, rather than checking every pair of points.
// - Each Snake has its own slice of the depth buffer, back to front in the order of section 8.2, so two Snakes
//   never mix. Inside its slice depth sorts the Snake's own Parts.
// - The lower jaw is drawn twice, so it goes under every other Snake (and under Food) but over its own body where
//   it really is in front: once in colour, before Food, in a depth range behind every Snake; and once again in the
//   Snake's own slice, writing depth only, before the rest of the Snake.
// - Shadows are soft ribbons on the floor, written to depth behind every Snake, so overlapping shadows don't darken
//   each other.
//
// The interface is snake3d.js's (view, step, reset, draw), plus order(views) to hand out the depth slices and
// mouthAt, headZ and bodyAt for the effects drawn on the model (spec 8.2, What's on top).

import { Container, Geometry, Mesh, Shader, Buffer, BufferUsage, State, Texture, UniformGroup } from 'pixi.js';
import { slitherPoint, taperAt } from './slither.js';
import { bodyLength, headRadius, MOUTH_OPEN, MOUTH_SHUT } from '../logic/rules.js';
import { skinColors, INK, PERIOD, BELLY_HALF, FRONT_PAD, PATTERN_U, PATTERN_V } from './skins.js';

export const K = 0.65; // how far up the screen a unit of height is drawn
export const HEAD_DRAWN = 1.3; // the head is drawn this × its hit radius (hr below is the drawn one)
const MOUTH_U = 0.6; // the middle of the drawn mouth, × hr ahead of the head's centre
const M = 16; // the tube's sides
export const COLLAR = 1.2; // the collar's length, × hr: the head–neck seam's band on the neck, and no more
const NECK_TURN = 2.0; // behind the collar, how far the neck eases from the head's drawn heading back to the trail, × hr
// The hinge the upper head opens on, where it meets the lower jaw at the back of the head: × hr along the head, and up
// from the head's base. The whole upper head turns on it as one piece.
export const HINGE = -1.1, HINGE_Z = 0.1;
export const MOUTH_ANGLE = (21 * Math.PI) / 180; // how far the upper head opens
const NECK_BEND = 1.2; // how far behind the hinge the top of the neck still bends open with the upper head, × hr
const NECK_END = -0.75; // where the neck ends inside the head, × hr along it: behind the open mouth, so it never shows there
const OLD_HINGE = -0.55; // the checker's rule-breaking model only: the old hinge, mid-head, that bent the upper head
const TIP_MAX = (20 * Math.PI) / 180; // how far the head tips with its neck
export const TIP_PIVOT = -1.2; // the head tips about its back, × hr
const SHADOW_DEPTH = 0.99; // shadows' window depth (z 0.98 on the clip side), behind every far jaw
const BEND_R = 1.5; // no bend drawn tighter than this × the body's radius
const LIFT = 1.4; // how high a crossing lifts the body, × its radius, for each stretch under it
const TALL = 0.78; // how tall the tube is, × its width
const SLICES = 64; // depth slices: more Snakes than this share the frontmost and backmost
const f3 = (c) => new Float32Array(c.map((x) => x / 255));
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---- a Skin's pictures as textures (spec 8.2): the body pattern (repeating), its front map (nearest: each texel is
// one piece's start) and the head pattern. `pics` is what loadSkins gives for the Skin.
function skinTextures(pics) {
  if (pics.tex) return pics.tex;
  const tex = (canvas, nearest = false, repeat = true) => {
    const t = Texture.from(canvas);
    if (repeat) t.source.style.addressMode = 'repeat';
    if (nearest) t.source.style.scaleMode = 'nearest';
    t.source.style.update?.();
    return t;
  };
  pics.tex = { pattern: tex(pics.body), front: tex(pics.front, true), head: tex(pics.head, false, false) };
  return pics.tex;
}

// ---- the head model and the Parts library, in head space (units of hr): u forward, v to the side, w up. Every
// Part is a grid surface F(a, b) for a, b in 0..1. Each vertex: position, normal, a fixed colour or a colour role
// (1 back, 2 belly, 3 eye white, 4 pupil, 5 nose, 6 iris, 7 inside an ear, 8 an ear's outside, in the back colour), the
// piece it is on (0 the lower jaw, 1 the upper head, which
// opens), where the checker's old bend bends it (its own u, or a fixed Part's anchor), how far it is from the jaw
// line, and which pupil it moves with (-1, 1, or 0 none).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sgnpow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const MOUTH_IN = [122, 16, 36], MOUTH_ROOF = [156, 24, 48], TOOTH = [255, 248, 232], WHITE = [255, 255, 255];
const EYE = 1.35; // the default eye, × the old drawing's
const EYE_R = [0.24 * EYE, 0.2 * EYE, 0.16 * EYE]; // its ball's radii
const EYE_AT = (sd) => [0.32 + (EYE - 1) * 0.04, sd * 0.6, 0.36 + (EYE - 1) * 0.08]; // the same two places on every head
const PUPIL_AT = [0.1 * EYE, 0.04 * EYE]; // the pupil on the ball, ahead and out from its middle
const LOOK_TURN = 0.4; // how far a turning pupil turns, in radians, at most
const LOOK = [0.06, 0.08]; // how far a pupil moves toward where the Snake wants to go, × hr (ahead, sideways)

class Model {
  constructor() {
    this.P = []; this.N = []; this.C = []; this.R = []; this.KP = []; this.BU = []; this.LN = []; this.LK = []; this.PT = []; this.ID = []; this.I = [];
    this.groups = []; // each surface's vertices, for the parts-and-motion checker: { from, to, part, fixed, id }
    this.fixed = false; // whether the Part being built is a fixed Part (not the snout itself)
    this.carry = false; // whether the Part being built carries the head pattern on up from the head under it
    this.skin = null; // the Skin the head is built for (a beak takes its colour)
    this.eye = null; // the eye's ball radii and where its pupil sits on it (ahead, out), for the pupils' look
  }
  // id: which part each vertex is on, for the checker's pictures (PART_NAMES), a number or a function of (p, n)
  surface(F, na, nb, { color, part = 1, anchor = null, line = null, look = 0, pat = this.carry, id = part ? 2 : 4 }) {
    const base = this.P.length / 3, e = 1e-3, ps = [], ns = [];
    for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) {
      const a = Math.min(1 - e, Math.max(e, i / na)), b = j / nb;
      ps.push(F(a, b));
      ns.push(nrm(cross(sub(F(Math.min(1, a + e), b), F(Math.max(0, a - e), b)), sub(F(a, b + e), F(a, b - e)))));
    }
    // normals point outward: away from the middle of the surface, on the whole
    const mid = [0, 1, 2].map((d) => ps.reduce((t, p) => t + p[d], 0) / ps.length);
    const out = ps.reduce((t, p, k) => t + ns[k][0] * (p[0] - mid[0]) + ns[k][1] * (p[1] - mid[1]) + ns[k][2] * (p[2] - mid[2]), 0);
    ps.forEach((p, k) => {
      const n = out < 0 ? ns[k].map((x) => -x) : ns[k];
      const c = color(p, n);
      this.P.push(...p);
      this.N.push(...n);
      if (typeof c === 'number') { this.R.push(c); this.C.push(0, 0, 0); } else { this.R.push(0); this.C.push(...c.map((x) => x / 255)); }
      this.KP.push(part);
      this.BU.push(anchor ?? p[0]);
      this.LN.push(line ? line(p, n) : 99);
      this.LK.push(look);
      this.PT.push(pat ? 1 : 0);
      this.ID.push(typeof id === 'function' ? id(p, n) : id);
    });
    this.groups.push({ from: base, to: this.P.length / 3, part, fixed: this.fixed, id: typeof id === 'function' ? null : id });
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
      const q = base + i * (nb + 1) + j, r = q + nb + 1;
      this.I.push(q, r, q + 1, q + 1, r, r + 1);
    }
  }
  geometry(which) {
    // the vertices whose triangles are all on one piece: `which` 0 the lower jaw, 1 the upper head
    const keep = [], map = new Map();
    for (let t = 0; t < this.I.length; t += 3) {
      if (this.KP[this.I[t]] !== which) continue;
      for (let k = 0; k < 3; k++) {
        const i = this.I[t + k];
        if (!map.has(i)) map.set(i, map.size);
        keep.push(map.get(i));
      }
    }
    const pick = (arr, w) => {
      const o = new Float32Array(map.size * w);
      for (const [i, j] of map) for (let k = 0; k < w; k++) o[j * w + k] = arr[i * w + k];
      return o;
    };
    const vb = (data) => new Buffer({ data, usage: BufferUsage.VERTEX });
    return new Geometry({
      attributes: {
        aPos: { buffer: vb(pick(this.P, 3)), format: 'float32x3' },
        aNormal: { buffer: vb(pick(this.N, 3)), format: 'float32x3' },
        aColor: { buffer: vb(pick(this.C, 3)), format: 'float32x3' },
        aRole: { buffer: vb(pick(this.R, 1)), format: 'float32' },
        aPart: { buffer: vb(pick(this.KP, 1)), format: 'float32' },
        aBU: { buffer: vb(pick(this.BU, 1)), format: 'float32' },
        aLine: { buffer: vb(pick(this.LN, 1)), format: 'float32' },
        aLook: { buffer: vb(pick(this.LK, 1)), format: 'float32' },
        aPat: { buffer: vb(pick(this.PT, 1)), format: 'float32' },
        aId: { buffer: vb(pick(this.ID, 1)), format: 'float32' },
      },
      indexBuffer: new Buffer({ data: new Uint32Array(keep), usage: BufferUsage.INDEX }),
    });
  }
}

// a sphere, squashed by a superellipse exponent, then placed by map(q)
const sph = (map, ex = 1) => (a, b) => {
  const th = a * Math.PI, ph = b * Math.PI * 2;
  return map([sgnpow(Math.sin(th) * Math.cos(ph), ex), sgnpow(Math.sin(th) * Math.sin(ph), ex), sgnpow(Math.cos(th), ex)]);
};
// round an axis: profile(a) gives [radius, height]; the frame: origin, axis, a side, and a squash along that side
const lathe = (profile, o, ax, sd, squash = 1) => (a, b) => {
  const [rad, h] = profile(a), ph = b * Math.PI * 2;
  const up = nrm(ax), s1 = nrm(sd), s2 = cross(up, s1);
  const c1 = Math.cos(ph) * rad * squash, c2 = Math.sin(ph) * rad;
  return [0, 1, 2].map((k) => o[k] + up[k] * h + s1[k] * c1 + s2[k] * c2);
};

// a snout: the upper head reaching `long` × hr from its middle and narrowing by `narrow` toward the tip; the jaw likewise
function snout(m, long, narrow, jawLong, jawNarrow) {
  m.surface(sph((q) => {
    const u = q[0] * long + 0.1, f = Math.max(0, u) / 1.4;
    const w = q[2] > 0 ? q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2] : q[2] * 0.14;
    return [u, q[1] * (0.98 - narrow * f), w + 0.12];
  }, 0.8), 26, 36, { color: (p, n) => (n[2] < -0.55 ? MOUTH_ROOF : 1), pat: true, id: (p, n) => (n[2] < -0.55 ? 3 : 2) });
  m.surface(sph((q) => {
    const u = q[0] * jawLong + 0.12, f = Math.max(0, u) / 1.27;
    return [u, q[1] * (0.82 - jawNarrow * f), q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36];
  }, 0.8), 16, 30, { color: (p, n) => (n[2] > 0.6 ? MOUTH_IN : 2), part: 0, id: (p, n) => (n[2] > 0.6 ? 5 : 4), line: (p) => (p[2] < 0.095 ? p[2] - 0.1 : (p[2] - 0.1) * 30) });
}

// The Parts library: the head's own pieces and the fixed Parts a Skin picks by id in its skin.json (spec 8.2). The
// upper head carries the head pattern; a Part picked with "headPattern": true carries it on up from the head too.
const PARTS = {
  // the default snout: the upper head as a rounded wedge, wide at the back, narrow at the snout, a soft ridge down
  // the middle, the mouth's roof under it; and the lower jaw following the same outline, its flat top the inside of
  // the mouth, with the jaw line where that red inside meets the jaw
  snout: (m) => snout(m, 1.3, 0.42, 1.15, 0.3),
  // the pointier snout (Tiger): a little longer, and narrower toward the tip
  'pointed-snout': (m) => snout(m, 1.36, 0.5, 1.2, 0.37),
  // fangs down from the upper head, small teeth up from the jaw, in the same colour for every Skin
  teeth(m) {
    for (const sd of [-1, 1]) {
      m.surface(lathe((a) => [0.07 * (1 - a), -0.32 * a], [0.95, sd * 0.36, 0.13], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, anchor: 0.95, id: 6 });
      m.surface(lathe((a) => [0.05 * (1 - a), 0.2 * a], [0.95, sd * 0.42, 0.1], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, part: 0, id: 7 });
    }
  },
  // the default eye: a pale ball on a joint, a round dark pupil and a small white highlight, which move together to
  // look where the Snake wants to go
  eye(m) {
    for (const sd of [-1, 1]) {
      const c = EYE_AT(sd), e = EYE;
      m.surface(sph((q) => [c[0] + q[0] * EYE_R[0], c[1] + q[1] * EYE_R[1], c[2] + q[2] * EYE_R[2]]), 10, 14, { color: () => 3, anchor: c[0], id: 8 });
      m.eye = { R: EYE_R, at: PUPIL_AT };
      m.surface(sph((q) => [c[0] + PUPIL_AT[0] + q[0] * 0.1 * e, c[1] + sd * PUPIL_AT[1] + q[1] * 0.1 * e, c[2] + 0.08 * e + q[2] * 0.06 * e]), 8, 10, { color: () => 4, anchor: c[0], look: sd, id: 10 });
      m.surface(sph((q) => [c[0] + 0.12 * e + q[0] * 0.03 * e, c[1] + sd * 0.01 * e + q[1] * 0.03 * e, c[2] + 0.13 * e + q[2] * 0.02 * e]), 4, 6, { color: () => WHITE, anchor: c[0], look: sd, id: 10 });
    }
  },
  // an almond eye (Wolf): a ball with a round iris and a big round pupil, under lids in the back colour that leave an
  // opening pointed at both ends, edged in ink. The iris turns under the lids, so it never spills over them.
  'almond-eye'(m) {
    const R = [0.33, 0.33, 0.2], LONG = 1.0, HIGH = 0.45; // the opening's half length and half height, as slopes
    for (const sd of [-1, 1]) {
      const c = [0.34, sd * 0.47, 0.36];
      // the middle of the opening faces up and out; its front corner is nearer the snout's middle, its back one out
      const d0 = nrm([0.3, sd * 0.55, 1]), a0 = [1, -sd * 0.6, 0], k = a0[0] * d0[0] + a0[1] * d0[1];
      const t1 = nrm([a0[0] - k * d0[0], a0[1] - k * d0[1], -k * d0[2]]), t2 = cross(d0, t1);
      const on = (x, y, lift) => { const d = nrm([0, 1, 2].map((i) => d0[i] + t1[i] * x + t2[i] * y)); return [0, 1, 2].map((i) => c[i] + d[i] * R[i] * lift); };
      const disc = (r, lift, x = 0, y = 0) => (a, b) => on(x + a * r * Math.cos(b * Math.PI * 2), y + a * r * Math.sin(b * Math.PI * 2), lift);
      // how far from the middle the opening's edge is, as an angle, the way b points
      const edge = (b) => {
        const cs = Math.cos(b * Math.PI * 2), sn = Math.abs(Math.sin(b * Math.PI * 2)), q = (HIGH * cs * cs) / (LONG * LONG);
        return Math.atan(q < 1e-6 ? HIGH / sn : (-sn + Math.sqrt(sn * sn + 4 * q * HIGH)) / (2 * q));
      };
      const ring = (from, to, lift) => (a, b) => {
        const th = from(b) + a * (to(b) - from(b)), ph = b * Math.PI * 2, u = Math.sin(th) * Math.cos(ph), v = Math.sin(th) * Math.sin(ph);
        return [0, 1, 2].map((i) => c[i] + (d0[i] * Math.cos(th) + t1[i] * u + t2[i] * v) * R[i] * lift);
      };
      m.eye = { turn: [c[0], Math.abs(c[1]), c[2]] };
      m.surface(sph((q) => [0, 1, 2].map((i) => c[i] + q[i] * R[i])), 12, 18, { color: () => 3, anchor: c[0], id: 8 });
      m.surface(disc(0.5, 1.02), 5, 24, { color: () => 6, anchor: c[0], look: 2 * sd, id: 9 });
      m.surface(disc(0.33, 1.035), 4, 20, { color: () => 4, anchor: c[0], look: 2 * sd, id: 10 });
      m.surface(disc(0.11, 1.05, 0.1, -sd * 0.16), 3, 10, { color: () => WHITE, anchor: c[0], look: 2 * sd, id: 10 });
      m.surface(ring(edge, () => 2, 1.08), 8, 40, { color: () => 8, anchor: c[0], id: 8 });
      m.surface(ring(edge, (b) => edge(b) + 0.13, 1.1), 2, 40, { color: () => 4, anchor: c[0], id: 8 });
    }
  },
  // the default nose: two small oval nostrils near the snout tip, out toward the sides, angled a little outward
  nostrils(m) {
    for (const sd of [-1, 1]) {
      const na = 0.45, ca = Math.cos(na), sa = Math.sin(na), L = 0.055, W = 0.038, c = [1.17, sd * 0.25, 0.34];
      m.surface(sph((q) => [c[0] + q[0] * L * ca - q[1] * W * sd * sa, c[1] + q[0] * L * sd * sa + q[1] * W * ca, c[2] + q[2] * 0.04]), 8, 12, { color: () => 5, id: 11 });
    }
  },
  // a cat's eye (Tiger): a ball a little closer in than the default's, with a round iris laid on it facing forward and
  // up, a long narrow pupil along the head, and a highlight up and in from it
  'cat-eye'(m) {
    const R = [0.2 * EYE, 0.22 * EYE, 0.17 * EYE], IR = 0.75;
    for (const sd of [-1, 1]) {
      const c = [0.32 + (EYE - 1) * 0.04, sd * 0.5, 0.36 + (EYE - 1) * 0.08];
      m.surface(sph((q) => [c[0] + q[0] * R[0], c[1] + q[1] * R[1], c[2] + q[2] * R[2]]), 10, 14, { color: () => 3, anchor: c[0], id: 8 });
      // The head hides the inner side of each ball, so eyes facing the same way would show white only on the outside
      // and look crossed. Each faces a little outward, which puts the iris in the middle of the white that shows; the
      // pupils still run straight along the head (t1), parallel to each other.
      const d0 = nrm([0.65, sd * 0.3, 1]), t1 = nrm([1, 0, -0.65]), t2 = cross(d0, t1);
      // a cap laid on the ball round d0: r1 along the head, r2 across it, its middle moved by o1, o2
      const cap = (r1, r2, lift, o1 = 0, o2 = 0) => sph((q) => {
        const dd = nrm([0, 1, 2].map((k) => d0[k] + t1[k] * (o1 + q[0] * r1) + t2[k] * (o2 + q[1] * r2)));
        return [0, 1, 2].map((k) => c[k] + dd[k] * R[k] * (lift + 0.01 * q[2]));
      });
      // iris, pupil and highlight look where the Snake wants to go together, like the default eye's
      // a disc this big would sink into the ball if it slid, so it turns on the ball, about the eye's middle
      m.eye = { turn: [c[0], Math.abs(c[1]), c[2]] };
      m.surface(cap(IR, IR, 1.02), 12, 16, { color: () => 6, anchor: c[0], look: 2 * sd, id: 9 });
      m.surface(cap(IR * 0.88, 0.17, 1.04), 8, 12, { color: () => 4, anchor: c[0], look: 2 * sd, id: 10 });
      m.surface(cap(0.09, 0.09, 1.07, 0.25, -sd * 0.22), 4, 6, { color: () => WHITE, anchor: c[0], look: 2 * sd, id: 10 });
    }
  },
  // a cat's nose (Tiger): a rounded pad on top of the snout near its tip, wide at the back and coming to a soft point,
  // and a short line from it over the snout's front edge
  'cat-nose'(m) {
    const U = 1.24, Z = 0.38, S = 1.3;
    m.surface(sph((q) => { const t = (q[0] + 1) / 2; return [U + q[0] * 0.14 * S, q[1] * 0.2 * S * (1 - 0.55 * t), Z + q[2] * 0.04 - 0.07 * t]; }), 10, 14, { color: () => 5, id: 11 });
    m.surface(sph((q) => [U + 0.2 + q[0] * 0.09, q[1] * 0.02, Z - 0.105 + q[2] * 0.03 - q[0] * 0.08]), 6, 8, { color: () => 5, id: 11 });
  },
  // a dog's nose (Wolf): a fat rounded pad on the very tip of the snout, widest at the top, with two nostrils in ink
  'dog-nose'(m) {
    const c = [1.24, 0, 0.3], R = [0.16, 0.23, 0.15];
    const at = (q, lift = 1) => [c[0] + q[0] * R[0] * lift, q[1] * R[1] * lift * (0.82 + 0.18 * q[2]), c[2] + q[2] * R[2] * lift];
    m.surface(sph((q) => at(q), 0.85), 14, 20, { color: () => 5, id: 11 });
    for (const sd of [-1, 1]) {
      const d = nrm([0.75, sd * 0.5, 0.5]);
      m.surface(sph((q) => { const p = at(d, 0.98); return [p[0] + q[0] * 0.035, p[1] + q[1] * 0.045, p[2] + q[2] * 0.035]; }), 6, 10, { color: () => 4, id: 11 });
    }
  },
  // rounded ears (Tiger): a thin flattened cone, rounded at the top like a cat's, at the back of the head, tipped out
  // and back; its front is the ear colour inside a rim of the back colour. It rides the upper head as the mouth opens.
  'round-ears'(m) {
    const R0 = 0.32, H = 0.62, prof = (a) => [R0 * Math.sqrt(Math.max(0, 1 - a ** 2.2)), H * a];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const sd of [-1, 1]) {
      const o = [-0.62, sd * 0.5, 0.42], up = nrm([-0.3, sd * 0.5, 1]), fw = nrm([1, 0, 0.3]), side = cross(up, fw);
      const inside = (p, n) => {
        const d = sub(p, o), a = Math.min(1, Math.max(0, dot(d, up) / H));
        return dot(n, fw) > 0.25 && Math.abs(dot(d, side) / (prof(a)[0] || 1e-3)) < 0.6 && a < 0.8;
      };
      m.surface(lathe(prof, o, up, fw, 0.2), 16, 28, { color: (p, n) => (inside(p, n) ? 7 : 8), anchor: o[0], id: 12 });
    }
  },
  // pointed ears (Wolf): at the rounded ears' place, taller, thicker and coming to a point. Each is a thick leaf
  // cupped forward: its side edges curl toward the front, round the ear colour, and its tip leans forward.
  'pointed-ears'(m) {
    const R0 = 0.35, H = 0.8, THICK = 0.3, CUP = 0.3, LEAN = 0.1;
    const wide = (a) => R0 * Math.pow(Math.max(0, 1 - a), 0.75);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const sd of [-1, 1]) {
      const o = [-0.62, sd * 0.56, 0.42], up = nrm([-0.12, sd * 0.42, 1]), f0 = [1, sd * 0.2, 0], k = dot(f0, up);
      const fw = nrm([0, 1, 2].map((i) => f0[i] - k * up[i])), side = cross(up, fw);
      const leaf = (a, b) => {
        const w = wide(a), cs = Math.cos(b * Math.PI * 2), sn = Math.sin(b * Math.PI * 2);
        const x = w * cs, y = w * (THICK * sn + CUP * (cs * cs - 0.5)) + LEAN * a * a;
        return [0, 1, 2].map((i) => o[i] + up[i] * H * a + side[i] * x + fw[i] * y);
      };
      const inside = (p, n) => {
        const d = sub(p, o), a = Math.min(1, Math.max(0, dot(d, up) / H));
        return dot(n, fw) > 0.2 && Math.abs(dot(d, side) / (wide(a) || 1e-3)) < 0.72 && a < 0.84;
      };
      m.surface(leaf, 20, 40, { color: (p, n) => (inside(p, n) ? 7 : 8), anchor: o[0], id: 12 });
    }
  },
};

// ---- head Parts for the kids' Skins (issue 268): a hooked beak and a needle, two crests, heart ears

// A beak's colour is the Skin's own `beak` colour, which must be fixed: the head model is built once for each Skin, so a
// colour that changes with the Snake's can't be built into it. Without one, the beak is in the head's colours.
function beakColour(m) {
  const c = m.skin?.colors?.beak;
  if (!c) return null;
  if (!c.fixed) throw new Error(`Skin ${m.skin.name}: a beak's colour must be fixed`);
  return skinColors({ colors: { beak: c } }, 0).beak;
}
// A beak: the default upper head and jaw, but ahead of `from` × hr each narrows toward a point (`taper`), the upper one
// flattening (`flat`) and dropping toward its tip, and hooking down in front of the jaw's tip (`hook`). `long` and
// `jawLong`: how far out the upper head and the jaw reach; behind the middle both are the default snout's, so the head's
// back is every Snake's. Ahead of `from` both are in the beak colour, if the Skin has one. It narrows smoothly all along,
// with no crease round it: `ex` above 1 narrows slowly at first (a hooked beak), below 1 quickly, then runs on thin to
// its point (a needle).
function beak(m, { long, jawLong, from, taper, flat = 0.55, hook = 0, ex = 1.3, jawNarrow = 0.3 }) {
  const col = beakColour(m), tipU = long + 0.1, jawTip = jawLong + 0.12;
  const sOf = (u, tip) => Math.min(1, Math.max(0, (u - from) / (tip - from)));
  const g = ex < 1 ? (s) => (1 - Math.exp(-7 * s * s)) / (1 - Math.exp(-7)) : (s) => s ** ex;
  m.surface(sph((q) => {
    const u = q[0] * (q[0] < 0 ? 1.3 : long) + 0.1, f = Math.max(0, u) / 1.4, s = sOf(u, tipU);
    const wide = (0.98 - 0.42 * f) * (1 - taper * g(s));
    const w = (q[2] > 0 ? (q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2]) * (1 - flat * g(s)) : q[2] * 0.14) + 0.12 - hook * s ** 3;
    return [u, q[1] * wide, w];
  }, 0.8), 96, 48, { pat: true, color: (p, n) => {
    // the mouth's roof, but for under a hooked tip, which shows the beak's colour as it hooks down
    if (n[2] < -0.55 && !(col && p[0] > tipU - 0.3)) return MOUTH_ROOF;
    return col && p[0] > from ? col : 1;
  }, id: (p, n) => (n[2] < -0.55 ? 3 : 2) });
  m.surface(sph((q) => {
    const u = q[0] * (q[0] < 0 ? 1.15 : jawLong) + 0.12, f = Math.max(0, u) / 1.27, s = sOf(u, jawTip);
    const wide = (0.82 - jawNarrow * f) * (1 - taper * 0.9 * g(s));
    return [u, q[1] * wide, q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36 * (1 - 0.5 * g(s))];
  }, 0.8), 80, 40, { color: (p, n) => (n[2] > 0.6 ? MOUTH_IN : col && p[0] > from ? col : 2), part: 0, id: (p, n) => (n[2] > 0.6 ? 5 : 4), line: (p) => (p[2] < 0.095 ? p[2] - 0.1 : (p[2] - 0.1) * 30) });
}

// A crest: five feathers fanned across the back of the head, each a leaf from a root set into the head, `L` × hr long
// and `W` wide, `T` × W thick, along a direction `pitch` up from pointing back and `yaw` out to the side. Its colours are
// the crest's own, as drawn, whatever the Skin: `eagle`, pointed and dark brown with an orange vein and lighter barbs;
// `plume`, round-tipped in blues and lilac in turn, each with a dark dot near its tip.
const FEATHER = { brown: [86, 38, 26], barb: [150, 70, 40], vein: [214, 96, 40] };
const PLUMES = [[46, 66, 205], [204, 164, 230], [112, 196, 236], [204, 164, 230], [46, 66, 205]], PLUME_DOT = [52, 44, 120], MID_DOT = [20, 22, 70];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function crest(m, kind, feather) {
  [-2, -1, 0, 1, 2].forEach((k) => {
    const { root, pitch, yaw, L, W, T = 0.32 } = feather(k, Math.abs(k));
    const d = nrm([-Math.cos(pitch) * Math.cos(yaw), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)]);
    const s1 = nrm(cross([0.5, 0, 1], d)), s2 = cross(d, s1); // each shows its broad side up and a little forward
    const wide = kind === 'eagle'
      ? (a) => W * Math.sin(Math.PI * Math.min(1, a ** 0.85)) ** 0.75
      : (a) => W * (a < 0.6 ? Math.sin((Math.PI / 2) * (a / 0.6)) ** 0.7 : Math.sqrt(Math.max(0, 1 - ((a - 0.6) / 0.4) ** 2)));
    const F = (a, b) => {
      const w = wide(a), ph = b * Math.PI * 2;
      return [0, 1, 2].map((i) => root[i] + d[i] * L * a + s1[i] * w * Math.cos(ph) + s2[i] * w * T * Math.sin(ph));
    };
    const color = (p) => {
      // where on the feather: a along it from the root, x across it from its middle (±1 at its edge)
      const r = sub(p, root), a = dot3(r, d) / L, x = dot3(r, s1) / (wide(Math.min(0.999, Math.max(0.001, a))) || 1e-3);
      if (kind === 'eagle') {
        if (Math.abs(x) < 0.12 && a < 0.9) return FEATHER.vein;
        return (a * 7 + Math.abs(x) * 1.6) % 1 < 0.22 ? FEATHER.barb : FEATHER.brown;
      }
      if (Math.hypot((a - 0.74) / 0.1, x / 0.38) < 1) return k === 0 ? MID_DOT : PLUME_DOT;
      return PLUMES[k + 2];
    };
    m.surface(F, 72, 40, { color, anchor: root[0], id: 14 });
  });
}

// Heart ears: a heart on each side of the back of the head, thick and rounded, set into the head, leaning back and
// drooping out, its face turned forward, out and up so it shows from above and from the side. Its front is the ear
// colour (7) with a small diamond of the back colour in the middle, its back the back colour (8), and an ink line runs
// round it between the two, like the outline of a painted heart.
function heartEar(m, c, S, out, droop, back) {
  const up = nrm([-back, out * Math.sin(droop), Math.cos(droop)]), fw0 = [1, out * 0.7, 0.4], k0 = dot3(fw0, up);
  const fw = nrm([0, 1, 2].map((i) => fw0[i] - k0 * up[i])), side = cross(up, fw);
  const H = (t) => [Math.sin(t) ** 3, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16];
  const F = (a, b) => {
    const t = b * Math.PI * 2, [hx, hy] = H(t), r = Math.sin(Math.PI * a), z = Math.cos(Math.PI * a);
    const p = [0, 1, 2].map((i) => c[i] + side[i] * S * hx * r + up[i] * S * (hy * r + 0.08) + fw[i] * S * 0.3 * z);
    p.a = a; p.x = hx * r; p.y = hy * r; // where on the heart: a 0 the middle of its face, 0.5 its rim, 1 its back
    return p;
  };
  const RIM = 0.405, LINE = 0.13; // where front meets back, and how wide the ink line between them is (in a)
  m.surface(F, 64, 96, {
    anchor: c[0], id: 12,
    color: (p) => (p.a > RIM || Math.abs(p.x) / 0.75 + Math.abs(p.y + 0.15) < 0.24 ? 8 : 7),
    line: (p) => ((p.a - RIM) / LINE) * 0.04, // the model's ink where it is within ±0.02
  });
}

Object.assign(PARTS, {
  // a hooked beak (Eagle): the upper head narrows ahead of the eyes and hooks down in front of the jaw's tip, the jaw
  // narrowing under it as the lower beak, both in the beak colour
  'hooked-beak': (m) => beak(m, { long: 1.42, jawLong: 1.16, from: 0.74, taper: 0.82, hook: 0.3 }),
  // a needle (Hummingbird): upper and lower halves narrowing together to a point 2.3 × hr out, straight. Past the head
  // box's 1.6 out, which holds for Parts on top of the head, not the snout
  'needle-beak': (m) => beak(m, { long: 2.2, jawLong: 2.18, from: 0.62, taper: 0.92, flat: 0.8, ex: 0.5, jawNarrow: 0.2 }),
  // Eagle's crest: dark pointed feathers set into the back of the head, swept back low, inside the head box
  'eagle-crest': (m) => crest(m, 'eagle', (k, a) => ({ root: [-0.42 - a * 0.04, k * 0.14, 0.58 - a * 0.04], pitch: 0.62 + (2 - a) * 0.06, yaw: k * 0.36, L: 1.02 - a * 0.08, W: 0.22 })),
  // Hummingbird's crest: round-tipped plumes rooted just behind the eyes and tilted back, inside the head box with the
  // mouth shut or open
  'plume-crest': (m) => crest(m, 'plume', (k, a) => ({ root: [0.05 - a * 0.04, k * 0.15, 0.38 - a * 0.04], pitch: 0.5 + (2 - a) * 0.07, yaw: k * 0.45, L: 1.48 - a * 0.1, W: 0.3 })),
  // Cute's heart ears, at the back of the head like the other ears
  'heart-ears': (m) => { for (const sd of [-1, 1]) heartEar(m, [-0.76, sd * 0.5, 0.78], 0.46, sd, 0.65, 0.6); },
});

export const PART_IDS = Object.keys(PARTS); // what a Skin may pick (tests check every Skin's picks)
export const PARTS_LIBRARY = PARTS; // the checker adds its rule-breaking Parts to it, for its own test Skins
// what each vertex's id means in the checker's pictures (0 the floor, 1 the body)
export const PART_NAMES = ['floor', 'body', 'upper head', 'mouth roof', 'lower jaw', 'mouth inside', 'fang', 'lower tooth', 'eye', 'iris', 'pupil', 'nose', 'ear', 'hat', 'crest'];
export const SNOUTS = ['snout', 'pointed-snout', 'hooked-beak', 'needle-beak']; // a snout is a piece of the head itself
// a Skin's head model as built, in head space (the checker poses it as HEAD_V does)
export const headModel = (skin) => headGeometries(skin).model;

// The upper head's own surface as seen from above, for the Skin checker: its triangles, each three (u, v) points. Only
// these places of the head pattern are ever drawn on the head.
export function upperHead(parts) {
  const m = new Model(), out = [];
  for (const { id } of parts) PARTS[id]?.(m);
  for (let t = 0; t < m.I.length; t += 3) {
    const at = [m.I[t], m.I[t + 1], m.I[t + 2]];
    if (at.every((i) => m.R[i] === 1 && m.KP[i] === 1)) out.push(at.map((i) => [m.P[i * 3], m.P[i * 3 + 1]]));
  }
  return out;
}

const heads = new Map();
function headGeometries(skin) {
  if (heads.has(skin.name)) return heads.get(skin.name);
  const m = new Model();
  for (const { id, headPattern = false } of skin.parts) {
    if (!PARTS[id]) throw new Error(`Skin ${skin.name}: no Part "${id}" in the Parts library`);
    m.carry = headPattern;
    m.skin = skin;
    m.fixed = !SNOUTS.includes(id);
    PARTS[id](m);
  }
  const g = { upper: m.geometry(1), jaw: m.geometry(0), eye: m.eye ?? { R: EYE_R, at: PUPIL_AT }, model: m };
  heads.set(skin.name, g);
  return g;
}

// ---- shaders. Depth: each Snake's slice is uSlice ± uHalf; inside it, nearer the camera is lower on the screen or
// higher up, measured from the head (uRefY) over the Snake's size (uSpan). Smaller is nearer.
const KS = K.toFixed(2);
const DEPTH = `
uniform float uSlice; uniform float uHalf; uniform float uRefY; uniform float uSpan;
float depthOf(vec3 p) { return uSlice - clamp(((p.y - uRefY) * ${KS} + p.z) / uSpan, -1.0, 1.0) * uHalf; }`;
const PROJECT = `
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
vec2 screenOf(vec3 p) { return ((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix) * vec3(p.x, p.y - ${KS} * p.z, 1.0)).xy; }`;
// the same light, shine and edge shade for every Skin: lit from above, and a soft shade toward the edges as seen
// from the camera, in place of an outline
const LIGHT = `
vec3 lit(vec3 col, vec3 n) {
  float lam = max(dot(n, normalize(vec3(-0.35, -0.45, 0.85))), 0.0);
  float sh = 0.5 + 0.55 * lam;
  float face = dot(n, normalize(vec3(0.0, ${KS}, 1.0)));
  sh *= mix(0.55, 1.0, smoothstep(0.0, 0.5, face));
  return col * sh;
}`;

// the body: an instance per stretch; aA/aAd/aAs the point at its head end, aB/aBd/aBs at its tail end. Per point:
// (x, y, height of the tube's middle, radius), (distance from the head, unit tangent x, y, crossing lift) and
// (how much of a crossing stretch's shadow falls on it, unused × 3).
const BODY_V = `
in vec2 aRing; in vec4 aA; in vec4 aAd; in vec4 aB; in vec4 aBd; in vec4 aAs; in vec4 aBs;
uniform float uR0; uniform float uRH; uniform vec4 uHingeA; uniform vec4 uHingeB;
out vec3 vN; out vec2 vUV; out float vD; out float vShade; out float vView;
${PROJECT}${DEPTH}
void main() {
  vec4 P = aRing.y < 0.5 ? aA : aB; vec4 Q = aRing.y < 0.5 ? aAd : aBd;
  float ph = aRing.x * 6.2831853, sn = sin(ph), cs = cos(ph);
  vec2 side = vec2(-Q.z, Q.y);
  float rw = max(P.w, 0.01), rh = uRH * rw / uR0;
  vec3 p = vec3(P.xy + side * sn * rw, P.z + cs * rh);
  vN = normalize(vec3(side * sn / rw, cs / rh));
  if (Q.x < uHingeA.w * 3.0) { // the neck only: no other stretch of the body, even one passing the head
    // in the head's frame (uHingeA: x, y, heading, hr; uHingeB: the head's base, how far the upper head opens), the
    // neck ends at NECK_END, inside the head; and as the mouth opens, its top bends open with the upper head, fully
    // at the hinge and less and less over NECK_BEND behind it, so the head–neck seam stays shut
    float ca = cos(uHingeA.z), sa = sin(uHingeA.z), hr = uHingeA.w;
    vec2 rel = p.xy - uHingeA.xy;
    float du = (ca * rel.x + sa * rel.y) / hr, dv = (-sa * rel.x + ca * rel.y) / hr, dz = (p.z - uHingeB.x) / hr;
    float a = uHingeB.y * smoothstep(${(HINGE - NECK_BEND).toFixed(2)}, ${HINGE.toFixed(2)}, du) * smoothstep(${(HINGE_Z - 0.1).toFixed(2)}, ${(HINGE_Z + 0.35).toFixed(2)}, dz);
    // left exactly as it was where nothing moves it, so a shut mouth draws the neck as it always has
    if (a > 0.0 || du > ${NECK_END.toFixed(2)}) {
      du = min(du, ${NECK_END.toFixed(2)});
      float c = cos(a), s = sin(a), x = du - (${HINGE.toFixed(2)}), z = dz - (${HINGE_Z.toFixed(2)});
      float nu = ${HINGE.toFixed(2)} + x * c - z * s, nz = ${HINGE_Z.toFixed(2)} + x * s + z * c;
      p = vec3(uHingeA.xy + (vec2(ca, sa) * nu + vec2(-sa, ca) * dv) * hr, uHingeB.x + nz * hr);
      vec3 nl = vec3(ca * vN.x + sa * vN.y, -sa * vN.x + ca * vN.y, vN.z);
      nl = vec3(nl.x * c - nl.z * s, nl.y, nl.x * s + nl.z * c);
      vN = vec3(ca * nl.x - sa * nl.y, sa * nl.x + ca * nl.y, nl.z);
    }
  }
  vUV = vec2(Q.x / ${PERIOD.toFixed(1)}, aRing.x); vD = Q.x;
  vShade = aRing.y < 0.5 ? aAs.x : aBs.x;
  vView = p.y * ${KS} + p.z; // how near the camera, for the checker's depth picture
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
// a pattern over a colour: its three layers, each in its own colour, painted in order
const PAINTED = `
vec3 painted(vec3 col, mat3 pat, vec3 on) { return mix(mix(mix(col, pat[0], on.r), pat[1], on.g), pat[2], on.b); }`;
// how much of each layer of the body pattern is on here (0..1): the back takes them in its pattern colours, the belly
// in its own. The collar: a pattern piece that begins inside it is hidden whole, so none is ever cut by its crisp back edge.
export const BODY_PATTERN = `
uniform sampler2D uTex; uniform sampler2D uFront; uniform float uCollar;
vec3 patternOn(vec2 uv) {
  vec3 on = texture(uTex, uv).rgb;
  float fr = texture(uFront, uv).r;
  if (fr < 0.997 && floor(uv.x) * ${PERIOD.toFixed(1)} + fr * 255.0 / 254.0 * ${(PERIOD + 2 * FRONT_PAD).toFixed(1)} - ${FRONT_PAD.toFixed(1)} < uCollar) on = vec3(0.0);
  return on;
}`;
const BODY_F = `
precision highp float;
in vec3 vN; in vec2 vUV; in float vD; in float vShade;
uniform vec3 uBack; uniform mat3 uBackPat; uniform vec3 uBelly; uniform mat3 uBellyPat; uniform vec3 uInk;
out vec4 finalColor;
${LIGHT}${PAINTED}${BODY_PATTERN}
void main() {
  float b = abs(vUV.y - 0.5);
  bool belly = b < ${BELLY_HALF.toFixed(3)};
  vec3 on = patternOn(vUV);
  vec3 col = belly ? painted(uBelly, uBellyPat, on) : painted(uBack, uBackPat, on);
  if (abs(b - ${BELLY_HALF.toFixed(3)}) < 0.011) col = uInk; // the belly line
  vec3 n = normalize(vN);
  // the shadow of a stretch crossing over it, on its top
  col *= 1.0 - 0.45 * vShade * smoothstep(-0.3, 0.5, n.z);
  finalColor = vec4(lit(col, n), 1.0);
}`;

// the shadow: a soft ribbon on the floor under the body, further off where the body is lifted. Where it runs under
// the head, the jaw (nearer in depth) covers it, so it never falls on the Snake's own jaw.
const SHADOW_V = `
in vec2 aRing; in vec4 aA; in vec4 aAd; in vec4 aB; in vec4 aBd; in vec4 aAs; in vec4 aBs;
out float vX;
${PROJECT}
void main() {
  vec4 P = aRing.y < 0.5 ? aA : aB; vec4 Q = aRing.y < 0.5 ? aAd : aBd;
  float o = 0.3 + Q.w * ${(1.3 * LIFT / 1.9).toFixed(3)};
  float w = P.w * 1.15;
  vec2 at = P.xy + vec2(P.w * o * 0.5, P.w * (0.55 + o)) + vec2(-Q.z, Q.y) * (aRing.x * 2.0 - 1.0) * w;
  vX = aRing.x * 2.0 - 1.0;
  gl_Position = vec4(screenOf(vec3(at, 0.0)), 0.98, 1.0);
}`;
const SHADOW_F = `
#version 300 es
precision highp float;
in float vX;
out vec4 finalColor;
void main() {
  float a = 0.3 * (1.0 - smoothstep(0.35, 1.0, abs(vX)));
  finalColor = vec4(0.0, 0.0, 0.0, a);
  gl_FragDepth = ${SHADOW_DEPTH.toFixed(3)} + (0.3 - a) * 0.03; // the darker, the nearer: a faint edge never hides a darker shadow
}`;

// the head's shadow: a soft oval on the floor under the head, further off the higher the head is
const HEAD_SHADOW_V = `
in vec2 aCorner;
uniform vec4 uAt; // where its middle is, the head's heading, hr
out vec2 vC;
${PROJECT}
void main() {
  float c = cos(uAt.z), s = sin(uAt.z);
  vec2 q = aCorner * vec2(1.25, 0.95) * uAt.w;
  vC = aCorner;
  gl_Position = vec4(screenOf(vec3(uAt.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y), 0.0)), 0.98, 1.0);
}`;
const HEAD_SHADOW_F = `
#version 300 es
precision highp float;
in vec2 vC;
out vec4 finalColor;
void main() {
  float a = 0.3 * (1.0 - smoothstep(0.45, 1.0, length(vC)));
  finalColor = vec4(0.0, 0.0, 0.0, a);
  gl_FragDepth = ${SHADOW_DEPTH.toFixed(3)} + (0.3 - a) * 0.03;
}`;

// the head: uHead (x, y, the angle it's drawn at, hr); uHead2 (how far the upper head opens, the height of its
// base, how far it tips up, 1 for the checker's old bend); uLook: each pupil's move (u, v, w) in head space, left then right
const HEAD_V = `
in vec3 aPos; in vec3 aNormal; in vec3 aColor; in float aRole; in float aPart; in float aBU; in float aLine; in float aLook; in float aPat; in float aId;
uniform vec4 uHead; uniform vec4 uHead2; uniform vec3 uLookL; uniform vec3 uLookR; uniform vec3 uEyeC;
out vec3 vN; out vec3 vColor; out float vRole; out float vLine; out float vPat; out vec2 vHeadUV; out float vId; out float vView;
${PROJECT}${DEPTH}
void main() {
  vec3 q = aPos, n = aNormal;
  if (abs(aLook) > 1.5) { // a pupil that turns on its ball (look ±2): about the eye's middle, by uLook's x
    float a = (aLook < 0.0 ? uLookL : uLookR).x, c = cos(a), s = sin(a);
    vec2 m = vec2(uEyeC.x, sign(aLook) * uEyeC.y), d = q.xy - m;
    q.xy = m + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
  } else if (aLook != 0.0) q += aLook < 0.0 ? uLookL : uLookR; // one that slides on it (look ±1)
  float th = uHead2.x;
  if (aPart > 0.5 && th > 0.0 && uHead2.w > 0.5) {
    // (the checker's rule-breaking model only: the old way, the upper head bending ahead of a hinge mid-head)
    float t = clamp((aBU - (${OLD_HINGE.toFixed(2)})) / 0.5, 0.0, 1.0);
    float a = th * t * t * (3.0 - 2.0 * t), c = cos(a), s = sin(a), du = q.x - (${OLD_HINGE.toFixed(2)});
    q = vec3(${OLD_HINGE.toFixed(2)} + du * c - q.z * s, q.y, du * s + q.z * c);
    n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  } else if (aPart > 0.5 && th > 0.0) {
    // the whole upper head turns open on the hinge, as one piece
    float c = cos(th), s = sin(th), du = q.x - (${HINGE.toFixed(2)}), dz = q.z - (${HINGE_Z.toFixed(2)});
    q = vec3(${HINGE.toFixed(2)} + du * c - dz * s, q.y, ${HINGE_Z.toFixed(2)} + du * s + dz * c);
    n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  }
  float tp = uHead2.z;
  if (tp != 0.0) { // the whole head tips with the neck's slope, about its back
    float c = cos(tp), s = sin(tp), du = q.x - (${TIP_PIVOT.toFixed(2)});
    q = vec3(${TIP_PIVOT.toFixed(2)} + du * c - q.z * s, q.y, du * s + q.z * c);
    n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  }
  float ca = cos(uHead.z), sa = sin(uHead.z), hr = uHead.w;
  vec3 p = vec3(uHead.x + (ca * q.x - sa * q.y) * hr, uHead.y + (sa * q.x + ca * q.y) * hr, uHead2.y + q.z * hr);
  vN = vec3(ca * n.x - sa * n.y, sa * n.x + ca * n.y, n.z);
  vColor = aColor; vRole = aRole; vLine = aLine; vPat = aPat; vId = aId; vView = p.y * ${KS} + p.z;
  // where it is on the head pattern: the head seen flat from above, before it opens or tips
  vHeadUV = vec2((aPos.x - (${PATTERN_U[0].toFixed(2)})) / ${(PATTERN_U[1] - PATTERN_U[0]).toFixed(2)}, (aPos.y - (${PATTERN_V[0].toFixed(2)})) / ${(PATTERN_V[1] - PATTERN_V[0]).toFixed(2)});
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
const HEAD_F = `
precision highp float;
in vec3 vN; in vec3 vColor; in float vRole; in float vLine; in float vPat; in vec2 vHeadUV;
uniform sampler2D uHeadTex;
uniform vec3 uBack; uniform mat3 uHeadPat; uniform vec3 uBelly; uniform vec3 uEye; uniform vec3 uPupil; uniform vec3 uNose; uniform vec3 uIris; uniform vec3 uEar; uniform vec3 uInk;
uniform float uDepthOnly;
out vec4 finalColor;
${LIGHT}${PAINTED}
void main() {
  if (uDepthOnly > 0.5) { finalColor = vec4(0.0); return; } // blended to nothing: depth only
  vec3 col = vRole < 0.5 ? vColor : vRole < 1.5 ? uBack : vRole < 2.5 ? uBelly : vRole < 3.5 ? uEye : vRole < 4.5 ? uPupil : uNose;
  // the iris and the ear only near their own roles: at a Part's very edge the role can stray past the last one
  if (abs(vRole - 6.0) < 0.25) col = uIris;
  // an ear is the ear colour inside (7) and the back colour outside (8): next to each other, so that between the two
  // the role passes no other Part's
  else if (vRole > 6.75) col = vRole < 7.5 ? uEar : uBack;
  if (vPat > 0.5 && ((vRole > 0.5 && vRole < 1.5) || vRole > 7.5)) col = painted(col, uHeadPat, texture(uHeadTex, vHeadUV).rgb); // the head pattern
  if (abs(vLine) < 0.02) col = uInk; // the jaw line, where the mouth's red inside meets the jaw
  finalColor = vec4(lit(col, normalize(vN)), 1.0);
}`;

// ---- the drawn body: bends, the collar, head-on Bounces, the crossing bump

// No bend drawn tighter than BEND_R body radii: a point that bends tighter is nudged toward its neighbours' middle,
// again and again, until none does. Points before `pin` (the collar) stay put. Drawing only.
export function bendLimit(X, Y, n, r, pin = 1, rounds = 60) {
  const lim = (1 / (BEND_R * r)) * 1.05;
  let lo = pin, hi = n - 2;
  for (let it = 0; it < rounds; it++) {
    let a = Infinity, b = -1;
    for (let i = lo; i <= hi; i++) {
      const x1 = X[i] - X[i - 1], y1 = Y[i] - Y[i - 1], x2 = X[i + 1] - X[i], y2 = Y[i + 1] - Y[i];
      const l1 = Math.hypot(x1, y1), l2 = Math.hypot(x2, y2), cr = Math.abs(x1 * y2 - y1 * x2), dt = x1 * x2 + y1 * y2;
      // the turn here over the length it turns in, without an arctangent: sin for small turns, any turn past 90°
      if (dt < 0 || cr > lim * ((l1 + l2) / 2) * l1 * l2) {
        X[i] += ((X[i - 1] + X[i + 1]) / 2 - X[i]) * 0.5;
        Y[i] += ((Y[i - 1] + Y[i + 1]) / 2 - Y[i]) * 0.5;
        if (i < a) a = i;
        b = i;
      }
    }
    if (b < 0) return;
    lo = Math.max(pin, a - 1);
    hi = Math.min(n - 2, b + 1);
  }
}

// How high each point is lifted where the body crosses itself, in levels (× the lift height): the part nearer the
// head rises over the part farther back, one level above whatever is under it, so a stretch crossing the same place
// twice goes over both. A point counts as over another at least 6 radii farther back within its reach. A grid of
// reach-wide cells: each point looks only in the 3 × 3 cells around it. Each level is then smoothed along the body
// into a gentle bump. The grid is kept for crossingShade.
const G = { head: new Int32Array(0), next: new Int32Array(0), tmp: new Float32Array(0), raw: new Float32Array(0), x0: 0, y0: 0, cols: 0, rows: 0, reach: 1 };
function cellsAround(x, y, fn, span = 1) {
  const cx = Math.floor((x - G.x0) / G.reach), cy = Math.floor((y - G.y0) / G.reach);
  for (let gy = Math.max(0, cy - span); gy <= Math.min(G.rows - 1, cy + span); gy++) {
    for (let gx = Math.max(0, cx - span); gx <= Math.min(G.cols - 1, cx + span); gx++) {
      for (let j = G.head[gy * G.cols + gx]; j !== -1; j = G.next[j]) fn(j);
    }
  }
}
// How high the head must rise to go over its own body rather than into it: the trail lifts a stretch only where its
// own points cross, but the head is wider than the body and its snout reaches 1.5 hr ahead of its centre. So it looks
// along the whole head, from its back rim to its tip, for the body (well behind the neck) under it, by each place's
// half width and the body's own radius there, and lifts the head a level above the highest it finds, as crossingLift
// does. Uses crossingLift's grid.
export function headOverBody(X, Y, L, D, Rr, n, x, y, angle, hr) {
  const c = Math.cos(angle), sn = Math.sin(angle), far = hr * 4;
  let best = 0;
  for (let u = -1.2; u <= 1.5; u += 0.25) {
    // the head's half width here: about as wide as it is round its middle and back, narrowing toward the tip
    const px = x + c * u * hr, py = y + sn * u * hr, w = hr * (u < 0 ? 0.95 : 0.95 - 0.3 * u);
    cellsAround(px, py, (j) => {
      if (D[j] < far) return;
      // a full level by the time they touch, starting half as far again away: the head is wide and flat, so it must
      // be up before its edge meets the body's, not part way in as two stretches of body are
      const touch = w + Rr[j], dd = Math.hypot(px - X[j], py - Y[j]);
      // from nothing at that distance, however high the body there is itself lifted, so the head never jumps
      if (dd < touch * 1.5) best = Math.max(best, (L[j] + 1) * Math.min(1, (touch * 1.5 - dd) / (touch * 0.5)));
    }, Math.ceil((hr * 0.95 + G.reach) * 1.5 / G.reach));
  }
  const f = Math.floor(best);
  return f + smooth(best - f);
}
// The neck rises with a lifted head: all the way under the head's back, then easing down to the body's own height.
// The ease is long, because height is drawn up the screen: a short one shows as a crook just behind the head.
export function neckUp(L, D, n, headLift, hr) {
  const from = hr * 1.2, over = hr * 5;
  for (let i = 0; i < n && D[i] < from + over; i++) L[i] = Math.max(L[i], headLift * (1 - smooth((D[i] - from) / over)));
}
export function crossingLift(X, Y, n, r, stepD, out, levels = 4) {
  const reach = r * 2.1, gap = Math.ceil((r * 6) / stepD);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    if (X[i] < x0) x0 = X[i];
    if (X[i] > x1) x1 = X[i];
    if (Y[i] < y0) y0 = Y[i];
    if (Y[i] > y1) y1 = Y[i];
  }
  const cols = Math.floor((x1 - x0) / reach) + 1, rows = Math.floor((y1 - y0) / reach) + 1, cells = cols * rows;
  if (G.head.length < cells) G.head = new Int32Array(cells * 2);
  if (G.next.length < n) { G.next = new Int32Array(n * 2); G.tmp = new Float32Array(n * 2); G.raw = new Float32Array(n * 2); }
  Object.assign(G, { x0, y0, cols, rows, reach });
  const head = G.head, next = G.next, t = G.tmp, raw = G.raw;
  head.fill(-1, 0, cells);
  for (let i = n - 1; i >= 0; i--) {
    const c = Math.floor((Y[i] - y0) / reach) * cols + Math.floor((X[i] - x0) / reach);
    next[i] = head[c];
    head[c] = i;
  }
  out.fill(0, 0, n);
  // level by level: each pass lifts a point one level above the highest it is over, as the last pass left them
  for (let pass = 0; pass < levels; pass++) {
    let stacked = pass === 0; // the first pass finds the crossings; later ones only matter where they stack
    for (let i = 0; i < n; i++) {
      let best = 0;
      cellsAround(X[i], Y[i], (j) => {
        if (j < i + gap) return;
        const dd = Math.hypot(X[i] - X[j], Y[i] - Y[j]);
        if (dd >= reach) return;
        const k = Math.min(1, (1 - dd / reach) * 1.6);
        if (pass > 0 && out[j] > 0.5 && k > 0.5) stacked = true;
        best = Math.max(best, out[j] + k);
      });
      raw[i] = best;
    }
    // smoothed along the body: each bump spread out (a max filter), then blurred, a level at a time
    const W = Math.ceil(gap * 0.7);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) m = Math.max(m, raw[k] * (1 - Math.abs(k - i) / (W + 1)));
      t[i] = m;
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < n; i++) raw[i] = t[i];
      for (let i = 1; i < n - 1; i++) t[i] = (raw[i - 1] + 2 * raw[i] + raw[i + 1]) / 4;
    }
    let grew = false;
    for (let i = 0; i < n; i++) {
      const f = Math.floor(t[i]), v = f + smooth(t[i] - f);
      if (v > out[i] + 0.01) grew = true;
      out[i] = v;
    }
    if (!stacked || !grew) break;
  }
}

// Where a lifted stretch's shadow falls on the body under it: for each point, how much shadow (0..1). The light is
// the floor shadow's, so the shadow moves off down and to the right the higher the stretch is above the body.
export function crossingShade(X, Y, Z, L, Rr, n, r, stepD, out) {
  out.fill(0, 0, n);
  const gap = Math.ceil((r * 6) / stepD), RH = r * TALL;
  for (let i = 0; i < n; i++) {
    if (L[i] < 0.05) continue;
    // the shadow falls up to about 1.45 r per level away, and spreads 1.2 r round that: look that far
    const span = Math.ceil((1.45 * r * Math.ceil(L[i]) + 1.2 * r) / G.reach);
    cellsAround(X[i], Y[i], (j) => {
      if (j < i + gap) return;
      const above = Z[i] - RH * (Rr[i] / r) - (Z[j] + RH * (Rr[j] / r)); // from its underside to the other's top
      if (above <= 0) return;
      const k = above / (LIFT * r);
      const sx = X[i] + r * k * 0.65, sy = Y[i] + r * k * 1.3;
      const dd = Math.hypot(sx - X[j], sy - Y[j]) / (Rr[i] * 1.2);
      if (dd < 1) out[j] = Math.max(out[j], 1 - smooth(dd));
    }, span);
  }
}

// ---- shared geometry: the ring every body instance uses, and the shadow's ribbon
function ringTemplate() {
  const V = [], I = [];
  for (let e = 0; e < 2; e++) for (let j = 0; j <= M; j++) V.push(j / M, e);
  for (let j = 0; j < M; j++) { const q = j, w = j + M + 1; I.push(q, w, q + 1, q + 1, w, w + 1); }
  return { V: new Float32Array(V), I: new Uint32Array(I) };
}
function ribbonTemplate() {
  const V = [], I = [];
  for (let e = 0; e < 2; e++) for (let j = 0; j <= 4; j++) V.push(j / 4, e);
  for (let j = 0; j < 4; j++) { const q = j, w = j + 5; I.push(q, w, q + 1, q + 1, w, w + 1); }
  return { V: new Float32Array(V), I: new Uint32Array(I) };
}



// ---- PROTOTYPE, issue 270 (a fin and spikes on the back), not for merging. ?back=fin|spikes puts them on the
// Player's Snake (?backall=1: on every Snake, for the frame rate in a Swarm or a Giant Round).
//   ?backstyle=up (standing shapes) | painted (drawn on the back instead) | both (standing, with their outline painted under them)
//   ?backcross=fold (where the body crosses over them, they fold back flat) | lift (the stretch over them rises
//     higher) | none (they poke through, to show the problem)
//   ?backbend=bend (the fin bends with the body) | rigid (it keeps its shape, set by the body at its middle)
//   ?backlight=true (lit as the game lights everything) | up (lit as if they faced up, like the top of the back)
//   ?backreach=<body radii behind the head they may reach, default 20: the stretch nothing passes over when steering; all for the whole body>
//   ?finw=<the fin's half thickness at its base, in body radii, default 0.6>
//   ?finat=<share of the body's length from the head to the fin's front; default: as close to the head as it goes>
//   ?backshare=<share of the body's length the spikes may cover from the head, default 0.3; the smaller of this and backreach>
// Built on the CPU each frame as small grids, one per fin or spike, laid along the drawn body's spine.
export const PROTO_BACK = (() => {
  const q = new URLSearchParams(globalThis.location?.search ?? '');
  const kind = q.get('back');
  if (!kind) return null;
  return {
    kind, style: q.get('backstyle') ?? 'up', cross: q.get('backcross') ?? 'fold', bend: q.get('backbend') ?? 'bend',
    finAt: +(q.get('finat') ?? 0), share: +(q.get('backshare') ?? 0.3), light: q.get('backlight') ?? 'true', reach: q.get('backreach') === 'all' ? Infinity : +(q.get('backreach') ?? 20), all: q.get('backall') === '1',
  };
})();
// sizes in body radii: the fin's base along the spine and height; each spike's base and height, and the gap between
export const PROTO_FIN = { B: 2.8, H: 2.4, T: +(new URLSearchParams(globalThis.location?.search ?? '').get('finw') ?? 0.6), TIP: 1.12 }, FIN = PROTO_FIN, SPIKE = { B: 1.9, H: 2.4, T: 0.18, TIP: 1.35, GAP: 2.3 };
const SPIKE_FROM = 2.4; // hr behind the head's centre: the fin's front and the first spike, just behind where the top of the neck bends open with the mouth (HINGE - NECK_BEND = -2.3 hr)
// a piece's shape at (u along it 0..1, f up it 0..1): s along the spine from its front, z up from the spine's top,
// w across (a half thickness, or for painted pieces an arc round the tube), all in body radii; edge: how far from its
// rim, for the ink and the spikes' yellow
function finAt(u, f) {
  const { B, H, T, TIP } = FIN, tip = B * TIP;
  const le = tip * f ** 1.6, te = B + (tip - B) * f ** 3;
  const s = le + u * (te - le), edge = Math.min(s - le, te - s) * (1 - 0.3 * f);
  return { s, z: -0.3 + f * (H + 0.3), w: T * Math.max(0, 1 - f) ** 0.7 * Math.sqrt(Math.sin(Math.PI * u)), edge };
}
function spikeAt(u, f, k) {
  const { B, H, T, TIP } = SPIKE, tip = B * TIP;
  const le = tip * f, te = B + (tip - B) * f;
  const s = le + u * (te - le);
  return { s: s * k, z: (-0.25 + f * (H + 0.25)) * k, w: T * k * Math.sqrt(Math.max(0, 1 - 0.9 * f)) * Math.sqrt(Math.sin(Math.PI * u)), edge: Math.min(s - le, te - s) * k };
}
// painted: the fin's outline pressed flat over one side of the back; a spike as a diamond on the spine
function paintFinAt(u, f) {
  const p = finAt(u, f);
  return { s: p.s, z: 0, w: 0.12 + f * 1.35, edge: p.edge, flat: true };
}
function paintSpikeAt(u, f, k) {
  const L = SPIKE.B * 1.1 * k, s = u * L, half = 0.55 * k * Math.sin(Math.PI * u) ** 0.8;
  const w = (f * 2 - 1) * half;
  return { s, z: 0, w, edge: Math.max(0, half - Math.abs(w)) * 1.1, flat: true };
}
const BACK_V = `
in vec3 aPos; in vec3 aNormal; in vec2 aEdge;
out vec3 vN; out vec2 vEdge; out float vView;
${PROJECT}${DEPTH}
void main() {
  vN = aNormal; vEdge = aEdge; vView = aPos.y * ${KS} + aPos.z;
  gl_Position = vec4(screenOf(aPos), depthOf(aPos), 1.0);
}`;
// vEdge: (how far from the rim, in body radii; 0 fin, 1 spike)
const BACK_F = `
precision highp float;
in vec3 vN; in vec2 vEdge;
uniform vec3 uBack; uniform mat3 uBackPat; uniform vec3 uBelly; uniform mat3 uBellyPat; uniform vec3 uInk; uniform float uLightUp;
out vec4 finalColor;
${LIGHT}
void main() {
  vec3 col;
  if (vEdge.y > 1.5) col = vEdge.x < 0.09 ? uInk : uBack * 0.55; // the fin, painted
  else if (vEdge.y < 0.5) col = vEdge.x < 0.07 ? uInk : uBack;
  else col = vEdge.x < 0.06 ? uInk : vEdge.x < 0.28 ? vec3(0.98, 0.83, 0.2) : vec3(0.86, 0.17, 0.13);
  vec3 n = normalize(vN);
  if (uLightUp > 0.5) n = normalize(n + vec3(0.0, 0.3, 1.6));
  finalColor = vec4(lit(col, n), 1.0);
}`;
const FIN_GRID = [14, 10], SPIKE_GRID = [4, 4], PAINT_GRID = [14, 6];
const BACK_STRIDE = 8; // floats a vertex: x, y, z, normal x, y, z, edge, kind
function protoBackPieces(back, s, r, hr, len) {
  if (back.style === 'both') return [...protoBackPieces({ ...back, style: 'painted' }, s, r, hr, len), ...protoBackPieces({ ...back, style: 'up' }, s, r, hr, len)];
  const out = [];
  const painted = back.style === 'painted';
  if (back.kind === 'fin' || back.kind === 'both') {
    // its front a share of the body's length from the head, never nearer than the spikes start
    const reach = (back.reach ?? Infinity) * r;
    const d0 = Math.max(hr * SPIKE_FROM, Math.min(back.finAt * len, reach - FIN.B * FIN.TIP * r));
    if (d0 + FIN.B * FIN.TIP * r < len - r) out.push({ kind: painted ? 2 : 0, d0, k: 1, grid: painted ? PAINT_GRID : FIN_GRID, at: painted ? paintFinAt : finAt, len: FIN.B * FIN.TIP, H: FIN.H, painted });
  }
  if (back.kind === 'spikes' || back.kind === 'both') {
    // from SPIKE_FROM hr behind the head to the last stretch before the tail, smaller toward the tail
    const from = hr * SPIKE_FROM, to = Math.min(len - 2.5 * r, Math.min((back.reach ?? Infinity) * r, (back.share ?? 1) * len)); // (each spike's front inside that stretch)
    for (let d0 = from; d0 < to; d0 += SPIKE.GAP * r) {
      const k = 1 - 0.55 * ((d0 - from) / Math.max(1, to - from));
      out.push({ kind: 1, d0, k, grid: painted ? PAINT_GRID.map((g) => Math.ceil(g / 2)) : SPIKE_GRID, at: painted ? paintSpikeAt : spikeAt, len: SPIKE.B * SPIKE.TIP * k, H: SPIKE.H * k, painted });
    }
  }
  return out;
}
// ---- end of the prototype's own block

export function createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin = 'plain', probe = null, breaks = {}, back = PROTO_BACK }) {
  // every Snake wears Plain (spec 8.2), but the Player's wears `playerSkin` (?skin=, section 14); `skins` is what
  // loadSkins gives. A Skin's textures and head model are made once, when a Snake first wears it.
  // probe (the parts-and-motion checker only, spec 12): { body, head } fragment shaders drawn in place of the game's,
  // with each view's own uniforms `probe` (uMode, uSnake) as resource p. breaks (the checker's proof only): models
  // that each break a rule on purpose: round (Bounce corners not rounded), bump (no crossing bump), shape (the neck
  // doesn't rise with the head), bendOld (the upper head bends ahead of a hinge mid-head, as it once did, and the
  // neck stays put).
  const kits = new Map();
  const kit = (name) => {
    if (!kits.has(name)) kits.set(name, { skin: skins[name].skin, tex: skinTextures(skins[name]), geo: headGeometries(skins[name].skin) });
    return kits.get(name);
  };
  const ring = ringTemplate(), rib = ribbonTemplate();
  const ringBuf = new Buffer({ data: ring.V, usage: BufferUsage.VERTEX });
  const ringIdx = new Buffer({ data: ring.I, usage: BufferUsage.INDEX });
  const ribBuf = new Buffer({ data: rib.V, usage: BufferUsage.VERTEX });
  const ribIdx = new Buffer({ data: rib.I, usage: BufferUsage.INDEX });
  const quadGeo = new Geometry({
    attributes: { aCorner: { buffer: new Buffer({ data: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), usage: BufferUsage.VERTEX }), format: 'float32x2' } },
    indexBuffer: new Buffer({ data: new Uint32Array([0, 1, 2, 1, 3, 2]), usage: BufferUsage.INDEX }),
  });
  const solid = () => {
    const s = State.for2d();
    s.depthTest = true;
    s.depthMask = true;
    s.blend = false;
    s.culling = false;
    return s;
  };
  const depthOnly = State.for2d(); // blended to nothing, so only depth is written
  depthOnly.depthTest = true;
  depthOnly.depthMask = true;
  depthOnly.blend = true;
  const shadowState = State.for2d(); // behind every Snake, and drawn once where shadows overlap
  shadowState.depthTest = true;
  shadowState.depthMask = true;
  shadowState.blend = true;
  const f32 = (value) => ({ value, type: 'f32' });
  const v3 = (c) => ({ value: f3(c), type: 'vec3<f32>' });
  const m3 = () => ({ value: new Float32Array(9), type: 'mat3x3<f32>' }); // a region's three pattern colours
  const depthU = () => new UniformGroup({ uSlice: f32(0.5), uHalf: f32(0.01), uRefY: f32(0), uSpan: f32(1000) });

  // instance attributes, read twice from one buffer: the point at the stretch's head end, and the next one
  const instAttrs = (buf, tmpl) => ({
    aRing: { buffer: tmpl, format: 'float32x2' },
    aA: { buffer: buf, format: 'float32x4', stride: 48, offset: 0, instance: true },
    aAd: { buffer: buf, format: 'float32x4', stride: 48, offset: 16, instance: true },
    aAs: { buffer: buf, format: 'float32x4', stride: 48, offset: 32, instance: true },
    aB: { buffer: buf, format: 'float32x4', stride: 48, offset: 48, instance: true },
    aBd: { buffer: buf, format: 'float32x4', stride: 48, offset: 64, instance: true },
    aBs: { buffer: buf, format: 'float32x4', stride: 48, offset: 80, instance: true },
  });

  function view() {
    const c = new Container();
    const cap = 256;
    const inst = new Buffer({ data: new Float32Array(cap * 12), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const bodyGeo = new Geometry({ attributes: instAttrs(inst, ringBuf), indexBuffer: ringIdx, instanceCount: 1 });
    const shadowGeo = new Geometry({ attributes: instAttrs(inst, ribBuf), indexBuffer: ribIdx, instanceCount: 1 });
    const colors = new UniformGroup({ uBack: v3([0, 0, 0]), uBackPat: m3(), uBelly: v3([0, 0, 0]), uBellyPat: m3(), uHeadPat: m3(), uInk: v3(INK), uEye: v3([0, 0, 0]), uPupil: v3(INK), uNose: v3(INK), uIris: v3(INK), uEar: v3([0, 0, 0]) });
    const head = new UniformGroup({
      uHead: { value: new Float32Array(4), type: 'vec4<f32>' }, uHead2: { value: new Float32Array(4), type: 'vec4<f32>' },
      uLookL: { value: new Float32Array(3), type: 'vec3<f32>' }, uLookR: { value: new Float32Array(3), type: 'vec3<f32>' },
      uEyeC: { value: new Float32Array(3), type: 'vec3<f32>' },
    });
    const bodyD = depthU(), headD = depthU(), jawFarD = depthU();
    const bodyU = new UniformGroup({ uR0: f32(10), uRH: f32(7.8), uCollar: f32(0), uHingeA: { value: new Float32Array(4), type: 'vec4<f32>' }, uHingeB: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const probeU = probe ? new UniformGroup({ uMode: f32(0), uSnake: f32(1) }) : null;
    const probeRes = probe ? { p: probeU } : {};
    // a Skin's meshes for this Snake, made the first time it wears that Skin
    const dressed = new Map();
    const dress = (name) => {
      if (dressed.has(name)) return dressed.get(name);
      const { tex, geo } = kit(name);
      const body = new Mesh({
        geometry: bodyGeo,
        shader: Shader.from({
          gl: { vertex: BODY_V, fragment: probe ? probe.body : BODY_F },
          resources: { uTex: tex.pattern.source, uSampler: tex.pattern.source.style, uFront: tex.front.source, uFrontSampler: tex.front.source.style, c: colors, d: bodyD, b: bodyU, ...probeRes },
        }),
      });
      const headShader = (d, only) => Shader.from({ gl: { vertex: HEAD_V, fragment: probe ? probe.head : HEAD_F }, resources: { uHeadTex: tex.head.source, uHeadSampler: tex.head.source.style, c: colors, h: head, d, m: new UniformGroup({ uDepthOnly: f32(only) }), ...probeRes } });
      const upper = new Mesh({ geometry: geo.upper, shader: headShader(headD, 0) });
      const jawDepth = new Mesh({ geometry: geo.jaw, shader: headShader(headD, 1) }); // in the Snake's own slice, depth only
      const jaw = new Mesh({ geometry: geo.jaw, shader: headShader(jawFarD, 0) }); // in colour, under Food and every Snake
      body.state = solid();
      upper.state = solid();
      jaw.state = solid();
      jawDepth.state = depthOnly;
      for (const m of [body, upper, jaw, jawDepth]) m.cullable = false;
      const set = { body, upper, jaw, jawDepth };
      dressed.set(name, set);
      return set;
    };
    const headShadowU = new UniformGroup({ uAt: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const headShadow = new Mesh({ geometry: quadGeo, shader: Shader.from({ gl: { vertex: HEAD_SHADOW_V, fragment: HEAD_SHADOW_F }, resources: { s: headShadowU } }) });
    headShadow.state = shadowState;
    headShadow.cullable = false;
    const shadow = new Mesh({ geometry: shadowGeo, shader: Shader.from({ gl: { vertex: SHADOW_V, fragment: SHADOW_F }, resources: {} }) });
    shadow.state = shadowState;
    shadow.cullable = false;
    shadowLayer.addChild(shadow, headShadow);
    shadow.visible = headShadow.visible = false;
    // PROTOTYPE, issue 270: the fin and spikes, rebuilt each frame
    const backBuf = new Buffer({ data: new Float32Array(BACK_STRIDE * 3), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const backIdx = new Buffer({ data: new Uint32Array([0, 0, 0]), usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
    const backGeo = new Geometry({
      attributes: {
        aPos: { buffer: backBuf, format: 'float32x3', stride: BACK_STRIDE * 4, offset: 0 },
        aNormal: { buffer: backBuf, format: 'float32x3', stride: BACK_STRIDE * 4, offset: 12 },
        aEdge: { buffer: backBuf, format: 'float32x2', stride: BACK_STRIDE * 4, offset: 24 },
      },
      indexBuffer: backIdx,
    });
    const backMesh = new Mesh({ geometry: backGeo, shader: Shader.from({ gl: { vertex: BACK_V, fragment: BACK_F }, resources: { c: colors, d: bodyD, l: new UniformGroup({ uLightUp: f32(back?.light === 'up' ? 1 : 0) }) } }) });
    backMesh.state = solid();
    backMesh.cullable = false;
    backMesh.visible = false;
    c.addChild(backMesh);
    let on = null, shown = false; // the Skin it wears now; whether its pieces outside its container show
    // what render.js hides when the Snake is off screen: the pieces that live outside its container
    const under = {
      set visible(yes) { shown = yes; shadow.visible = headShadow.visible = yes; if (on) on.jaw.visible = yes; },
      get visible() { return shown; },
    };
    // put on a Skin: its meshes in place of the last one's, in the same places among the layers' children
    const wear = (v, name) => {
      if (v.skin === name) return;
      let at = jawLayer.children.length;
      if (on) { at = jawLayer.getChildIndex(on.jaw); c.removeChild(on.jawDepth, on.body, on.upper); jawLayer.removeChild(on.jaw); }
      on = dress(name);
      c.addChildAt(on.jawDepth, 0);
      c.addChildAt(on.body, 1);
      c.addChildAt(on.upper, 2);
      jawLayer.addChildAt(on.jaw, at);
      on.jaw.visible = shown;
      v.skin = name;
      v.meshes = on;
      v.look = -1;
    };
    const v = {
      c, jaw: under, wear, skin: null, meshes: null, back: backMesh, backBuf, backIdx, bsig: null, bfold: null, u: { colors, head, bodyD, headD, jawFarD, headShadow: headShadowU, body: bodyU, probe: probeU },
      inst, bodyGeo, shadowGeo, cap, near: 0, open: 0, ha: null, look: -1, n: 0, stepD: 1, HZ: 0, hr: 1,
      X: new Float32Array(cap), Y: new Float32Array(cap), D: new Float32Array(cap), Rr: new Float32Array(cap), L: new Float32Array(cap), Z: new Float32Array(cap), SH: new Float32Array(cap),
    };
    wear(v, 'plain'); // until it's drawn
    return v;
  }
  function grow(v, n) {
    if (n <= v.cap) return;
    const cap = Math.ceil(n * 1.5);
    v.cap = cap;
    v.inst.data = new Float32Array(cap * 12);
    for (const k of ['X', 'Y', 'D', 'Rr', 'L', 'Z', 'SH']) v[k] = new Float32Array(cap);
  }

  // The chomp (spec 8.2): opens over MOUTH_OPEN seconds while `want`, shuts over MOUTH_SHUT.
  function step(v, want, dt) {
    v.near = Math.max(0, Math.min(1, v.near + (want ? dt / MOUTH_OPEN : -dt / MOUTH_SHUT)));
    v.open = Math.sin((v.near * Math.PI) / 2);
  }
  function reset(v) {
    v.near = 0;
    v.open = 0;
    v.ha = null;
    v.jaw.visible = false;
  }

  // Depth slices, back to front in the order the views are given. The jaws' colour pass gets a matching slice in a
  // range behind every Snake (and in front of the shadows).
  function order(views) {
    const gap = 1.8 / SLICES, far = 0.04 / SLICES;
    const n = views.length, first = Math.max(0, n - SLICES);
    views.forEach((v, k) => {
      const kk = Math.max(0, k - first);
      const slice = 0.9 - (kk + 0.5) * gap;
      v.u.bodyD.uniforms.uSlice = v.u.headD.uniforms.uSlice = slice;
      v.u.bodyD.uniforms.uHalf = v.u.headD.uniforms.uHalf = gap * 0.45;
      v.u.jawFarD.uniforms.uSlice = 0.97 - (kk + 0.5) * far;
      v.u.jawFarD.uniforms.uHalf = far * 0.45;
    });
  }

  function setColors(v, color) {
    const k = skinColors(kit(v.skin).skin, color), u = v.u.colors.uniforms;
    u.uBack.set(f3(k.back));
    u.uBackPat.set(f3(k.backPattern.flat()));
    u.uHeadPat.set(f3(k.headPattern.flat()));
    u.uBelly.set(f3(k.belly));
    u.uBellyPat.set(f3(k.bellyPattern.flat()));
    u.uEye.set(f3(k.eye));
    u.uPupil.set(f3(k.pupil));
    u.uNose.set(f3(k.nose));
    u.uIris.set(f3(k.iris ?? k.pupil));
    u.uEar.set(f3(k.ear ?? k.back));
  }

  // a pupil's move in head space toward where the Snake wants to go, kept on its eye ball
  function lookAt(out, rel, sd, { R, at, turn }) {
    if (turn) { // turned on the ball, as far sideways as the default pupil slides
      out[0] = LOOK_TURN * Math.sin(rel);
      return;
    }
    const x0 = at[0], y0 = sd * at[1];
    const du = LOOK[0] * (Math.cos(rel) - 1), dv = LOOK[1] * Math.sin(rel);
    const h = (x, y) => Math.sqrt(Math.max(0, 1 - (x / R[0]) ** 2 - (y / R[1]) ** 2));
    out[0] = du;
    out[1] = dv;
    out[2] = R[2] * (h(x0 + du, y0 + dv) - h(x0, y0));
  }

  const at = [0, 0];
  function draw(v, s, dt) {
    v.wear(v, s.isPlayer ? playerSkin : 'plain');
    if (v.look !== s.color) {
      v.look = s.color;
      setColors(v, s.color);
    }
    const r = s.r, hr = headRadius(s) * HEAD_DRAWN, len = bodyLength(s.L), stepD = Math.max(3, r * 0.4);
    const count = Math.floor(len / stepD) + 1;
    grow(v, count);
    const { X, Y, D, Rr, L, Z } = v;
    let n = 0;
    for (let d = 0; d <= len; d += stepD) {
      slitherPoint(s, d, at);
      X[n] = at[0];
      Y[n] = at[1];
      D[n] = d;
      Rr[n] = r * taperAt(s, d);
      n++;
    }
    // The head swings round to a sudden new heading (a Bounce turns it by up to 90°) over about 0.05 s; ordinary
    // steering it follows exactly.
    if (v.ha == null) v.ha = s.angle;
    const turn = Math.atan2(Math.sin(s.angle - v.ha), Math.cos(s.angle - v.ha));
    const ease = Math.max(0, Math.min(1, (Math.abs(turn) - 0.1) / 0.4));
    v.ha = ease > 0 ? v.ha + turn * Math.min(1, dt / (0.05 * ease)) : s.angle;
    // The neck follows the head's drawn heading: while the head swings round, the neck behind it turns with it
    // about the head, all of it under the collar and less and less behind, so the head never turns into its own
    // neck. In ordinary steering the head points along the trail, so the neck curves with it, untouched.
    const k0 = Math.min(n - 1, Math.max(1, Math.round((hr * 0.5) / stepD)));
    const along = Math.atan2(Y[0] - Y[k0], X[0] - X[k0]);
    const delta = Math.atan2(Math.sin(v.ha - along), Math.cos(v.ha - along));
    const C0 = hr * COLLAR, C1 = C0 + hr * NECK_TURN;
    let pin = 1;
    for (let i = 0; i < n && D[i] < C1; i++) {
      if (D[i] < C0) pin = i + 1;
      if (Math.abs(delta) < 1e-3) continue;
      const a = delta * (1 - smooth((D[i] - C0) / (C1 - C0))), c = Math.cos(a), sn = Math.sin(a);
      const dx = X[i] - s.x, dy = Y[i] - s.y;
      X[i] = s.x + dx * c - dy * sn;
      Y[i] = s.y + dx * sn + dy * c;
    }
    if (!breaks.round) bendLimit(X, Y, n, r, Math.min(pin, n - 1));
    crossingLift(X, Y, n, r, stepD, L);
    // the head's tip: the slope of the neck's own bump just behind it, before the head lifts the neck. Only ever up
    // (going up onto its own body): coming down off it the head stays level, lifted, since tipped nose down it would
    // sink its back, and the ears on it, into the raised neck behind it.
    const back = Math.min(n - 1, Math.round((hr * 2.5) / stepD));
    const slope = (Math.max(0, L[0] - L[back]) * LIFT * r) / Math.max(1, D[back]);
    // the head is never lower than its neck
    let headLift = L[0];
    if (!breaks.shape) {
      for (let i = 0; i < n && D[i] < hr * 1.7; i++) headLift = Math.max(headLift, L[i]);
      headLift = Math.max(headLift, headOverBody(X, Y, L, D, Rr, n, s.x, s.y, v.ha, hr));
      neckUp(L, D, n, headLift, hr);
    }
    v.n = n;
    protoBackLift(v, s, r, hr, len, stepD); // PROTOTYPE, issue 270
    const RH = r * TALL, LIFTH = breaks.bump ? 0 : r * LIFT;
    for (let i = 0; i < n; i++) Z[i] = RH * (Rr[i] / r) + L[i] * LIFTH;
    crossingShade(X, Y, Z, L, Rr, n, r, stepD, v.SH);
    const F = v.inst.data, SH = v.SH;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = X[a] - X[b], ty = Y[a] - Y[b];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const tip = i === n - 1 ? 0.05 : 1, o = i * 12;
      F[o] = X[i]; F[o + 1] = Y[i]; F[o + 2] = Z[i]; F[o + 3] = Rr[i] * tip;
      F[o + 4] = D[i]; F[o + 5] = tx; F[o + 6] = ty; F[o + 7] = L[i];
      F[o + 8] = SH[i];
    }
    v.inst.update(n * 48);
    v.bodyGeo.instanceCount = v.shadowGeo.instanceCount = Math.max(1, n - 1);
    v.n = n;
    v.stepD = stepD;
    v.jaw.visible = true;

    const hu = v.u.head.uniforms;
    v.hr = hr;
    v.HZ = 0.42 * hr + headLift * LIFTH;
    hu.uHead[0] = s.x; hu.uHead[1] = s.y; hu.uHead[2] = v.ha; hu.uHead[3] = hr;
    hu.uHead2[0] = v.open * MOUTH_ANGLE;
    hu.uHead2[1] = v.HZ;
    hu.uHead2[3] = breaks.bendOld ? 1 : 0;
    const bu = v.u.body.uniforms; // the head, for the top of the neck to bend open with it
    bu.uHingeA[0] = s.x; bu.uHingeA[1] = s.y; bu.uHingeA[2] = v.ha; bu.uHingeA[3] = hr;
    bu.uHingeB[0] = v.HZ; bu.uHingeB[1] = breaks.bendOld ? 0 : hu.uHead2[0];
    hu.uHead2[2] = v.tip = Math.max(-TIP_MAX, Math.min(TIP_MAX, Math.atan(slope)));
    const wa = s.wantAngle ?? s.angle, rel = Math.atan2(Math.sin(wa - v.ha), Math.cos(wa - v.ha));
    const eye = kit(v.skin).geo.eye;
    if (eye.turn) hu.uEyeC.set(eye.turn);
    lookAt(hu.uLookL, rel, -1, eye);
    lookAt(hu.uLookR, rel, 1, eye);
    const span = len + hr * 4;
    v.u.body.uniforms.uR0 = r;
    v.u.body.uniforms.uRH = RH;
    v.u.body.uniforms.uCollar = hr * COLLAR;
    // the head's shadow, off down and to the right as the body's is, further the higher the head
    const ho = 0.3 + headLift * 1.3 * (LIFT / 1.9), hs = v.u.headShadow.uniforms.uAt;
    hs[0] = s.x + r * ho * 0.5; hs[1] = s.y + r * (0.55 + ho); hs[2] = v.ha; hs[3] = hr;
    for (const d of [v.u.bodyD, v.u.headD]) { d.uniforms.uRefY = s.y; d.uniforms.uSpan = span; }
    v.u.jawFarD.uniforms.uRefY = s.y;
    v.u.jawFarD.uniforms.uSpan = hr * 4;
    protoBack(v, s, r, hr, len, stepD, dt); // PROTOTYPE, issue 270
  }
  // PROTOTYPE, issue 270: the fin and spikes for one Snake, laid along its drawn spine; folded back flat where the
  // body above (or the head) leaves them no room, if back.cross is 'fold' or 'lift'
  function protoBackLift(v, s, r, hr, len, stepD) {
    if (!back || back.cross !== 'lift' || !(s.isPlayer || back.all)) return;
    const { X, Y, L, Rr, n } = v, RH = r * TALL, gap = Math.ceil((r * 6) / stepD), reach = r * 2.1;
    const need = (v.bneed && v.bneed.length >= n) ? v.bneed : (v.bneed = new Float32Array(Math.ceil(n * 1.5)));
    need.fill(0, 0, n);
    for (const p of protoBackPieces(back, s, r, hr, len)) {
      if (p.painted) continue;
      for (let ss = 0; ss <= p.len; ss += 0.5) {
        const j = Math.min(n - 1, Math.round((p.d0 + ss * r) / stepD));
        const extra = (2 * RH * (Rr[j] / r) + (p.H + 0.2) * r) / (LIFT * r);
        cellsAround(X[j], Y[j], (i) => {
          if (i > j - gap) return;
          const dd = Math.hypot(X[i] - X[j], Y[i] - Y[j]);
          if (dd >= reach) return;
          const k = Math.min(1, (1 - dd / reach) * 1.6);
          need[i] = Math.max(need[i], (L[j] + extra) * k);
        });
      }
    }
    const W = Math.ceil(gap * 0.7), t = new Float32Array(n);
    for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) m = Math.max(m, need[k] * (1 - Math.abs(k - i) / (W + 1))); t[i] = m; }
    for (let it = 0; it < 3; it++) for (let i = 1; i < n - 1; i++) need[i] = (t[i - 1] + 2 * t[i] + t[i + 1]) / 4, t[i] = need[i];
    for (let i = 0; i < n; i++) L[i] = Math.max(L[i], t[i]);
  }
  function protoBack(v, s, r, hr, len, stepD, dt) {
    const mesh = v.back;
    const on = !!back && (s.isPlayer || back.all);
    mesh.visible = on;
    if (!on) return;
    const { X, Y, Z, Rr, n } = v, RH = r * TALL, gap = Math.ceil((r * 6) / stepD);
    const pieces = protoBackPieces(back, s, r, hr, len);
    // the body at a distance d from the head: where, which way toward the tail, the tube's middle height, its radius
    const fr = { x: 0, y: 0, tx: 1, ty: 0, z: 0, rr: r };
    const frame = (d) => {
      const fi = Math.max(0, Math.min(n - 1.001, d / stepD)), i = Math.floor(fi), t = fi - i;
      fr.x = X[i] + (X[i + 1] - X[i]) * t; fr.y = Y[i] + (Y[i + 1] - Y[i]) * t;
      fr.z = Z[i] + (Z[i + 1] - Z[i]) * t; fr.rr = Rr[i] + (Rr[i + 1] - Rr[i]) * t;
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 2);
      let tx = X[b] - X[a], ty = Y[b] - Y[a];
      const tl = Math.hypot(tx, ty) || 1;
      fr.tx = tx / tl; fr.ty = ty / tl;
      return fr;
    };
    // how many vertices, and the triangles, for this set of pieces (rebuilt only when the set changes)
    const sig = pieces.map((p) => p.grid.join('x') + (p.painted ? 'p' : '')).join(',');
    let nv = 0;
    for (const p of pieces) p.base = nv, nv += (p.grid[0] + 1) * (p.grid[1] + 1) * (p.painted ? 1 : 2);
    if (sig !== v.bsig) {
      v.bsig = sig;
      const I = [];
      for (const p of pieces) {
        const [nu, nf] = p.grid, row = nu + 1, sheet = row * (nf + 1);
        for (let sd = 0; sd < (p.painted ? 1 : 2); sd++) for (let j = 0; j < nf; j++) for (let i = 0; i < nu; i++) {
          const q = p.base + sd * sheet + j * row + i;
          I.push(q, q + 1, q + row, q + 1, q + row + 1, q + row);
        }
      }
      v.backIdx.data = new Uint32Array(I.length ? I : [0, 0, 0]);
      v.backBuf.data = new Float32Array(Math.max(1, nv) * BACK_STRIDE);
      v.bfold = new Float32Array(pieces.length);
    }
    const F = v.backBuf.data;
    pieces.forEach((p, pi) => {
      // room above it: the lowest underside of any stretch well ahead of it (or the head) over its base
      let clear = Infinity;
      if (!p.painted && back.cross !== 'none') {
        for (let ss = 0; ss <= p.len; ss += 0.4) {
          const j = Math.min(n - 1, Math.round((p.d0 + ss * r) / stepD)), top = Z[j] + RH * (Rr[j] / r);
          cellsAround(X[j], Y[j], (i) => {
            if (i > j - gap) return;
            if (Math.hypot(X[i] - X[j], Y[i] - Y[j]) < Rr[i] * 1.05 + 0.3 * r) clear = Math.min(clear, Z[i] - RH * (Rr[i] / r) - top);
          });
          if (j > gap && Math.hypot(s.x - X[j], s.y - Y[j]) < hr * 1.4) clear = Math.min(clear, v.HZ - top);
        }
      }
      const room = clear / r - 0.15, want = room >= p.H ? 0 : Math.acos(Math.max(0, Math.min(1, room / p.H)));
      // down at once, back up over about 0.1 s
      v.bfold[pi] = want >= v.bfold[pi] ? want : v.bfold[pi] + (want - v.bfold[pi]) * Math.min(1, dt / 0.1);
      const a = v.bfold[pi], ca = Math.cos(a), sa = Math.sin(a);
      const [nu, nf] = p.grid, row = nu + 1, sheet = row * (nf + 1);
      const mid = frame(p.d0 + (p.len / 2) * r), m = { ...mid };
      for (let sd = 0; sd < (p.painted ? 1 : 2); sd++) {
        const side = sd ? -1 : 1;
        for (let j = 0; j <= nf; j++) for (let i = 0; i <= nu; i++) {
          const q = (p.base + sd * sheet + j * row + i) * BACK_STRIDE;
          const g = p.at(i / nu, j / nf, p.k); // (a small object a vertex: fine for a prototype)
          let x, y, z, ox, oy, oz;
          if (p.painted) {
            const b = frame(p.d0 + g.s * r), nx = -b.ty, ny = b.tx, rh = RH * (b.rr / r), phi = (g.w * r) / b.rr;
            x = b.x + nx * Math.sin(phi) * b.rr; y = b.y + ny * Math.sin(phi) * b.rr; z = b.z + Math.cos(phi) * rh + 0.03 * r;
            ox = nx * Math.sin(phi); oy = ny * Math.sin(phi); oz = Math.cos(phi);
          } else {
            const ss = g.s + Math.max(0, g.z) * sa, zz = g.z * ca + 0.12 * sa * smooth(g.z / 0.5);
            const b = back.bend === 'rigid' ? m : frame(p.d0 + ss * r), nx = -b.ty, ny = b.tx, w = g.w * side * r;
            const along = back.bend === 'rigid' ? (ss - p.len / 2) * r : 0;
            x = b.x + b.tx * along + nx * w; y = b.y + b.ty * along + ny * w;
            z = b.z + RH * (b.rr / r) + zz * r;
            ox = nx * side; oy = ny * side; oz = 0.2;
          }
          F[q] = x; F[q + 1] = y; F[q + 2] = z; F[q + 3] = ox; F[q + 4] = oy; F[q + 5] = oz; F[q + 6] = g.edge; F[q + 7] = p.kind;
        }
        // normals across the grid, turned to face out
        for (let j = 0; j <= nf; j++) for (let i = 0; i <= nu; i++) {
          const at = (ii, jj) => (p.base + sd * sheet + Math.max(0, Math.min(nf, jj)) * row + Math.max(0, Math.min(nu, ii))) * BACK_STRIDE;
          const a1 = at(i + 1, j), a0 = at(i - 1, j), b1 = at(i, j + 1), b0 = at(i, j - 1), q = at(i, j);
          const ux = F[a1] - F[a0], uy = F[a1 + 1] - F[a0 + 1], uz = F[a1 + 2] - F[a0 + 2];
          const fx = F[b1] - F[b0], fy = F[b1 + 1] - F[b0 + 1], fz = F[b1 + 2] - F[b0 + 2];
          let cx = uy * fz - uz * fy, cy = uz * fx - ux * fz, cz = ux * fy - uy * fx, cl = Math.hypot(cx, cy, cz);
          if (cl < 1e-6) { cx = F[q + 3]; cy = F[q + 4]; cz = F[q + 5]; cl = Math.hypot(cx, cy, cz) || 1; }
          if (cx * F[q + 3] + cy * F[q + 4] + cz * F[q + 5] < 0) cl = -cl;
          F[q + 3] = cx / cl; F[q + 4] = cy / cl; F[q + 5] = cz / cl;
        }
      }
    });
    v.backBuf.update();
  }

  // Where the effects go on the model: the middle of the drawn mouth, raised with the head, on the screen (the
  // world's x, and y with the height drawn up the screen); how high the head's base is; a point along the drawn
  // body, raised to the top of the tube.
  function mouthAt(v, s, out) {
    const ha = v.ha ?? s.angle, hr = v.hr ?? headRadius(s), tp = v.tip ?? 0;
    // tipped up with the head about its back, as the head is drawn
    const c = Math.cos(tp), sn = Math.sin(tp), du = MOUTH_U - TIP_PIVOT;
    const mu = TIP_PIVOT + du * c - 0.1 * sn, mz = du * sn + 0.1 * c;
    out[0] = s.x + Math.cos(ha) * hr * mu;
    out[1] = s.y + Math.sin(ha) * hr * mu - K * ((v.HZ ?? 0.42 * hr) + mz * hr);
    return out;
  }
  const headZ = (v) => v.HZ;
  function bodyAt(v, s, d, out) {
    if (!v.n) return slitherPoint(s, d, out);
    const i = Math.min(v.n - 1, Math.max(0, Math.round(d / v.stepD)));
    out[0] = v.X[i];
    out[1] = v.Y[i] - K * v.Z[i];
    return out;
  }

  return { view, draw, step, reset, order, mouthAt, headZ, bodyAt, mesh: true };
}
