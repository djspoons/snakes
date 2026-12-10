// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The tuned numbers of Charms (spec 8.11): the spec names these constants and says what they do; their values
// live only here. Nothing reads them yet: the Charm build adds the code.

export const CHARM_UNLOCK_BEST = 500; // a Best Score at least this unlocks the Player's snake egg (about clearing Round 7)
export const CHARM_SHELF_MAX = 40; // the most friends' eggs on the shelf; past it, the oldest goes
