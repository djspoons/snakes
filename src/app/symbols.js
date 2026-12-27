// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The symbols (spec 8.1): one simple, original drawing per idea, as inline SVG in a 100×100 view box,
// drawn in currentColor unless a colour is part of the idea.

import { PLAYER_COLOR } from '../logic/rules.js';

const svg = (body, cls = '') => `<svg class="sym ${cls}" viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
const ME = '#' + PLAYER_COLOR.toString(16).padStart(6, '0'); // the Player's colour (spec 5)

// The drawn hand's outline, its fingertip at (44, 6). The settings card's pictures draw it too (steer-demo.js).
export const HAND_PATH =
  'M38 8 C38 2 50 2 50 8 L50 44 L52 30 C53 24 63 24 63 31 L63 46 L65 36 C66 30 76 31 76 37 L76 50 L78 44 C79 39 88 40 88 46 L88 70 C88 84 78 96 62 96 L52 96 C42 96 36 90 30 82 L14 60 C10 54 17 47 23 51 L38 64 Z';

export const SYM = {
  // flag: Round
  flag: svg(
    `<rect x="18" y="8" width="9" height="86" rx="4" fill="currentColor"/>
     <path d="M27 12 C45 4 58 22 84 14 L84 54 C58 62 45 44 27 52 Z" fill="currentColor"/>`,
    'flag',
  ),
  // star: Score
  star: svg(
    `<path d="M50 6 L62 37 L95 38 L69 58 L79 91 L50 72 L21 91 L31 58 L5 38 L38 37 Z" fill="#ffd23f" stroke="#b8860b" stroke-width="3" stroke-linejoin="round"/>`,
    'star',
  ),
  starEmpty: svg(
    `<path d="M50 6 L62 37 L95 38 L69 58 L79 91 L50 72 L21 91 L31 58 L5 38 L38 37 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/>`,
    'star',
  ),
  // crown: Best
  crown: svg(
    `<path d="M10 78 L6 26 L30 50 L50 16 L70 50 L94 26 L90 78 Z" fill="#ffc94a" stroke="#b8860b" stroke-width="3" stroke-linejoin="round"/>
     <rect x="10" y="78" width="80" height="12" rx="4" fill="#e0a92a"/>
     <circle cx="6" cy="26" r="6" fill="#ff6b6b"/><circle cx="50" cy="16" r="6" fill="#4ecdc4"/><circle cx="94" cy="26" r="6" fill="#ff6b6b"/>`,
    'crown',
  ),
  // lightning: Speed (the speed bonus)
  lightning: svg(`<path d="M58 4 L18 56 L46 56 L38 96 L82 40 L54 40 Z" fill="#7fd6ff" stroke="#2b8fc4" stroke-width="3" stroke-linejoin="round"/>`, 'lightning'),
  // clock: Time
  clock: svg(
    `<circle cx="50" cy="52" r="40" fill="#f4f7fb" stroke="currentColor" stroke-width="7"/>
     <path d="M50 52 L50 26 M50 52 L68 62" stroke="#1b2230" stroke-width="7" stroke-linecap="round"/>
     <rect x="42" y="2" width="16" height="9" rx="3" fill="currentColor"/>`,
    'clock',
  ),
  // Exit: an open door, for leaving a Game
  exit: svg(
    `<path d="M10 90 H90 M56 14 H76 V90" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M22 90 V16 L56 8 V96 Z M50.5 54 A5.5 5.5 0 1 0 39.5 54 A5.5 5.5 0 1 0 50.5 54 Z" fill="currentColor" fill-rule="evenodd"/>`,
    'door',
  ),
  pause: svg(`<rect x="22" y="14" width="20" height="72" rx="6" fill="currentColor"/><rect x="58" y="14" width="20" height="72" rx="6" fill="currentColor"/>`, 'pause'),
  // ▶ Keep playing
  play: svg(`<path d="M28 14 L84 50 L28 86 Z" fill="currentColor" stroke="currentColor" stroke-width="8" stroke-linejoin="round"/>`, 'play'),
  // Share (the title screen): an arrow leaving an open box
  share: svg(
    `<path d="M32 40 H22 V88 H78 V40 H68" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>
     <path d="M50 64 V10 M31 28 L50 9 L69 28" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>`,
    'share',
  ),
  // About (the title screen): an "i" in a circle
  about: svg(
    `<circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" stroke-width="7"/>
     <circle cx="50" cy="29" r="7" fill="currentColor"/><rect x="44" y="42" width="12" height="36" rx="5" fill="currentColor"/>`,
    'about',
  ),
  // Settings (the title screen): a gear
  settings: svg(
    `<path d="M42.5 17.9 L43.3 5.5 L56.7 5.5 L57.5 17.9 L67.4 22.0 L76.7 13.8 L86.2 23.3 L78.0 32.6
       L82.1 42.5 L94.5 43.3 L94.5 56.7 L82.1 57.5 L78.0 67.4 L86.2 76.7 L76.7 86.2 L67.4 78.0
       L57.5 82.1 L56.7 94.5 L43.3 94.5 L42.5 82.1 L32.6 78.0 L23.3 86.2 L13.8 76.7 L22.0 67.4
       L17.9 57.5 L5.5 56.7 L5.5 43.3 L17.9 42.5 L22.0 32.6 L13.8 23.3 L23.3 13.8 L32.6 22.0 Z" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/>
     <circle cx="50" cy="50" r="13" fill="none" stroke="currentColor" stroke-width="7"/>`,
    'settings',
  ),
  // Add to Home Screen (the install steps, spec 8.10): a plus in a rounded square, as iPadOS and Android show it
  addHome: svg(
    `<rect x="14" y="14" width="72" height="72" rx="16" fill="none" stroke="currentColor" stroke-width="8"/>
     <path d="M50 32 V68 M32 50 H68" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>`,
    'addHome',
  ),
  // View More (the install steps in Safari): a caret pointing down, as the Share sheet shows it
  viewMore: svg(`<path d="M22 36 L50 64 L78 36" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`, 'viewMore'),
  // ⋮ a browser's menu (the install steps on Android)
  menu: svg(`<circle cx="50" cy="20" r="9" fill="currentColor"/><circle cx="50" cy="50" r="9" fill="currentColor"/><circle cx="50" cy="80" r="9" fill="currentColor"/>`, 'menu'),
  // The game's Home Screen icon (assets/icons/icon.svg), small, for "open Snakes from your Home Screen"
  snakesIcon: svg(
    `<rect width="100" height="100" rx="22" fill="#07090d" stroke="#3a4556" stroke-width="3"/>
     <g transform="scale(0.1953)"><path fill="#ffd23f" d="M186 512V400C186 352 106 330 106 228C106 142 172 88 256 88S406 142 406 228C406 330 326 352 326 400V512Z"/>
     <circle cx="198" cy="196" r="38" fill="#fff"/><circle cx="314" cy="196" r="38" fill="#fff"/>
     <circle cx="198" cy="186" r="19" fill="#07090d"/><circle cx="314" cy="186" r="19" fill="#07090d"/></g>`,
    'snakesIcon',
  ),
  // Paste link (the title screen's paste button, spec 8.11): a chain link over a clipboard, in one color like the other
  // corner buttons
  paste: svg(
    `<rect x="14" y="50" width="72" height="46" rx="10" fill="none" stroke="currentColor" stroke-width="7"/>
     <path d="M30 68 H70 M30 81 H56" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>
     <g transform="rotate(-30 50 26)" fill="none" stroke="currentColor" stroke-width="7"><rect x="24" y="17" width="30" height="18" rx="9"/>
     <rect x="46" y="17" width="30" height="18" rx="9"/></g>`,
    'paste',
  ),
  // Pick (making an egg, spec 8.11): a paintbrush, its tip dipped in colour
  brush: svg(
    `<path d="M84 10 L44 54" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round"/>
     <path d="M40 50 L52 62 C48 78 34 88 14 88 C14 70 22 56 40 50 Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>`,
    'brush',
  ),
  // ↻ Pick again ("Keep this color?"): an arrow going round, back to the colours
  again: svg(
    `<path d="M80 50 A30 30 0 1 1 66 24" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"/>
     <path d="M54 12 L72 22 L60 40" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
    'again',
  ),
  // ✕ Close: a card goes away and nothing changes
  close: svg(`<path d="M24 24 L76 76 M76 24 L24 76" stroke="currentColor" stroke-width="10" stroke-linecap="round"/>`, 'close'),
  // ✓ Save and Add egg: what's picked or pasted is kept; also the check on the chosen pick
  check: svg(`<path d="M10 54 L38 82 L90 20" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`, 'check'),
  // Copy egg link: two sheets, one over the other
  copy: svg(
    `<rect x="34" y="34" width="52" height="54" rx="10" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M66 20 A8 8 0 0 0 58 12 H22 A8 8 0 0 0 14 20 V60 A8 8 0 0 0 22 68" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`,
    'copy',
  ),
  // Special Round kinds
  swarm: svg(
    [
      [22, 30, '#7bd389', -20],
      [70, 24, '#4cc9f0', 30],
      [44, 58, '#ff8c42', 10],
      [76, 70, '#f72585', -40],
      [18, 76, '#b388ff', 40],
    ]
      .map(
        ([x, y, c, a]) =>
          `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-16 0 Q-10 -7 -4 0 T8 0" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/><circle cx="10" cy="0" r="6" fill="${c}"/></g>`,
      )
      .join(''),
    'swarm',
  ),
  feast: svg(
    [
      [30, 80, '#ff6b6b'], [50, 82, '#ffe66d'], [70, 80, '#4ecdc4'], [18, 84, '#95e06c'], [82, 84, '#c77dff'],
      [40, 66, '#5ab0ff'], [60, 66, '#ff9f1c'], [28, 70, '#c77dff'], [72, 69, '#95e06c'],
      [50, 52, '#ff6b6b'], [38, 54, '#ffe66d'], [62, 54, '#4ecdc4'], [50, 38, '#95e06c'],
    ]
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="10" fill="${c}" stroke="#0b0f16" stroke-width="2"/>`)
      .join(''),
    'feast',
  ),
  giant: svg(
    `<path d="M2 92 Q20 70 34 76" fill="none" stroke="#ffd23f" stroke-width="22" stroke-linecap="round"/>
     <circle cx="56" cy="54" r="38" fill="#ffd23f" stroke="#b8860b" stroke-width="3"/>
     <circle cx="44" cy="42" r="11" fill="#fff"/><circle cx="72" cy="46" r="11" fill="#fff"/>
     <circle cx="47" cy="40" r="5" fill="#10131a"/><circle cx="75" cy="44" r="5" fill="#10131a"/>`,
    'giant',
  ),
  // Lives: a tiny Snake in the Player's colour, its body in a wave and its head looking right (not a heart, which reads
  // as health; #124)
  life: svg(
    `<path d="M9 74 C16 48 32 46 38 62 S58 80 68 54" fill="none" stroke="#b8860b" stroke-width="21" stroke-linecap="round"/>
     <path d="M9 74 C16 48 32 46 38 62 S58 80 68 54" fill="none" stroke="${ME}" stroke-width="14" stroke-linecap="round"/>
     <circle cx="74" cy="42" r="19" fill="${ME}" stroke="#b8860b" stroke-width="3.5"/>
     <circle cx="80" cy="37" r="7" fill="#fff"/><circle cx="83" cy="37" r="3.6" fill="#10131a"/>`,
    'life',
  ),
  // The arrow pointer that stands in for the drawn hand where the Player uses a mouse or trackpad: its tip where the
  // hand's fingertip is.
  arrow: svg(
    `<path d="M33 2 L33 76 L49 61 L60 87 L73 81 L62 56 L83 56 Z"
       fill="#ffffff" stroke="#1b2230" stroke-width="4" stroke-linejoin="round"/>`,
    'arrow',
  ),
  // The drawn hand for the Round 1 demo: a fingertip pointing down at the glass.
  hand: svg(
    `<path d="${HAND_PATH}"
       fill="#ffffff" stroke="#1b2230" stroke-width="4" stroke-linejoin="round"/>`,
    'hand',
  ),
};

export const KIND_WORD = { swarm: 'Swarm', feast: 'Feast', giant: 'Giant' };
