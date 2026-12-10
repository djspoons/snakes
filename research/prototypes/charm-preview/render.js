// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Renders assets/charm-egg-preview.png, the Charm link preview picture (issue 159):
//   node research/prototypes/charm-preview/render.js assets/charm-egg-preview.png
import { createRequire } from 'node:module';
import { SHAPE as P, SPOTS as SP } from '../../../src/app/egg-paths.js';
const { chromium } = createRequire(import.meta.url)('playwright');
// Whole scene in one 1200x630 SVG: light from a door just open off the left edge, across the floor and over a dark egg.
function scene(light, lightSoft) {
  // egg placed at x 150..450, y 105..520 (scale 3.4 from the 100x120 box, origin 120,100)
  const ex = 170, ey = 100, s = 3.4;
  return `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="wedge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}" stop-opacity=".55"/><stop offset="1" stop-color="${light}" stop-opacity=".05"/></linearGradient>
    <radialGradient id="egg" gradientUnits="userSpaceOnUse" cx="70" cy="24" r="110"><stop offset="0" stop-color="#2e333a"/><stop offset=".4" stop-color="#121419"/><stop offset="1" stop-color="#040506"/></radialGradient>
    <linearGradient id="rim" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lightSoft}" stop-opacity=".8"/><stop offset=".3" stop-color="${lightSoft}" stop-opacity="0"/></linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${light}" stop-opacity="0"/><stop offset=".5" stop-color="${light}" stop-opacity=".75"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></linearGradient>
    <clipPath id="eggc"><path transform="translate(${ex} ${ey}) scale(${s})" d="${P}"/></clipPath>
    <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter><filter id="glow"><feGaussianBlur stdDeviation="3"/></filter>
    <radialGradient id="vig" cx="40%" cy="45%" r="75%"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient></defs>
    <rect width="1200" height="630" fill="#050608"/>
    <rect y="430" width="1200" height="200" fill="#08090c"/>
    
    
    <polygon points="-80,380 -60,380 560,630 330,630" fill="url(#wedge)" filter="url(#soft)"/>
    <ellipse cx="${ex + 50 * s}" cy="${ey + 119 * s}" rx="${34 * s}" ry="${5 * s}" fill="#000" opacity=".85"/>
    <path transform="translate(${ex} ${ey}) scale(${s})" d="${P}" fill="#050607"/>
    <path transform="translate(${ex} ${ey}) scale(${s})" d="${SP}" fill="url(#egg)"/>
    <g clip-path="url(#eggc)"><polygon points="40,40 120,40 480,560 330,560" fill="url(#band)" filter="url(#soft)" opacity=".8"/></g>
    <path transform="translate(${ex} ${ey}) scale(${s})" d="${P}" fill="none" stroke="url(#rim)" stroke-width="0.5"/>
    <rect width="1200" height="630" fill="url(#vig)"/>
  </svg>`;
}
const text = `<div style="position:absolute;left:560px;top:0;bottom:0;display:flex;align-items:center;max-width:580px;font:800 64px ui-rounded,system-ui,sans-serif;color:#fff;line-height:1.05"><div>A friend sent you a <span style="color:#ffd23f">Snake</span> egg!<div style="font-size:30px;font-weight:600;color:#c9d2dc;margin-top:22px">Open it in Snakes to see it.</div></div></div>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [k, l, ls] of [['warm', '#ffcf7a', '#ffe2a8']]) {
    await p.setContent(`<body style="margin:0;position:relative;width:1200px;height:630px">${scene(l, ls)}${text}</body>`);
    await p.screenshot({ path: process.argv[2] });
  }
  await b.close();
})();
