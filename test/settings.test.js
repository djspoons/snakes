// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 8.12: what the settings card's choices leave in storage, under snakes.settings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings } from '../src/logic/settings.js';

const KEY = 'snakes.settings';
const store = (value = null) => {
  const kept = new Map(value === null ? [] : [[KEY, value]]);
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
};

test('steering starts as "finger", and a saved choice is read back (spec 8.12)', () => {
  const s = store();
  assert.equal(loadSettings(s).steering, 'finger');
  saveSettings(s, { steering: 'joystick' });
  assert.equal(loadSettings(s).steering, 'joystick');
  assert.deepEqual(JSON.parse(s.getItem(KEY)), { format: 1, steering: 'joystick' });
});

test('settings this version cannot read are left untouched, and steering is "finger" (spec 8.12)', () => {
  for (const value of ['not JSON', '{"steering":"joystick"}', '{"format":2,"steering":"joystick"}', 'null']) {
    const s = store(value);
    assert.equal(loadSettings(s).steering, 'finger', value);
    saveSettings(s, { steering: 'joystick' });
    assert.equal(s.getItem(KEY), value);
  }
});

test("a setting this version doesn't know is kept when another is saved, and an unknown steering reads as \"finger\" (spec 8.12)", () => {
  const s = store('{"format":1,"steering":"tilt","sound":"off"}');
  assert.equal(loadSettings(s).steering, 'finger');
  saveSettings(s, { steering: 'joystick' });
  assert.deepEqual(JSON.parse(s.getItem(KEY)), { format: 1, steering: 'joystick', sound: 'off' });
});

test('where storage throws, steering is "finger" and saving does nothing (spec 8.12)', () => {
  const fail = () => {
    throw new Error('blocked');
  };
  for (const s of [null, { getItem: fail, setItem: fail }]) {
    assert.equal(loadSettings(s).steering, 'finger');
    saveSettings(s, { steering: 'joystick' });
  }
});
