// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Settings (spec 8.12): what the Player chose on the settings card, { format: 1, steering } as JSON under one
// localStorage key. Storage is passed in, so this runs in Node too.
//
// As for the Best Score (best.js), a value this version can't read is left untouched: the settings start as they do for
// a new Player, and nothing is written over it. If storage throws, a choice lasts while the page is open.

export const SETTINGS_KEY = 'snakes.settings';
export const SETTINGS_FORMAT = 1;
export const STEERINGS = ['finger', 'joystick']; // the first is what a new Player has (spec 4.2)

// The stored object, {} when there is none, or null when there is a value this version mustn't overwrite, or storage
// can't be read at all.
function stored(storage) {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (raw == null) return {};
    const v = JSON.parse(raw);
    return v?.format === SETTINGS_FORMAT ? v : null;
  } catch {
    return null;
  }
}

// { steering }: each setting as stored, or as a new Player has it.
export function loadSettings(storage) {
  const steering = stored(storage)?.steering;
  return { steering: STEERINGS.includes(steering) ? steering : STEERINGS[0] };
}

// Saves these settings, keeping anything else stored with them (a later version's setting). Returns true when it saved.
export function saveSettings(storage, settings) {
  const v = stored(storage);
  if (v === null) return false;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify({ ...v, format: SETTINGS_FORMAT, ...settings }));
    return true;
  } catch {
    return false;
  }
}
