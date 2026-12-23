// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// What the Skin checker reads: a Skin's folder, and the seam list.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

export const SKINS = fileURLToPath(new URL('../../skins/', import.meta.url));

// Every Skin's name: the folders in skins/, whatever stray files sit beside them.
export const skinNames = () => readdirSync(SKINS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();

// { skin, body, head }: skin.json, and the two pictures as grey bytes, row by row.
export function readSkin(folder) {
  const grey = (file) => {
    const png = PNG.sync.read(readFileSync(join(folder, file)));
    return Uint8Array.from({ length: png.width * png.height }, (_, i) => png.data[i * 4]);
  };
  return { skin: JSON.parse(readFileSync(join(folder, 'skin.json'), 'utf8')), body: grey('body.png'), head: grey('head.png') };
}

export const readSeams = () => JSON.parse(readFileSync(new URL('../seam-list.json', import.meta.url), 'utf8'));
