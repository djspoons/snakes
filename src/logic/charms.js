// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Charms (spec 8.11): a snake egg a Player colors and sends to friends by link. This module is the part with no
// screen: the tuned numbers, the Charm link's code, receiving an egg onto the shelf, and keeping Charms in storage.
// Storage is passed in, so this runs in Node too.
//
// An egg is { color, tag }: six lowercase hex digits, and six random characters from a–z and 0–9. The same tag
// means the same egg.
//
// The Charm link's code is the text `1.egg.<color>.<tag>` written as base64url with no padding: `1` is the format,
// `egg` the kind. It's obfuscated so a kid can't read or edit it, not secure.
//
// What's kept, as JSON under one localStorage key: { format: 1, own: egg or null, received: [egg, …], unseen: [tag, …] },
// received oldest first. Older saves spell an egg's color `colour`; both are read, and `color` is written. unseen (left out when empty) holds the tags of eggs a browser tab saved that the Home Screen
// app hasn't shown its card for yet (on Android they share storage); a version that doesn't know it reads the rest. A value this version can't read is left untouched: shown as no Charms and never overwritten, as for
// the Best Score (src/logic/best.js).

export const CHARM_UNLOCK_BEST = 500; // a Best Score at least this unlocks the Player's snake egg (about clearing Round 7)
export const CHARM_SHELF_MAX = 40; // the most friends' eggs on the shelf; past it, the oldest goes

export const CHARMS_KEY = 'snakes.charms';
export const CHARMS_FORMAT = 1;
const CODE_FORMAT = '1'; // the format this version writes
const KIND = 'egg';
// The code formats this version reads (eggs in each). A code shaped like a Charm's, `<format>.<kind>…`, in a format
// past these or of another kind is for a newer Snakes (spec 8.11). scripts/offline-check.mjs adds a format to a
// version it builds, to stand for a newer Snakes.
export const READ_FORMATS = new Set([CODE_FORMAT]);
const SHAPE = /^([1-9]\d*)\.([a-z]+)(\.|$)/;
const COLOR = /^[0-9a-f]{6}$/;
const TAG = /^[a-z0-9]{6}$/;
const TAG_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

// The published Charm page for an egg (spec 8.11): every Charm link points here, even from a Preview Build.
export const CHARM_PAGE = 'https://djspoons.github.io/snakes/game/charm/egg/';

export const isEgg = (e) =>
  !!e && typeof e === 'object' && typeof e.color === 'string' && typeof e.tag === 'string' && COLOR.test(e.color) && TAG.test(e.tag);

// Unlocking follows the Best Score alone: a Best never drops, so once unlocked, it stays unlocked.
export const charmUnlocked = (bestScore) => bestScore >= CHARM_UNLOCK_BEST;

// A fresh tag for a new egg. random: a function like Math.random.
export function newTag(random = Math.random) {
  let tag = '';
  for (let k = 0; k < 6; k++) tag += TAG_CHARS[Math.floor(random() * TAG_CHARS.length)];
  return tag;
}

const toBase64url = (text) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function encodeCharm(egg) {
  if (!isEgg(egg)) throw new Error('not an egg: ' + JSON.stringify(egg));
  return toBase64url(`${CODE_FORMAT}.${KIND}.${egg.color}.${egg.tag}`);
}

// What a code holds: { egg }; { newer: true, code } for a Charm in a format or of a kind this version doesn't know,
// which a newer Snakes may read; or { bad: true } for anything else: not base64url, not shaped like a Charm, an older
// format, or an egg with a bad color or tag.
export function readCharm(code) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]+$/.test(code)) return { bad: true };
  let text;
  try {
    text = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return { bad: true };
  }
  const shape = SHAPE.exec(text);
  if (!shape) return { bad: true };
  const [, format, kind] = shape;
  if (!READ_FORMATS.has(format) || kind !== KIND) {
    const newest = Math.max(...[...READ_FORMATS].map(Number));
    return Number(format) >= newest ? { newer: true, code } : { bad: true };
  }
  const parts = text.split('.');
  const egg = { color: parts[2], tag: parts[3] };
  return parts.length === 4 && isEgg(egg) ? { egg } : { bad: true };
}

// The egg in a code, or null for anything else.
export function decodeCharm(code) {
  return readCharm(code).egg ?? null;
}

// An egg's Charm link: the Charm page, marked as from a Charm, with the code in the fragment (which never reaches a
// server). page: another Charm page, such as a Preview Build's.
export const charmLink = (egg, page = CHARM_PAGE) => `${page}?from=charm#c=${encodeCharm(egg)}`;

// What a page's #fragment holds: what readCharm says of its code, or null when there's no Charm in it at all.
export function charmInFragment(hash) {
  const code = new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('c');
  return code === null ? null : readCharm(code);
}

// What was pasted (spec 8.11, Paste): a Charm link, as readCharm says of its code; or { none: true } for text with no
// Charm link in it at all. The link may sit inside a longer message (a whole chat message copied by mistake): the
// first Charm link the game can read counts, and links it can't read before it are passed over so the message still
// gives its egg; with none it can read, the first link for a newer Snakes, else the first broken one. Whatever comes
// before or after it is ignored.
export function charmInText(text) {
  // A link runs to the next space; punctuation a sentence puts after it isn't part of it (a code never ends in it).
  const links = String(text ?? '').match(/https?:\/\/\S+/gi) ?? [];
  let found = null;
  for (const link of links) {
    let url;
    try {
      url = new URL(link.replace(/[).,!?;:'"\]>]+$/, ''));
    } catch {
      continue;
    }
    const charm = charmInFragment(url.hash);
    if (charm?.egg) return charm;
    if (charm && (!found || (charm.newer && !found.newer))) found = charm;
  }
  return found ?? { none: true };
}

export const noCharms = () => ({ own: null, received: [], unseen: [] });

// An egg arriving (spec 8.11, Receiving). Returns { charms, result }, charms being a new value (the one passed in is
// left alone):
//   'new'    its tag isn't on the shelf and isn't your own: it goes at the end, and past CHARM_SHELF_MAX the oldest goes
//   'again'  already on the shelf: nothing changes
//   'own'    your own egg coming back: nothing changes
export function receiveCharm(charms, egg) {
  if (charms.own && charms.own.tag === egg.tag) return { charms, result: 'own' };
  if (charms.received.some((e) => e.tag === egg.tag)) return { charms, result: 'again' };
  const received = [...charms.received, { color: egg.color, tag: egg.tag }].slice(-CHARM_SHELF_MAX);
  return { charms: { ...charms, received }, result: 'new' };
}

// { own, received, unseen, known }. known is false when there is a value this version mustn't overwrite, or storage can't be
// read at all: then there are no Charms to show.
export function loadCharms(storage) {
  let raw;
  try {
    raw = storage.getItem(CHARMS_KEY);
  } catch {
    return { ...noCharms(), known: false };
  }
  if (raw == null) return { ...noCharms(), known: true };
  try {
    const v = JSON.parse(raw);
    // Saves from before American spelling call an egg's color `colour`: read either, write `color`.
    const egg = (e) => (e && typeof e === 'object' ? { color: e.color ?? e.colour, tag: e.tag } : e);
    const own = v?.own === null ? null : egg(v?.own), received = Array.isArray(v?.received) ? v.received.map(egg) : null;
    if (v && v.format === CHARMS_FORMAT && (own === null || isEgg(own)) && received?.every(isEgg)) {
      const tags = new Set(received.map((e) => e.tag));
      const unseen = Array.isArray(v.unseen) ? v.unseen.filter((t) => tags.has(t)) : [];
      return { own, received, unseen, known: true };
    }
  } catch {
    // not JSON: fall through
  }
  return { ...noCharms(), known: false };
}

// Saves charms, unless storage holds a value this version can't read. Returns true when it saved.
export function saveCharms(storage, charms) {
  if (!loadCharms(storage).known) return false;
  try {
    const tags = new Set(charms.received.map((e) => e.tag));
    const unseen = (charms.unseen ?? []).filter((t) => tags.has(t));
    const v = { format: CHARMS_FORMAT, own: charms.own, received: charms.received };
    storage.setItem(CHARMS_KEY, JSON.stringify(unseen.length ? { ...v, unseen } : v));
    return true;
  } catch {
    return false;
  }
}

// The color picker (spec 8.11, Picking the color): a strip of hues and, below it, a strip from darker through the
// hue to lighter. hue: 0–360; light: 0 (darkest) to 1 (lightest), the hue itself at 0.5. Returns six hex digits. The
// darkest end stops short of black, so an egg's patches still show against its dark shell.
const PICK_DARK = [0x20, 0x20, 0x20];
const PICK_LIGHT = [0xff, 0xff, 0xff];
export function pickedColor(hue, light) {
  const h = ((Number(hue) % 360) + 360) % 360;
  const l = Math.min(1, Math.max(0, Number(light)));
  // The hue at saturation 85%, lightness 55%.
  const s = 0.85, v = 0.55;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(v, 1 - v);
  const mid = [0, 8, 4].map((n) => (v - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) * 255);
  const [to, t] = l < 0.5 ? [PICK_DARK, (0.5 - l) * 1.3] : [PICK_LIGHT, (l - 0.5) * 2];
  return mid.map((c, i) => Math.round(c + (to[i] - c) * t).toString(16).padStart(2, '0')).join('');
}

// Keeping the Player's own egg (spec 8.11, After Keep): color (six hex digits) with a fresh tag, one no friend's egg
// on the shelf has. Returns a new value; a Player who already has an egg keeps it, since its color is fixed once kept.
// random: a function like Math.random.
export function keepOwn(charms, color, random = Math.random) {
  if (charms.own) return charms;
  let tag;
  do tag = newTag(random);
  while (charms.received.some((e) => e.tag === tag));
  const own = { color, tag };
  if (!isEgg(own)) throw new Error('not a color: ' + JSON.stringify(color));
  return { ...charms, own };
}
