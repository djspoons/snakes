// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Prints a Charm link for an egg of the given colour, with a fresh random tag (spec 8.11, "The Charm link"), for trying
// receiving by hand before the game can make one (issue 164). Each run makes a new egg.
//   node scripts/charm-link.mjs ff5d8f              the published game's Charm page
//   node scripts/charm-link.mjs ff5d8f --preview 42 pull request 42's Preview Build (it receives, but keeps nothing)
//   … --as-app                                     adds ?as=app: a tab acts as the Home Screen app (spec section 14)
import { charmLink, newTag, CHARM_PAGE } from '../src/logic/charms.js';

const args = process.argv.slice(2);
const colour = (args[0] ?? '').replace(/^#/, '').toLowerCase();
const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;
if (!/^[0-9a-f]{6}$/.test(colour) || (preview !== null && !/^[1-9]\d*$/.test(preview ?? ''))) {
  console.error('Usage: node scripts/charm-link.mjs <colour, six hex digits like ff5d8f> [--preview <pull request number>]');
  process.exit(1);
}
const page = preview === null ? CHARM_PAGE : CHARM_PAGE.replace('/game/charm/', `/preview/pr${preview}/charm/`);
const link = charmLink({ colour, tag: newTag() }, page);
console.log(args.includes('--as-app') ? link.replace('?from=charm', '?from=charm&as=app') : link);
