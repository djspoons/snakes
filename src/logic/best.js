// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The Best Score (spec 7): { format: 1, score, round } as JSON under one localStorage key.
// Storage is passed in, so this runs in Node too.
//
// A value this version can't read (no format, an unknown format, not JSON) is left untouched: shown
// as no Best and never overwritten, so a later version's Best survives an older version. If storage
// throws (private browsing), the game plays on without a Best.

export const BEST_KEY = 'snakes.bestScore';
export const BEST_FORMAT = 1;

// { score, round, known }. known is false when there is a value this version mustn't overwrite, or
// storage can't be read at all.
export function loadBest(storage) {
  let raw;
  try {
    raw = storage.getItem(BEST_KEY);
  } catch {
    return { score: 0, round: 0, known: false };
  }
  if (raw == null) return { score: 0, round: 0, known: true };
  try {
    const v = JSON.parse(raw);
    if (v && v.format === BEST_FORMAT && Number.isFinite(v.score) && Number.isFinite(v.round)) {
      return { score: v.score, round: v.round, known: true };
    }
  } catch {
    // not JSON: fall through
  }
  return { score: 0, round: 0, known: false };
}

// Saves only when `score` beats a Best this version can read. Returns true when it saved.
export function saveBest(storage, score, round) {
  const best = loadBest(storage);
  if (!best.known || score <= best.score) return false;
  try {
    storage.setItem(BEST_KEY, JSON.stringify({ format: BEST_FORMAT, score, round }));
    return true;
  } catch {
    return false;
  }
}
