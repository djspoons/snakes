// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Snakes drawn as solid 3D models (spec 8.2, 11): every Snake is the same model, wearing the Plain Skin (from its
// folder, skins/plain/, by way of skin-folders.js) in its own color; with
// ?skin= the Player's wears a hidden one, Tiger or Wolf. The floor stays flat, seen from straight above; a point at a
// height h above it is drawn K × h up the screen.
//
// - The body is a tube built on the GPU by instancing: one instance per stretch between two points along the drawn
//   body. The CPU writes 8 numbers per point: where, how high, how wide, how far from the head, which way, how lifted.
// - The head is one model, sent to the GPU once and shared by every Snake. The vertex shader turns it to the
//   heading, turns the upper head open on the hinge at its back, tips it with the neck's slope and lifts it with the
//   neck, from a few numbers per head. The top of the neck just behind the head bends open with it. Its Parts (teeth, eyes, nostrils) are fixed Parts from the Parts library (below).
// - A Skin may pick a tail end, a rigid flat Part placed behind the tail's tip each frame by a few numbers, as the head is.
// - A Skin may pick a Part on the back, shapes standing on the spine just behind the head: each piece is a template sent
//   once, laid along the drawn spine on the GPU from the spine's points over that stretch and a few numbers a piece.
// - Where a Snake crosses itself, the part nearer the head rises over the part farther back (the crossing bump). A
//   grid of cells as wide as the reach finds those places, rather than checking every pair of points.
// - Each Snake has its own slice of the depth buffer, back to front in the order of section 8.2, so two Snakes
//   never mix. Inside its slice depth sorts the Snake's own Parts.
// - The lower jaw is drawn twice, so it goes under every other Snake (and under Food) but over its own body where
//   it really is in front: once in color, before Food, in a depth range behind every Snake; and once again in the
//   Snake's own slice, writing depth only, before the rest of the Snake.
// - Shadows are soft ribbons on the floor, written to depth behind every Snake, so overlapping shadows don't darken
//   each other.
//
// The interface: view, step, reset and draw for each Snake, plus order(views) to hand out the depth slices and
// mouthAt, headZ and bodyAt for the effects drawn on the model (spec 8.2, What's on top).

import { Container, Geometry, Mesh, Shader, Buffer, BufferUsage, State, Texture, UniformGroup } from 'pixi.js';
import { slitherPoint, taperAt, TAPER_TIP } from './slither.js';
import { bodyLength, headRadius, MOUTH_OPEN, MOUTH_SHUT, MAX_R } from '../logic/rules.js';
import { skinColors, INK, PERIOD, BELLY_HALF, PATTERN_U, PATTERN_V } from './skins.js';

export const K = 0.65; // how far up the screen a unit of height is drawn
export const HEAD_DRAWN = 1.3; // the head is drawn this × its hit radius (hr below is the drawn one)
const MOUTH_U = 0.6; // the middle of the drawn mouth, × hr ahead of the head's center
const M = 16; // the tube's sides
export const COLLAR = 1.2; // the collar's length, × hr: the head–neck seam's band on the neck, and no more
// The point of the body pattern that sits at the collar's back edge, in units: where the biggest Snake's collar ends, so
// a Snake of any size shows behind its collar what the biggest does (issue 326).
export const PATTERN_AT_COLLAR = COLLAR * HEAD_DRAWN * headRadius({ r: MAX_R });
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
export const TALL = 0.78; // how tall the tube is, × its width
const SLICES = 64; // depth slices: more Snakes than this share the frontmost and backmost
const f3 = (c) => new Float32Array(c.map((x) => x / 255));
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---- a Skin's pictures as textures (spec 8.2): the body pattern (repeating), its stripe map (nearest: which texels
// are a stripe down the whole body) and the head pattern. `pics` is what loadSkins gives for the Skin.
function skinTextures(pics) {
  if (pics.tex) return pics.tex;
  const tex = (canvas, nearest = false, repeat = true) => {
    const t = Texture.from(canvas);
    if (repeat) t.source.style.addressMode = 'repeat';
    if (nearest) t.source.style.scaleMode = 'nearest';
    t.source.style.update?.();
    return t;
  };
  pics.tex = { pattern: tex(pics.body), stripes: tex(pics.stripes, true), head: tex(pics.head, false, false) };
  return pics.tex;
}

// ---- the head model and the Parts library, in head space (units of hr): u forward, v to the side, w up. Every
// Part is a grid surface F(a, b) for a, b in 0..1. Each vertex: position, normal, a fixed color or a color role
// (1 back, 2 belly, 3 eye white, 4 pupil, 5 nose, 6 iris, 7 inside an ear, 8 an ear's outside, in the back color), the
// piece it is on (0 the lower jaw, 1 the upper head, which
// opens), where the checker's old bend bends it (its own u, or a fixed Part's anchor), how far it is from the jaw
// line, and which pupil it moves with (-1, 1, or 0 none).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sgnpow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const RED_INSIDE = [122, 16, 36], RED_ROOF = [156, 24, 48], TOOTH = [255, 248, 232], WHITE = [255, 255, 255];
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
    this.skin = null; // the Skin the head is built for (a beak takes its color)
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

// The inside of the mouth: red, unless the Skin sets its own `mouth` color. The roof is worked out from it as the red
// roof is from the red inside, a little lighter, which shows as a shade darker in the shadow under the upper head.
const ROOF = 1.28;
function mouthColors(m) {
  const c = fixedColor(m, 'mouth');
  return c ? { inside: c, roof: c.map((x) => Math.min(255, x * ROOF)) } : { inside: RED_INSIDE, roof: RED_ROOF };
}
// An eye's glint: white, unless the Skin sets its own `glint` color.
const glintColor = (m) => fixedColor(m, 'glint') ?? WHITE;

// a snout: the upper head reaching `long` × hr from its middle and narrowing by `narrow` toward the tip; the jaw likewise
function snout(m, long, narrow, jawLong, jawNarrow) {
  const mouth = mouthColors(m);
  m.rim = { long, narrow, jawLong, jawNarrow }; // where the mouth's edges run, for teeth set along them
  m.surface(sph((q) => {
    const u = q[0] * long + 0.1, f = Math.max(0, u) / 1.4;
    const w = q[2] > 0 ? q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2] : q[2] * 0.14;
    return [u, q[1] * (0.98 - narrow * f), w + 0.12];
  }, 0.8), 26, 36, { color: (p, n) => (n[2] < -0.55 ? mouth.roof : 1), pat: true, id: (p, n) => (n[2] < -0.55 ? 3 : 2) });
  m.surface(sph((q) => {
    const u = q[0] * jawLong + 0.12, f = Math.max(0, u) / 1.27;
    return [u, q[1] * (0.82 - jawNarrow * f), q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36];
  }, 0.8), 16, 30, { color: (p, n) => (n[2] > 0.6 ? mouth.inside : 2), part: 0, id: (p, n) => (n[2] > 0.6 ? 5 : 4), line: (p) => (p[2] < 0.095 ? p[2] - 0.1 : (p[2] - 0.1) * 30) });
}

const SNOUT = { long: 1.3, narrow: 0.42, jawLong: 1.15, jawNarrow: 0.3 }; // the default snout's

// The choices a Part offers, set in its entry in the Skin's parts: each a list of what it may be, or 'bigger', a size
// of at least 1 (× the default). And the colors built into the head model, which a Skin must give fixed.
export const PART_CHOICES = {
  eye: { pupil: 'bigger', glint: 'bigger' },
  'almond-eye': { pupil: ['round', 'slit', 'dark'], opening: ['pointed', 'rounded'] },
};
export const BUILT_IN_COLORS = ['beak', 'glint', 'mouth'];
// What's wrong with a Part's entry in a Skin's parts, if anything: a choice the Part doesn't offer, or a value it can't take.
export function partFaults(part) {
  const offers = PART_CHOICES[part.id] ?? {};
  return Object.entries(part).filter(([k]) => k !== 'id' && k !== 'headPattern').flatMap(([k, v]) => {
    const can = offers[k];
    if (!can) return [`${part.id} has no choice "${k}"`];
    const ok = can === 'bigger' ? typeof v === 'number' && v >= 1 : can.includes(v);
    return ok ? [] : [`${part.id}'s ${k} can't be ${JSON.stringify(v)} (${can === 'bigger' ? 'a size of 1 or more' : can.join(', ')})`];
  });
}

// The Parts library: the head's own pieces and the fixed Parts a Skin picks by id in its skin.json (spec 8.2). The
// upper head carries the head pattern; a Part picked with "headPattern": true carries it on up from the head too.
const PARTS = {
  // the default snout: the upper head as a rounded wedge, wide at the back, narrow at the snout, a soft ridge down
  // the middle, the mouth's roof under it; and the lower jaw following the same outline, its flat top the inside of
  // the mouth, with the jaw line where that red inside meets the jaw
  snout: (m) => snout(m, SNOUT.long, SNOUT.narrow, SNOUT.jawLong, SNOUT.jawNarrow),
  // the pointier snout (Tiger): a little longer, and narrower toward the tip
  'pointed-snout': (m) => snout(m, 1.36, 0.5, 1.2, 0.37),
  // fangs down from the upper head, small teeth up from the jaw, in the same color for every Skin
  teeth(m) {
    for (const sd of [-1, 1]) {
      m.surface(lathe((a) => [0.07 * (1 - a), -0.32 * a], [0.95, sd * 0.36, 0.13], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, anchor: 0.95, id: 6 });
      m.surface(lathe((a) => [0.05 * (1 - a), 0.2 * a], [0.95, sd * 0.42, 0.1], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, part: 0, id: 7 });
    }
  },
  // shark teeth: rows of small sharp points along the edge of the mouth, down from the upper head and up from the jaw,
  // between the other row's, in the fangs' color. Both rows stand just inside the jaw's outline, so with the mouth shut
  // they are hidden in the head, and they show as it opens. They follow the snout picked before them, and need one.
  'shark-teeth'(m) {
    // only a snout records where the mouth's edges run; a beak's jaw is its own shape, which the rows would poke out of
    if (!m.rim) throw new Error(`Skin ${m.skin?.name}: shark teeth need a snout (snout or pointed-snout) listed before them`);
    const { jawLong, jawNarrow } = m.rim;
    const IN = 0.08; // how far in from the jaw's edge both rows stand, enough for a tooth's base to stay inside
    // the jaw's edge seen from above, `ph` round from straight ahead, as snout() shapes it, and a point IN inside it
    const edge = (ph) => {
      const u = 0.12 + sgnpow(Math.cos(ph), 0.8) * jawLong;
      return [u, sgnpow(Math.sin(ph), 0.8) * (0.82 - jawNarrow * (Math.max(0, u) / 1.27))];
    };
    const rim = (ph) => {
      const [u, v] = edge(ph), [u0, v0] = edge(ph - 0.01), [u1, v1] = edge(ph + 0.01), l = Math.hypot(u1 - u0, v1 - v0);
      return [u - (IN * (v1 - v0)) / l, v + (IN * (u1 - u0)) / l];
    };
    const N = 9, SPREAD = 1.1; // teeth in the upper row (one fewer in the jaw's), and how far round from ahead the rows reach
    for (let i = 0; i < N; i++) {
      const t = (i / (N - 1)) * 2 - 1, [u, v] = rim(t * SPREAD);
      m.surface(lathe((a) => [0.055 * (1 - a), -0.24 * a], [u, v, 0.13], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, anchor: u, id: 6 });
      if (i === N - 1) continue;
      const [ju, jv] = rim((t + 1 / (N - 1)) * SPREAD);
      m.surface(lathe((a) => [0.05 * (1 - a), 0.17 * a], [ju, jv, 0.1], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, part: 0, id: 7 });
    }
  },
  // the default eye: a pale ball on a joint, a round dark pupil and a small highlight, the glint, which move together to
  // look where the Snake wants to go. A Skin may make the pupil and the glint bigger, × `pupil` and × `glint`: a bigger
  // pupil is laid on the ball as a disc, which turns on it to look, like the almond eye's, so it never sinks into it.
  eye(m, { pupil = 1, glint = 1 } = {}) {
    const shine = glintColor(m);
    for (const sd of [-1, 1]) {
      const c = EYE_AT(sd), e = EYE;
      m.surface(sph((q) => [c[0] + q[0] * EYE_R[0], c[1] + q[1] * EYE_R[1], c[2] + q[2] * EYE_R[2]]), 10, 14, { color: () => 3, anchor: c[0], id: 8 });
      if (pupil === 1) {
        m.eye = { R: EYE_R, at: PUPIL_AT };
        m.surface(sph((q) => [c[0] + PUPIL_AT[0] + q[0] * 0.1 * e, c[1] + sd * PUPIL_AT[1] + q[1] * 0.1 * e, c[2] + 0.08 * e + q[2] * 0.06 * e]), 8, 10, { color: () => 4, anchor: c[0], look: sd, id: 10 });
        const g = e * glint;
        m.surface(sph((q) => [c[0] + 0.12 * e + q[0] * 0.03 * g, c[1] + sd * 0.01 * e + q[1] * 0.03 * g, c[2] + 0.13 * e + q[2] * 0.02 * g]), 4, 6, { color: () => shine, anchor: c[0], look: sd, id: 10 });
        continue;
      }
      // a disc on the ball, facing where the default pupil's middle does: r across it, as a slope, moved by x, y
      const d0 = nrm([PUPIL_AT[0] / EYE_R[0], (sd * PUPIL_AT[1]) / EYE_R[1], (0.08 * e) / EYE_R[2]]);
      const t1 = nrm(cross([0, 1, 0], d0)), t2 = cross(d0, t1);
      // The disc turns on the ball as one rigid piece, about the ball's middle, but the ball is longer than it is wide,
      // so a point turned toward its sides would sink in: each point stands `lift` out from the ball wherever it turns
      // to, as far as LOOK_TURN either way, and so a little further out at rest where it needs to.
      const out = (dd) => {
        let least = Infinity;
        for (let k = 0; k <= 8; k++) {
          const t = LOOK_TURN * (k / 4 - 1), x = dd[0] * EYE_R[0], y = dd[1] * EYE_R[1];
          least = Math.min(least, Math.hypot((x * Math.cos(t) - y * Math.sin(t)) / EYE_R[0], (x * Math.sin(t) + y * Math.cos(t)) / EYE_R[1], dd[2]));
        }
        return least;
      };
      const disc = (r, lift, x = 0, y = 0) => (a, b) => {
        const ph = b * Math.PI * 2, dd = nrm([0, 1, 2].map((i) => d0[i] + t1[i] * (x + a * r * Math.cos(ph)) + t2[i] * (y + a * r * Math.sin(ph))));
        const k = lift / out(dd);
        return [0, 1, 2].map((i) => c[i] + dd[i] * EYE_R[i] * k);
      };
      m.eye = { turn: [c[0], Math.abs(c[1]), c[2]] };
      m.surface(disc(0.42 * pupil, 1.03), 6, 28, { color: () => 4, anchor: c[0], look: 2 * sd, id: 10 });
      m.surface(disc(0.1 * glint, 1.06, 0.12 * pupil, -sd * 0.12 * pupil), 4, 14, { color: () => shine, anchor: c[0], look: 2 * sd, id: 10 });
    }
  },
  // an almond eye (Wolf): a ball under lids in the back color that leave an opening, edged in ink. The opening is
  // `pointed` at both ends (Wolf) or `rounded`, a taller oval. Its pupil: `round`, big, on a round iris (Wolf); a `slit`
  // across the iris; or `dark`, a dark round pupil the size of the iris, with no iris round it, and a small glint. The
  // iris and pupil turn under the lids, so they never spill over them.
  'almond-eye'(m, { pupil = 'round', opening = 'pointed' } = {}) {
    const R = [0.33, 0.33, 0.2], LONG = 1.0, HIGH = 0.45; // the pointed opening's half length and half height, as slopes
    const OVAL = [0.72, 0.6]; // the rounded opening's half length and half height, as slopes
    const shine = glintColor(m);
    for (const sd of [-1, 1]) {
      const c = [0.34, sd * 0.47, 0.36];
      // the middle of the opening faces up and out; its front corner is nearer the snout's middle, its back one out
      const d0 = nrm([0.3, sd * 0.55, 1]), a0 = [1, -sd * 0.6, 0], k = a0[0] * d0[0] + a0[1] * d0[1];
      const t1 = nrm([a0[0] - k * d0[0], a0[1] - k * d0[1], -k * d0[2]]), t2 = cross(d0, t1);
      const on = (x, y, lift) => { const d = nrm([0, 1, 2].map((i) => d0[i] + t1[i] * x + t2[i] * y)); return [0, 1, 2].map((i) => c[i] + d[i] * R[i] * lift); };
      const disc = (r, lift, x = 0, y = 0, long = 1) => (a, b) => on(x + a * r * Math.cos(b * Math.PI * 2), y + a * r * long * Math.sin(b * Math.PI * 2), lift);
      // how far from the middle the opening's edge is, as an angle, the way b points
      const edge = opening === 'pointed'
        ? (b) => {
          const cs = Math.cos(b * Math.PI * 2), sn = Math.abs(Math.sin(b * Math.PI * 2)), q = (HIGH * cs * cs) / (LONG * LONG);
          return Math.atan(q < 1e-6 ? HIGH / sn : (-sn + Math.sqrt(sn * sn + 4 * q * HIGH)) / (2 * q));
        }
        : (b) => Math.atan(1 / Math.hypot(Math.cos(b * Math.PI * 2) / OVAL[0], Math.sin(b * Math.PI * 2) / OVAL[1]));
      const ring = (from, to, lift) => (a, b) => {
        const th = from(b) + a * (to(b) - from(b)), ph = b * Math.PI * 2, u = Math.sin(th) * Math.cos(ph), v = Math.sin(th) * Math.sin(ph);
        return [0, 1, 2].map((i) => c[i] + (d0[i] * Math.cos(th) + t1[i] * u + t2[i] * v) * R[i] * lift);
      };
      m.eye = { turn: [c[0], Math.abs(c[1]), c[2]] };
      m.surface(sph((q) => [0, 1, 2].map((i) => c[i] + q[i] * R[i])), 12, 18, { color: () => 3, anchor: c[0], id: 8 });
      if (pupil === 'dark') {
        m.surface(disc(0.5, 1.02), 5, 24, { color: () => 4, anchor: c[0], look: 2 * sd, id: 10 });
        m.surface(disc(0.11, 1.05, 0.1, -sd * 0.16), 3, 10, { color: () => shine, anchor: c[0], look: 2 * sd, id: 10 });
      } else {
        m.surface(disc(0.5, 1.02), 5, 24, { color: () => 6, anchor: c[0], look: 2 * sd, id: 9 });
        // the slit runs across the opening, from lid to lid
        m.surface(pupil === 'slit' ? disc(0.09, 1.035, 0, 0, 5.2) : disc(0.33, 1.035), 4, 20, { color: () => 4, anchor: c[0], look: 2 * sd, id: 10 });
        m.surface(disc(0.11, 1.05, 0.1, -sd * 0.16), 3, 10, { color: () => shine, anchor: c[0], look: 2 * sd, id: 10 });
      }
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
    const R = [0.2 * EYE, 0.22 * EYE, 0.17 * EYE], IR = 0.75, shine = glintColor(m);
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
      m.surface(cap(0.09, 0.09, 1.07, 0.25, -sd * 0.22), 4, 6, { color: () => shine, anchor: c[0], look: 2 * sd, id: 10 });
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
  // and back; its front is the ear color inside a rim of the back color. It rides the upper head as the mouth opens.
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
  // cupped forward: its side edges curl toward the front, round the ear color, and its tip leans forward.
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

// A Skin's own color for a Part, `name` in its skin.json, which must be fixed: the head model is built once for each
// Skin, so a color that changes with the Snake's can't be built into it. Null if the Skin sets none.
function fixedColor(m, name) {
  const c = m.skin?.colors?.[name];
  if (!c) return null;
  if (!c.fixed) throw new Error(`Skin ${m.skin.name}: a ${name}'s color must be fixed`);
  return skinColors({ colors: { [name]: c } }, 0)[name];
}
// A beak's color is the Skin's own `beak` color. Without one, the beak is in the head's colors.
const beakColor = (m) => fixedColor(m, 'beak');
// A beak: the default upper head and jaw, but ahead of `from` × hr each narrows toward a point (`taper`), the upper one
// flattening (`flat`) and dropping toward its tip, and hooking down in front of the jaw's tip (`hook`). `long` and
// `jawLong`: how far out the upper head and the jaw reach; behind the middle both are the default snout's, so the head's
// back is every Snake's. Ahead of `from` both are in the beak color, if the Skin has one. It narrows smoothly all along,
// with no crease round it: `ex` above 1 narrows slowly at first (a hooked beak), below 1 quickly, then runs on thin to
// its point (a needle).
function beak(m, { long, jawLong, from, taper, flat = 0.55, hook = 0, ex = 1.3, jawNarrow = 0.3 }) {
  const mouth = mouthColors(m);
  const col = beakColor(m), tipU = long + 0.1, jawTip = jawLong + 0.12;
  const sOf = (u, tip) => Math.min(1, Math.max(0, (u - from) / (tip - from)));
  const g = ex < 1 ? (s) => (1 - Math.exp(-7 * s * s)) / (1 - Math.exp(-7)) : (s) => s ** ex;
  m.surface(sph((q) => {
    const u = q[0] * (q[0] < 0 ? 1.3 : long) + 0.1, f = Math.max(0, u) / 1.4, s = sOf(u, tipU);
    const wide = (0.98 - 0.42 * f) * (1 - taper * g(s));
    const w = (q[2] > 0 ? (q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2]) * (1 - flat * g(s)) : q[2] * 0.14) + 0.12 - hook * s ** 3;
    return [u, q[1] * wide, w];
  }, 0.8), 96, 48, { pat: true, color: (p, n) => {
    // the mouth's roof, but for under a hooked tip, which shows the beak's color as it hooks down
    if (n[2] < -0.55 && !(col && p[0] > tipU - 0.3)) return mouth.roof;
    return col && p[0] > from ? col : 1;
  }, id: (p, n) => (n[2] < -0.55 ? 3 : 2) });
  m.surface(sph((q) => {
    const u = q[0] * (q[0] < 0 ? 1.15 : jawLong) + 0.12, f = Math.max(0, u) / 1.27, s = sOf(u, jawTip);
    const wide = (0.82 - jawNarrow * f) * (1 - taper * 0.9 * g(s));
    return [u, q[1] * wide, q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36 * (1 - 0.5 * g(s))];
  }, 0.8), 80, 40, { color: (p, n) => (n[2] > 0.6 ? mouth.inside : col && p[0] > from ? col : 2), part: 0, id: (p, n) => (n[2] > 0.6 ? 5 : 4), line: (p) => (p[2] < 0.095 ? p[2] - 0.1 : (p[2] - 0.1) * 30) });
}

// A crest: five feathers fanned across the back of the head, each a leaf from a root set into the head, `L` × hr long
// and `W` wide, `T` × W thick, along a direction `pitch` up from pointing back and `yaw` out to the side. Its colors are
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
// color (7) with a small diamond of the back color in the middle, its back the back color (8), and an ink line runs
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
  // narrowing under it as the lower beak, both in the beak color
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

// ---- tail ends (issue 267): a rigid piece lying flat on the floor behind the tail's tip, which a Skin may pick from the
// Parts library like any other Part. Each is built in the tail's own frame, in body radii: x along the way the tail
// points, away from the body, from the tip; y to the side; z up from the middle of the tube at the tip. All are TAIL_W
// body radii each side of the middle: 2 body widths across.
export const TAIL_W = 2;
// how near a stretch of body passing a tail end's middle line must be to rise over it: a whole level up once it would
// reach half its radius over the tail end's edge, starting from where it would just touch it, with a little to spare
export const TAIL_REACH = (from, r) => ({ from, full: (TAIL_W + 0.5) * r, reach: (TAIL_W + 1.1) * r });
export const TAIL_BODY = 0.85, TAIL_CLOSE = 1.0; // with a tail end, the body tapers only to this × its radius, then closes over its last TAIL_CLOSE radii into it
const TAIL_HEART = { outer: [207, 47, 196], inner: [247, 154, 142] }; // Cute's magenta and salmon
const HEART = (t) => [Math.sin(t) ** 3, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16];
const TAIL_ENDS = {
  // a puffy heart (Cute), its point at the tail, magenta round a salmon heart, a dot of the back color in the middle,
  // ink round its rim and between the two hearts. Its point is sunk into the tube as far as it takes for the heart to
  // come out of the tip as wide as the tube there.
  'heart-tail'(m) {
    const w = TAIL_W, T = 0.2;
    let sunk = Infinity;
    for (let k = 0; k <= 2000; k++) {
      const [hx, hy] = HEART((k / 2000) * Math.PI * 2);
      if (Math.abs(hx) * w >= 0.6) sunk = Math.min(sunk, (hy + 17 / 16) * w + TAIL_CLOSE / 2);
    }
    m.surface((a, b) => {
      const [hx, hy] = HEART(b * Math.PI * 2), rho = Math.sin(Math.PI * a);
      const z = Math.cos(Math.PI * a) * T * (0.4 + 0.6 * Math.sqrt(Math.max(0, 1 - rho * rho)));
      const p = [(rho * hy + 17 / 16) * w - sunk, rho * hx * w, z]; // its point (hy −17/16) at the root, its middle line along the tail
      p.rho = rho;
      return p;
    }, 40, 96, {
      color: (p) => (p.rho < 0.16 ? 1 : p.rho < 0.6 ? TAIL_HEART.inner : TAIL_HEART.outer),
      line: (p) => (p.rho > 0.93 || Math.abs(p.rho - 0.6) < 0.035 ? 0 : 99), id: 15,
    });
  },
  // broad flukes like a whale's tail (Shark): joined in the middle, a notch in the middle of the back edge, swept back
  // to pointed tips, thin, with an ink edge, in the back color
  flukes(m) {
    const W = TAIL_W, C0 = 1.7, T = 0.18, X0 = -0.4;
    m.surface((a, b) => {
      const s = a * 2 - 1, k = Math.abs(s);
      const xle = 0.75 * W * k * k, chord = C0 * (1 - k * k) ** 0.75 * (1 - 0.3 * Math.exp(-((k / 0.12) ** 2))) + 0.05;
      const c = (1 - Math.cos(b * Math.PI * 2)) / 2, th = T * Math.sin(b * Math.PI * 2) * Math.sqrt(Math.max(0, 1 - k * k));
      const p = [X0 + xle + c * chord, s * W, th];
      p.edge = Math.abs(Math.sin(b * Math.PI * 2)) < 0.3 || k > 0.96;
      return p;
    }, 60, 40, { color: () => 1, line: (p) => (p.edge ? 0 : 99), id: 15 });
  },
};
export const TAIL_END_IDS = Object.keys(TAIL_ENDS);

// ---- Parts on the back (issue 270): shapes standing up on the spine, which a Skin may pick from the Parts library like
// any other Part, at most one. Each is built once as a template in its own frame, in body radii: s along the spine from
// its front toward the tail, z up from the top of the back (a little below it at the root, sunk into the tube), w across
// (each side its own sheet). The GPU lays every vertex along the drawn spine each frame (BACK_V), so it bends with the
// body, and grows with the body's radius.
// They keep to the stretch nothing passes over in ordinary play: from BACK_FROM head radii behind the head's center
// (just behind where the top of the neck bends open with the mouth, HINGE - NECK_BEND = -2.3) to at most BACK_REACH body
// radii behind the head. Where a stretch of body or the head passes over one all the same (after a quick double
// Bounce), it folds back flat along the spine: down at once, and back up over BACK_UNFOLD seconds.
export const BACK_FROM = 2.4, BACK_REACH = 20, BACK_UNFOLD = 0.1;
export const FIN = { base: 2.8, tall: 2.4, lean: 3.1, half: 0.5 }; // Shark's: base along the spine, height, where the tip leans back to, half thickness at its base
export const SPIKE = { base: 1.9, tall: 2.4, lean: 1.35, half: 0.18, gap: 2.3, share: 0.3, last: 0.45 }; // Fire's, the first: the same; one every `gap`; over `share` of the Body length at most; the last `last` × as big
const SPIKE_RIM = [250, 212, 51], SPIKE_IN = [219, 43, 33]; // Fire's yellow rim and red inside
export const BACK_KIND = { 'dorsal-fin': 0, spikes: 1 };
// a piece's shape at (a along it 0..1, f up it 0..1): { s, z, w, edge }, edge how far from its rim (for the ink, and the
// spikes' yellow), all in body radii at full size
const BACK_SHAPES = {
  // one tall fin, its front edge curving back to the tip, its back edge falling steeply; thick at its base, thin at its tip
  'dorsal-fin': {
    grid: [14, 10],
    at(a, f) {
      const { base, tall, lean, half } = FIN;
      const le = lean * f ** 1.6, te = base + (lean - base) * f ** 3, s = le + a * (te - le);
      return { s, z: -0.3 + f * (tall + 0.3), w: half * Math.max(0, 1 - f) ** 0.7 * Math.sqrt(Math.sin(Math.PI * a)), edge: Math.min(s - le, te - s) * (1 - 0.3 * f) };
    },
  },
  // a spike leaning back, thin across
  spikes: {
    grid: [4, 4],
    at(a, f) {
      const { base, tall, lean, half } = SPIKE, tip = base * lean;
      const le = tip * f, te = base + (tip - base) * f, s = le + a * (te - le);
      return { s, z: -0.25 + f * (tall + 0.25), w: half * Math.sqrt(Math.max(0, 1 - 0.9 * f)) * Math.sqrt(Math.sin(Math.PI * a)), edge: Math.min(s - le, te - s) };
    },
  },
};
export const BACK_PART_IDS = Object.keys(BACK_SHAPES);
// how far a piece reaches along the spine from its front, and how tall it is, at full size (body radii)
const backLen = (id) => (id === 'dorsal-fin' ? FIN.lean : SPIKE.base * SPIKE.lean);
const backTall = (id) => (id === 'dorsal-fin' ? FIN.tall : SPIKE.tall);

// Where a Skin's back Part stands on a Snake: a list of pieces, each { d (its front, units from the head along the
// body), k (its size, × its full size) }. len the Body length, r the body's radius, hr the drawn head's radius.
export function backPieces(id, len, r, hr) {
  const from = hr * BACK_FROM, out = [];
  if (id === 'dorsal-fin') {
    if (from + FIN.lean * r < Math.min(len - r, BACK_REACH * r)) out.push({ d: from, k: 1 });
  } else if (id === 'spikes') {
    // each spike's front inside the stretch: the smaller of BACK_REACH radii and `share` of the Body length, and never
    // within the last stretch before the tail; smaller toward the tail
    const to = Math.min(len - 2.5 * r, BACK_REACH * r, SPIKE.share * len);
    for (let d = from; d < to; d += SPIKE.gap * r) out.push({ d, k: 1 - (1 - SPIKE.last) * ((d - from) / Math.max(1, to - from)) });
  }
  return out;
}

// A Skin's back Part, built once for each Skin: { id, kind, geo (the template), len, tall }, or null if it has none.
// Template vertex: aShape (s, z, w, edge) and aSN (its normal in the piece's frame: along, up, across).
const backs = new Map();
export function backPart(skin) {
  if (backs.has(skin.name)) return backs.get(skin.name);
  const picks = skin.parts.filter(({ id }) => BACK_SHAPES[id]);
  if (picks.length > 1) throw new Error(`Skin ${skin.name}: more than one Part on the back (${picks.map((p) => p.id).join(', ')})`);
  let b = null;
  if (picks.length) {
    const id = picks[0].id, { grid: [na, nf], at } = BACK_SHAPES[id], row = na + 1, sheet = row * (nf + 1);
    const V = new Float32Array(sheet * 2 * 7), I = [];
    for (let side = 0; side < 2; side++) {
      const sg = side ? -1 : 1, pt = (i, j) => { const p = at(Math.min(1, Math.max(0, i / na)), Math.min(1, Math.max(0, j / nf))); return [p.s, p.z, p.w * sg, p.edge]; };
      for (let j = 0; j <= nf; j++) for (let i = 0; i <= na; i++) {
        const p = pt(i, j), a1 = pt(i + 1, j), a0 = pt(i - 1, j), f1 = pt(i, j + 1), f0 = pt(i, j - 1);
        const u = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]], f = [f1[0] - f0[0], f1[1] - f0[1], f1[2] - f0[2]];
        let n = nrm(cross(u, f)); // (along, up, across)
        if (Math.hypot(...n) < 0.5 || n[2] * sg < 0) n = n.map((x) => -x);
        if (Math.abs(n[2]) < 1e-6 && Math.abs(n[0]) + Math.abs(n[1]) < 1e-6) n = [0, 0, sg];
        V.set([...p, ...n], (side * sheet + j * row + i) * 7);
      }
      for (let j = 0; j < nf; j++) for (let i = 0; i < na; i++) { const q = side * sheet + j * row + i; I.push(q, q + 1, q + row, q + 1, q + row + 1, q + row); }
    }
    b = { id, kind: BACK_KIND[id], V, I: new Uint32Array(I), len: backLen(id), tall: backTall(id) };
  }
  backs.set(skin.name, b);
  return b;
}

export const PART_IDS = [...Object.keys(PARTS), ...TAIL_END_IDS, ...BACK_PART_IDS]; // what a Skin may pick (tests check every Skin's picks)
export const PARTS_LIBRARY = PARTS; // the checker adds its rule-breaking Parts to it, for its own test Skins
// what each vertex's id means in the checker's pictures (0 the floor, 1 the body)
export const PART_NAMES = ['floor', 'body', 'upper head', 'mouth roof', 'lower jaw', 'mouth inside', 'fang', 'lower tooth', 'eye', 'iris', 'pupil', 'nose', 'ear', 'hat', 'crest', 'tail end', 'back part'];
export const SNOUTS = ['snout', 'pointed-snout', 'hooked-beak', 'needle-beak']; // a snout is a piece of the head itself
// a Skin's head model as built, in head space (the checker poses it as HEAD_V does)
export const headModel = (skin) => headGeometries(skin).model;

// The upper head's own surface as seen from above, for the Skin checker: its triangles, each three (u, v) points. Only
// these places of the head pattern are ever drawn on the head.
export function upperHead(parts) {
  const m = new Model(), out = [];
  for (const part of parts) PARTS[part.id]?.(m, part);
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
  for (const part of skin.parts) {
    const { id, headPattern = false } = part;
    if (TAIL_ENDS[id] || BACK_SHAPES[id]) continue; // built on their own (tailEnd below, backPart above)
    if (!PARTS[id]) throw new Error(`Skin ${skin.name}: no Part "${id}" in the Parts library`);
    m.carry = headPattern;
    m.skin = skin;
    m.fixed = !SNOUTS.includes(id);
    const faults = partFaults(part);
    if (faults.length) throw new Error(`Skin ${skin.name}: ${faults.join('; ')}`);
    PARTS[id](m, part); // the Part's own choices, if it has any, are in its entry in the Skin's parts
  }
  const g = { upper: m.geometry(1), jaw: m.geometry(0), eye: m.eye ?? { R: EYE_R, at: PUPIL_AT }, model: m };
  heads.set(skin.name, g);
  return g;
}

// A Skin's tail end, built once for each Skin: its geometry, how far it reaches past the tip, and the model (for the
// checker); null if it has none. A Skin picks at most one.
const tails = new Map();
export function tailEnd(skin) {
  if (tails.has(skin.name)) return tails.get(skin.name);
  const picks = skin.parts.filter(({ id }) => TAIL_ENDS[id]);
  if (picks.length > 1) throw new Error(`Skin ${skin.name}: more than one tail end (${picks.map((p) => p.id).join(', ')})`);
  let t = null;
  if (picks.length) {
    const m = new Model();
    m.fixed = true;
    m.skin = skin;
    TAIL_ENDS[picks[0].id](m);
    let reach = 0; // how far it reaches out behind the tip, in body radii
    for (let k = 0; k < m.P.length; k += 3) reach = Math.max(reach, m.P[k]);
    t = { id: picks[0].id, geo: m.geometry(1), reach, model: m };
  }
  tails.set(skin.name, t);
  return t;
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
// a pattern over a color: its three layers, each in its own color, painted in order
const PAINTED = `
vec3 painted(vec3 col, mat3 pat, vec3 on) { return mix(mix(mix(col, pat[0], on.r), pat[1], on.g), pat[2], on.b); }`;
// how much of each layer of the body pattern is on here (0..1): the back takes them in its pattern colors, the belly
// in its own. uv.x is the distance from the head's middle, in repeats. The pattern is measured from the collar's back
// edge, so it starts there at every size; the collar cuts off whatever reaches under it, with a crisp edge, all but a
// stripe down the whole body, which runs on to the head.
export const BODY_PATTERN = `
uniform sampler2D uTex; uniform sampler2D uStripes; uniform float uCollar;
vec3 patternOn(vec2 uv) {
  float d = uv.x * ${PERIOD.toFixed(1)};
  uv.x = (d - uCollar + ${PATTERN_AT_COLLAR.toFixed(3)}) / ${PERIOD.toFixed(1)};
  vec3 on = texture(uTex, uv).rgb;
  if (d < uCollar && texture(uStripes, uv).r < 0.5) on = vec3(0.0);
  return on;
}`;
const BODY_F = `
precision highp float;
in vec3 vN; in vec2 vUV; in float vD; in float vShade;
uniform vec3 uBack; uniform mat3 uBackPat; uniform vec3 uBelly; uniform mat3 uBellyPat; uniform vec3 uInk; uniform float uBellyLine;
out vec4 finalColor;
${LIGHT}${PAINTED}${BODY_PATTERN}
void main() {
  float b = abs(vUV.y - 0.5);
  bool belly = b < ${BELLY_HALF.toFixed(3)};
  vec3 on = patternOn(vUV);
  vec3 col = belly ? painted(uBelly, uBellyPat, on) : painted(uBack, uBackPat, on);
  if (uBellyLine > 0.5 && abs(b - ${BELLY_HALF.toFixed(3)}) < 0.011) col = uInk; // the belly line, unless the Skin leaves it out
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
  // an ear is the ear color inside (7) and the back color outside (8): next to each other, so that between the two
  // the role passes no other Part's
  else if (vRole > 6.75) col = vRole < 7.5 ? uEar : uBack;
  if (vPat > 0.5 && ((vRole > 0.5 && vRole < 1.5) || vRole > 7.5)) col = painted(col, uHeadPat, texture(uHeadTex, vHeadUV).rgb); // the head pattern
  if (abs(vLine) < 0.02) col = uInk; // the jaw line, where the mouth's red inside meets the jaw
  finalColor = vec4(lit(col, normalize(vN)), 1.0);
}`;

// a tail end: uTail (x, y of the tip, the way the tail points, the body's radius); uTail2 (the height of the tube's middle
// at the tip, how far it tips up with the tail). Colored as the head is, by HEAD_F.
const TAIL_V = `
in vec3 aPos; in vec3 aNormal; in vec3 aColor; in float aRole; in float aPart; in float aBU; in float aLine; in float aLook; in float aPat; in float aId;
uniform vec4 uTail; uniform vec4 uTail2;
out vec3 vN; out vec3 vColor; out float vRole; out float vLine; out float vPat; out vec2 vHeadUV; out float vId; out float vView;
${PROJECT}${DEPTH}
void main() {
  float c = cos(uTail2.y), s = sin(uTail2.y);
  vec3 q = vec3(aPos.x * c - aPos.z * s, aPos.y, aPos.x * s + aPos.z * c), n = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  float ca = cos(uTail.z), sa = sin(uTail.z), r = uTail.w;
  vec3 p = vec3(uTail.x + (ca * q.x - sa * q.y) * r, uTail.y + (sa * q.x + ca * q.y) * r, uTail2.x + q.z * r);
  vN = vec3(ca * n.x - sa * n.y, sa * n.x + ca * n.y, n.z);
  vColor = aColor; vRole = aRole; vLine = aLine; vPat = 0.0; vId = aId; vView = p.y * ${KS} + p.z; vHeadUV = vec2(0.0);
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;

// a tail end's shadow: its own model, posed as TAIL_V poses it, flattened onto the floor and moved off down and to the
// right by uAt (x, y), as the body's is. It fades out where the surface turns to the side, at its rim, so its edge is
// soft, and any tail end's shadow has its shape.
const TAIL_SHADOW_V = `
in vec3 aPos; in vec3 aNormal;
uniform vec4 uTail; uniform vec4 uTail2; uniform vec4 uAt;
out float vA;
${PROJECT}
void main() {
  float c = cos(uTail2.y), s = sin(uTail2.y);
  vec3 q = vec3(aPos.x * c - aPos.z * s, aPos.y, aPos.x * s + aPos.z * c), n = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  float ca = cos(uTail.z), sa = sin(uTail.z), r = uTail.w;
  vec2 side = vec2(ca * n.x - sa * n.y, sa * n.x + ca * n.y);
  float edge = 1.0 - abs(n.z);
  // pushed out a little at the rim, where it fades, so the soft edge lies round the shape rather than inside it
  vec2 p = uTail.xy + vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y) * r + (length(side) > 1e-4 ? normalize(side) : vec2(0.0)) * edge * r * 0.35 + uAt.xy;
  vA = 1.0 - edge;
  gl_Position = vec4(screenOf(vec3(p, 0.0)), 0.98, 1.0);
}`;
const TAIL_SHADOW_F = `
#version 300 es
precision highp float;
in float vA;
out vec4 finalColor;
void main() {
  float a = 0.3 * smoothstep(0.0, 0.7, vA);
  finalColor = vec4(0.0, 0.0, 0.0, a);
  gl_FragDepth = ${SHADOW_DEPTH.toFixed(3)} + (0.3 - a) * 0.03; // the darker, the nearer, as the body's shadow
}`;

// a Part on the back: an instance per piece, aPiece (its front, units from the head along the body; its size; how far
// it is folded back, in radians). The drawn spine over the stretch the pieces stand on is in uSpine, BACK_NS points
// evenly spaced (x, y, the height of the top of the back there, unused); uSpineAt (the first point's distance from the
// head, the spacing, the last point's index, the body's radius). Each template vertex (aShape: along, up, across, how
// far from the rim; aSN: its normal, the same three ways) goes to its place along the spine, folded back about its root.
export const BACK_NS = 48;
const glsl3 = (c) => `vec3(${c.map((x) => (x / 255).toFixed(4)).join(', ')})`;
const BACK_V = `
in vec4 aShape; in vec3 aSN; in vec4 aPiece;
uniform vec4 uSpine[${BACK_NS}]; uniform vec4 uSpineAt;
out vec3 vN; out float vEdge; out float vD; out float vView;
${PROJECT}${DEPTH}
void main() {
  float k = aPiece.y, ca = cos(aPiece.z), sa = sin(aPiece.z), r = uSpineAt.w;
  float s = aShape.x * k, z = aShape.y * k, w = aShape.z * k;
  // folded back flat along the spine: everything above the root swings back toward the tail, lying a little above it
  float ss = s + max(z, 0.0) * sa, zz = z * ca + 0.12 * sa * smoothstep(0.0, 0.5, z);
  float d = aPiece.x + ss * r, last = uSpineAt.z;
  float fi = clamp((d - uSpineAt.x) / uSpineAt.y, 0.0, last - 0.001);
  int i = int(floor(fi));
  vec4 b = mix(uSpine[i], uSpine[i + 1], fi - float(i));
  vec2 tn = uSpine[int(min(float(i) + 2.0, last))].xy - uSpine[int(max(float(i) - 1.0, 0.0))].xy; // toward the tail
  tn = length(tn) > 1e-4 ? normalize(tn) : vec2(1.0, 0.0);
  vec2 side = vec2(-tn.y, tn.x);
  vec3 p = vec3(b.xy + side * w * r, b.z + zz * r);
  float ns = aSN.x * ca + aSN.y * sa, nz = -aSN.x * sa + aSN.y * ca;
  vN = normalize(vec3(tn * ns + side * aSN.z, nz));
  vEdge = aShape.w * k; vD = d;
  vView = p.y * ${KS} + p.z;
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
// the fin in the back color, the spikes yellow round red; both with an ink edge
const BACK_F = (kind) => `
precision highp float;
in vec3 vN; in float vEdge;
uniform vec3 uBack; uniform vec3 uInk;
out vec4 finalColor;
${LIGHT}
void main() {
  vec3 col = ${kind === BACK_KIND.spikes
    ? `vEdge < 0.06 ? uInk : vEdge < 0.28 ? ${glsl3(SPIKE_RIM)} : ${glsl3(SPIKE_IN)}`
    : 'vEdge < 0.07 ? uInk : uBack'};
  finalColor = vec4(lit(col, normalize(vN)), 1.0);
}`;

// ---- the drawn body: bends, the collar, head-on Bounces, the crossing bump

// No bend drawn tighter than BEND_R body radii: a point that bends tighter is nudged toward its neighbors' middle,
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
// own points cross, but the head is wider than the body and its snout reaches 1.5 hr ahead of its center. So it looks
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
// wide: { from, full, reach } for a tail end's points (from `from` on), which reach farther than the tube's: a stretch
// passing within `reach` of one starts to rise over it, and is a whole level up within `full`.
export function crossingLift(X, Y, n, r, stepD, out, levels = 4, wide = null) {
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
    if (wide) for (let j = wide.from; j < n; j++) {
      cellsAround(X[j], Y[j], (i) => {
        if (i > j - gap) return;
        const dd = Math.hypot(X[i] - X[j], Y[i] - Y[j]);
        if (dd < wide.reach) raw[i] = Math.max(raw[i], out[j] + Math.min(1, (wide.reach - dd) / (wide.reach - wide.full)));
      }, Math.ceil(wide.reach / reach));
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

// With a tail end, the body tapers only to TAIL_BODY × its radius rather than to the tail tip's, then rounds off over its
// last TAIL_CLOSE radii into the tail end: `taper` is the body's own taper here, `fromEnd` how far from the tip, in radii.
export function tailTaper(taper, fromEnd) {
  return (1 - (1 - taper) * ((1 - TAIL_BODY) / (1 - TAPER_TIP))) * (1 - 0.6 * smooth((TAIL_CLOSE - fromEnd) / TAIL_CLOSE));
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


export function createMeshSnakes({ shadowLayer, jawLayer, skins, playerSkin = 'plain', everyone = false, probe = null, breaks = {} }) {
  // every Snake wears Plain (spec 8.2), but the Player's wears `playerSkin` (?skin=, section 14), and with `everyone`
  // (?skinall=1) every Snake does; `skins` is what loadSkins gives. A Skin's textures, head model and tail end are made
  // once, when a Snake first wears it.
  // probe (the parts-and-motion checker only, spec 12): { body, head, back } fragment shaders drawn in place of the
  // game's, with each view's own uniforms `probe` (uMode, uSnake) as resource p. breaks (the checker's proof only):
  // models that each break a rule on purpose: round (Bounce corners not rounded), bump (no crossing bump), shape (the
  // neck doesn't rise with the head), bendOld (the upper head bends ahead of a hinge mid-head, as it once did, and the
  // neck stays put), tail (a tail end that always points straight back from the head, not the way the tail points),
  // fold (a Part on the back that never folds where the body passes over it).
  const kits = new Map();
  const kit = (name) => {
    if (!kits.has(name)) {
      const skin = skins[name].skin, back = backPart(skin);
      // a back Part's template, sent to the GPU once for the Skin
      if (back) Object.assign(back, { buf: back.buf ?? new Buffer({ data: back.V, usage: BufferUsage.VERTEX }), idx: back.idx ?? new Buffer({ data: back.I, usage: BufferUsage.INDEX }) });
      kits.set(name, { skin, tex: skinTextures(skins[name]), geo: headGeometries(skin), tail: tailEnd(skin), back });
    }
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
  const m3 = () => ({ value: new Float32Array(9), type: 'mat3x3<f32>' }); // a region's three pattern colors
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
    const colors = new UniformGroup({ uBack: v3([0, 0, 0]), uBackPat: m3(), uBelly: v3([0, 0, 0]), uBellyPat: m3(), uHeadPat: m3(), uBellyLine: f32(1), uInk: v3(INK), uEye: v3([0, 0, 0]), uPupil: v3(INK), uNose: v3(INK), uIris: v3(INK), uEar: v3([0, 0, 0]) });
    const head = new UniformGroup({
      uHead: { value: new Float32Array(4), type: 'vec4<f32>' }, uHead2: { value: new Float32Array(4), type: 'vec4<f32>' },
      uLookL: { value: new Float32Array(3), type: 'vec3<f32>' }, uLookR: { value: new Float32Array(3), type: 'vec3<f32>' },
      uEyeC: { value: new Float32Array(3), type: 'vec3<f32>' },
    });
    const bodyD = depthU(), headD = depthU(), jawFarD = depthU();
    const tailU = new UniformGroup({ uTail: { value: new Float32Array(4), type: 'vec4<f32>' }, uTail2: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const bodyU = new UniformGroup({ uR0: f32(10), uRH: f32(7.8), uCollar: f32(0), uHingeA: { value: new Float32Array(4), type: 'vec4<f32>' }, uHingeB: { value: new Float32Array(4), type: 'vec4<f32>' } });
    // a back Part's pieces (an instance each: BACK_V's aPiece) and the spine they stand on
    const backInst = new Buffer({ data: new Float32Array(16 * 4), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const backU = new UniformGroup({ uSpine: { value: new Float32Array(BACK_NS * 4), type: 'vec4<f32>', size: BACK_NS }, uSpineAt: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const probeU = probe ? new UniformGroup({ uMode: f32(0), uSnake: f32(1) }) : null;
    const probeRes = probe ? { p: probeU } : {};
    // a Skin's meshes for this Snake, made the first time it wears that Skin
    const dressed = new Map();
    const dress = (name) => {
      if (dressed.has(name)) return dressed.get(name);
      const { tex, geo, tail, back } = kit(name);
      const body = new Mesh({
        geometry: bodyGeo,
        shader: Shader.from({
          gl: { vertex: BODY_V, fragment: probe ? probe.body : BODY_F },
          resources: { uTex: tex.pattern.source, uSampler: tex.pattern.source.style, uStripes: tex.stripes.source, uStripesSampler: tex.stripes.source.style, c: colors, d: bodyD, b: bodyU, ...probeRes },
        }),
      });
      const headShader = (d, only) => Shader.from({ gl: { vertex: HEAD_V, fragment: probe ? probe.head : HEAD_F }, resources: { uHeadTex: tex.head.source, uHeadSampler: tex.head.source.style, c: colors, h: head, d, m: new UniformGroup({ uDepthOnly: f32(only) }), ...probeRes } });
      const upper = new Mesh({ geometry: geo.upper, shader: headShader(headD, 0) });
      const jawDepth = new Mesh({ geometry: geo.jaw, shader: headShader(headD, 1) }); // in the Snake's own slice, depth only
      const jaw = new Mesh({ geometry: geo.jaw, shader: headShader(jawFarD, 0) }); // in color, under Food and every Snake
      body.state = solid();
      upper.state = solid();
      jaw.state = solid();
      jawDepth.state = depthOnly;
      for (const m of [body, upper, jaw, jawDepth]) m.cullable = false;
      const set = { body, upper, jaw, jawDepth, tail: null, back: null };
      if (tail) { // in the Snake's own depth slice, as part of its body
        set.tail = new Mesh({ geometry: tail.geo, shader: Shader.from({ gl: { vertex: TAIL_V, fragment: probe ? probe.head : HEAD_F }, resources: { uHeadTex: tex.head.source, uHeadSampler: tex.head.source.style, c: colors, t: tailU, d: bodyD, m: new UniformGroup({ uDepthOnly: f32(0) }), ...probeRes } }) });
        set.tail.state = solid();
        set.tail.cullable = false;
      }
      if (back) { // in the Snake's own depth slice, as part of its body
        const g = new Geometry({
          attributes: {
            aShape: { buffer: back.buf, format: 'float32x4', stride: 28, offset: 0 },
            aSN: { buffer: back.buf, format: 'float32x3', stride: 28, offset: 16 },
            aPiece: { buffer: backInst, format: 'float32x4', stride: 16, offset: 0, instance: true },
          },
          indexBuffer: back.idx,
          instanceCount: 1,
        });
        set.back = new Mesh({ geometry: g, shader: Shader.from({ gl: { vertex: BACK_V, fragment: probe ? probe.back : BACK_F(back.kind) }, resources: { c: colors, d: bodyD, s: backU, ...probeRes } }) });
        set.back.state = solid();
        set.back.cullable = false;
        set.back.visible = false;
      }
      dressed.set(name, set);
      return set;
    };
    const headShadowU = new UniformGroup({ uAt: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const headShadow = new Mesh({ geometry: quadGeo, shader: Shader.from({ gl: { vertex: HEAD_SHADOW_V, fragment: HEAD_SHADOW_F }, resources: { s: headShadowU } }) });
    headShadow.state = shadowState;
    headShadow.cullable = false;
    // a tail end's shadow, in its shape: its geometry is the tail end's of the Skin worn (wear, below)
    const tailShadowU = new UniformGroup({ uAt: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const tailShadow = new Mesh({ geometry: quadGeo, shader: Shader.from({ gl: { vertex: TAIL_SHADOW_V, fragment: TAIL_SHADOW_F }, resources: { t: tailU, s: tailShadowU } }) });
    tailShadow.state = shadowState;
    tailShadow.cullable = false;
    const shadow = new Mesh({ geometry: shadowGeo, shader: Shader.from({ gl: { vertex: SHADOW_V, fragment: SHADOW_F }, resources: {} }) });
    shadow.state = shadowState;
    shadow.cullable = false;
    shadowLayer.addChild(shadow, headShadow, tailShadow);
    shadow.visible = headShadow.visible = tailShadow.visible = false;
    let on = null, shown = false; // the Skin it wears now; whether its pieces outside its container show
    // what render.js hides when the Snake is off screen: the pieces that live outside its container
    const under = {
      set visible(yes) { shown = yes; shadow.visible = headShadow.visible = yes; tailShadow.visible = yes && !!on?.tail; if (on) on.jaw.visible = yes; },
      get visible() { return shown; },
    };
    // put on a Skin: its meshes in place of the last one's, in the same places among the layers' children
    const wear = (v, name) => {
      if (v.skin === name) return;
      let at = jawLayer.children.length;
      if (on) { at = jawLayer.getChildIndex(on.jaw); c.removeChild(on.jawDepth, on.body, on.upper); if (on.tail) c.removeChild(on.tail); if (on.back) c.removeChild(on.back); jawLayer.removeChild(on.jaw); }
      on = dress(name);
      c.addChildAt(on.jawDepth, 0);
      c.addChildAt(on.body, 1);
      c.addChildAt(on.upper, 2);
      if (on.tail) c.addChildAt(on.tail, 3);
      if (on.back) c.addChild(on.back);
      jawLayer.addChildAt(on.jaw, at);
      on.jaw.visible = shown;
      if (on.tail) tailShadow.geometry = kit(name).tail.geo;
      tailShadow.visible = shown && !!on.tail;
      v.skin = name;
      v.meshes = on;
      v.look = -1;
    };
    const v = {
      c, jaw: under, wear, skin: null, meshes: null, u: { colors, head, bodyD, headD, jawFarD, headShadow: headShadowU, body: bodyU, probe: probeU, tail: tailU, tailShadow: tailShadowU, back: backU },
      backInst, bfold: new Float32Array(16), pieces: [],
      inst, bodyGeo, shadowGeo, cap, near: 0, open: 0, ha: null, ta: null, look: -1, n: 0, stepD: 1, HZ: 0, hr: 1,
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
    v.ta = null;
    v.bfold.fill(0);
    v.jaw.visible = false;
  }

  // Depth slices, back to front in the order the views are given. The jaws' color pass gets a matching slice in a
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
    u.uBellyLine = kit(v.skin).skin.bellyLine === false ? 0 : 1;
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
    v.wear(v, s.isPlayer || everyone ? playerSkin : 'plain');
    if (v.look !== s.color) {
      v.look = s.color;
      setColors(v, s.color);
    }
    const r = s.r, hr = headRadius(s) * HEAD_DRAWN, len = bodyLength(s.L), stepD = Math.max(3, r * 0.4);
    const tail = kit(v.skin).tail, count = Math.floor(len / stepD) + 1;
    grow(v, count + (tail ? Math.ceil((tail.reach * r) / stepD) + 1 : 0));
    const { X, Y, D, Rr, L, Z } = v;
    let n = 0;
    for (let d = 0; d <= len; d += stepD) {
      slitherPoint(s, d, at);
      X[n] = at[0];
      Y[n] = at[1];
      D[n] = d;
      Rr[n] = r * (tail ? tailTaper(taperAt(s, d), (len - d) / r) : taperAt(s, d));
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
    // a tail end reaches past the tip, so a stretch of body crossing it must rise over it too: points along its middle
    // line, after the last, count in the crossings (and the head's rise over the body), though they aren't drawn
    const nn = tail ? tailPoints(v, s, n, r, stepD, tail) : n;
    crossingLift(X, Y, nn, r, stepD, L, 4, nn > n ? TAIL_REACH(n, r) : null);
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
    const RH = r * TALL, LIFTH = breaks.bump ? 0 : r * LIFT;
    for (let i = 0; i < nn; i++) Z[i] = RH * (Rr[i] / r) + L[i] * LIFTH;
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
    if (tail) placeTail(v, s, tail, r, LIFTH, dt);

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
    const onBack = kit(v.skin).back;
    if (onBack) placeBack(v, s, onBack, r, hr, len, RH, dt);
  }

  // A back Part's pieces for one Snake, and the drawn spine they stand on, for BACK_V. Each folds back flat where a
  // stretch of its own body well ahead of it, or its head, passes over it with too little room above it: down at once,
  // back up over BACK_UNFOLD seconds. Uses crossingLift's grid.
  const spine = { x: 0, y: 0, z: 0 };
  function placeBack(v, s, back, r, hr, len, RH, dt) {
    const { X, Y, Z, Rr, n, stepD } = v, pieces = (v.pieces = backPieces(back.id, len, r, hr).slice(0, 16));
    v.meshes.back.visible = pieces.length > 0;
    if (!pieces.length) return;
    const gap = Math.ceil((r * 6) / stepD), top = (j) => Z[j] + RH * (Rr[j] / r);
    const at = (d) => {
      const fi = Math.max(0, Math.min(n - 1.001, d / stepD)), i = Math.floor(fi), t = fi - i;
      spine.x = X[i] + (X[i + 1] - X[i]) * t;
      spine.y = Y[i] + (Y[i + 1] - Y[i]) * t;
      spine.z = top(i) + (top(i + 1) - top(i)) * t;
      return spine;
    };
    const P = v.backInst.data;
    pieces.forEach((p, k) => {
      let clear = Infinity; // the room above its base: the lowest underside over it, less the top of its back
      if (!breaks.fold) {
        for (let a = 0; a <= back.len + back.tall; a += 0.4) { // as far as it reaches folded back
          const j = Math.min(n - 1, Math.round((p.d + a * p.k * r) / stepD)), tj = top(j);
          cellsAround(X[j], Y[j], (i) => {
            if (i > j - gap) return;
            if (Math.hypot(X[i] - X[j], Y[i] - Y[j]) < Rr[i] * 1.05 + 0.3 * r) clear = Math.min(clear, Z[i] - RH * (Rr[i] / r) - tj);
          });
          if (j > gap && Math.hypot(s.x - X[j], s.y - Y[j]) < hr * 1.4) clear = Math.min(clear, v.HZ - tj);
        }
      }
      const room = clear / r - 0.15, tall = back.tall * p.k;
      const want = room >= tall ? 0 : Math.acos(Math.max(0, Math.min(1, room / tall)));
      v.bfold[k] = want >= v.bfold[k] ? want : v.bfold[k] + (want - v.bfold[k]) * Math.min(1, dt / BACK_UNFOLD);
      P[k * 4] = p.d; P[k * 4 + 1] = p.k; P[k * 4 + 2] = v.bfold[k]; P[k * 4 + 3] = 0;
    });
    for (let k = pieces.length; k < v.bfold.length; k++) v.bfold[k] = 0;
    v.backInst.update(pieces.length * 16);
    v.meshes.back.geometry.instanceCount = pieces.length;
    // the spine from the first piece's front to as far as the last can reach, folded back
    const last = pieces[pieces.length - 1], from = pieces[0].d;
    const to = Math.min((n - 1) * stepD, last.d + (back.len + back.tall) * last.k * r), step = Math.max(1e-3, (to - from) / (BACK_NS - 1));
    const su = v.u.back.uniforms, S = su.uSpine;
    for (let q = 0; q < BACK_NS; q++) {
      const b = at(from + q * step);
      S[q * 4] = b.x; S[q * 4 + 1] = b.y; S[q * 4 + 2] = b.z; S[q * 4 + 3] = 0;
    }
    su.uSpineAt[0] = from; su.uSpineAt[1] = step; su.uSpineAt[2] = BACK_NS - 1; su.uSpineAt[3] = r;
  }

  // Points along a tail end's middle line, stepD apart from the tip out to its reach, after the body's last point, as
  // thin as it is (for the shadow a stretch crossing over casts on it). Returns how many points there are now. None
  // while the end of the body is bunched up (a trail still shorter than the body): the points there would all count as
  // crossing it.
  function tailPoints(v, s, n, r, stepD, tail) {
    const { X, Y, D, Rr } = v, e = n - 1, a = tailAngle(v, s, n, r).want, back = Math.max(0, e - Math.ceil((r * 6) / stepD));
    if (Math.hypot(X[e] - X[back], Y[e] - Y[back]) < r * 3) return n;
    let k = n;
    for (let t = stepD; t <= (tail.reach - 0.3) * r; t += stepD, k++) {
      X[k] = X[e] + Math.cos(a) * t;
      Y[k] = Y[e] + Math.sin(a) * t;
      D[k] = D[e] + t;
      Rr[k] = r * 0.3;
    }
    return k;
  }
  // The way the tail points: the way its last 1.2 r point, measured where the points are (they bunch up at the end of
  // a trail still shorter than the body; then it keeps the way it pointed, if they're all in one place).
  function tailAngle(v, s, n, r) {
    const { X, Y } = v, e = n - 1;
    let j = e;
    while (j > 0 && Math.hypot(X[e] - X[j], Y[e] - Y[j]) < 1.2 * r) j--;
    const dx = X[e] - X[j], dy = Y[e] - Y[j], dl = Math.hypot(dx, dy), clear = dl > 0.5 * r;
    return { j, dl, clear, want: breaks.tail ? s.angle + Math.PI : clear ? Math.atan2(dy, dx) : v.ta ?? s.angle + Math.PI };
  }

  // The tail end follows the tip, pointing the way the tail points (tailAngle) and tipping up and down with the tail
  // where it passes under the body. Through a sharp corner (where a Bounce turned the body) it swings round over about
  // 0.06 s, as the head does.
  function placeTail(v, s, tail, r, LIFTH, dt) {
    const { X, Y, Z, L, n } = v, e = n - 1;
    const { j, dl, clear, want } = tailAngle(v, s, n, r), pitch = clear ? Math.atan2((L[e] - L[j]) * LIFTH, dl) : 0;
    if (v.ta == null) v.ta = want;
    const turn = Math.atan2(Math.sin(want - v.ta), Math.cos(want - v.ta));
    v.ta = Math.abs(turn) < 0.03 ? want : v.ta + turn * Math.min(1, dt / 0.06);
    const tu = v.u.tail.uniforms, a = v.ta;
    tu.uTail[0] = X[e]; tu.uTail[1] = Y[e]; tu.uTail[2] = a; tu.uTail[3] = r;
    tu.uTail2[0] = Z[e]; tu.uTail2[1] = pitch;
    // its shadow falls off down and to the right as the body's does, farther the higher the tail is
    const ho = 0.3 + L[e] * 1.3 * (LIFT / 1.9), hs = v.u.tailShadow.uniforms.uAt;
    hs[0] = r * ho * 0.5; hs[1] = r * (0.55 + ho);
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

  return { view, draw, step, reset, order, mouthAt, headZ, bodyAt };
}
