// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The snake egg Charm (spec 8.11, "The egg"): a kid's drawing of a dark egg with big round patches
// (assets/charm-egg-drawing.jpg, traced into egg-paths.js). The patches, yellow in the drawing, take the egg's colour,
// lit lighter at the top left and darker at the base; the rest stays dark, with a faint rim so it reads on the dark
// title screen. It stays readable down to about 32 px. And the nest the Player's own egg sits in on the shelf.
import { SHAPE, SPOTS } from './egg-paths.js';

const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
// hex (six digits, no #) mixed toward `to` by t, as #rrggbb.
const mix = (hex, to, t) => '#' + rgb(hex).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
let uid = 0;

// An egg in colour (six hex digits), as an SVG in a 100×120 view box that fills its box. cls: classes for the <svg>.
export function eggSvg(colour, cls = 'egg') {
  const id = 'egg' + ++uid;
  return (
    `<svg class="${cls}" viewBox="0 0 100 120" aria-hidden="true"><defs>` +
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="36" cy="32" r="96">` +
    `<stop offset="0" stop-color="#4d3f3a"/><stop offset="0.5" stop-color="#2a201d"/><stop offset="1" stop-color="#120d0c"/></radialGradient>` +
    `<radialGradient id="${id}s" gradientUnits="userSpaceOnUse" cx="36" cy="32" r="96">` +
    `<stop offset="0" stop-color="${mix(colour, WHITE, 0.4)}"/><stop offset="0.4" stop-color="#${colour}"/>` +
    `<stop offset="1" stop-color="${mix(colour, BLACK, 0.35)}"/></radialGradient></defs>` +
    `<path d="${SHAPE}" fill="url(#${id})" stroke="#fff" stroke-opacity="0.22" stroke-width="1.2"/>` +
    `<path d="${SPOTS}" fill="url(#${id}s)"/></svg>`
  );
}

// A little nest of twigs, in a 120×34 view box, for under the Player's own egg.
export function nestSvg() {
  let twigs = '';
  for (let i = 0; i < 9; i++) {
    twigs += `<path d="M${6 + i * 10} ${18 + (i % 2) * 3} q20 ${-10 + (i % 3) * 4} 36 2" stroke="${i % 2 ? '#a07040' : '#7a5230'}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
  }
  return `<svg class="nest" viewBox="0 0 120 34" aria-hidden="true"><ellipse cx="60" cy="22" rx="56" ry="11" fill="#5a3b20"/>${twigs}</svg>`;
}
