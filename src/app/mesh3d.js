// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE (issue 215, map 214): Snakes drawn as real 3D models, behind the testing aid ?mesh=plain|tiger. It
// asks one question: does the render lab's mesh model hold 60 fps in the game's hardest Rounds (Swarm, Giant)? It is
// the lab's mesh (render-lab, gh-pages pull requests 205 to 210), changed so the CPU does as little as it can:
//
// - The body is a tube drawn with GPU instancing: one instance per stretch between two points along the body, and
//   the vertex shader builds the tube's rings from the two points. The CPU writes 8 numbers per point (where, how
//   high, how wide, which way), not 17 vertices of 14 numbers.
// - The head is one model per Skin, uploaded once and shared by every Snake wearing that Skin. The vertex shader
//   turns it to the heading, opens the upper head on its hinge (bent, so the back of the head stays against the neck)
//   and lifts it with the neck. The CPU sets eight uniforms per head.
// - Where a Snake crosses itself, the part nearer the head is lifted over the part farther back. Finding those
//   places used to compare every point with every other (O(n²)); a grid of cells as wide as the reach finds them by
//   looking only at the cells next to each point.
// - Each Snake has its own slice of the depth buffer, so two Snakes never mix: the one drawn on top (the Player's,
//   then longer Bots over shorter) is in front everywhere. Inside a slice, depth sorts a Snake's own parts.
// - Shadows are flat ribbons on the floor, written to the depth buffer behind every Snake so overlapping ones don't
//   darken each other.
//
// Same interface as snake3d.js (view, step, reset, draw), plus order(views) to hand out the depth slices.
// Left out on purpose (the build decides them, under map 214): the lower jaw going under a bitten body, the pupils
// looking where the Snake wants to go, add-ons other than the Tiger's ears.

import { Container, Geometry, Mesh, Shader, Buffer, BufferUsage, State, Texture } from 'pixi.js';
import { slitherPoint, taperAt } from './slither.js';
import { bodyLength, headRadius, MOUTH_OPEN, MOUTH_SHUT } from '../logic/rules.js';

export const MOUTH = 0.55; // where the mouth is, × head radius ahead of the head's centre (as snake3d.js)

const K = 0.65; // how far up the screen a unit of height is drawn
const M = 16; // the tube's sides
const PERIOD = 136; // units along the body per repeat of the back's pattern
const BELLY_HALF = 0.28; // the belly spans v = 0.5 ± this, round the tube
const INK = [23, 16, 14];
const HEAD_DRAWN = 1.3; // the head is drawn this × its hit radius
const HINGE = -0.55; // where the upper head opens, in head radii along the head
const SLICES = 64; // depth slices: more Snakes than this share the backmost
const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const f3 = (c) => new Float32Array(c.map((x) => x / 255));

// ---- Skins: colours for the shaders, a pattern texture for the back (red channel: how much of the pattern colour)
function skinFor(name, color) {
  if (name === 'tiger') return { name, back: [214, 34, 30], pat: INK, belly: [242, 160, 40], ear: [242, 160, 40], eye: [245, 150, 30], scaleGap: 13, scaleSlant: 6 };
  const back = rgb(color);
  return { name: 'plain', back, pat: mix(back, [255, 255, 255], 0.28), belly: mix(back, [255, 255, 255], 0.45), ear: mix(back, [255, 255, 255], 0.45), eye: [255, 246, 216], scaleGap: 6, scaleSlant: 0 };
}

const patterns = new Map();
function patternTexture(name) {
  if (patterns.has(name)) return patterns.get(name);
  const W = 512, H = 256, U = W / PERIOD;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  if (name === 'plain') {
    for (let k = 0; k < 4; k += 2) g.fillRect((k * 34 + 34) * U, 0, 34 * U, H); // bands every 34 units
  } else {
    // a rough Tiger (the lab's): black blades from the spine down each flank, slanted, tapering to a point
    const N = 10, gap = PERIOD / N;
    const blade = (a, side, len, wid, slant) => {
      const pts = [];
      const at = (t, w) => [(a + slant * t * len * 60 + w) * U, side * len * t * H];
      for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(at(t, (wid / 2) * (1 - t) ** 0.9)); }
      for (let i = 6; i >= 0; i--) { const t = i / 6; pts.push(at(t, (-wid / 2) * (1 - t) ** 0.9)); }
      for (const du of [-W, 0, W]) for (const dv of [0, H]) {
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x + du, y + dv) : g.moveTo(x + du, y + dv)));
        g.closePath();
        g.fill();
      }
    };
    for (let k = 0; k < N; k++) for (const side of [-1, 1]) blade(k * gap, side, k % 2 ? 0.18 : 0.33, gap * (k % 2 ? 0.55 : 0.7), 0.12);
  }
  const t = Texture.from(c);
  t.source.style.addressMode = 'repeat';
  t.source.style.update?.();
  patterns.set(name, t);
  return t;
}

// ---- the head model, in head space (units of head radius): u forward, v to the side, w up. Every part is a grid
// surface. Each vertex: position, normal, a colour role (0 its own colour, 1 back, 2 belly, 3 ear, 4 eye), its own
// colour, pattern (2: the Tiger's head stripes), part (0 the lower jaw, 1 the upper head, which opens) and where it
// bends as the mouth opens (its own u, or a rigid part's anchor).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const sgnpow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const MOUTH_IN = [122, 16, 36], MOUTH_ROOF = [156, 24, 48], TOOTH = [255, 248, 232], EYE_WHITE = [255, 250, 235];

function buildHead(tiger) {
  const P = [], N = [], C = [], R = [], T = [], KP = [], BU = [], UV = [], I = [];
  function surface(F, na, nb, { color, part = 1, pat = 0, anchor = null }) {
    const base = P.length / 3, e = 1e-3, ps = [], ns = [];
    for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) {
      const a = Math.min(1 - e, Math.max(e, i / na)), b = j / nb;
      ps.push(F(a, b));
      ns.push(nrm(cross(sub(F(Math.min(1, a + e), b), F(Math.max(0, a - e), b)), sub(F(a, b + e), F(a, b - e)))));
    }
    const mid = [0, 1, 2].map((d) => ps.reduce((t, p) => t + p[d], 0) / ps.length);
    const out = ps.reduce((t, p, k) => t + ns[k][0] * (p[0] - mid[0]) + ns[k][1] * (p[1] - mid[1]) + ns[k][2] * (p[2] - mid[2]), 0);
    ps.forEach((p, k) => {
      const n = out < 0 ? ns[k].map((x) => -x) : ns[k];
      const c = color(p, n);
      P.push(...p); N.push(...n);
      if (typeof c === 'number') { R.push(c); C.push(0, 0, 0); } else { R.push(0); C.push(...c.map((x) => x / 255)); }
      T.push(pat); KP.push(part); BU.push(anchor ?? p[0]); UV.push(p[0], p[1]);
    });
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
      const q = base + i * (nb + 1) + j, r = q + nb + 1;
      I.push(q, r, q + 1, q + 1, r, r + 1);
    }
  }
  const sph = (map, ex = 1) => (a, b) => {
    const th = a * Math.PI, ph = b * Math.PI * 2;
    return map([sgnpow(Math.sin(th) * Math.cos(ph), ex), sgnpow(Math.sin(th) * Math.sin(ph), ex), sgnpow(Math.cos(th), ex)]);
  };
  const lathe = (profile, o, ax, sd, squash = 1) => (a, b) => {
    const [rad, h] = profile(a), ph = b * Math.PI * 2;
    const up = nrm(ax), s1 = nrm(sd), s2 = cross(up, s1);
    const c1 = Math.cos(ph) * rad * squash, c2 = Math.sin(ph) * rad;
    return [0, 1, 2].map((k) => o[k] + up[k] * h + s1[k] * c1 + s2[k] * c2);
  };
  // the upper head: a rounded wedge, wide at the back, narrow at the snout, a soft ridge down the middle
  surface(sph((q) => {
    const u = q[0] * 1.3 + 0.1, f = Math.max(0, u) / 1.4;
    const w = q[2] > 0 ? q[2] * (0.5 - 0.22 * f) + 0.07 * (1 - Math.abs(q[1])) * q[2] : q[2] * 0.14;
    return [u, q[1] * (0.98 - 0.42 * f), w + 0.12];
  }, 0.8), 26, 36, { color: (p, n) => (n[2] < -0.55 ? MOUTH_ROOF : 1), pat: tiger ? 2 : 0 });
  // the lower jaw: the belly's colour, its flat top the inside of the mouth
  surface(sph((q) => {
    const u = q[0] * 1.15 + 0.12, f = Math.max(0, u) / 1.27;
    return [u, q[1] * (0.82 - 0.3 * f), q[2] > 0 ? 0.1 + q[2] * 0.03 : q[2] * 0.36];
  }, 0.8), 16, 30, { color: (p, n) => (n[2] > 0.6 ? MOUTH_IN : 2), part: 0 });
  for (const sd of [-1, 1]) {
    surface(lathe((a) => [0.07 * (1 - a), -0.32 * a], [0.95, sd * 0.36, 0.13], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, anchor: 0.95 });
    surface(lathe((a) => [0.05 * (1 - a), 0.2 * a], [0.95, sd * 0.42, 0.1], [0, 0, 1], [1, 0, 0]), 4, 8, { color: () => TOOTH, part: 0 });
  }
  for (const sd of [-1, 1]) {
    const c = [0.32, sd * 0.6, 0.36];
    surface(sph((q) => [c[0] + q[0] * 0.24, c[1] + q[1] * 0.2, c[2] + q[2] * 0.16]), 10, 14, { color: () => (tiger ? EYE_WHITE : 4), anchor: c[0] });
    if (tiger) surface(sph((q) => [c[0] + 0.1 + q[0] * 0.06, c[1] + sd * 0.07 + q[1] * 0.12, c[2] + 0.02 + q[2] * 0.12]), 8, 10, { color: () => 4, anchor: c[0] });
    surface(sph((q) => [c[0] + 0.13 + q[0] * 0.05, c[1] + sd * 0.09 + q[1] * 0.04, c[2] + 0.03 + q[2] * 0.1]), 6, 8, { color: () => INK, anchor: c[0] });
    surface(sph((q) => [1.18 + q[0] * 0.05, sd * 0.15 + q[1] * 0.04, 0.3 + q[2] * 0.03]), 4, 6, { color: () => INK });
  }
  if (tiger) {
    for (const sd of [-1, 1]) {
      // ears: flattened cones at the back of the head, tipped out and back; the front is the ear's inside
      const o = [-0.55, sd * 0.5, 0.42];
      surface(lathe((a) => [0.34 * Math.sqrt(1 - a) * (1 - a * 0.25), 0.62 * a], o, [-0.3, sd * 0.5, 1], [1, 0, 0.3], 0.45), 10, 20, {
        color: (p, n) => (n[0] * 0.9 + n[2] * 0.2 > 0.35 ? 3 : 1), anchor: o[0],
      });
    }
  }
  const vb = (data) => new Buffer({ data: new Float32Array(data), usage: BufferUsage.VERTEX });
  return new Geometry({
    attributes: {
      aPos: { buffer: vb(P), format: 'float32x3' }, aNormal: { buffer: vb(N), format: 'float32x3' },
      aColor: { buffer: vb(C), format: 'float32x3' }, aRole: { buffer: vb(R), format: 'float32' },
      aPat: { buffer: vb(T), format: 'float32' }, aPart: { buffer: vb(KP), format: 'float32' },
      aBU: { buffer: vb(BU), format: 'float32' }, aUV: { buffer: vb(UV), format: 'float32x2' },
    },
    indexBuffer: new Buffer({ data: new Uint32Array(I), usage: BufferUsage.INDEX }),
  });
}

// ---- shaders. Depth: each Snake's slice is uSlice ± uHalf; inside it, nearer the camera is lower on the screen or
// higher up, measured from the head (uRefY) over the Snake's size (uSpan).
const DEPTH = `
uniform float uSlice; uniform float uHalf; uniform float uRefY; uniform float uSpan;
float depthOf(vec3 p) { return uSlice - clamp(((p.y - uRefY) * ${K.toFixed(2)} + p.z) / uSpan, -1.0, 1.0) * uHalf; }`;
const PROJECT = `
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
vec2 screenOf(vec3 p) { return ((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix) * vec3(p.x, p.y - ${K.toFixed(2)} * p.z, 1.0)).xy; }`;
const LIGHT = `
vec3 lit(vec3 col, vec3 n) {
  float lam = max(dot(n, normalize(vec3(-0.35, -0.45, 0.85))), 0.0);
  float sh = 0.5 + 0.55 * lam;
  float face = dot(n, normalize(vec3(0.0, ${K.toFixed(2)}, 1.0)));
  sh *= mix(0.55, 1.0, smoothstep(0.0, 0.5, face)); // a soft shade toward the edges, in place of an ink line
  return col * sh;
}`;

// the body: an instance per stretch; aA/aAd the point at its head end, aB/aBd at its tail end. Per point:
// (x, y, height of the tube's middle, radius) and (distance along the body, unit tangent x, y, crossing lift).
const BODY_V = `
in vec2 aRing; in vec4 aA; in vec4 aAd; in vec4 aB; in vec4 aBd;
uniform float uR0; uniform float uRH;
out vec3 vN; out vec2 vUV; out float vD;
${PROJECT}${DEPTH}
void main() {
  vec4 P = aRing.y < 0.5 ? aA : aB; vec4 Q = aRing.y < 0.5 ? aAd : aBd;
  float ph = aRing.x * 6.2831853, sn = sin(ph), cs = cos(ph);
  vec2 side = vec2(-Q.z, Q.y);
  float rw = max(P.w, 0.01), rh = uRH * rw / uR0;
  vec3 p = vec3(P.xy + side * sn * rw, P.z + cs * rh);
  vN = normalize(vec3(side * sn / rw, cs / rh));
  vUV = vec2(Q.x / ${PERIOD.toFixed(1)}, aRing.x); vD = Q.x;
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
const BODY_F = `
precision highp float;
in vec3 vN; in vec2 vUV; in float vD;
uniform sampler2D uTex; uniform vec3 uBack; uniform vec3 uPatC; uniform vec3 uBelly; uniform vec3 uInk;
uniform float uCollar; uniform float uScaleGap; uniform float uScaleSlant;
out vec4 finalColor;
${LIGHT}
void main() {
  float b = abs(vUV.y - 0.5);
  vec3 col;
  if (b < ${BELLY_HALF.toFixed(3)}) {
    // the belly, with scale lines across it
    float t = (vUV.y - 0.5 + ${BELLY_HALF.toFixed(3)}) / ${(2 * BELLY_HALF).toFixed(3)};
    float x = fract((vD - uScaleSlant * t) / uScaleGap);
    col = x < 0.12 ? mix(uBelly, uInk, 0.55) : uBelly;
  } else {
    col = mix(uBack, uPatC, texture(uTex, vUV).r);
    // the collar: behind the head the back is plain, with a crisp back edge, so stripes slide under it whole
    if (vD < uCollar) col = uBack;
  }
  if (abs(b - ${BELLY_HALF.toFixed(3)}) < 0.008) col = uInk; // the line between back and belly
  finalColor = vec4(lit(col, normalize(vN)), 1.0);
}`;

// the shadow: a flat ribbon on the floor under the body, further off where the body is lifted
const SHADOW_V = `
in vec2 aRing; in vec4 aA; in vec4 aAd; in vec4 aB; in vec4 aBd;
${PROJECT}
void main() {
  vec4 P = aRing.y < 0.5 ? aA : aB; vec4 Q = aRing.y < 0.5 ? aAd : aBd;
  float o = 0.3 + Q.w * 1.3;
  vec2 at = P.xy + vec2(P.w * o * 0.5, P.w * (0.55 + o)) + vec2(-Q.z, Q.y) * aRing.x * P.w * 0.95;
  gl_Position = vec4(screenOf(vec3(at, 0.0)), 0.98, 1.0);
}`;
const SHADOW_F = `
precision highp float;
out vec4 finalColor;
void main() { finalColor = vec4(0.0, 0.0, 0.0, 0.28); }`;

const HEAD_V = `
in vec3 aPos; in vec3 aNormal; in vec3 aColor; in float aRole; in float aPat; in float aPart; in float aBU; in vec2 aUV;
uniform vec4 uHead; // x, y, the angle it's drawn at, its drawn radius
uniform vec4 uHead2; // how far the upper head opens (radians), the height of the head's base
out vec3 vN; out vec3 vColor; out float vRole; out float vPat; out vec2 vUV;
${PROJECT}${DEPTH}
void main() {
  vec3 q = aPos, n = aNormal;
  float th = uHead2.x;
  if (aPart > 0.5 && th > 0.0) {
    // the upper head tips up about the hinge, bent rather than turned whole: the back of the head stays against the
    // neck and only the part ahead of the hinge lifts, more toward the snout
    float t = clamp((aBU - (${HINGE.toFixed(2)} - 0.2)) / 0.5, 0.0, 1.0);
    float a = th * t * t * (3.0 - 2.0 * t), c = cos(a), s = sin(a);
    float du = q.x - ${HINGE.toFixed(2)};
    q = vec3(${HINGE.toFixed(2)} + du * c - q.z * s, q.y, du * s + q.z * c);
    n = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
  }
  float ca = cos(uHead.z), sa = sin(uHead.z), hr = uHead.w;
  vec3 p = vec3(uHead.x + (ca * q.x - sa * q.y) * hr, uHead.y + (sa * q.x + ca * q.y) * hr, uHead2.y + q.z * hr);
  vN = vec3(ca * n.x - sa * n.y, sa * n.x + ca * n.y, n.z);
  vColor = aColor; vRole = aRole; vPat = aPat; vUV = aUV;
  gl_Position = vec4(screenOf(p), depthOf(p), 1.0);
}`;
const HEAD_F = `
precision highp float;
in vec3 vN; in vec3 vColor; in float vRole; in float vPat; in vec2 vUV;
uniform vec3 uBack; uniform vec3 uBelly; uniform vec3 uEar; uniform vec3 uEye; uniform vec3 uInk;
out vec4 finalColor;
${LIGHT}
void main() {
  vec3 col = vRole < 0.5 ? vColor : vRole < 1.5 ? uBack : vRole < 2.5 ? uBelly : vRole < 3.5 ? uEar : uEye;
  if (vPat > 1.5 && vRole > 0.5) { // the Tiger's head: blades from the ridge down both sides, a diamond between the eyes
    float u = vUV.x, v = abs(vUV.y);
    float st = fract(u * 1.7 + v * 1.3);
    bool blade = abs(st - 0.5) < 0.22 * clamp(1.0 - v / 0.95, 0.0, 1.0) && u < 0.15 && u > -0.5;
    bool diamond = abs(u - 0.62) / 0.2 + v / 0.1 < 1.0;
    if (blade || diamond) col = uInk;
  }
  finalColor = vec4(lit(col, normalize(vN)), 1.0);
}`;

// ---- the body's points, the crossing lift, and the bends
// The body never bends tighter than 1.5 body radii: points near a sharper bend are pulled toward their neighbours'
// middle (the lab's PR 210). Drawing only.
function bendNoTighter(X, Y, near, n, r, stepD) {
  const W = Math.max(2, Math.ceil((r * 1.6) / stepD)), maxTurn = (4 * stepD) / (1.5 * r);
  let any = false;
  near.fill(0, 0, n);
  for (let i = 1; i < n - 1; i++) {
    const a = Math.max(0, i - 2), c = Math.min(n - 1, i + 2);
    const x1 = X[i] - X[a], y1 = Y[i] - Y[a], x2 = X[c] - X[i], y2 = Y[c] - Y[i];
    if (Math.abs(Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)) > maxTurn) {
      for (let j = Math.max(1, i - W); j <= Math.min(n - 2, i + W); j++) near[j] = 1;
      any = true;
    }
  }
  if (!any) return;
  for (let it = 0; it < 8; it++) for (let i = 1; i < n - 1; i++) {
    if (!near[i]) continue;
    X[i] += ((X[i - 1] + X[i + 1]) / 2 - X[i]) * 0.6;
    Y[i] += ((Y[i - 1] + Y[i + 1]) / 2 - Y[i]) * 0.6;
  }
}

// How high each point is lifted where the body crosses itself (0..1, × the lift height): a point is lifted over any
// point at least `gap` farther back within `reach`. A grid of reach-wide cells: each point looks only in the 3 × 3
// cells around it. Then smoothed along the body into a gentle bump (the lab's crossingLift, the same result).
const G = { head: new Int32Array(0), next: new Int32Array(0), tmp: new Float32Array(0) };
export function crossingLift(X, Y, n, r, stepD, out) {
  const reach = r * 2.1, gap = Math.ceil((r * 6) / stepD);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { if (X[i] < x0) x0 = X[i]; if (X[i] > x1) x1 = X[i]; if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i]; }
  const cols = Math.floor((x1 - x0) / reach) + 1, rows = Math.floor((y1 - y0) / reach) + 1, cells = cols * rows;
  if (G.head.length < cells) G.head = new Int32Array(cells * 2);
  if (G.next.length < n) { G.next = new Int32Array(n * 2); G.tmp = new Float32Array(n * 2); }
  const head = G.head, next = G.next;
  head.fill(-1, 0, cells);
  for (let i = n - 1; i >= 0; i--) { const c = Math.floor((Y[i] - y0) / reach) * cols + Math.floor((X[i] - x0) / reach); next[i] = head[c]; head[c] = i; }
  for (let i = 0; i < n; i++) {
    let best = 0;
    const cx = Math.floor((X[i] - x0) / reach), cy = Math.floor((Y[i] - y0) / reach);
    for (let gy = Math.max(0, cy - 1); gy <= Math.min(rows - 1, cy + 1); gy++) for (let gx = Math.max(0, cx - 1); gx <= Math.min(cols - 1, cx + 1); gx++) {
      for (let j = head[gy * cols + gx]; j !== -1; j = next[j]) {
        if (j < i + gap) continue;
        const dd = Math.hypot(X[i] - X[j], Y[i] - Y[j]);
        if (dd < reach) best = Math.max(best, 1 - dd / reach);
      }
    }
    out[i] = Math.min(1, best * 1.6);
  }
  const W = Math.ceil(gap * 0.7), t = G.tmp;
  for (let i = 0; i < n; i++) t[i] = out[i];
  for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) m = Math.max(m, t[k] * (1 - Math.abs(k - i) / (W + 1))); out[i] = m; }
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < n; i++) t[i] = out[i];
    for (let i = 1; i < n - 1; i++) out[i] = (t[i - 1] + 2 * t[i] + t[i + 1]) / 4;
  }
  for (let i = 0; i < n; i++) out[i] = out[i] * out[i] * (3 - 2 * out[i]);
}

// ---- shared geometry: the ring template every body instance uses, and the shadow's
function ringTemplate() {
  const V = [], I = [];
  for (let e = 0; e < 2; e++) for (let j = 0; j <= M; j++) V.push(j / M, e);
  for (let j = 0; j < M; j++) { const q = j, w = j + M + 1; I.push(q, w, q + 1, q + 1, w, w + 1); }
  return { V: new Float32Array(V), I: new Uint32Array(I) };
}
function ribbonTemplate() {
  return { V: new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]), I: new Uint32Array([0, 2, 1, 1, 2, 3]) };
}

export function createMeshSnakes({ shadowLayer, skin = 'plain' }) {
  const tiger = skin === 'tiger';
  const pattern = patternTexture(tiger ? 'tiger' : 'plain');
  const headGeo = buildHead(tiger);
  const ring = ringTemplate(), rib = ribbonTemplate();
  const ringBuf = new Buffer({ data: ring.V, usage: BufferUsage.VERTEX });
  const ringIdx = new Buffer({ data: ring.I, usage: BufferUsage.INDEX });
  const ribBuf = new Buffer({ data: rib.V, usage: BufferUsage.VERTEX });
  const ribIdx = new Buffer({ data: rib.I, usage: BufferUsage.INDEX });
  const depthState = () => {
    const s = State.for2d();
    s.depthTest = true;
    s.depthMask = true;
    s.blend = false;
    s.culling = false;
    return s;
  };
  const shadowState = State.for2d();
  shadowState.depthTest = true; // behind every Snake, and drawn once where shadows overlap
  shadowState.depthMask = true;
  shadowState.blend = true;
  const depthU = () => ({ uSlice: { value: 0, type: 'f32' }, uHalf: { value: 0.01, type: 'f32' }, uRefY: { value: 0, type: 'f32' }, uSpan: { value: 1000, type: 'f32' } });
  const v3 = (c) => ({ value: f3(c), type: 'vec3<f32>' });

  // instance attributes, read twice from one buffer: the point at the stretch's head end, and the next one
  const instAttrs = (buf) => ({
    aRing: null,
    aA: { buffer: buf, format: 'float32x4', stride: 32, offset: 0, instance: true },
    aAd: { buffer: buf, format: 'float32x4', stride: 32, offset: 16, instance: true },
    aB: { buffer: buf, format: 'float32x4', stride: 32, offset: 32, instance: true },
    aBd: { buffer: buf, format: 'float32x4', stride: 32, offset: 48, instance: true },
  });

  function view() {
    const c = new Container();
    const cap = 256;
    const inst = new Buffer({ data: new Float32Array(cap * 8), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const bodyGeo = new Geometry({ attributes: { ...instAttrs(inst), aRing: { buffer: ringBuf, format: 'float32x2' } }, indexBuffer: ringIdx, instanceCount: 1 });
    const shadowGeo = new Geometry({ attributes: { ...instAttrs(inst), aRing: { buffer: ribBuf, format: 'float32x2' } }, indexBuffer: ribIdx, instanceCount: 1 });
    const body = new Mesh({
      geometry: bodyGeo,
      shader: Shader.from({ gl: { vertex: BODY_V, fragment: BODY_F }, resources: { uTex: pattern.source, uSampler: pattern.source.style, u: { ...depthU(), uR0: { value: 10, type: 'f32' }, uRH: { value: 7.8, type: 'f32' }, uBack: v3([0, 0, 0]), uPatC: v3([0, 0, 0]), uBelly: v3([0, 0, 0]), uInk: v3(INK), uCollar: { value: 0, type: 'f32' }, uScaleGap: { value: 6, type: 'f32' }, uScaleSlant: { value: 0, type: 'f32' } } } }),
    });
    const head = new Mesh({
      geometry: headGeo,
      shader: Shader.from({ gl: { vertex: HEAD_V, fragment: HEAD_F }, resources: { u: { ...depthU(), uHead: { value: new Float32Array(4), type: 'vec4<f32>' }, uHead2: { value: new Float32Array(4), type: 'vec4<f32>' }, uBack: v3([0, 0, 0]), uBelly: v3([0, 0, 0]), uEar: v3([0, 0, 0]), uEye: v3([0, 0, 0]), uInk: v3(INK) } } }),
    });
    const shadow = new Mesh({ geometry: shadowGeo, shader: Shader.from({ gl: { vertex: SHADOW_V, fragment: SHADOW_F }, resources: {} }) });
    body.state = depthState();
    head.state = depthState();
    shadow.state = shadowState;
    for (const m of [body, head, shadow]) m.cullable = false;
    c.addChild(body, head);
    shadowLayer.addChild(shadow);
    // jaw: kept for render.js, which hides it when a Snake is off screen (here the shadow goes with it)
    const jaw = { set visible(on) { shadow.visible = on; }, get visible() { return shadow.visible; } };
    return {
      c, jaw, body, head, shadow, inst, bodyGeo, shadowGeo, cap, near: 0, open: 0, ha: null, look: '',
      X: new Float32Array(cap), Y: new Float32Array(cap), D: new Float32Array(cap), Rr: new Float32Array(cap), L: new Float32Array(cap), B: new Uint8Array(cap),
    };
  }
  function grow(v, n) {
    if (n <= v.cap) return;
    const cap = Math.ceil(n * 1.5);
    v.cap = cap;
    v.inst.data = new Float32Array(cap * 8);
    for (const k of ['X', 'Y', 'D', 'Rr', 'L']) v[k] = new Float32Array(cap);
    v.B = new Uint8Array(cap);
  }

  // The chomp (spec 8.2), as snake3d.js: opens over MOUTH_OPEN seconds while `want`, shuts over MOUTH_SHUT.
  function step(v, want, dt) {
    v.near = Math.max(0, Math.min(1, v.near + (want ? dt / MOUTH_OPEN : -dt / MOUTH_SHUT)));
    v.open = Math.sin((v.near * Math.PI) / 2);
  }
  function reset(v) {
    v.near = 0;
    v.open = 0;
    v.ha = null;
    v.shadow.visible = false;
  }

  // Depth slices, back to front, in the order the views are given (render.js gives them back to front).
  function order(views) {
    const gap = 1.8 / SLICES;
    views.forEach((v, k) => {
      const slice = 0.9 - (Math.min(k, SLICES - 1) + 0.5) * gap;
      v.body.shader.resources.u.uniforms.uSlice = slice;
      v.head.shader.resources.u.uniforms.uSlice = slice;
      v.body.shader.resources.u.uniforms.uHalf = v.head.shader.resources.u.uniforms.uHalf = gap * 0.45;
    });
  }

  const at = [0, 0];
  function draw(v, s, dt) {
    const look = `${skin}:${s.color}`;
    const bu = v.body.shader.resources.u.uniforms, hu = v.head.shader.resources.u.uniforms;
    if (v.look !== look) {
      v.look = look;
      const k = skinFor(skin, s.color);
      bu.uBack.set(f3(k.back)); bu.uPatC.set(f3(k.pat)); bu.uBelly.set(f3(k.belly)); bu.uScaleGap = k.scaleGap; bu.uScaleSlant = k.scaleSlant;
      hu.uBack.set(f3(k.back)); hu.uBelly.set(f3(k.belly)); hu.uEar.set(f3(k.ear)); hu.uEye.set(f3(k.eye));
    }
    v.shadow.visible = true;
    const r = s.r, hr = headRadius(s) * HEAD_DRAWN, len = bodyLength(s.L), stepD = Math.max(3, r * 0.4);
    const count = Math.floor(len / stepD) + 1;
    grow(v, count);
    const { X, Y, D, Rr, L, B } = v;
    let n = 0;
    for (let d = 0; d <= len; d += stepD) {
      slitherPoint(s, d, at);
      X[n] = at[0]; Y[n] = at[1]; D[n] = d; Rr[n] = r * taperAt(s, d);
      n++;
    }
    bendNoTighter(X, Y, B, n, r, stepD);
    crossingLift(X, Y, n, r, stepD, L);
    // the head is never lower than its neck; the neck right under the head rises with it, easing back over 1.8 head radii
    let headLift = L[0];
    for (let i = 0; i < n && D[i] < hr * 1.7; i++) headLift = Math.max(headLift, L[i]);
    for (let i = 0; i < n && D[i] < hr * 3; i++) {
      const t = Math.min(1, Math.max(0, (D[i] - hr * 1.2) / (hr * 1.8))), k = 1 - t * t * (3 - 2 * t);
      L[i] = Math.max(L[i], headLift * k);
    }
    const RH = r * 0.78, LIFTH = r * 1.9;
    const F = v.inst.data;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = X[a] - X[b], ty = Y[a] - Y[b];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const tip = i === n - 1 ? 0.05 : 1, o = i * 8;
      F[o] = X[i]; F[o + 1] = Y[i]; F[o + 2] = RH * (Rr[i] / r) + L[i] * LIFTH; F[o + 3] = Rr[i] * tip;
      F[o + 4] = D[i]; F[o + 5] = tx; F[o + 6] = ty; F[o + 7] = L[i];
    }
    v.inst.update(n * 32);
    v.bodyGeo.instanceCount = v.shadowGeo.instanceCount = Math.max(1, n - 1);
    // the head swings round to a sudden new heading (a Bounce) over a few frames; ordinary steering it follows exactly
    if (v.ha == null) v.ha = s.angle;
    const turn = Math.atan2(Math.sin(s.angle - v.ha), Math.cos(s.angle - v.ha));
    const ease = Math.max(0, Math.min(1, (Math.abs(turn) - 0.1) / 0.4));
    v.ha = ease > 0 ? v.ha + turn * Math.min(1, dt / (0.05 * ease)) : s.angle;
    hu.uHead[0] = s.x; hu.uHead[1] = s.y; hu.uHead[2] = v.ha; hu.uHead[3] = hr;
    hu.uHead2[0] = v.open * 0.7 * 0.55; hu.uHead2[1] = 0.42 * hr + headLift * LIFTH;
    const span = len + hr * 4;
    bu.uR0 = r; bu.uRH = RH; bu.uCollar = hr * 1.7;
    bu.uRefY = hu.uRefY = s.y;
    bu.uSpan = hu.uSpan = span;
  }

  return { view, draw, step, reset, order };
}
