// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Content check (docs/testing.md) for the About card's What's new (spec 8.10, issue 169): src/app/changes.js has
// enough lines to fill the card, and each one is a single short line of plain text. It fails only when a line is
// written wrong.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGES } from '../src/app/changes.js';

test("changes.js holds at least three What's new lines, each one short line of plain text (spec 8.10)", () => {
  assert.ok(CHANGES.length >= 3, `the About card shows three lines; changes.js has ${CHANGES.length}`);
  for (const line of CHANGES) {
    assert.equal(typeof line, 'string');
    assert.equal(line, line.trim(), `no space at either end: ${JSON.stringify(line)}`);
    assert.ok(line.length > 0 && line.length <= 70, `one short line (at most 70 characters): ${JSON.stringify(line)}`);
    assert.ok(!/[\n<>]/.test(line), `one line, no markup: ${JSON.stringify(line)}`);
  }
  assert.equal(new Set(CHANGES).size, CHANGES.length, 'no line twice');
});
