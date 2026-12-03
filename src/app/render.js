// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The renderer (PixiJS v8, spec section 8.2 and 8.3). It only reads the world; it never changes it.
// Sprites are pooled and reused, and only what's on screen is drawn (spec 11).

import { Application, Container, Sprite, Texture, Graphics, TilingSprite, BitmapText, BitmapFont } from 'pixi.js';
import { pointAlong, REMAINS } from '../logic/world.js';
import { slitherPoint } from './slither.js';
import { bodyLength, headRadius, FOOD_R, REMAINS_R, REMAINS_LIFE, REMAINS_FADE, BOOST_MAX, MIN_R, MAX_R, PLAYER_COLOR } from '../logic/rules.js';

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
    dots: canvasTex(48, (g, s) => {
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.beginPath();
      g.arc(s / 2, s / 2, 1.8, 0, Math.PI * 2);
      g.fill();
    }),
  };

  // ---- world layers
  const world = new Container({ isRenderGroup: true });
  app.stage.addChild(world);
  const arenaLayer = new Container();
  const foodLayer = new Container();
  const remainsLayer = new Container();
  const snakeLayer = new Container({ sortableChildren: true });
  const fxLayer = new Container();
  const labelLayer = new Container(); // Length numbers, above every body
  const wallLayer = new Container();
  world.addChild(arenaLayer, foodLayer, remainsLayer, snakeLayer, fxLayer, labelLayer, wallLayer);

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

  // ---- Snakes
  const views = new Map();
  const spare = [];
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
    const label = new BitmapText({ text: '0', style: { fontFamily: 'LengthFont', fontSize: 40 } });
    label.anchor.set(0.5, 1);
    labelLayer.addChild(label);
    return { c, glow, body, head, eyes, pupils, label, sprites: [], glows: [] };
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
    for (let j = 0; j < v.sprites.length; j++) {
      const sp = v.sprites[j];
      if (j >= m) {
        sp.visible = false;
        continue;
      }
      const d = (m - 1 - j) * gap;
      // Cull on the trail (the Slither sways less than `pad` off it), then draw where the Slither puts it.
      const [x, y] = pointAlong(s, d, at);
      if (x < view.x0 - pad || x > view.x1 + pad || y < view.y0 - pad || y > view.y1 + pad) {
        sp.visible = false;
        continue;
      }
      sp.visible = true;
      slitherPoint(s, d, at);
      sp.position.set(at[0], at[1]);
      const u = d / len;
      const taper = u > 0.7 ? 1 - ((u - 0.7) / 0.3) * 0.45 : 1;
      sp.scale.set((r * 2 * taper) / 64);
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
    v.label.position.set(s.x, s.y - hr - 5);
    v.label.scale.set((17 + (r - MIN_R) * 0.6) / (40 * cam.zoom));
    v.label.tint = s.isPlayer ? PLAYER_COLOR : 0xffffff;
  }

  // ---- effects
  const fx = [];
  const fxSpare = [];
  function addFx(x, y, color, r0, r1, life, add = true, vx = 0, vy = 0) {
    let e = fxSpare.pop();
    if (!e) {
      const sp = new Sprite(TEX.glow);
      sp.anchor.set(0.5);
      fxLayer.addChildAt(sp, 0);
      e = { sp };
    }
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

  return {
    app,
    cam,
    reset(w, kind = 'regular') {
      clearFx();
      for (const v of views.values()) {
        v.c.removeFromParent();
        v.label.visible = false;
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
        if (e.type === 'eat' && e.snake.isPlayer) addFx(e.x, e.y, e.color, 4, e.kind === REMAINS ? 26 : 16, 0.25);
        if (e.type === 'death') addFx(e.x, e.y, e.snake.color, 10, e.snake.isPlayer ? 260 : 120, e.snake.isPlayer ? 0.9 : 0.5);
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
    draw(w, input, dt, opts = {}) {
      time += dt;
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

      seen.clear();
      for (const s of w.snakes) {
        if (!s.alive) continue;
        seen.add(s.id);
        let v = views.get(s.id);
        if (!v) {
          v = spare.pop() ?? makeView();
          views.set(s.id, v);
          v.c.zIndex = s.isPlayer ? 1 : 0; // the Player's Snake on top
          snakeLayer.addChild(v.c);
        }
        drawSnake(v, s, time, view);
      }
      for (const [id, v] of views) {
        if (!seen.has(id)) {
          v.c.removeFromParent();
          v.label.visible = false;
          views.delete(id);
          spare.push(v);
        }
      }
      updateFx(dt);

      // Waiting for a touch (Round start, paused): a pulsing ring around the Player's head, same size on screen.
      hint.visible = !!opts.ring && p.alive;
      if (hint.visible) {
        const pr = Math.max(headRadius(p) + 14, 34 / cam.zoom) + (10 / cam.zoom) * Math.sin(time * 4);
        hint.clear().circle(p.x, p.y, pr).stroke({ width: 5 / cam.zoom, color: 0xffffff, alpha: 0.7 });
      }
      const frac = Math.max(0, Math.min(1, p.boostBudget / BOOST_MAX));
      const full = frac >= 0.999;
      meterAlpha = full ? Math.max(0, meterAlpha - dt * 2) : 1;
      meter.visible = p.alive && w.started && meterAlpha > 0;
      if (meter.visible) {
        const mr = headRadius(p) + 12;
        const a0 = -Math.PI / 2;
        const col = p.boosting ? 0xffa94d : p.boostArmed ? 0xffd9a8 : 0x8a94a3;
        meter.clear().circle(p.x, p.y, mr).stroke({ width: 5, color: 0xffffff, alpha: 0.12 });
        if (frac > 0.005) {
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
