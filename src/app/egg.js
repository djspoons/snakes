// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The snake egg Charm (spec 8.11, "The egg"; issue 149, prototype research/prototypes/charm-egg/, variant A): a
// smooth egg in its colour, shaded lighter at the top and darker at the base, with darker speckles and a shine. A
// placeholder look: a kid's drawing may replace it, with nothing else changing. It stays readable down to about 32 px.
// And the nest the Player's own egg sits in on the shelf.

const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
// hex (six digits, no #) mixed toward `to` by t, as #rrggbb.
const mix = (hex, to, t) => '#' + rgb(hex).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const SHAPE = 'M50 6 C76 6 92 52 92 76 C92 102 74 116 50 116 C26 116 8 102 8 76 C8 52 24 6 50 6Z';
const SPECKLES = [[38, 40, 3], [60, 34, 2.5], [48, 58, 3.5], [66, 66, 2.6], [32, 74, 2.4], [56, 84, 3], [44, 96, 2], [72, 48, 1.8]];
let uid = 0;

// An egg in colour (six hex digits), as an SVG in a 100×120 view box that fills its box. cls: classes for the <svg>.
export function eggSvg(colour, cls = 'egg') {
  const id = 'egg' + ++uid;
  return (
    `<svg class="${cls}" viewBox="0 0 100 120" aria-hidden="true"><defs>` +
    `<radialGradient id="${id}" cx="38%" cy="30%" r="78%"><stop offset="0" stop-color="${mix(colour, WHITE, 0.55)}"/>` +
    `<stop offset="0.45" stop-color="#${colour}"/><stop offset="1" stop-color="${mix(colour, BLACK, 0.45)}"/></radialGradient>` +
    `<clipPath id="${id}c"><path d="${SHAPE}"/></clipPath></defs>` +
    `<path d="${SHAPE}" fill="url(#${id})"/>` +
    `<g clip-path="url(#${id}c)" fill="${mix(colour, BLACK, 0.5)}" opacity="0.55">` +
    SPECKLES.map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.8}"/>`).join('') +
    `</g><ellipse cx="36" cy="30" rx="6" ry="11" fill="#fff" opacity="0.35" transform="rotate(-25 36 30)"/></svg>`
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
