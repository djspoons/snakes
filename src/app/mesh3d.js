// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Snakes drawn as solid 3D models (spec 8.2, 11): every Snake is the same model, wearing the Plain Skin in its own
// colour. The floor stays flat, seen from straight above; a point at a height h above it is drawn K × h up the screen.
//
// - The body is a tube built on the GPU by instancing: one instance per stretch between two points along the drawn
//   body. The CPU writes 8 numbers per point: where, how high, how wide, how far from the head, which way, how lifted.
// - The head is one model, sent to the GPU once and shared by every Snake. The vertex shader turns it to the
//   heading, bends the upper head open ahead of the hinge, tips it with the neck's slope and lifts it with the neck,
//   from a few numbers per head. Its Parts (teeth, eyes, nostrils) are fixed Parts from the Parts library (below).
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

export const K = 0.65; // how far up the screen a unit of height is drawn
export const HEAD_DRAWN = 1.3; // the head is drawn this × its hit radius (hr below is the drawn one)
const MOUTH_U = 0.6; // the middle of the drawn mouth, × hr ahead of the head's centre
const M = 16; // the tube's sides
const PERIOD = 136; // units along the body per repeat of the body pattern
const BELLY_HALF = 0.28; // the belly spans v = 0.5 ± this, round the tube
const FRONT_PAD = 40; // the front map holds -FRONT_PAD .. PERIOD + FRONT_PAD units
const COLLAR = 1.2; // the collar's length, × hr: the head–neck seam's band on the neck, and no more
const NECK_TURN = 2.0; // behind the collar, how far the neck eases from the head's drawn heading back to the trail, × hr
const HINGE = -0.55; // where the upper head opens, × hr along the head
const MOUTH_ANGLE = (30 * Math.PI) / 180; // how far the upper head opens, at the snout
const TIP_MAX = (20 * Math.PI) / 180; // how far the head tips with its neck
const TIP_PIVOT = -1.2; // the head tips about its back, × hr
const SHADOW_DEPTH = 0.99; // shadows' window depth (z 0.98 on the clip side), behind every far jaw
const BEND_R = 1.5; // no bend drawn tighter than this × the body's radius
const LIFT = 1.7; // how high a crossing lifts the body, × its radius, for each stretch under it
const TALL = 0.78; // how tall the tube is, × its width
const SLICES = 64; // depth slices: more Snakes than this share the frontmost and backmost
const INK = [23, 16, 14];
const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const f3 = (c) => new Float32Array(c.map((x) => x / 255));
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---- Plain (spec 8.2), written inline for now: the colours, from the Snake's own, and its body pattern
export function plainColors(color) {
  const back = rgb(color), belly = mix(back, [255, 255, 255], 0.45);
  return { back, backPat: mix(back, [255, 255, 255], 0.28), belly, bellyPat: mix(belly, INK, 0.55), eye: [255, 246, 216], iris: INK, pupil: INK, nose: INK };
}

// The body pattern, 512 × 256 for one repeat: along the body across it, round the tube down it (0 the spine, 0.5
// the middle of the belly). Red: where the back takes its pattern colour; green: the belly. And its front map:
// each pattern piece filled with where it begins along the body (its edge nearest the head), with a 3-texel margin,
// so the collar can hide a piece whole.
const TW = 512, TH = 256, U = TW / PERIOD;
let plainTex = null;
function plainTextures() {
  if (plainTex) return plainTex;
  const c = document.createElement('canvas');
  c.width = TW;
  c.height = TH;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, TW, TH);
  const fc = document.createElement('canvas');
  fc.width = TW;
  fc.height = TH;
  const f = fc.getContext('2d');
  f.fillStyle = '#fff';
  f.fillRect(0, 0, TW, TH);
  const front = (x) => {
    const e = Math.round(Math.max(0, Math.min(1, (x + FRONT_PAD) / (PERIOD + 2 * FRONT_PAD))) * 254);
    return `rgb(${e},${e},${e})`;
  };
  const b0 = (0.5 - BELLY_HALF) * TH, b1 = (0.5 + BELLY_HALF) * TH;
  // the back: bands every 34 units, the second and fourth of each repeat lighter
  g.fillStyle = '#f00';
  for (const x of [34, 102]) {
    g.fillRect(x * U, 0, 34 * U, b0);
    g.fillRect(x * U, b1, 34 * U, TH - b1);
    f.fillStyle = front(x);
    f.fillRect(x * U - 3, 0, 34 * U + 6, b0);
    f.fillRect(x * U - 3, b1, 34 * U + 6, TH - b1);
  }
  // the belly: thin scales across it, evenly spaced, 23 to a repeat
  g.fillStyle = '#0f0';
  const gap = PERIOD / 23;
  for (let k = 0; k < 23; k++) {
    const x = (k + 0.5) * gap;
    g.fillRect(x * U - 1, b0, 2, b1 - b0);
    f.fillStyle = front(x - 1 / U);
    f.fillRect(x * U - 4, b0, 8, b1 - b0);
  }
  const t = Texture.from(c);
  t.source.style.addressMode = 'repeat';
  t.source.style.update?.();
  const ft = Texture.from(fc);
  ft.source.style.addressMode = 'repeat';
  ft.source.style.scaleMode = 'nearest';
  ft.source.style.update?.();
  plainTex = { pattern: t, front: ft };
  return plainTex;
}

// ---- the head model and the Parts library, in head space (units of hr): u forward, v to the side, w up. Every
// Part is a grid surface F(a, b) for a, b in 0..1. Each vertex: position, normal, a fixed colour or a colour role
// (1 back, 2 belly, 3 eye white, 4 pupil, 5 nose), the piece it is on (0 the lower jaw, 1 the upper head, which
// opens), where it bends as the mouth opens (its own u, or a fixed Part's anchor), how far it is from the jaw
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
const LOOK = [0.06, 0.08]; // how far a pupil moves toward where the Snake wants to go, × hr (ahead, sideways)

class Model {
  constructor() {
    this.P = []; this.N = []; this.C = []; this.R = []; this.KP = []; this.BU = []; this.LN = []; this.LK = []; this.I = [];
  }
  surface(F, na, nb, { color, part = 1, anchor = null, line = null, look = 0 }) {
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
    });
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
// round an axis: profile(a) gives [radius, height]; the frame: origin, axis, a side, and a squash across
const lathe = (profile, o, ax, sd) => (a, b) => {
  const [rad, h] = profile(a), ph = b * Math.PI * 2;
  const up = nrm(ax), s1 = nrm(sd), s2 = cross(up, s1);
  const c1 = Math.cos(ph) * rad, c2 = Math.sin(ph) * rad;
  return [0, 1, 2].map((k) => o[k] + up[k] * h + s1[k] * c1 + s2[k] * c2);
};

// The Parts library: the head's own pieces and the fixed Parts a Skin picks (spec 8.2). Plain picks the default
// snout, teeth, eye and nostrils; part 2 of map 214 (issue 226) moves the picks into a Skin's folder.
const PARTS = {
  // the default snout: the upper head as a rounded wedge, wide at the back, narrow at the snout, a soft ridge down
  // the middle, the mouth's roof under it; and the lower jaw following the same outline, its flat top the inside of
  // the mouth, with the jaw line where that red inside meets the jaw
  snout(m) {
    m.surface(sph((q) => {
      const u = q[0] * 1.3 + 0.1, f = Math.max(0, u) / 1.4;
      const w = q[2] > 0 ? q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2] : q[2] * 0.14;
      return [u, q[1] * (0.98 - 0.42 * f), w + 0.12];
    }, 0.8), 26, 36, { color: (p, n) => (n[2] < -0.55 ? MOUTH_ROOF : 1) });
    m.surface(sph((q) => {
      const u = q[0] * 1.15 + 0.12, f = Math.max(0, u) / 1.27;
      return [u, q[1] * (0.82 - 0.3 * f), q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36];
    }, 0.8), 16, 30, { color: (p, n) => (n[2] > 0.6 ? MOUTH_IN : 2), part: 0, line: (p) => (p[2] < 0.095 ? p[2] - 0.1 : (p[2] - 0.1) * 30) });
  },
  // fangs down from the upper head, small teeth up from the jaw, in the same colour for every Skin
  teeth(m) {
    for (const sd of [-1, 1]) {
      m.surface(lathe((a) => [0.07 * (1 - a), -0.32 * a], [0.95, sd * 0.36, 0.13], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, anchor: 0.95 });
      m.surface(lathe((a) => [0.05 * (1 - a), 0.2 * a], [0.95, sd * 0.42, 0.1], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, part: 0 });
    }
  },
  // the default eye: a pale ball on a joint, a round dark pupil and a small white highlight, which move together to
  // look where the Snake wants to go
  eye(m) {
    for (const sd of [-1, 1]) {
      const c = EYE_AT(sd), e = EYE;
      m.surface(sph((q) => [c[0] + q[0] * EYE_R[0], c[1] + q[1] * EYE_R[1], c[2] + q[2] * EYE_R[2]]), 10, 14, { color: () => 3, anchor: c[0] });
      m.surface(sph((q) => [c[0] + PUPIL_AT[0] + q[0] * 0.1 * e, c[1] + sd * PUPIL_AT[1] + q[1] * 0.1 * e, c[2] + 0.08 * e + q[2] * 0.06 * e]), 8, 10, { color: () => 4, anchor: c[0], look: sd });
      m.surface(sph((q) => [c[0] + 0.12 * e + q[0] * 0.03 * e, c[1] + sd * 0.01 * e + q[1] * 0.03 * e, c[2] + 0.13 * e + q[2] * 0.02 * e]), 4, 6, { color: () => WHITE, anchor: c[0], look: sd });
    }
  },
  // the default nose: two small oval nostrils near the snout tip, out toward the sides, angled a little outward
  nostrils(m) {
    for (const sd of [-1, 1]) {
      const na = 0.45, ca = Math.cos(na), sa = Math.sin(na), L = 0.055, W = 0.038, c = [1.17, sd * 0.25, 0.34];
      m.surface(sph((q) => [c[0] + q[0] * L * ca - q[1] * W * sd * sa, c[1] + q[0] * L * sd * sa + q[1] * W * ca, c[2] + q[2] * 0.04]), 8, 12, { color: () => 5 });
    }
  },
};

let heads = null;
function headGeometries() {
  if (heads) return heads;
  const m = new Model();
  for (const p of ['snout', 'teeth', 'eye', 'nostrils']) PARTS[p](m);
  heads = { upper: m.geometry(1), jaw: m.geometry(0) };
  return heads;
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
uniform float uR0; uniform float uRH;
out vec3 vN; out vec2 vUV; out float vD; out float vShade;
${PROJECT}${DEPTH}
void main() {
  vec4 P = aRing.y < 0.5 ? aA : aB; vec4 Q = aRing.y < 0.5 ? aAd : aBd;
  float ph = aRing.x * 6.2831853, sn = sin(ph), cs = cos(ph);
  vec2 side = vec2(-Q.z, Q.y);
  float rw = max(P.w, 0.01), rh = uRH * rw / uR0;
  vec3 p = vec3(P.xy + side * sn * rw, P.z + cs * rh);
  vN = normalize(vec3(side * sn / rw, cs / rh));
  vUV = vec2(Q.x / ${PERIOD.toFixed(1)}, aRing.x); vD = Q.x;
  vShade = aRing.y < 0.5 ? aAs.x : aBs.x;
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
const BODY_F = `
precision highp float;
in vec3 vN; in vec2 vUV; in float vD; in float vShade;
uniform sampler2D uTex; uniform sampler2D uFront;
uniform vec3 uBack; uniform vec3 uBackPat; uniform vec3 uBelly; uniform vec3 uBellyPat; uniform vec3 uInk; uniform float uCollar;
out vec4 finalColor;
${LIGHT}
void main() {
  float b = abs(vUV.y - 0.5);
  bool belly = b < ${BELLY_HALF.toFixed(3)};
  vec4 pat = texture(uTex, vUV);
  float on = belly ? pat.g : pat.r;
  // the collar: a pattern piece that begins inside it is hidden whole, so none is ever cut by its crisp back edge
  float fr = texture(uFront, vUV).r;
  if (fr < 0.997 && floor(vUV.x) * ${PERIOD.toFixed(1)} + fr * 255.0 / 254.0 * ${(PERIOD + 2 * FRONT_PAD).toFixed(1)} - ${FRONT_PAD.toFixed(1)} < uCollar) on = 0.0;
  vec3 col = belly ? mix(uBelly, uBellyPat, on) : mix(uBack, uBackPat, on);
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
// base, how far it tips up); uLook: each pupil's move (u, v, w) in head space, left then right
const HEAD_V = `
in vec3 aPos; in vec3 aNormal; in vec3 aColor; in float aRole; in float aPart; in float aBU; in float aLine; in float aLook;
uniform vec4 uHead; uniform vec4 uHead2; uniform vec3 uLookL; uniform vec3 uLookR;
out vec3 vN; out vec3 vColor; out float vRole; out float vLine;
${PROJECT}${DEPTH}
void main() {
  vec3 q = aPos, n = aNormal;
  if (aLook != 0.0) q += aLook < 0.0 ? uLookL : uLookR;
  float th = uHead2.x;
  if (aPart > 0.5 && th > 0.0) {
    // the upper head opens by bending ahead of the hinge: its back, and every seam on it, stays where it is
    float t = clamp((aBU - (${HINGE.toFixed(2)})) / 0.5, 0.0, 1.0);
    float a = th * t * t * (3.0 - 2.0 * t), c = cos(a), s = sin(a);
    float du = q.x - (${HINGE.toFixed(2)});
    q = vec3(${HINGE.toFixed(2)} + du * c - q.z * s, q.y, du * s + q.z * c);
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
  vColor = aColor; vRole = aRole; vLine = aLine;
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
const HEAD_F = `
precision highp float;
in vec3 vN; in vec3 vColor; in float vRole; in float vLine;
uniform vec3 uBack; uniform vec3 uBelly; uniform vec3 uEye; uniform vec3 uPupil; uniform vec3 uNose; uniform vec3 uInk;
uniform float uDepthOnly;
out vec4 finalColor;
${LIGHT}
void main() {
  if (uDepthOnly > 0.5) { finalColor = vec4(0.0); return; } // blended to nothing: depth only
  vec3 col = vRole < 0.5 ? vColor : vRole < 1.5 ? uBack : vRole < 2.5 ? uBelly : vRole < 3.5 ? uEye : vRole < 4.5 ? uPupil : uNose;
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

// How long a head-on Bounce lifts the head (spec 8.2, Bends): held while it swings round, then eased down.
const SWING_HOLD = 0.1, SWING_EASE = 0.25;
const HEAD_ON = 1.6; // a heading change of more than this (radians) in one go is a head-on Bounce

export function createMeshSnakes({ shadowLayer, jawLayer }) {
  const tex = plainTextures();
  const geo = headGeometries();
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
    const colors = new UniformGroup({ uBack: v3([0, 0, 0]), uBackPat: v3([0, 0, 0]), uBelly: v3([0, 0, 0]), uBellyPat: v3([0, 0, 0]), uInk: v3(INK), uEye: v3([0, 0, 0]), uPupil: v3(INK), uNose: v3(INK) });
    const head = new UniformGroup({
      uHead: { value: new Float32Array(4), type: 'vec4<f32>' }, uHead2: { value: new Float32Array(4), type: 'vec4<f32>' },
      uLookL: { value: new Float32Array(3), type: 'vec3<f32>' }, uLookR: { value: new Float32Array(3), type: 'vec3<f32>' },
    });
    const bodyD = depthU(), headD = depthU(), jawFarD = depthU();
    const body = new Mesh({
      geometry: bodyGeo,
      shader: Shader.from({
        gl: { vertex: BODY_V, fragment: BODY_F },
        resources: { uTex: tex.pattern.source, uSampler: tex.pattern.source.style, uFront: tex.front.source, uFrontSampler: tex.front.source.style, c: colors, d: bodyD, b: new UniformGroup({ uR0: f32(10), uRH: f32(7.8), uCollar: f32(0) }) },
      }),
    });
    const headShader = (d, only) => Shader.from({ gl: { vertex: HEAD_V, fragment: HEAD_F }, resources: { c: colors, h: head, d, m: new UniformGroup({ uDepthOnly: f32(only) }) } });
    const upper = new Mesh({ geometry: geo.upper, shader: headShader(headD, 0) });
    const jawDepth = new Mesh({ geometry: geo.jaw, shader: headShader(headD, 1) }); // in the Snake's own slice, depth only
    const jaw = new Mesh({ geometry: geo.jaw, shader: headShader(jawFarD, 0) }); // in colour, under Food and every Snake
    const headShadowU = new UniformGroup({ uAt: { value: new Float32Array(4), type: 'vec4<f32>' } });
    const headShadow = new Mesh({ geometry: quadGeo, shader: Shader.from({ gl: { vertex: HEAD_SHADOW_V, fragment: HEAD_SHADOW_F }, resources: { s: headShadowU } }) });
    headShadow.state = shadowState;
    headShadow.cullable = false;
    const shadow = new Mesh({ geometry: shadowGeo, shader: Shader.from({ gl: { vertex: SHADOW_V, fragment: SHADOW_F }, resources: {} }) });
    body.state = solid();
    upper.state = solid();
    jaw.state = solid();
    jawDepth.state = depthOnly;
    shadow.state = shadowState;
    for (const m of [body, upper, jaw, jawDepth, shadow]) m.cullable = false;
    c.addChild(jawDepth, body, upper);
    jawLayer.addChild(jaw);
    shadowLayer.addChild(shadow, headShadow);
    jaw.visible = shadow.visible = headShadow.visible = false;
    // what render.js hides when the Snake is off screen: the pieces that live outside its container
    const under = {
      set visible(on) { jaw.visible = shadow.visible = headShadow.visible = on; },
      get visible() { return jaw.visible; },
    };
    return {
      c, jaw: under, meshes: { body, upper, jaw, jawDepth, shadow }, u: { colors, head, bodyD, headD, jawFarD, headShadow: headShadowU },
      inst, bodyGeo, shadowGeo, cap, near: 0, open: 0, ha: null, look: -1, swing: Infinity, n: 0, stepD: 1, HZ: 0, hr: 1,
      X: new Float32Array(cap), Y: new Float32Array(cap), D: new Float32Array(cap), Rr: new Float32Array(cap), L: new Float32Array(cap), Z: new Float32Array(cap), SH: new Float32Array(cap),
    };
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
    v.swing = Infinity;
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
    const k = plainColors(color), u = v.u.colors.uniforms;
    u.uBack.set(f3(k.back));
    u.uBackPat.set(f3(k.backPat));
    u.uBelly.set(f3(k.belly));
    u.uBellyPat.set(f3(k.bellyPat));
    u.uEye.set(f3(k.eye));
    u.uPupil.set(f3(k.pupil));
    u.uNose.set(f3(k.nose));
  }

  // a pupil's move in head space toward where the Snake wants to go, kept on its eye ball
  function lookAt(out, rel, sd) {
    const x0 = PUPIL_AT[0], y0 = sd * PUPIL_AT[1];
    const du = LOOK[0] * (Math.cos(rel) - 1), dv = LOOK[1] * Math.sin(rel);
    const h = (x, y) => Math.sqrt(Math.max(0, 1 - (x / EYE_R[0]) ** 2 - (y / EYE_R[1]) ** 2));
    out[0] = du;
    out[1] = dv;
    out[2] = EYE_R[2] * (h(x0 + du, y0 + dv) - h(x0, y0));
  }

  const at = [0, 0];
  function draw(v, s, dt) {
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
    // The head swings round to a sudden new heading (a Bounce) over about 0.05 s; ordinary steering it follows
    // exactly. A head-on Bounce lifts the head over its own neck while it swings, so it never passes through it.
    if (v.ha == null) v.ha = s.angle;
    const turn = Math.atan2(Math.sin(s.angle - v.ha), Math.cos(s.angle - v.ha));
    if (Math.abs(turn) > HEAD_ON) v.swing = 0;
    else v.swing += dt;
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
    bendLimit(X, Y, n, r, Math.min(pin, n - 1));
    crossingLift(X, Y, n, r, stepD, L);
    // the head's tip: the slope of the neck's own bump just behind it, before the head lifts the neck
    const back = Math.min(n - 1, Math.round((hr * 2.5) / stepD));
    const slope = ((L[0] - L[back]) * LIFT * r) / Math.max(1, D[back]);
    // the head is never lower than its neck; the neck right under the head rises with it, easing back over 1.8 hr
    let headLift = L[0];
    for (let i = 0; i < n && D[i] < hr * 1.7; i++) headLift = Math.max(headLift, L[i]);
    if (v.swing < SWING_HOLD + SWING_EASE) headLift = Math.max(headLift, 1 - smooth((v.swing - SWING_HOLD) / SWING_EASE));
    for (let i = 0; i < n && D[i] < hr * 3; i++) {
      const k = 1 - smooth((D[i] - hr * 1.2) / (hr * 1.8));
      L[i] = Math.max(L[i], headLift * k);
    }
    const RH = r * TALL, LIFTH = r * LIFT;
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
    hu.uHead2[2] = v.tip = Math.max(-TIP_MAX, Math.min(TIP_MAX, Math.atan(slope)));
    const wa = s.wantAngle ?? s.angle, rel = Math.atan2(Math.sin(wa - v.ha), Math.cos(wa - v.ha));
    lookAt(hu.uLookL, rel, -1);
    lookAt(hu.uLookR, rel, 1);
    const span = len + hr * 4;
    v.meshes.body.shader.resources.b.uniforms.uR0 = r;
    v.meshes.body.shader.resources.b.uniforms.uRH = RH;
    v.meshes.body.shader.resources.b.uniforms.uCollar = hr * COLLAR;
    // the head's shadow, off down and to the right as the body's is, further the higher the head
    const ho = 0.3 + headLift * 1.3 * (LIFT / 1.9), hs = v.u.headShadow.uniforms.uAt;
    hs[0] = s.x + r * ho * 0.5; hs[1] = s.y + r * (0.55 + ho); hs[2] = v.ha; hs[3] = hr;
    for (const d of [v.u.bodyD, v.u.headD]) { d.uniforms.uRefY = s.y; d.uniforms.uSpan = span; }
    v.u.jawFarD.uniforms.uRefY = s.y;
    v.u.jawFarD.uniforms.uSpan = hr * 4;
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
