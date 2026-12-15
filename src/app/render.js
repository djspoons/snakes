// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The renderer (PixiJS v8, spec section 8.2 and 8.3). It only reads the world; it never changes it.
// Sprites are pooled and reused, and only what's on screen is drawn (spec 11).

import { Application, Container, Sprite, Texture, Graphics, TilingSprite, BitmapText, BitmapFont } from 'pixi.js';
import { pointAlong, magnetReach, REMAINS } from '../logic/world.js';
import { slitherPoint, taperAt } from './slither.js';
import {
  SPEED, BOOST_MULT, MAGNET_SPEED, HIT_SCALE, NECK, SP, BITE_IMMUNE_REACH, canBite, bodyLength, headRadius, FOOD_R, REMAINS_R, REMAINS_LIFE, REMAINS_FADE, BOOST_MAX, MIN_R, MAX_R, PLAYER_COLOR, POWER_UP_R,
} from '../logic/rules.js';
import { has, speedMult, magnetPullMult } from '../logic/power-ups.js';
import { createSnake3D } from './snake3d.js';

// PROTOTYPE (issue 186): Snakes drawn in 3D. ?look=flat draws them as before, for comparing; ?skin=tiger tries a
// second Skin with colours of its own.
const QS = new URLSearchParams(globalThis.location?.search ?? '');
const LOOK_3D = QS.get('look') !== 'flat';
const METER = ['a', 'b', 'c', 'd'].includes(QS.get('meter')) ? QS.get('meter') : 'b';
// The mouth (prototype rules, issue 182): it opens when the next piece of Food or Remains will reach the lips within
// LEAD seconds (the 0.16 s it takes to open, plus a little to spare), judged by time, not distance, from the Snake's
// speed toward it and the magnet's pull; it stays open while pieces keep coming within LEAD; it snaps shut once none
// is. ?lead= (seconds) tries other values.
const MOUTH = 0.55; // the middle of the mouth, ahead of the head's centre, × head radius
const LEAD = Math.min(1, Math.max(0.05, Number(QS.get('lead')) || 0.24));

// Arena floor per Round kind: regular, then each Special Round's tint.
const ARENA_TINT = { regular: 0x111723, swarm: 0x0d2a24, feast: 0x2e2210, giant: 0x241536 };

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  return Texture.from(c);
}

function mix(a, b, k) {
  const r = ((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k;
  const g = ((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k;
  const bl = (a & 255) * (1 - k) + (b & 255) * k;
  return (r << 16) | (g << 8) | bl;
}

// The Power-ups (spec 8.2), the kids' drawings redrawn as shapes so they stay crisp at any zoom: the comet, pointing
// right (a blue head, a yellow tail with a jagged edge and red and orange flames), and their horseshoe
// magnet (blue and red, silver tips). Drawn in a 100-unit box, black outlines, a sprinkle of glitter.
function cometPath(g) {
  const P = [[0, 36], [36, 14], [33, 7], [46, 10], [44, 3], [54, 6], [52, 0], [68, 0], [100, 36],
    [68, 72], [52, 72], [54, 66], [44, 69], [46, 62], [33, 65], [36, 58]];
  g.beginPath();
  P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}
function drawComet(g) {
  cometPath(g);
  g.save();
  g.clip();
  g.fillStyle = '#e8c832';
  g.fillRect(0, 0, 100, 72);
  g.fillStyle = '#1f7fd6';
  g.beginPath();
  g.moveTo(68, 0);
  g.lineTo(100, 36);
  g.lineTo(68, 72);
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = 2;
  g.strokeStyle = '#111';
  [14, 25, 36, 47, 58].forEach((y, k) => {
    g.beginPath();
    if (k % 2 === 0) {
      g.fillStyle = '#e8504f';
      g.moveTo(63, y - 4.5);
      g.lineTo(63, y + 4.5);
      g.lineTo(41, y);
    } else {
      g.fillStyle = '#f07a3a';
      g.moveTo(37, y);
      g.lineTo(51, y - 4);
      g.lineTo(58, y);
      g.lineTo(51, y + 4);
    }
    g.closePath();
    g.fill();
    g.stroke();
  });
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(68, 0);
  g.lineTo(68, 72);
  g.stroke();
  glitter(g, 100, 72);
  g.restore();
  cometPath(g);
  g.lineWidth = 3.5;
  g.stroke();
}
function magnetPath(g) {
  g.beginPath();
  g.moveTo(100, 0);
  g.lineTo(44, 0);
  g.arc(44, 44, 44, -Math.PI / 2, Math.PI / 2, true);
  g.lineTo(100, 88);
  g.lineTo(100, 58);
  g.lineTo(44, 58);
  g.arc(44, 44, 14, Math.PI / 2, (3 * Math.PI) / 2, false);
  g.lineTo(100, 30);
  g.closePath();
}
function drawMagnet(g) {
  magnetPath(g);
  g.save();
  g.clip();
  g.fillStyle = '#1f7fd6';
  g.fillRect(0, 0, 100, 44);
  g.fillStyle = '#e8504f';
  g.fillRect(0, 44, 100, 44);
  g.fillStyle = '#c9cdd3';
  g.fillRect(80, 0, 20, 88);
  g.lineWidth = 2.5;
  g.strokeStyle = '#111';
  g.beginPath();
  g.moveTo(0, 44);
  g.lineTo(31, 44);
  g.moveTo(80, 0);
  g.lineTo(80, 30);
  g.moveTo(80, 58);
  g.lineTo(80, 88);
  g.stroke();
  glitter(g, 100, 88);
  g.restore();
  magnetPath(g);
  g.lineJoin = 'round';
  g.lineWidth = 3.5;
  g.strokeStyle = '#111';
  g.stroke();
}
// Fixed specks of glitter (a seeded sequence, so every load looks the same).
function glitter(g, w, h) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 160; k++) {
    g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`;
    g.fillRect(rnd() * w, rnd() * h, 0.9, 0.9);
  }
}
// A canvas texture of a shape drawn in a box of the given units, with a margin.
function shapeTex(w, h, draw) {
  const px = 160;
  const k = px / (w + 8);
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((h + 8) * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  g.translate(4, 4);
  draw(g);
  return Texture.from(c);
}

// An ability shows while Snake s has it; in its last ABILITY_WARN seconds it blinks, faster and faster, then stops.
const ABILITY_WARN = 2;
function abilityShows(s, kind) {
  if (!has(s, kind)) return false;
  const left = s.abilities[kind];
  if (left > ABILITY_WARN) return true;
  const e = ABILITY_WARN - left; // 4 blinks a second at first, 10 at the end
  return Math.floor(2 * (4 * e + 1.5 * e * e)) % 2 === 0;
}

// How far flames reach off a Snake's body: a tail flame is up to 5.5 × its radius long and drifts about 70 units.
const FLAME_REACH = 150;
const FLAME_COLORS = [0xffe14d, 0xffb43a, 0xff7a2e, 0xff4d3d];
const MAGNET_BLUE = 0x3d8bff;
const MAGNET_RED = 0xff5a5a;
const MAGNET_FIELD = 0xa070ff; // the glow: a purple between the two

export async function createRenderer(host) {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: 0x07090d,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
  });
  host.appendChild(app.canvas);

  const TEX = {
    disc: canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s * 0.42, s * 0.38, 2, s / 2, s / 2, s / 2);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.7, '#dedede');
      gr.addColorStop(0.92, '#a8a8a8');
      gr.addColorStop(1, '#7a7a7a');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(s / 2, s / 2, s / 2 - 0.5, 0, Math.PI * 2);
      g.fill();
    }),
    body: canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s * 0.45, s * 0.42, 2, s / 2, s / 2, s / 2);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.8, '#e6e6e6');
      gr.addColorStop(1, '#bdbdbd');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(s / 2, s / 2, s / 2 - 0.5, 0, Math.PI * 2);
      g.fill();
    }),
    flat: canvasTex(64, (g, s) => {
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(s / 2, s / 2, s / 2 - 0.5, 0, Math.PI * 2);
      g.fill();
    }),
    glow: canvasTex(64, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(0.4, 'rgba(255,255,255,0.35)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }),
    food: canvasTex(32, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.32, 'rgba(255,255,255,1)');
      gr.addColorStop(0.42, 'rgba(255,255,255,0.45)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }),
    // Super Magnet's field: brightest at the head, fading to nothing at the magnet's reach, with no edge.
    field: canvasTex(128, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      for (let k = 0; k <= 8; k++) gr.addColorStop(k / 8, `rgba(255,255,255,${(1 - k / 8) ** 1.6})`);
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }),
    // A soft ring: one ripple of Super Magnet's field, closing in on the head.
    ripple: canvasTex(128, (g, s) => {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0.5, 'rgba(255,255,255,0)');
      gr.addColorStop(0.88, 'rgba(255,255,255,1)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, s, s);
    }),
    // A flame off a Snake with Super Speed: a tapering tongue pointing right (+x), soft at the tip.
    flame: canvasTex(64, (g, s) => {
      const gr = g.createLinearGradient(0, 0, s, 0);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.6, 'rgba(255,255,255,0.85)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(2, s / 2);
      g.quadraticCurveTo(s * 0.12, s * 0.1, s * 0.4, s * 0.3);
      g.lineTo(s - 2, s / 2);
      g.lineTo(s * 0.4, s * 0.7);
      g.quadraticCurveTo(s * 0.12, s * 0.9, 2, s / 2);
      g.fill();
    }),
    // A four-pointed glint: the twinkle of glitter on a Power-up.
    star: canvasTex(32, (g, s) => {
      g.fillStyle = '#fff';
      g.beginPath();
      const c = s / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const r = k % 2 ? s * 0.09 : s / 2 - 1;
        g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      }
      g.fill();
    }),
    dots: canvasTex(48, (g, s) => {
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.beginPath();
      g.arc(s / 2, s / 2, 1.8, 0, Math.PI * 2);
      g.fill();
    }),
  };

  const POWER_TEX = { speed: shapeTex(100, 72, drawComet), magnet: shapeTex(100, 88, drawMagnet) };

  // ---- world layers
  const world = new Container({ isRenderGroup: true });
  app.stage.addChild(world);
  const arenaLayer = new Container();
  const foodLayer = new Container();
  const fxUnderLayer = new Container(); // PROTOTYPE (3D): the flash of Food being eaten, under the Snakes' heads
  const remainsLayer = new Container();
  const powerLayer = new Container(); // Power-ups in the Arena
  const abilityLayer = new Container(); // under the Snakes: Super Magnet fields
  const flameLayer = new Container(); // over the Snakes: Super Speed flames
  const jawLayer = new Container(); // 3D: every Snake's lower jaw, under every body and under Food, so Food goes into the mouth
  const snakeLayer = new Container({ sortableChildren: true });
  const fxLayer = new Container();
  const labelLayer = new Container(); // Length numbers, above every body
  const wallLayer = new Container();
  world.addChild(arenaLayer, jawLayer, foodLayer, remainsLayer, fxUnderLayer, powerLayer, abilityLayer, snakeLayer, flameLayer, fxLayer, labelLayer, wallLayer);

  BitmapFont.install({
    name: 'LengthFont',
    chars: '0123456789',
    resolution: 2,
    padding: 6,
    dynamicFill: true,
    style: { fontFamily: 'Arial', fontWeight: 'bold', fontSize: 40, fill: 0xffffff, stroke: { color: 0x05070a, width: 7, join: 'round' } },
  });

  const hud = new Container();
  app.stage.addChild(hud);

  let builtR = 0;
  let builtKind = '';
  function buildArena(R, kind) {
    arenaLayer.removeChildren().forEach((c) => c.destroy());
    wallLayer.removeChildren().forEach((c) => c.destroy());
    arenaLayer.addChild(new Graphics().circle(0, 0, R).fill(ARENA_TINT[kind] ?? ARENA_TINT.regular));
    const grid = new TilingSprite({ texture: TEX.dots, width: R * 2 + 200, height: R * 2 + 200 });
    grid.position.set(-R - 100, -R - 100);
    arenaLayer.addChild(grid);
    // Darken outside the Arena; a bright, unmistakable wall.
    const big = R * 4;
    wallLayer.addChild(new Graphics().rect(-big, -big, big * 2, big * 2).fill(0x07090d).circle(0, 0, R).cut());
    wallLayer.addChild(new Graphics().circle(0, 0, R + 6).stroke({ width: 12, color: 0xff4f8b, alpha: 0.9 }));
    wallLayer.addChild(new Graphics().circle(0, 0, R + 20).stroke({ width: 16, color: 0xff4f8b, alpha: 0.25 }));
    builtR = R;
    builtKind = kind;
  }

  // ---- Food
  const foodSprites = [];
  function updateFood(w, view, time) {
    const F = w.food;
    while (foodSprites.length < F.length) {
      const sp = new Sprite(TEX.food);
      sp.anchor.set(0.5);
      sp._ver = -1;
      sp._kind = -1;
      foodSprites.push(sp);
    }
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      const sp = foodSprites[i];
      if (!f.alive) {
        sp.visible = false;
        continue;
      }
      if (sp._ver !== f.ver) {
        sp._ver = f.ver;
        if (sp._kind !== f.kind) {
          sp._kind = f.kind;
          (f.kind === REMAINS ? remainsLayer : foodLayer).addChild(sp);
          sp.blendMode = f.kind === REMAINS ? 'add' : 'normal';
        }
        sp.position.set(f.x, f.y);
        const r = f.kind === REMAINS ? REMAINS_R * (0.8 + 0.12 * Math.min(4, f.v)) : FOOD_R;
        sp.scale.set((r * 2 * 2.4) / 32);
        sp.tint = f.color;
      }
      sp.visible = f.x > view.x0 && f.x < view.x1 && f.y > view.y0 && f.y < view.y1;
      if (f.kind === REMAINS && sp.visible) {
        const fade = Math.min(1, (REMAINS_LIFE - f.age) / REMAINS_FADE);
        sp.alpha = (0.75 + 0.25 * Math.sin(time * 6 + i)) * fade;
      }
    }
  }

  // ---- Power-ups (w.powerUps: { x, y, kind: 'speed' | 'magnet' }). Each breathes slowly in a soft white
  // halo and twinkles, so it looks alive and never like Food. It doesn't spin: the comet always points right.
  const powerViews = [];
  function updatePowerUps(w, view, time) {
    const P = w.powerUps ?? [];
    while (powerViews.length < P.length) {
      const c = new Container();
      const halo = new Sprite(TEX.glow);
      halo.anchor.set(0.5);
      halo.blendMode = 'add';
      halo.alpha = 0.4;
      const pic = new Sprite(Texture.EMPTY);
      pic.anchor.set(0.5);
      const stars = [0, 1, 2].map(() => {
        const st = new Sprite(TEX.star);
        st.anchor.set(0.5);
        st.blendMode = 'add';
        return st;
      });
      c.addChild(halo, pic, ...stars);
      powerLayer.addChild(c);
      powerViews.push({ c, halo, pic, stars });
    }
    for (let i = 0; i < powerViews.length; i++) {
      const pv = powerViews[i];
      const p = P[i];
      pv.c.visible = !!p && p.x > view.x0 - 60 && p.x < view.x1 + 60 && p.y > view.y0 - 60 && p.y < view.y1 + 60;
      if (!pv.c.visible) continue;
      const tex = POWER_TEX[p.kind];
      if (pv.pic.texture !== tex) pv.pic.texture = tex;
      const breathe = 1 + 0.07 * Math.sin(time * 4.5 + i * 1.7);
      pv.c.position.set(p.x, p.y);
      pv.pic.scale.set((POWER_UP_R * 2.2 * breathe) / tex.width);
      pv.halo.scale.set((POWER_UP_R * 3.6 * breathe) / 64);
      pv.halo.alpha = 0.3 + 0.12 * Math.sin(time * 4.5 + i * 1.7);
      // Three glints, each popping up at a new spot on the drawing every 0.9 s.
      for (let k = 0; k < pv.stars.length; k++) {
        const st = pv.stars[k];
        const ph = time / 0.9 + k / 3 + i * 0.37;
        const n = Math.floor(ph);
        const f = ph - n;
        const h = Math.sin((n * 12.9898 + k * 78.233 + i * 37.7) * 43758.5453);
        const h2 = Math.sin((n * 93.989 + k * 17.13 + i * 11.1) * 24634.6345);
        st.position.set((h - Math.floor(h) - 0.5) * POWER_UP_R * 1.6, (h2 - Math.floor(h2) - 0.5) * POWER_UP_R * 1.2);
        const size = Math.sin(f * Math.PI);
        st.scale.set((POWER_UP_R * 0.55 * size) / 32);
        st.rotation = f * 0.8;
        st.alpha = 0.9 * size;
      }
    }
  }

  // Super Speed: the Snake becomes the comet, flames streaming off the back of its body, and a lighter fire
  // licking along the whole of it. Each flame belongs to its Snake, so the fire blinks with the ability.
  const flames = [];
  const flameSpare = [];
  const count = (rate) => Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  function emitFlames(s, dt) {
    const len = bodyLength(s.L);
    // The tail fire: mostly off the tail, some along the back third of the body.
    const n = Math.min(40, count(dt * (s.isPlayer ? 110 : 60)));
    for (let k = 0; k < n; k++) emitFlame(s, len * (1 - 0.3 * Math.random() ** 3), false);
    // The body fire: smaller, fainter and shorter-lived, spread evenly from behind the head to the tail.
    const m = Math.min(24, count(dt * len * (s.isPlayer ? 0.3 : 0.15)));
    for (let k = 0; k < m; k++) emitFlame(s, s.r + (len - s.r) * Math.random(), true);
  }
  function emitFlame(s, d, body) {
    const len = bodyLength(s.L);
    const [x, y] = slitherPoint(s, d, []); // where the body is drawn, swaying
    const [x2, y2] = slitherPoint(s, Math.min(len, d + 6), []);
    let a = Math.atan2(y2 - y, x2 - x); // pointing backward along the body
    if (!Number.isFinite(a)) a = s.angle + Math.PI;
    a += (Math.random() - 0.5) * (body ? 1.6 : 0.7); // the body fire licks out to the sides too
    let f = flameSpare.pop();
    if (!f) {
      const sp = new Sprite(TEX.flame);
      sp.anchor.set(0.15, 0.5);
      sp.blendMode = 'add';
      flameLayer.addChild(sp);
      f = { sp };
    }
    const side = (Math.random() - 0.5) * s.r * (body ? 2 : 1.6) * taperAt(s, d);
    f.s = s;
    f.sp.visible = true;
    f.sp.position.set(x - Math.sin(a) * side, y + Math.cos(a) * side);
    f.sp.rotation = a;
    // The body fire is orange, so it shows on a yellow Snake too; the tail fire runs from yellow to red.
    f.sp.tint = body ? FLAME_COLORS[1 + Math.floor(Math.random() * 2)] : FLAME_COLORS[Math.floor(Math.random() * FLAME_COLORS.length)];
    const v = body ? 50 : 120;
    f.vx = Math.cos(a) * v;
    f.vy = Math.sin(a) * v;
    f.size = s.r * (body ? 2.2 + Math.random() * 1.4 : 3 + Math.random() * 2.5);
    f.peak = body ? 0.75 : 1;
    f.t = 0;
    f.life = body ? 0.2 + Math.random() * 0.15 : 0.35 + Math.random() * 0.25;
    flames.push(f);
  }
  // Hides every flame, at a Round's reset: a flame belongs to a Snake of the Round before.
  function clearFlames() {
    for (const f of flames) {
      f.sp.visible = false;
      flameSpare.push(f);
    }
    flames.length = 0;
  }
  function updateFlames(dt) {
    for (let i = flames.length - 1; i >= 0; i--) {
      const f = flames[i];
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) {
        f.sp.visible = false;
        flames[i] = flames[flames.length - 1];
        flames.pop();
        flameSpare.push(f);
        continue;
      }
      f.sp.x += f.vx * dt;
      f.sp.y += f.vy * dt;
      f.sp.scale.set((f.size * (1 - 0.5 * k)) / 64, (f.size * 0.5 * (1 - 0.8 * k)) / 64);
      f.sp.alpha = f.peak * (1 - k * k);
      f.sp.visible = abilityShows(f.s, 'speed'); // blinks off with the ability, like Super Magnet's field
    }
  }

  // Super Magnet: a field around the head, not a hard ring. A soft purple glow fades out at the magnet's
  // reach, and blue and red ripples close in on the head to show the pull.
  const RIPPLES = 3;
  const RIPPLE_TIME = 1.8; // seconds for a ripple to close in from the reach to the head
  function drawMagnetField(v, s, time) {
    if (!v.ring) {
      v.ring = new Container();
      const glow = new Sprite(TEX.field);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      glow.alpha = 0.5;
      glow.tint = MAGNET_FIELD;
      v.ring.addChild(glow);
      for (let k = 0; k < RIPPLES; k++) {
        const rp = new Sprite(TEX.ripple);
        rp.anchor.set(0.5);
        rp.blendMode = 'add';
        v.ring.addChild(rp);
      }
      abilityLayer.addChild(v.ring);
    }
    const R = magnetReach(s);
    v.ring.position.set(s.x, s.y);
    const [glow, ...ripples] = v.ring.children;
    glow.scale.set((R * 2.3) / 128); // the glow reaches a little past the reach, faint by then
    for (let k = 0; k < RIPPLES; k++) {
      const t = time / RIPPLE_TIME + k / RIPPLES;
      const ph = t % 1; // 0 at the reach .. 1 at the head
      // Colour by the order the ripples set off in, so blue and red strictly take turns (with an odd number
      // of ripples, a colour per ripple would put two blues together once a cycle).
      ripples[k].tint = (Math.floor(t) * RIPPLES - k) % 2 ? MAGNET_RED : MAGNET_BLUE;
      const rr = R * 1.1 * (1 - ph) + headRadius(s) * ph;
      ripples[k].scale.set((rr * 2) / (128 * 0.88));
      ripples[k].alpha = 0.3 * Math.sin(Math.PI * ph);
    }
    v.ring.visible = true;
  }

  // ---- Snakes
  const views = new Map();
  const spare = [];
  let curWorld = null;
  // the soonest any piece near the head will reach its lips, in seconds
  let seeT = Infinity;
  let seeX = 0, seeY = 0, seeR = 0, seeHR = 0, seeCa = 1, seeSa = 0, seeV = 0, seeMag = 0, seePull = 0;
  const seeFood = (i) => {
    const f = curWorld.food[i];
    if (!f.alive) return;
    const dx = f.x - seeX, dy = f.y - seeY, d2 = dx * dx + dy * dy;
    if (d2 > seeR * seeR) return; // the grid hands back whole cells
    const d = Math.sqrt(d2) || 1e-6, fr = f.kind === REMAINS ? REMAINS_R : FOOD_R;
    const gap = d - seeHR - fr;
    if (gap <= 0) { seeT = 0; return; }
    const inside = d < seeMag + fr;
    const closing = Math.max(0, (seeV * (dx * seeCa + dy * seeSa)) / d + (inside ? seePull : 0));
    if (closing > 0) seeT = Math.min(seeT, gap / closing);
    // a piece being pulled in is drawn bending toward the middle of the mouth, reaching it as it's eaten (drawing
    // only: the game still pulls it at the head's centre)
    const sp = foodSprites[i];
    if (inside && sp) {
      const t = Math.max(0, Math.min(1, (seeMag + fr - d) / Math.max(1, seeMag - seeHR))) ** 2;
      sp.position.set(f.x + (seeX + seeCa * seeHR * MOUTH - f.x) * t, f.y + (seeY + seeSa * seeHR * MOUTH - f.y) * t);
      sp._ver = -1; // put back where the game has it next frame, unless still pulled
    }
  };
  // a Body this head can Bite, coming up within the lead: the mouth opens for it as for Food
  let seeSelf = null;
  const seeBody = (item) => {
    const B = curWorld.gridSnakes[item >> 16];
    if (!B || B === seeSelf || !B.alive || !canBite(seeSelf, B)) return;
    const i = item & 0xffff;
    if (i * SP < headRadius(B) * NECK) return;
    const t = B.trail, bx = t.x(i), by = t.y(i);
    const reach = (seeHR + B.r) * HIT_SCALE;
    const imm = seeSelf.immune.get(B.id);
    if (imm && imm.until > curWorld.t && Math.hypot(bx - imm.x, by - imm.y) < reach * BITE_IMMUNE_REACH) return;
    const dx = bx - seeX, dy = by - seeY, d = Math.hypot(dx, dy) || 1e-6;
    const gap = d - reach;
    if (gap <= 0) { seeT = 0; return; }
    const closing = (seeV * (dx * seeCa + dy * seeSa)) / d;
    if (closing > 0) seeT = Math.min(seeT, gap / closing);
  };
  const S3 = LOOK_3D ? createSnake3D(QS.get('skin') ?? 'plain', { jawLayer, ink: QS.get('ink') ?? 'g' }) : null;
  function makeView() {
    const c = new Container();
    const glow = new Container();
    const body = new Container();
    const head = new Sprite(TEX.disc);
    head.anchor.set(0.5);
    const eyes = [0, 1].map(() => {
      const e = new Sprite(TEX.flat);
      e.anchor.set(0.5);
      return e;
    });
    const pupils = [0, 1].map(() => {
      const p = new Sprite(TEX.flat);
      p.anchor.set(0.5);
      p.tint = 0x10131a;
      return p;
    });
    c.addChild(glow, body, head, ...eyes, ...pupils);
    let v3 = null;
    if (S3) {
      v3 = S3.view();
      body.visible = head.visible = false;
      for (const e of [...eyes, ...pupils]) e.visible = false;
      c.addChild(v3.c);
    }
    const label = new BitmapText({ text: '0', style: { fontFamily: 'LengthFont', fontSize: 40 } });
    label.anchor.set(0.5, 1);
    labelLayer.addChild(label);
    return { c, glow, body, head, eyes, pupils, label, sprites: [], glows: [], v3 };
  }

  const at = [0, 0];
  function drawSnake(v, s, time, view) {
    const r = s.r;
    const len = bodyLength(s.L);
    const gap = Math.max(3, r * 0.42);
    const m = Math.floor(len / gap) + 1;
    while (v.sprites.length < m) {
      const sp = new Sprite(TEX.body);
      sp.anchor.set(0.5);
      v.body.addChild(sp);
      v.sprites.push(sp);
    }
    const light = mix(s.color, 0xffffff, 0.28);
    const pad = r * 2;
    let bodyNear = false; // any of the body within FLAME_REACH of the screen, for the abilities below
    if (v.v3) {
      // 3D: the whole Snake is drawn by snake3d.js; the disc sprites are placed only for the Boost glow
      const reach = len + FLAME_REACH;
      bodyNear = s.x > view.x0 - reach && s.x < view.x1 + reach && s.y > view.y0 - reach && s.y < view.y1 + reach;
      v.v3.c.visible = s.x > view.x0 - len - pad && s.x < view.x1 + len + pad && s.y > view.y0 - len - pad && s.y < view.y1 + len + pad;
      // the mouth opens while Food or Remains is in the magnet's reach, being pulled in (a little before, for Food
      // right at the edge)
      seeT = Infinity;
      if (v.v3.c.visible) {
        seeX = s.x; seeY = s.y; seeHR = headRadius(s); seeCa = Math.cos(s.angle); seeSa = Math.sin(s.angle);
        seeV = SPEED * (s.boosting ? BOOST_MULT : 1) * speedMult(s);
        seeMag = magnetReach(s); seePull = MAGNET_SPEED * magnetPullMult(s);
        seeR = seeMag + REMAINS_R + seeV * LEAD;
        curWorld.foodGrid.query(s.x, s.y, seeR, seeFood);
        // Power-ups and Bites get the same lead (they aren't pulled in)
        for (const p of curWorld.powerUps ?? []) {
          const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1e-6, gap = d - seeHR - POWER_UP_R;
          const closing = (seeV * (dx * seeCa + dy * seeSa)) / d;
          if (gap <= 0) seeT = 0; else if (closing > 0) seeT = Math.min(seeT, gap / closing);
        }
        seeSelf = s;
        curWorld.bodyGrid?.query(s.x, s.y, seeHR + MAX_R + 4 + seeV * LEAD, seeBody);
      }
      v.v3.want = seeT < LEAD;
      S3.step(v.v3, frameDt); // the chomp runs on off screen too, so an old one doesn't play on arrival
      v.v3.jaw.visible = v.v3.c.visible;
      if (v.v3.c.visible) S3.draw(v.v3, s, frameDt);
    }
    for (let j = 0; j < v.sprites.length; j++) {
      if (v.v3 && !s.boosting) break;
      const sp = v.sprites[j];
      if (j >= m) {
        sp.visible = false;
        continue;
      }
      const d = (m - 1 - j) * gap;
      // Cull on the trail (the Slither sways less than `pad` off it), then draw where the Slither puts it.
      const [x, y] = pointAlong(s, d, at);
      if (!bodyNear && x > view.x0 - FLAME_REACH && x < view.x1 + FLAME_REACH && y > view.y0 - FLAME_REACH && y < view.y1 + FLAME_REACH) bodyNear = true;
      if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) {
        sp.visible = false;
        continue;
      }
      sp.visible = true;
      slitherPoint(s, d, at);
      sp.position.set(at[0], at[1]);
      sp.scale.set((r * 2 * taperAt(s, d)) / 64);
      sp.tint = Math.floor(d / 34) % 2 ? light : s.color;
    }
    // Boost glow
    const showGlow = s.boosting;
    const gm = showGlow ? Math.ceil(m / 3) : 0;
    while (v.glows.length < gm) {
      const g = new Sprite(TEX.glow);
      g.anchor.set(0.5);
      g.blendMode = 'add';
      v.glow.addChild(g);
      v.glows.push(g);
    }
    for (let k = 0; k < v.glows.length; k++) {
      const g = v.glows[k];
      if (k >= gm) {
        g.visible = false;
        continue;
      }
      const sp = v.sprites[m - 1 - k * 3];
      g.visible = sp.visible;
      g.position.copyFrom(sp.position);
      g.scale.set((r * 5) / 64);
      g.tint = s.color;
      g.alpha = 0.55 + 0.3 * Math.sin(time * 18 - k * 0.6);
    }
    // Head and eyes; pupils look where the Snake wants to go.
    const hr = headRadius(s);
    v.head.position.set(s.x, s.y);
    v.head.scale.set((hr * 2) / 64);
    v.head.tint = s.color;
    const ca = Math.cos(s.angle);
    const sa = Math.sin(s.angle);
    const wa = s.wantAngle ?? s.angle;
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1;
      const ex = s.x + ca * hr * 0.35 - sa * hr * 0.5 * side;
      const ey = s.y + sa * hr * 0.35 + ca * hr * 0.5 * side;
      v.eyes[k].position.set(ex, ey);
      v.eyes[k].scale.set((hr * 0.84) / 64);
      v.pupils[k].position.set(ex + Math.cos(wa) * hr * 0.16, ey + Math.sin(wa) * hr * 0.16);
      v.pupils[k].scale.set((hr * 0.44) / 64);
    }
    // Length as a number above the head, so size decides can be read at a glance. Same size on screen
    // at any zoom, a little bigger for a wider Snake.
    const text = String(Math.floor(s.L));
    if (v.label.text !== text) v.label.text = text;
    v.label.visible = true;
    v.label.position.set(s.x, s.y - (v.v3 ? hr * (s.isPlayer && METER === 'd' ? 2.6 : 2.05) : hr + 5));
    v.label.scale.set((17 + (r - MIN_R) * 0.6) / (40 * cam.zoom));
    v.label.tint = s.isPlayer ? PLAYER_COLOR : 0xffffff;
    // Abilities (spec 8.2), Bots' too, on Snakes near the screen: flames anywhere along the body, the field
    // around the head.
    const near = s.x > view.x0 - 300 && s.x < view.x1 + 300 && s.y > view.y0 - 300 && s.y < view.y1 + 300;
    if ((near || bodyNear) && abilityShows(s, 'speed')) emitFlames(s, frameDt);
    if (near && abilityShows(s, 'magnet')) drawMagnetField(v, s, time);
    else if (v.ring) v.ring.visible = false;
  }

  // ---- effects
  const fx = [];
  const fxSpare = [];
  function addFx(x, y, color, r0, r1, life, add = true, vx = 0, vy = 0, layer = fxLayer) {
    let e = fxSpare.pop();
    if (!e) {
      const sp = new Sprite(TEX.glow);
      sp.anchor.set(0.5);
      e = { sp };
    }
    if (e.sp.parent !== layer) layer.addChildAt(e.sp, 0);
    e.sp.visible = true;
    e.sp.position.set(x, y);
    e.sp.tint = color;
    e.sp.blendMode = add ? 'add' : 'normal';
    e.r0 = r0;
    e.r1 = r1;
    e.life = life;
    e.t = 0;
    e.vx = vx;
    e.vy = vy;
    fx.push(e);
  }
  function dropFx(i) {
    const e = fx[i];
    e.sp.visible = false;
    fx[i] = fx[fx.length - 1];
    fx.pop();
    fxSpare.push(e);
  }
  function updateFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const e = fx[i];
      e.t += dt;
      const k = e.t / e.life;
      if (k >= 1) {
        dropFx(i);
        continue;
      }
      if (e.vx || e.vy) {
        e.sp.x += e.vx * dt;
        e.sp.y += e.vy * dt;
        e.vx *= 1 - 2.5 * dt;
        e.vy *= 1 - 2.5 * dt;
      }
      e.sp.scale.set(((e.r0 + (e.r1 - e.r0) * k) * 2) / 64);
      e.sp.alpha = 1 - k * k;
    }
  }
  function clearFx() {
    for (let i = fx.length - 1; i >= 0; i--) dropFx(i);
  }

  // ---- HUD (screen space). Absolute steering only: a ring under the steering finger, orange ones under others.
  const fingerRing = new Graphics().circle(0, 0, 28).stroke({ width: 3, color: 0xffffff, alpha: 0.35 });
  const extraRings = [0, 1, 2].map(() => new Graphics().circle(0, 0, 34).stroke({ width: 4, color: 0xffa94d, alpha: 0.7 }));
  const hint = new Graphics();
  hud.addChild(fingerRing, ...extraRings);
  const meter = new Graphics(); // Boost budget: an arc around the Player's head while it isn't full
  fxLayer.addChild(hint, meter);
  const meterUnder = new Graphics(); // PROTOTYPE ?meter=c: the meter on the floor, under the Snakes
  abilityLayer.addChild(meterUnder);
  let meterAlpha = 0;

  function drawHud(input, boosting, show) {
    const v = input.view();
    fingerRing.visible = show && !!v.finger;
    if (fingerRing.visible) {
      fingerRing.position.set(v.finger.x, v.finger.y);
      fingerRing.tint = boosting ? 0xffa94d : 0xffffff;
    }
    for (let k = 0; k < extraRings.length; k++) {
      const p = v.extra[k];
      extraRings[k].visible = show && !!p;
      if (p) extraRings[k].position.set(p.x, p.y);
    }
  }

  const cam = { x: 0, y: 0, zoom: 1 };
  const seen = new Set();
  let time = 0;
  let frameDt = 0;

  return {
    app,
    cam,
    reset(w, kind = 'regular') {
      clearFx();
      clearFlames();
      for (const v of views.values()) {
        v.c.removeFromParent();
        v.label.visible = false;
        if (v.ring) v.ring.visible = false;
        if (v.v3) Object.assign(v.v3, { chompT: 1, near: 0, open: 0, ha: null }), (v.v3.jaw.visible = false);
        spare.push(v);
      }
      views.clear();
      for (const sp of foodSprites) {
        sp.visible = false;
        sp._ver = -1;
      }
      if (builtR !== w.R || builtKind !== kind) buildArena(w.R, kind);
      cam.x = w.player.x;
      cam.y = w.player.y;
    },
    headScreen(w) {
      const W = app.screen.width;
      const H = app.screen.height;
      return { x: (w.player.x - cam.x) * cam.zoom + W / 2, y: (w.player.y - cam.y) * cam.zoom + H / 2 };
    },
    events(w) {
      for (const e of w.events) {
        if (S3) {
          // 3D: eating, Power-ups and Bites all open the mouth by the time-to-arrival rule in drawSnake. Food's
          // flash is at the mouth, under the heads, so it doesn't show over the Snake.
          if (e.type === 'eat' && e.snake.isPlayer) {
            const s = e.snake, hr = headRadius(s);
            addFx(s.x + Math.cos(s.angle) * hr * MOUTH, s.y + Math.sin(s.angle) * hr * MOUTH, e.color, 4, e.kind === REMAINS ? 26 : 16, 0.25, true, 0, 0, fxUnderLayer);
          }
        } else if (e.type === 'eat' && e.snake.isPlayer) addFx(e.x, e.y, e.color, 4, e.kind === REMAINS ? 26 : 16, 0.25);
        if (e.type === 'death') addFx(e.x, e.y, e.snake.color, 10, e.snake.isPlayer ? 260 : 120, e.snake.isPlayer ? 0.9 : 0.5);
        if (e.type === 'power-up') addFx(e.x, e.y, e.kind === 'speed' ? 0xffb43a : 0xa070ff, 10, e.snake.isPlayer ? 70 : 40, 0.4);
        if (e.type === 'bite') addFx(e.x, e.y, 0xffffff, 8, 90, 0.4);
        if (e.type === 'bounce') addFx(e.x, e.y, e.by.color, 6, e.snake.isPlayer ? 48 : 30, 0.25); // a puff where the head glanced off
      }
    },
    // Sparkles burst off the Player's Snake in its colour: the Round-cleared moment.
    sparkle(w) {
      const s = w.player;
      const len = bodyLength(s.L);
      const light = mix(s.color, 0xffffff, 0.5);
      for (let k = 0; k < 70; k++) {
        const [x, y] = k < 12 ? [s.x, s.y] : pointAlong(s, Math.random() * len);
        const a = Math.random() * Math.PI * 2;
        const v = 120 + Math.random() * 320;
        addFx(x, y, k % 2 ? s.color : light, 10, 3, 0.8 + Math.random() * 0.7, true, Math.cos(a) * v, Math.sin(a) * v);
      }
      addFx(s.x, s.y, s.color, 20, 220, 0.7);
    },
    // opts.ring: the pulsing ring around the waiting head (before the first touch, and while paused).
    // opts.hands: show the finger rings (only while playing).
    // opts.player: false leaves out the Player's Snake (the title screen).
    draw(w, input, dt, opts = {}) {
      curWorld = w;
      time += dt;
      frameDt = dt;
      const W = app.screen.width;
      const H = app.screen.height;
      const p = w.player;
      // Camera keeps the Player's Snake in the middle; zooms out a little as it grows.
      const base = Math.min(W, H) / 820;
      const targetZoom = base / (1 + ((p.r - MIN_R) / (MAX_R - MIN_R)) * 0.35);
      const k = 1 - Math.exp(-dt * 10);
      if (p.alive) {
        cam.x += (p.x - cam.x) * k;
        cam.y += (p.y - cam.y) * k;
      }
      cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-dt * 2));
      world.scale.set(cam.zoom);
      world.position.set(W / 2 - cam.x * cam.zoom, H / 2 - cam.y * cam.zoom);
      const hw = W / 2 / cam.zoom + 30;
      const hh = H / 2 / cam.zoom + 30;
      const view = { x0: cam.x - hw, x1: cam.x + hw, y0: cam.y - hh, y1: cam.y + hh };

      updateFood(w, view, time);
      updatePowerUps(w, view, time);

      seen.clear();
      for (const s of w.snakes) {
        if (!s.alive || (s.isPlayer && opts.player === false)) continue;
        seen.add(s.id);
        let v = views.get(s.id);
        if (!v) {
          v = spare.pop() ?? makeView();
          views.set(s.id, v);
          v.c.zIndex = s.isPlayer ? 1 : 0; // the Player's Snake on top
          snakeLayer.addChild(v.c);
        }
        if (S3 && !s.isPlayer) v.c.zIndex = -1 / (1 + s.L); // 3D: longer Bots over shorter, the Player over all
        drawSnake(v, s, time, view);
      }
      for (const [id, v] of views) {
        if (!seen.has(id)) {
          v.c.removeFromParent();
          if (v.v3) Object.assign(v.v3, { chompT: 1, near: 0, open: 0, ha: null }), (v.v3.jaw.visible = false);
          v.label.visible = false;
          if (v.ring) v.ring.visible = false;
          views.delete(id);
          spare.push(v);
        }
      }
      updateFx(dt);
      updateFlames(dt);

      // Waiting for a touch (Round start, paused): a pulsing ring around the Player's head, same size on screen.
      hint.visible = !!opts.ring && p.alive && opts.player !== false;
      if (hint.visible) {
        const pr = Math.max(headRadius(p) + 14, 34 / cam.zoom) + (10 / cam.zoom) * Math.sin(time * 4);
        hint.clear().circle(p.x, p.y, pr).stroke({ width: 5 / cam.zoom, color: 0xffffff, alpha: 0.7 });
      }
      const frac = Math.max(0, Math.min(1, p.boostBudget / BOOST_MAX));
      const full = frac >= 0.999;
      meterAlpha = full ? Math.max(0, meterAlpha - dt * 2) : 1;
      meter.visible = p.alive && w.started && meterAlpha > 0;
      meterUnder.visible = meter.visible && METER === 'c';
      if (meter.visible) {
        const mr = headRadius(p) + 12;
        const a0 = -Math.PI / 2;
        const col = p.boosting ? 0xffa94d : p.boostArmed ? 0xffd9a8 : 0x8a94a3;
        const hr = headRadius(p);
        // PROTOTYPE (?meter=): b a bigger, thinner ring; c a ring lying on the floor under the Snake; d a halo
        // floating above the head
        const M = { b: [p.x, p.y, hr * 2.5 + 6, hr * 2.5 + 6, 4], c: [p.x, p.y + hr * 0.45, hr * 2.4 + 6, hr * 1.5 + 4, 6], d: [p.x, p.y - hr * 2.0, hr * 1.15, hr * 0.38, 4] }[METER];
        if (M) {
          const [cx, cy, rx, ry, wd] = M;
          const ring = METER === 'c' ? meterUnder : meter;
          (METER === 'c' ? meter : meterUnder).clear();
          ring.clear().ellipse(cx, cy, rx, ry).stroke({ width: wd, color: 0xffffff, alpha: METER === 'c' ? 0.18 : 0.12 });
          if (frac > 0.005) {
            const N = Math.max(2, Math.ceil(frac * 48));
            for (let k = 0; k <= N; k++) {
              const t = a0 + (k / N) * frac * Math.PI * 2;
              if (k) ring.lineTo(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry); else ring.moveTo(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry);
            }
            ring.stroke({ width: wd, color: col, alpha: 0.95, cap: 'round' });
          }
          ring.alpha = meterAlpha;
        } else meter.clear().circle(p.x, p.y, mr).stroke({ width: 5, color: 0xffffff, alpha: 0.12 });
        if (!M && frac > 0.005) {
          meter
            .moveTo(p.x + Math.cos(a0) * mr, p.y + Math.sin(a0) * mr)
            .arc(p.x, p.y, mr, a0, a0 + frac * Math.PI * 2)
            .stroke({ width: 5, color: col, alpha: 0.95, cap: 'round' });
        }
        meter.alpha = meterAlpha;
      }
      drawHud(input, p.alive && p.boosting, !!opts.hands);
    },
  };
}
