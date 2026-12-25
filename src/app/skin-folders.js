// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every Skin's folder (spec 8.2), folded into main.js by the build: skin.json, and body.png and head.png as data
// URLs. loadSkins decodes the pictures once, and works out each body pattern's front map, before the model is drawn.

import { frontMap, BODY_W, BODY_H, HEAD_N } from './skins.js';
import plainSkin from '../../skins/plain/skin.json';
import plainBody from '../../skins/plain/body.png';
import plainHead from '../../skins/plain/head.png';
import tigerSkin from '../../skins/tiger/skin.json';
import tigerBody from '../../skins/tiger/body.png';
import tigerHead from '../../skins/tiger/head.png';
import wolfSkin from '../../skins/wolf/skin.json';
import wolfBody from '../../skins/wolf/body.png';
import wolfHead from '../../skins/wolf/head.png';
import wolfRoundSkin from '../../skins/wolf-round/skin.json';
import wolfRoundBody from '../../skins/wolf-round/body.png';
import wolfRoundHead from '../../skins/wolf-round/head.png';
import wolfTuftsSkin from '../../skins/wolf-tufts/skin.json';
import wolfTuftsBody from '../../skins/wolf-tufts/body.png';
import wolfTuftsHead from '../../skins/wolf-tufts/head.png';

export const SKINS = {
  plain: { ...plainSkin, pictures: { body: plainBody, head: plainHead } },
  tiger: { ...tigerSkin, pictures: { body: tigerBody, head: tigerHead } }, // hidden: only ?skin=tiger puts it on (spec 14)
  wolf: { ...wolfSkin, pictures: { body: wolfBody, head: wolfHead } }, // mock-up: one stripe down the body
  'wolf-round': { ...wolfRoundSkin, pictures: { body: wolfRoundBody, head: wolfRoundHead } }, // mock-up: round iris eye
  'wolf-tufts': { ...wolfTuftsSkin, pictures: { body: wolfTuftsBody, head: wolfTuftsHead } }, // mock-up: the stripe as tufts
};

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
  const grey = (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(c.width * c.height);
    for (let i = 0; i < o.length; i++) o[i] = d[i * 4];
    return o;
  };
  const out = {};
  for (const [name, skin] of Object.entries(SKINS)) {
    const body = await picture(skin.pictures.body, BODY_W, BODY_H);
    const head = await picture(skin.pictures.head, HEAD_N, HEAD_N);
    const f = frontMap(grey(body));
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
