// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every Skin's folder (spec 8.2), folded into main.js by the build: skin.json, and body.png and head.png as data
// URLs. loadSkins decodes the pictures once, and works out each body pattern's front map, before the model is drawn.

import { frontMap, layersOf, BODY_W, BODY_H, HEAD_N } from './skins.js';
import cuteSkin from '../../skins/cute/skin.json';
import cuteBody from '../../skins/cute/body.png';
import cuteHead from '../../skins/cute/head.png';
import plainSkin from '../../skins/plain/skin.json';
import plainBody from '../../skins/plain/body.png';
import plainHead from '../../skins/plain/head.png';
import tigerSkin from '../../skins/tiger/skin.json';
import tigerBody from '../../skins/tiger/body.png';
import tigerHead from '../../skins/tiger/head.png';
import wolfSkin from '../../skins/wolf/skin.json';
import wolfBody from '../../skins/wolf/body.png';
import wolfHead from '../../skins/wolf/head.png';

export const SKINS = {
  plain: { ...plainSkin, pictures: { body: plainBody, head: plainHead } },
  tiger: { ...tigerSkin, pictures: { body: tigerBody, head: tigerHead } }, // hidden: only ?skin=tiger puts it on (spec 14)
  wolf: { ...wolfSkin, pictures: { body: wolfBody, head: wolfHead } }, // hidden: only ?skin=wolf
  cute: { ...cuteSkin, pictures: { body: cuteBody, head: cuteHead } }, // hidden: only ?skin=cute
  // PROTOTYPE (issue 268, throwaway): head Parts mocked for the owner to pick from, ?skin=<name>
  ...protoSkins(),
};

function protoSkins() {
  const eagle = { back: { fixed: '#f39a1e' }, backPattern: { fixed: '#e2701a' }, belly: { fixed: '#efe04a' }, bellyPattern: { fixed: '#8a6a14' }, eye: { fixed: '#fff6d8' }, iris: { fixed: 'ink' }, pupil: { fixed: 'ink' }, nose: { fixed: 'ink' } };
  const humm = { back: { fixed: '#1f9e8c' }, backPattern: { fixed: '#1b8878' }, belly: { fixed: '#7fd0c2' }, bellyPattern: { fixed: '#13695d' }, eye: { fixed: '#fff6d8' }, iris: { fixed: 'ink' }, pupil: { fixed: 'ink' }, nose: { fixed: 'ink' } };
  const pics = { body: plainBody, head: plainHead };
  const make = (name, colors, parts, base = null) => [name, { name, colors, parts: parts.map((id) => ({ id })), pictures: base ?? pics }];
  return Object.fromEntries([
    make('eagle-swept', eagle, ['proto-hooked-beak', 'eye', 'proto-eagle-crest-swept']),
    make('eagle-up', eagle, ['proto-hooked-beak', 'eye', 'proto-eagle-crest-up']),
    make('eagle-tall', eagle, ['proto-hooked-beak', 'eye', 'proto-eagle-crest-tall']),
    make('eagle-plain-jaw', eagle, ['proto-hooked-beak-plain-jaw', 'eye', 'proto-eagle-crest-swept']),
    make('humm-swept', humm, ['proto-needle', 'eye', 'proto-plume-crest-swept']),
    make('humm-up', humm, ['proto-needle', 'eye', 'proto-plume-crest-up']),
    make('humm-tall', humm, ['proto-needle', 'eye', 'proto-plume-crest-tall']),
    make('humm-big', humm, ['proto-needle-long', 'eye', 'proto-plume-crest-big']),
    make('humm-long', humm, ['proto-needle-long', 'eye', 'proto-plume-crest-swept']),
    make('cute-ears-back', { ...cuteSkin.colors, ear: { fixed: '#cf2fc4' } }, ['snout', 'teeth', 'eye', 'nostrils', 'proto-heart-ears-back'], { body: cuteBody, head: cuteHead }),
    make('cute-ears-forward', { ...cuteSkin.colors, ear: { fixed: '#cf2fc4' } }, ['snout', 'teeth', 'eye', 'nostrils', 'proto-heart-ears-forward'], { body: cuteBody, head: cuteHead }),
  ]);
}

// Every Skin's pictures as canvases, decoded once: { body, front, head } by name.
let loaded = null;
export async function loadSkins() {
  if (loaded) return loaded;
  const picture = async (url, w, h) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    return c;
  };
  // a picture's layers; a greyscale one is left with its one layer in red alone, as the model reads them
  const layered = (c) => {
    const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), layers = layersOf(im.data);
    if (layers.length === 1) {
      for (let i = 0; i < im.data.length; i += 4) im.data[i + 1] = im.data[i + 2] = 0;
      g.putImageData(im, 0, 0);
    }
    return layers;
  };
  const out = {};
  for (const [name, skin] of Object.entries(SKINS)) {
    const body = await picture(skin.pictures.body, BODY_W, BODY_H);
    const head = await picture(skin.pictures.head, HEAD_N, HEAD_N);
    layered(head);
    const f = frontMap(layered(body));
    const front = document.createElement('canvas');
    front.width = BODY_W;
    front.height = BODY_H;
    const fg = front.getContext('2d'), im = fg.createImageData(BODY_W, BODY_H);
    for (let i = 0; i < f.length; i++) im.data.set([f[i], f[i], f[i], 255], i * 4);
    fg.putImageData(im, 0, 0);
    out[name] = { skin, body, front, head };
  }
  loaded = out;
  return out;
}
