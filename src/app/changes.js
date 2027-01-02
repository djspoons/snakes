// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// What's new (spec 8.10, the About card; issue 169): one line for each change worth telling a kid about, newest
// first. The About card shows the first three.
//
// A pull request that adds something new to do or see, or makes play work differently, adds its line here, at the top
// (docs/process.md, step 2). Small visual improvements, bug fixes, process, tests and tooling get none. Write it for a
// kid: short, plain words, one line, no markup.
//
// The newest change is always at the top. When main has gained lines since a pull request started (a rebase, or
// merging main into it), its own line goes above them, since it merges after them.

export const CHANGES = [
  'New Power-ups: Fangs bite bigger Snakes, and Scales stop all bites', // #305
  'Beat a Snake head-on and you take its power-ups', // #236
  'Score 500 to get your own egg: pick its color and send it to friends', // #173
  'Settings lets you steer with a joystick, from anywhere on the screen', // #263
  'Snakes are 3D models now, with bigger eyes, and lift where they cross', // #225
  'Bumping a Snake you can\'t bite slides you along it, like the wall', // #233
  'Power-ups are bigger, so they are easier to see and to eat', // #195
  'Snakes open their mouths wide just before they eat or bite', // #193
  'Snakes look 3D now, with a belly, a shadow and a real snake head', // #192
  'Friends can send you snake eggs with a link, and they sit on a shelf', // #168
  'Lives let you try a Round again, and you earn one every 10 Rounds', // #139
  'The title screen shows how to put Snakes on your Home Screen', // #147
  'Round 2 starts by showing how to Boost', // #141
  'Rounds 11 to 30 are harder, with more and smarter Bots', // #136
];

// The lines the About card shows.
export const WHATS_NEW = CHANGES.slice(0, 3);
