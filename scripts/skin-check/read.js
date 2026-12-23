// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// What the Skin checker reads: a Skin's folder, and the seam list.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

// { skin, body, head }: skin.json, and the two pictures as grey bytes, row by row.
export function readSkin(folder) {
  const grey = (file) => {
    const png = PNG.sync.read(readFileSync(join(folder, file)));
    return Uint8Array.from({ length: png.width * png.height }, (_, i) => png.data[i * 4]);
  };
  return { skin: JSON.parse(readFileSync(join(folder, 'skin.json'), 'utf8')), body: grey('body.png'), head: grey('head.png') };
}

export const readSeams = () => JSON.parse(readFileSync(new URL('../seam-list.json', import.meta.url), 'utf8'));
