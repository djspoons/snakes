// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Spec 8.11 and 12 "Charms": a Charm link's code, unlocking, receiving an egg onto the shelf, and what's kept under
// snakes.charms. The code and the stored value reach beyond the code (links friends send each other, and the kids'
// iPads), so the tests write them out as the spec does.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARM_UNLOCK_BEST,
  CHARM_SHELF_MAX,
  CHARMS_KEY,
  CHARM_PAGE,
  encodeCharm,
  decodeCharm,
  charmLink,
  charmInFragment,
  charmInText,
  charmUnlocked,
  newTag,
  noCharms,
  receiveCharm,
  loadCharms,
  saveCharms,
  pickedColor,
  keepOwn,
} from '../src/logic/charms.js';

const PINK = { color: 'ff5d8f', tag: 'k3x9q2' };
const BLUE = { color: '3fa9f5', tag: 'b7m2p4' };
// base64url with no padding, from the text the spec gives.
const code = (text) => Buffer.from(text).toString('base64url');
// The n-th of many different friends' eggs.
const friend = (n) => ({ color: (0x100000 + n * 4099).toString(16).slice(-6), tag: 'f' + String(n).padStart(5, '0') });

describe('the Charm link (spec 8.11)', () => {
  test('the spec\'s example: 1.egg.ff5d8f.k3x9q2 travels as MS5lZ2cuZmY1ZDhmLmszeDlxMg, on the Charm page, marked from=charm', () => {
    assert.equal(encodeCharm(PINK), 'MS5lZ2cuZmY1ZDhmLmszeDlxMg');
    assert.deepEqual(decodeCharm('MS5lZ2cuZmY1ZDhmLmszeDlxMg'), PINK);
    assert.equal(charmLink(PINK), 'https://djspoons.github.io/snakes/game/charm/egg/?from=charm#c=MS5lZ2cuZmY1ZDhmLmszeDlxMg');
  });

  test('any egg round-trips, base64url with no padding', () => {
    for (const egg of [PINK, { color: '000000', tag: '000000' }, { color: 'ffffff', tag: 'zzzzzz' }, friend(7), { color: 'fbff3e', tag: '9a0b1c' }]) {
      const c = encodeCharm(egg);
      assert.match(c, /^[A-Za-z0-9_-]+$/);
      assert.equal(c, code(`1.egg.${egg.color}.${egg.tag}`));
      assert.deepEqual(decodeCharm(c), egg);
    }
  });

  const REFUSED = {
    'not base64url': '!!not-a-code!!',
    'base64 with padding': Buffer.from('1.egg.ff5d8f.k3x9q2').toString('base64') + '=',
    empty: '',
    'plain text, not encoded': '1.egg.ff5d8f.k3x9q2',
    'format 0, older than any': code('0.egg.ff5d8f.k3x9q2'),
    'no kind': code('1..ff5d8f.k3x9q2'),
    'color in capitals': code('1.egg.FF5D8F.k3x9q2'),
    'color too short': code('1.egg.ff5d8.k3x9q2'),
    'color not hex': code('1.egg.ff5d8g.k3x9q2'),
    'tag too long': code('1.egg.ff5d8f.k3x9q22'),
    'tag in capitals': code('1.egg.ff5d8f.K3X9Q2'),
    'tag with a symbol': code('1.egg.ff5d8f.k3x-q2'),
    'a part too many': code('1.egg.ff5d8f.k3x9q2.x'),
    'a part missing': code('1.egg.ff5d8f'),
  };
  for (const [what, c] of Object.entries(REFUSED)) {
    test(`a code the game can't read is refused: ${what}`, () => {
      assert.equal(decodeCharm(c), null);
      assert.deepEqual(charmInFragment('#c=' + c), { bad: true });
    });
  }

  // Shaped like a Charm link, `<format>.<kind>…`, but past what this version reads: a newer Snakes may read it.
  const NEWER = {
    'a later format': code('2.egg.ff5d8f.k3x9q2'),
    'a later format, laid out another way': code('7.egg'),
    'an unknown kind': code('1.hat.ff5d8f.k3x9q2'),
    'an unknown kind with other parts': code('1.hat.big.ff5d8f.k3x9q2'),
  };
  for (const [what, c] of Object.entries(NEWER)) {
    test(`a Charm for a newer Snakes is told apart from a broken one, keeping its code: ${what}`, () => {
      assert.equal(decodeCharm(c), null);
      assert.deepEqual(charmInFragment('#c=' + c), { newer: true, code: c });
      assert.deepEqual(charmInText(`${CHARM_PAGE}?from=charm#c=${c}`), { newer: true, code: c });
    });
  }

  test('Paste: in a message with links it can\'t read, one for a newer Snakes counts over a broken one, and an egg over both', () => {
    const newer = `${CHARM_PAGE}?from=charm#c=${NEWER['an unknown kind']}`;
    const broken = charmLink(PINK).replace(/c=.*/, 'c=xyz');
    assert.deepEqual(charmInText(`${broken} ${newer}`), { newer: true, code: NEWER['an unknown kind'] });
    assert.deepEqual(charmInText(`${newer} ${broken}`), { newer: true, code: NEWER['an unknown kind'] });
    assert.deepEqual(charmInText(`${newer} ${charmLink(PINK)}`), { egg: PINK });
  });

  test('a fragment with no Charm in it is no Charm link at all, not a bad one', () => {
    for (const hash of ['', '#', '#f=link', '#x=1&y=2']) assert.equal(charmInFragment(hash), null, hash);
    assert.deepEqual(charmInFragment('#c=' + encodeCharm(PINK)), { egg: PINK });
  });

  test('Paste: a pasted Charm link gives its egg; a broken one does not work; text with none says there is none', () => {
    assert.deepEqual(charmInText(charmLink(PINK)), { egg: PINK });
    assert.deepEqual(charmInText(`  ${charmLink(PINK)}\n`), { egg: PINK }, 'spaces around it are fine');
    assert.deepEqual(charmInText(charmLink(PINK).replace(/c=.*/, 'c=xyz')), { bad: true }, 'a Charm link that does not decode');
    for (const text of ['', 'hello', 'https://djspoons.github.io/snakes/game/?from=share', null]) {
      assert.deepEqual(charmInText(text), { none: true }, String(text));
    }
  });

  test('Paste: a Charm link inside a longer message still works, whatever comes before or after it', () => {
    const link = charmLink(PINK);
    for (const text of [
      `Look what I made! ${link}`,
      `Hi!\n\nI sent you a Snake egg!\n${link}\n\nSent from my iPad`,
      `(${link})`,
      `${link}.`,
      `Here:${link} have fun`,
      `https://djspoons.github.io/snakes/game/?from=share and ${link}`,
    ]) {
      assert.deepEqual(charmInText(text), { egg: PINK }, text);
    }
    assert.deepEqual(charmInText(`${charmLink(BLUE)} ${link}`), { egg: BLUE }, 'with two, the first');
    assert.deepEqual(charmInText(`Hi! ${link.replace(/c=.*/, 'c=xyz')} bye`), { bad: true }, 'a broken one in a message');
    assert.deepEqual(charmInText(`${link.replace(/c=.*/, 'c=xyz')} ${link}`), { egg: PINK }, 'a broken one before a good one is passed over');
    assert.deepEqual(charmInText('I sent you a Snake egg! https://djspoons.github.io/snakes/'), { none: true }, 'no Charm in it');
  });

  test('a fresh tag is six characters from a–z and 0–9, and the generator\'s whole range stays in them', () => {
    for (const r of [0, 0.5, 0.999999]) assert.match(newTag(() => r), /^[a-z0-9]{6}$/);
    assert.equal(newTag(() => 0), 'aaaaaa');
    assert.equal(newTag(() => 0.999999), '999999');
    const seen = new Set(Array.from({ length: 50 }, () => newTag()));
    assert.ok(seen.size > 45, 'Math.random tags differ');
  });
});

describe('unlocking (spec 8.11)', () => {
  test('follows the Best: not below CHARM_UNLOCK_BEST, and from it on', () => {
    assert.equal(charmUnlocked(0), false);
    assert.equal(charmUnlocked(CHARM_UNLOCK_BEST - 1), false);
    assert.equal(charmUnlocked(CHARM_UNLOCK_BEST), true);
    assert.equal(charmUnlocked(CHARM_UNLOCK_BEST * 10), true);
  });
});

describe('making your own egg (spec 8.11)', () => {
  test('the picker: the hue itself in the middle of the lower strip, darker to its left and lighter to its right', () => {
    assert.equal(pickedColor(0, 0.5), 'ee2b2b'); // red, at saturation 85% and lightness 55%
    assert.equal(pickedColor(120, 0.5), '2bee2b'); // green
    assert.match(pickedColor(217, 0.31), /^[0-9a-f]{6}$/);
    assert.equal(pickedColor(0, 1), 'ffffff');
    const darkest = pickedColor(0, 0);
    assert.notEqual(darkest, '000000', 'the darkest end stops short of black, so the patches still show');
    assert.equal(pickedColor(360, 0.5), pickedColor(0, 0.5), 'the hue strip runs round to where it started');
  });

  test('keeping a color gives the egg a fresh tag, and its link round-trips', () => {
    const charms = keepOwn({ own: null, received: [PINK] }, '4cc9f0');
    assert.equal(charms.own.color, '4cc9f0');
    assert.match(charms.own.tag, /^[a-z0-9]{6}$/);
    assert.deepEqual(charms.received, [PINK], 'friends\' eggs stay');
    assert.deepEqual(charmInText(charmLink(charms.own)), { egg: charms.own });
  });

  test('the fresh tag is never one a friend\'s egg on the shelf already has', () => {
    // Random numbers that roll PINK's tag first, then aaaaaa.
    const rolls = [...'k3x9q2aaaaaa'].map((ch) => ('abcdefghijklmnopqrstuvwxyz0123456789'.indexOf(ch) + 0.5) / 36);
    let i = 0;
    const charms = keepOwn({ own: null, received: [PINK] }, '4cc9f0', () => rolls[i++]);
    assert.equal(charms.own.tag, 'aaaaaa');
  });

  test('one egg: once kept, its color is fixed', () => {
    const mine = { color: '4cc9f0', tag: 'm1n3e0' };
    const charms = { own: mine, received: [] };
    assert.equal(keepOwn(charms, 'ff0000'), charms);
  });
});

describe('receiving (spec 8.11)', () => {
  test('a new egg goes at the end of the shelf, oldest first', () => {
    let c = noCharms();
    for (const n of [1, 2, 3]) {
      const r = receiveCharm(c, friend(n));
      assert.equal(r.result, 'new');
      c = r.charms;
    }
    assert.deepEqual(c.received, [friend(1), friend(2), friend(3)]);
  });

  test('the same tag again changes nothing, whatever color it comes in', () => {
    const c = receiveCharm(noCharms(), PINK).charms;
    for (const egg of [PINK, { ...PINK, color: '00ff00' }]) {
      const r = receiveCharm(c, egg);
      assert.equal(r.result, 'again');
      assert.deepEqual(r.charms, c);
    }
  });

  test('your own egg coming back is ignored', () => {
    const c = { own: PINK, received: [friend(1)] };
    const r = receiveCharm(c, PINK);
    assert.equal(r.result, 'own');
    assert.deepEqual(r.charms, { own: PINK, received: [friend(1)] });
  });

  test('past CHARM_SHELF_MAX friends\' eggs, the oldest goes', () => {
    let c = noCharms();
    for (let n = 0; n < CHARM_SHELF_MAX; n++) c = receiveCharm(c, friend(n)).charms;
    assert.equal(c.received.length, CHARM_SHELF_MAX);
    const r = receiveCharm(c, friend(CHARM_SHELF_MAX));
    assert.equal(r.result, 'new');
    assert.equal(r.charms.received.length, CHARM_SHELF_MAX);
    assert.deepEqual(r.charms.received[0], friend(1), 'the oldest went');
    assert.deepEqual(r.charms.received.at(-1), friend(CHARM_SHELF_MAX), 'the newest is last');
    assert.equal(receiveCharm(r.charms, friend(0)).result, 'new', 'the egg that went can come again');
  });

  test('the value passed in is left alone', () => {
    const c = noCharms();
    receiveCharm(c, PINK);
    assert.deepEqual(c, noCharms());
  });
});

// A localStorage stand-in that counts writes.
function store(initial) {
  const m = new Map();
  if (initial !== undefined) m.set(CHARMS_KEY, initial);
  return {
    m,
    writes: 0,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      this.writes++;
      m.set(k, String(v));
    },
  };
}

describe('what\'s kept (spec 8.11)', () => {
  test('saved under snakes.charms as {"format": 1, "own", "received"} and read back', () => {
    assert.equal(CHARMS_KEY, 'snakes.charms');
    const s = store();
    assert.deepEqual(loadCharms(s), { own: null, received: [], unseen: [], known: true });
    const charms = { own: null, received: [PINK, friend(1)] };
    assert.equal(saveCharms(s, charms), true);
    assert.deepEqual(JSON.parse(s.m.get('snakes.charms')), { format: 1, own: null, received: [PINK, friend(1)] });
    assert.deepEqual(loadCharms(s), { ...charms, unseen: [], known: true });
    assert.equal(saveCharms(s, { own: friend(9), received: [] }), true);
    assert.deepEqual(loadCharms(s), { own: friend(9), received: [], unseen: [], known: true });
  });

  test('a save from before American spelling, with each egg\'s "colour", reads the same, and is saved back with "color"', () => {
    const old = (e) => ({ colour: e.color, tag: e.tag });
    const s = store(JSON.stringify({ format: 1, own: old(friend(9)), received: [old(PINK), old(friend(1))], unseen: [PINK.tag] }));
    const charms = loadCharms(s);
    assert.deepEqual(charms, { own: friend(9), received: [PINK, friend(1)], unseen: [PINK.tag], known: true });
    assert.equal(saveCharms(s, charms), true);
    assert.deepEqual(JSON.parse(s.m.get(CHARMS_KEY)), { format: 1, own: friend(9), received: [PINK, friend(1)], unseen: [PINK.tag] });
  });

  test('eggs a tab saved that the app hasn\'t shown yet are kept as unseen, by tag, and only while on the shelf', () => {
    const s = store();
    assert.equal(saveCharms(s, { own: null, received: [PINK, friend(1)], unseen: [PINK.tag, 'gone00'] }), true);
    assert.deepEqual(JSON.parse(s.m.get(CHARMS_KEY)), { format: 1, own: null, received: [PINK, friend(1)], unseen: [PINK.tag] }, 'a tag not on the shelf is dropped');
    assert.deepEqual(loadCharms(s).unseen, [PINK.tag]);
    saveCharms(s, { ...loadCharms(s), unseen: [] });
    assert.deepEqual(JSON.parse(s.m.get(CHARMS_KEY)), { format: 1, own: null, received: [PINK, friend(1)] }, 'with none unseen, it is left out');
    const older = store(JSON.stringify({ format: 1, own: null, received: [PINK], unseen: 'x' }));
    assert.deepEqual(loadCharms(older), { own: null, received: [PINK], unseen: [], known: true }, 'an unseen that isn\'t a list reads as none');
  });

  const UNREADABLE = {
    'missing format': JSON.stringify({ own: null, received: [] }),
    'an unknown format': JSON.stringify({ format: 2, own: null, received: [], extra: 1 }),
    'received not a list': JSON.stringify({ format: 1, own: null, received: {} }),
    'a received egg with a bad color': JSON.stringify({ format: 1, own: null, received: [{ color: 'red', tag: 'k3x9q2' }] }),
    'a bad own egg': JSON.stringify({ format: 1, own: { color: 'ff5d8f' }, received: [] }),
    'a color and tag that are numbers': JSON.stringify({ format: 1, own: null, received: [{ color: 123456, tag: 123456 }] }),
    'not JSON': '{format: 1,',
    'JSON null': 'null',
  };
  for (const [what, raw] of Object.entries(UNREADABLE)) {
    test(`an unreadable value (${what}) shows as no Charms and is left untouched`, () => {
      const s = store(raw);
      assert.deepEqual(loadCharms(s), { own: null, received: [], unseen: [], known: false });
      assert.equal(saveCharms(s, { own: null, received: [PINK] }), false);
      assert.equal(s.writes, 0);
      assert.equal(s.m.get(CHARMS_KEY), raw);
    });
  }

  test('storage that throws: no Charms, nothing saved, no error', () => {
    const reads = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('no'); } };
    assert.deepEqual(loadCharms(reads), { own: null, received: [], unseen: [], known: false });
    assert.equal(saveCharms(reads, { own: null, received: [PINK] }), false);
    const writes = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
    assert.equal(saveCharms(writes, { own: null, received: [PINK] }), false);
  });
});
