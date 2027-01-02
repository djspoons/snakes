// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every Skin's folder (spec 8.2), folded into main.js by the build: skin.json, and body.png and head.png as data
// URLs. loadSkins decodes the pictures once, and works out each body pattern's stripe map, before the model is drawn.

import { stripeMap, layersOf, BODY_W, BODY_H, HEAD_N } from './skins.js';
import cuteSkin from '../../skins/cute/skin.json';
import cuteBody from '../../skins/cute/body.png';
import cuteHead from '../../skins/cute/head.png';
import eagleSkin from '../../skins/eagle/skin.json';
import eagleBody from '../../skins/eagle/body.png';
import eagleHead from '../../skins/eagle/head.png';
import friscoSkin from '../../skins/frisco/skin.json';
import friscoBody from '../../skins/frisco/body.png';
import friscoHead from '../../skins/frisco/head.png';
import hummSkin from '../../skins/humm/skin.json';
import hummBody from '../../skins/humm/body.png';
import hummHead from '../../skins/humm/head.png';
import mtnSkin from '../../skins/mtn/skin.json';
import mtnBody from '../../skins/mtn/body.png';
import mtnHead from '../../skins/mtn/head.png';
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
  eagle: { ...eagleSkin, pictures: { body: eagleBody, head: eagleHead } }, // hidden: only ?skin=eagle
  humm: { ...hummSkin, pictures: { body: hummBody, head: hummHead } }, // hidden: only ?skin=humm
  mtn: { ...mtnSkin, pictures: { body: mtnBody, head: mtnHead } }, // hidden: only ?skin=mtn
  frisco: { ...friscoSkin, pictures: { body: friscoBody, head: friscoHead } }, // hidden: only ?skin=frisco
};

// Every Skin's pictures as canvases, decoded once: { body, stripes, head } by name.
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
  // a picture's layers; a grayscale one is left with its one layer in red alone, as the model reads them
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
    const f = stripeMap(layered(body));
    const stripes = document.createElement('canvas');
    stripes.width = BODY_W;
    stripes.height = BODY_H;
    const sg = stripes.getContext('2d'), im = sg.createImageData(BODY_W, BODY_H);
    for (let i = 0; i < f.length; i++) im.data.set([f[i], f[i], f[i], 255], i * 4);
    sg.putImageData(im, 0, 0);
    out[name] = { skin, body, stripes, head };
  }
  loaded = out;
  return out;
}
