// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Renders assets/charm-egg-preview.png, the Charm link preview picture (issue 159):
//   node research/prototypes/charm-preview/render.js assets/charm-egg-preview.png
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { SHAPE as P, SPOTS as SP } from '../../../src/app/egg-paths.js';
const { chromium } = createRequire(import.meta.url)('playwright');
// Whole scene in one 1200x630 SVG, all lit by one light: a door open a crack in the far wall, just off the left edge.
// Its beam fans out across the floor towards us; the egg stands in it, lit on the side facing the door, and casts its
// shadow straight away from the door, down the beam.
function scene(light) {
  const ex = 170, ey = 100, s = 3.4; // the egg's 100x120 box, placed at x 170..510, y 100..508
  const D = [-40, 250]; // where the door's light meets the floor (off-frame, at the far wall)
  const B = [ex + 50 * s, ey + 117 * s]; // the egg's base
  const ang = Math.atan2(B[1] - D[1], B[0] - D[0]);
  const dist = Math.hypot(B[0] - D[0], B[1] - D[1]);
  const eggHalf = Math.atan((46 * s) / dist); // the egg's half-width, seen from the door
  const half = eggHalf * 1.25; // the beam's half-width, as an angle: a little wider than the egg
  const far = 2000;
  const ray = (a, r) => [D[0] + Math.cos(a) * r, D[1] + Math.sin(a) * r];
  const beam = [D, ray(ang - half, far), ray(ang + half, far)].map((p) => p.join(',')).join(' ');
  // The shadow: from the egg's width at its base, down the beam, widening as the beam does, fading as it goes.
  const u = [Math.cos(ang), Math.sin(ang)], n = [-u[1], u[0]];
  const L = 470; // how far the shadow reaches past the egg's base
  const shadow = [ray(ang - eggHalf, dist - 40), ray(ang + eggHalf, dist - 40), ray(ang + eggHalf * 0.9, dist + L), ray(ang - eggHalf * 0.9, dist + L)]
    .map((p) => p.join(',')).join(' ');
  const deg = (ang * 180) / Math.PI;
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg"><defs>
    <radialGradient id="beamfall" gradientUnits="userSpaceOnUse" cx="${D[0]}" cy="${D[1]}" r="950">
      <stop offset="0" stop-color="${light}" stop-opacity=".75"/><stop offset=".45" stop-color="${light}" stop-opacity=".38"/>
      <stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
    <linearGradient id="shadowfade" gradientUnits="userSpaceOnUse" x1="${B[0]}" y1="${B[1]}" x2="${B[0] + u[0] * L}" y2="${B[1] + u[1] * L}">
      <stop offset="0" stop-color="#030304" stop-opacity="1"/><stop offset=".6" stop-color="#030304" stop-opacity=".8"/>
      <stop offset="1" stop-color="#030304" stop-opacity="0"/></linearGradient>
    <linearGradient id="lit" gradientUnits="objectBoundingBox" x1="0" y1="0.15" x2="0.75" y2="0.6">
      <stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="#fff" stop-opacity=".75"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <mask id="litm" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="120"><path d="${P}" fill="url(#lit)"/></mask>
    <radialGradient id="dark" gradientUnits="userSpaceOnUse" cx="30" cy="40" r="110"><stop offset="0" stop-color="#22262d"/><stop offset="1" stop-color="#0b0c0f"/></radialGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
    <filter id="softer" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
    <radialGradient id="vig" cx="40%" cy="50%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient></defs>
    <rect width="1200" height="630" fill="#050608"/>
    <rect y="${D[1]}" width="1200" height="${630 - D[1]}" fill="#08090c"/>
    <polygon points="${beam}" fill="url(#beamfall)" filter="url(#soft)"/>
    <polygon points="${shadow}" fill="url(#shadowfade)" filter="url(#softer)"/>
    <ellipse cx="${B[0] + u[0] * 20}" cy="${B[1] + 4}" rx="${40 * s}" ry="${5 * s}" fill="#000" opacity=".9" filter="url(#soft)" transform="rotate(${deg * 0.3} ${B[0]} ${B[1]})"/>
    <g transform="translate(${ex} ${ey}) scale(${s})"><path d="${P}" fill="#050607"/><path d="${SP}" fill="url(#dark)"/></g>
    <g mask="url(#litm)" transform="translate(${ex} ${ey}) scale(${s})"><path d="${P}" fill="#6b4a22"/><path d="${SP}" fill="${light}"/></g>
    <rect width="1200" height="630" fill="url(#vig)"/>
  </svg>`;
}
// The words are in the game's typeface, Nunito (spec section 8.1), from the copy the game ships.
const nunito = readFileSync(new URL('../../../src/vendor/nunito/nunito.woff2', import.meta.url)).toString('base64');
const face = `<style>@font-face { font-family: Nunito; src: url(data:font/woff2;base64,${nunito}) format("woff2"); font-weight: 200 1000; }</style>`;
const text = `<div style="position:absolute;left:560px;top:0;bottom:0;display:flex;align-items:center;max-width:580px;font:900 64px Nunito;color:#fff;line-height:1.05"><div>A friend sent you a <span style="color:#ffd23f">Snake</span> egg!<div style="font-size:30px;font-weight:700;color:#c9d2dc;margin-top:22px">Tap to get your egg!</div></div></div>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  {
    await p.setContent(`${face}<body style="margin:0;position:relative;width:1200px;height:630px">${scene('#ffcf7a')}${text}</body>`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: process.argv[2] });
  }
  await b.close();
})();
