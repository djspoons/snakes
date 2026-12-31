// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The screens (DOM over the canvas, spec sections 8.4 to 8.11): the title screen, its About card and its install steps
// card, its shelf of Charms and their cards, the top strip, the middle of the screen (Round start, pause, the card for a
// clear or a Special Round's end, the "life lost" card), the end screen and the version corner.

import { playDemos } from './steer-demo.js';
import { SYM, KIND_WORD } from './symbols.js';
import { lengthGained } from '../logic/game.js';
import { pickedColor } from '../logic/charms.js';
import { INSTALL, INSTALL_WHY, INSTALL_WHY_EGG, INSTALL_DONE } from './install.js';
import { eggSvg, nestSvg } from './egg.js';
import { WHATS_NEW } from './changes.js';

const $ = (sel) => document.querySelector(sel);
const icon = (name, extra = '') => `<div class="icon ${extra}">${SYM[name]}</div>`;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
// The shortest the top strip's bar may be in the row: shorter, a kid can't see it fill (design.md, issue 125).
const STRIP_BAR_MIN = 60;

// When the iPad asks for reduced motion, things go straight to where they end up (docs/design.md, Motion; issue 295):
// no number flies, no sparkles burst, and the CSS stops every animation and transition.
const stillMq = matchMedia('(prefers-reduced-motion: reduce)');

// Counts an element's number up from `from` to `to` over `ms`.
function countUp(el, from, to, ms, prefix = '') {
  const t0 = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = prefix + fmt(from + (to - from) * (1 - (1 - k) * (1 - k)));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// A number flying from one element to another (into the Score, the crown or the strip's Lives). to: the target's
// position, as getBoundingClientRect gives it; opts.scale and opts.opacity: how it lands. Removed after `ms`, then done().
function fly(text, from, to, { scale = 0.8, opacity = 1, ms = 700, done = () => {} } = {}) {
  if (stillMq.matches) return void setTimeout(done, ms); // nothing flies; what it lands on changes at the same moment
  const fl = document.createElement('div');
  fl.className = 'flyer';
  fl.textContent = text;
  fl.style.left = from.left + 'px';
  fl.style.top = from.top + 'px';
  document.body.appendChild(fl);
  requestAnimationFrame(() => {
    fl.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${scale})`;
    fl.style.opacity = opacity;
  });
  setTimeout(() => {
    fl.remove();
    done();
  }, ms);
}

// Sparkles bursting out of an element's middle (a new Best in the crown, a Life landing in the strip).
function sparkle(el, n = 16, reach = 50) {
  if (stillMq.matches) return;
  const c = el.getBoundingClientRect();
  for (let k = 0; k < n; k++) {
    const s = document.createElement('div');
    s.className = 'spark';
    s.style.left = c.left + c.width / 2 + 'px';
    s.style.top = c.top + c.height / 2 + 'px';
    document.body.appendChild(s);
    const a = (k / n) * Math.PI * 2;
    const d = reach + Math.random() * reach;
    requestAnimationFrame(() => {
      s.style.transform = `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px)`;
      s.style.opacity = 0;
    });
    setTimeout(() => s.remove(), 900);
  }
}

// Replays a CSS animation class on an element.
function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// The failed Round's progress bar ("so close"), with a clock after a time out: on the end screen and the "life lost" card.
function barHtml({ start, goal, length, timeout }) {
  const f = Math.max(0, Math.min(1, (length - start) / (goal - start)));
  // The Goal Length is a number at the bar's end, with no symbol: the flag means Round and nothing else (design.md).
  return `${timeout ? icon('clock') : ''}<div class="track"><div class="fillx" style="width:${(f * 100).toFixed(1)}%"></div></div><div class="goal">${goal}</div>`;
}

// The crown row (crown, the Best, "Best", flag and its Round), on the end screen and the title screen.
const bestHtml = (b) =>
  `${icon('crown', 'crown')}<div class="num">${b.score ? fmt(b.score) : '–'}</div><div class="word">Best</div>` +
  (b.score ? `<div class="of">${icon('flag', 'flag')}<span>${b.round}</span></div>` : '');

// The slot in a browser tab that can install the game (issue 142): what installing gives, and the button.
const installHtml = (guide) =>
  `<div class="t-install"><div class="why">${icon('crown')}<span>${INSTALL_WHY}</span></div>` +
  `<button class="t-add">${SYM.addHome}<span>${INSTALL[guide].button}</span></button></div>`;

// The short lines that fade over the title screen (spec 8.11).
const CHARM_NOTES = {
  bad: 'That Charm link didn’t work',
  none: 'No link to paste. Go back to the message and tap it again.',
  own: 'That’s your own egg!',
  copied: 'Link copied',
  getting: 'Getting the newest Snakes…', // a Charm link for a newer Snakes, while the game looks for one (spec 8.11)
  newer: 'This needs a newer Snakes. Connect to the internet and try again.',
};
const UNLOCK_EGG = 'e8dcc0'; // the pale egg on the unlock ribbon

// The unlock ribbon (spec 8.11): a gold banner under the Best, as wide as it, with a pale egg, "You've unlocked an
// egg!" and a "Claim it!" chip; sparkles round it until it's first tapped. The whole ribbon is the button.
const unlockRibbon = (sparkle) =>
  `<button class="t-unlock${sparkle ? ' sparkle' : ''}"><span class="rb">${eggSvg(UNLOCK_EGG)}` +
  `<span class="tx"><span class="t1">You’ve unlocked<br>an egg!</span><span class="chip">Claim it!</span></span></span></button>`;
const NOTE_SHOWN = 2600; // ms before it starts to fade
const NOTE_FADE = 600; // ms it takes to fade

// Each egg wobbles at its own moment and pace, the same each time for the same egg: from its tag.
// A well-mixed hash (FNV-1a, then a final avalanche), so tags a character apart get unrelated moments: a plain
// running hash made neighboring eggs wobble one after another, like a wave down the row.
function wobbleStyle(tag) {
  let h = 0x811c9dc5;
  for (const ch of tag) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  const pace = 4 + (h % 41) / 10; // 4 to 8 s between wobbles
  const at = ((h >>> 8) % 1000) / 1000; // where in its pace it starts
  return `--wob:${pace.toFixed(1)}s;--wob-at:${(-at * pace).toFixed(2)}s`;
}
const wobblingEgg = (egg, style = '') => eggSvg(egg.color, 'egg wob').replace('<svg ', `<svg style="${wobbleStyle(egg.tag)}${style}" `);

// The words and picture of the buttons that show in more than one place (docs/design.md, Buttons).
const KEEP_PLAYING = `${SYM.play}<span>Keep playing</span>`;
const EXIT = `${SYM.exit}<span>Exit</span>`;
const CLOSE = `${SYM.close}<span>Close</span>`;
const SAVE = `${SYM.check}<span>Save</span>`;
const ADD_EGG = `${SYM.check}<span>Add egg</span>`;
const EXIT_SETTLE = 400; // ms

export function createScreens({
  version,
  preview = null,
  onPlay,
  onShare,
  onInstall,
  onSteering = () => {},
  onPause,
  onResume,
  onExit,
  onPaste = () => {},
  onPasteText = () => {},
  onCopyCharm = () => {},
  onArrived = () => {},
  onUnlock = () => {},
  onKeepColor = () => {},
  onShareCharm = () => {},
}) {
  const strip = $('#strip');
  const badge = $('#badge');
  const lives = $('#lives');
  const livesNum = lives.querySelector('.n');
  lives.insertAdjacentHTML('afterbegin', SYM.life);
  const track = $('#track');
  const fill = $('#fill');
  const goal = $('#goal');
  const grown = $('#grown');
  const clock = $('#clock');
  const clockNum = clock.querySelector('span');
  // The top strip gives way on a narrow screen (design.md, "During a Round"; issue 125): first its gaps close from 12px
  // to 6px and its ends from 10px to 6px ('tight'), then the bar and its Goal number leave the row for a second line
  // under it ('two'). A Special Round's "+N" moves the same way, though it fits in the row down to the smallest phone.
  // Widths come from layout, not from what's drawn, so a pop or the Round badge's arrival (which scale things) never
  // counts.
  const fitStrip = () => {
    if (strip.hidden || !cur) return;
    strip.classList.remove('tight', 'two');
    const cs = getComputedStyle(strip); // live: it follows the classes
    const room = () => strip.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const text = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect().width;
    };
    const progress = cur.special ? text(grown) : STRIP_BAR_MIN + goal.offsetWidth + parseFloat(getComputedStyle(goal).marginLeft);
    const rest = [badge, lives, clock].filter((e) => !e.hidden).map((e) => e.offsetWidth);
    const need = (gap) => [...rest, pauseBtn.offsetWidth, progress].reduce((a, b) => a + b, 0) + gap * (rest.length + 1);
    if (need(parseFloat(cs.columnGap)) <= room()) return;
    strip.classList.add('tight');
    if (need(parseFloat(cs.columnGap)) <= room()) return;
    strip.classList.add('two');
  };
  new ResizeObserver(fitStrip).observe(strip);
  const center = $('#center');
  // The cards after a Round sit centered under the top strip (index.html, .cel-wrap): tell them how tall it is, one
  // line or two (it's fixed for the whole Round, so once as the card shows is enough).
  const underStrip = () => center.style.setProperty('--strip', `${strip.offsetHeight}px`);
  const hand = $('#hand');
  const hand2 = $('#hand2');
  const key = $('#key');
  const stick = $('#stick');
  // The drawn demos at the Round start (spec 8.5): Round 1's hand, and Round 2's Boost, where a second hand holds while
  // the first drags. For a mouse or trackpad, an arrow pointer drags, and the Space key is held down. hands(null) hides
  // them all. joystick: the hand (or pointer) pushes a joystick, away from the Snake, instead of dragging near the head.
  const hands = (c, { mouse = false, joystick = false } = {}) => {
    const boost = c?.n === 2;
    hand.hidden = !((c?.firstOfGame && c.n === 1) || boost);
    if (!hand.hidden && hand.classList.contains('mouse') !== mouse) {
      hand.classList.toggle('mouse', mouse);
      hand.innerHTML = mouse ? SYM.arrow : SYM.hand;
    }
    hand.classList.toggle('joystick', joystick);
    stick.hidden = hand.hidden || !joystick;
    hand2.hidden = !boost || mouse;
    key.hidden = !boost || !mouse;
  };
  const dim = $('#dim');
  const fade = $('#fade');
  const end = $('#end');
  const endExit = end.querySelector('.pbtn');
  const exitCard = $('#exit');
  const pauseBtn = $('#pausebtn');
  // The strip's last place keeps its button for the whole Round, so nothing in the strip moves (design.md, issue 125):
  // ⏸ while a Round can be paused, ▶ while paused (it keeps playing), and an empty place while the Round is over.
  pauseBtn.innerHTML = SYM.pause;
  pauseBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (pauseMode === 'play') onResume();
    else if (pauseMode === 'pause') onPause();
  });
  let pauseMode = null;
  hand.innerHTML = SYM.hand;
  hand2.innerHTML = SYM.hand;
  endExit.innerHTML = EXIT;
  // The version corner (spec 10): `v7`, or `v7 (update to v8 available)`. It shows only at the start of a
  // Game (its first Round, until the first touch), while paused and on the end screen. A Preview Build (spec 14)
  // names its pull request first: `PR 42 v3`.
  const versionEl = $('#version');
  const running = (preview === null ? '' : `PR ${preview} `) + `v${version}`;
  versionEl.textContent = running;
  const versionWhy = { title: false, intro: false, pause: false, end: false };
  const showVersion = (why, on) => {
    versionWhy[why] = on;
    versionEl.hidden = !Object.values(versionWhy).some(Boolean);
  };
  showVersion('intro', false);

  // The title screen (spec 8.10) and its About card. Its buttons act on a new tap; a touch anywhere else on it does
  // nothing, and never reaches the Arena.
  const title = $('#title');
  const slot = title.querySelector('.t-slot');
  const note = title.querySelector('.t-note');
  const about = $('#about');
  const settings = $('#settings');
  const install = $('#install');
  const shelfEl = title.querySelector('.t-shelf');
  const toast = title.querySelector('.t-toast');
  const charmCard = $('#charm');
  const pasteBox = $('#pastebox');
  const unlockCard = $('#unlock');
  const pasteText = pasteBox.querySelector('textarea');
  let toastTimers = [];
  const pasteEl = $('#t-paste');
  pasteEl.querySelector('button').innerHTML = SYM.paste;
  // Each card's buttons (docs/design.md, Cards): Close leaves it as it was; the green one names the change.
  for (const b of document.querySelectorAll('dialog .c-acts .c-close')) b.innerHTML = CLOSE;
  charmCard.querySelector('.c-keep').innerHTML = ADD_EGG;
  pasteBox.querySelector('.c-keep').innerHTML = ADD_EGG;
  $('#settings .c-keep').innerHTML = SAVE;
  charmCard.querySelector('.c-copy').innerHTML = `${SYM.copy}<span>Copy egg link</span>`;
  charmCard.querySelector('.c-back').innerHTML = `${SYM.addHome}<span>Get Snakes</span>`;
  unlockCard.querySelector('.u-share').innerHTML = `${SYM.share}<span>Share</span>`;
  unlockCard.querySelector('.u-pickbtn').innerHTML = `${SYM.brush}<span>Pick</span>`;
  unlockCard.querySelector('.u-back').innerHTML = `${SYM.again}<span>Pick again</span>`;
  unlockCard.querySelector('.u-keep').innerHTML = `${SYM.check}<span>Keep</span>`;
  const charmPics = charmCard.querySelectorAll('.c-then .k');
  charmPics[0].innerHTML = SYM.snakesIcon;
  charmPics[1].innerHTML = SYM.paste;
  const byHand = charmCard.querySelector('.c-byhand');
  title.querySelector('.t-share button').innerHTML = SYM.share;
  title.querySelector('.t-play button').innerHTML = `${SYM.play}<span>Play</span>`;
  title.querySelector('#t-about button').innerHTML = SYM.about;
  title.querySelector('#t-settings button').innerHTML = SYM.settings;
  // What's new on the About card: the newest three changes Players can see (changes.js), as plain text.
  about.querySelector('.news').replaceChildren(...WHATS_NEW.map((line) => Object.assign(document.createElement('li'), { textContent: line })));
  let titleOut = null; // the timer that hides the title screen once it has faded
  let noteOut = null;
  title.addEventListener('pointerdown', (e) => e.stopPropagation());
  // Clicks, not pointerdowns: the iPad opens the Share sheet only from a completed tap, and VoiceOver and the keyboard
  // press a button with a click.
  title.querySelector('.t-play button').addEventListener('click', () => {
    if (!title.classList.contains('out')) onPlay();
  });
  title.querySelector('.t-share button').addEventListener('click', () => onShare());
  title.querySelector('#t-about button').addEventListener('click', () => {
    if (!title.classList.contains('out')) about.showModal();
  });
  // The settings card (spec 8.12): a tap on a steering checks it, and Save keeps the checked one. It opens showing the
  // steering in use. Save is its only way out: Escape does the same, and a tap outside it does nothing.
  const steerings = [...settings.querySelectorAll('.s-pick')];
  const demos = settings.querySelectorAll('canvas');
  let steeringInUse = null;
  const check = (steering) => {
    for (const b of steerings) b.setAttribute('aria-pressed', String(b.dataset.steering === steering));
  };
  const checked = () => steerings.find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.steering ?? steeringInUse;
  const openSettings = () => {
    if (settings.open) return;
    check(steeringInUse);
    settings.showModal();
    playDemos(demos, () => settings.open);
  };
  const saveSettings = () => {
    settings.close();
    onSteering(checked());
  };
  title.querySelector('#t-settings button').addEventListener('click', () => {
    if (!title.classList.contains('out')) openSettings();
  });
  for (const b of steerings) b.addEventListener('click', () => check(b.dataset.steering));
  settings.querySelector('.c-keep').addEventListener('click', saveSettings);
  settings.addEventListener('cancel', (e) => {
    e.preventDefault();
    saveSettings();
  });
  // The slot's install button (it's drawn again with each title screen, so listen on the slot).
  // The unlock ribbon under the Best (spec 8.11) is drawn there too.
  let unlockTapped = false; // the ribbon sparkles until it's first tapped (this launch)
  slot.addEventListener('click', (e) => {
    if (title.classList.contains('out')) return;
    if (e.target.closest('.t-add')) onInstall();
    const ribbon = e.target.closest('.t-unlock');
    if (ribbon) {
      unlockTapped = true;
      ribbon.classList.remove('sparkle');
      onUnlock();
    }
  });
  for (const card of [about, settings, install, charmCard, pasteBox, unlockCard]) {
    card.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.addEventListener('click', (e) => {
      // "Keep this color?" asks before something that can't be undone: a tap outside goes back a step, to the colors
      // (docs/design.md, Are you sure?).
      if (card === unlockCard && card.classList.contains('sure')) {
        if (e.target === card) pickAgain();
        return;
      }
      // Close, or a tap outside the card. A card with only one button closes only by it: Settings by Save, and a friend's
      // egg arriving in the Home Screen app by Add egg. The egg page in a tab never closes.
      if (e.target.closest('.c-close')) return card.close();
      if (card === settings || (card === charmCard && (!card.classList.contains('tab') || card.classList.contains('page')))) return;
      if (e.target === card) card.close();
    });
  }
  // Keys pressed on the title screen and the cards are theirs: Space presses the focused button there, not Boost
  // (src/app/input.js cancels Space and Shift on the window).
  for (const el of [title, about, settings, install, charmCard, pasteBox, unlockCard]) el.addEventListener('keydown', (e) => e.stopPropagation());
  const closeAbout = () => {
    for (const card of [about, settings, install, charmCard, pasteBox, unlockCard]) if (card.open) card.close();
  };

  // Charms (spec 8.11). The paste button reads the clipboard (main.js); the paste box is its fallback.
  pasteEl.querySelector('button').addEventListener('click', () => {
    if (!title.classList.contains('out')) onPaste();
  });
  // Add egg: the pasted egg goes straight onto the shelf, with no card asking again.
  pasteBox.querySelector('.c-keep').addEventListener('click', () => {
    const text = pasteText.value;
    pasteBox.close();
    onPasteText(text);
  });
  // A friend's egg arriving: Add egg (or Escape) puts it on the shelf; in a tab, "Copy egg link" and the way to get Snakes.
  charmCard.querySelector('.c-keep').addEventListener('click', () => charmCard.close());
  charmCard.addEventListener('close', () => {
    if (!charmCard.classList.contains('tab')) onArrived();
  });
  // The egg page stays put under the install steps; a closable card makes way for them.
  charmCard.addEventListener('cancel', (e) => {
    if (charmCard.classList.contains('page')) e.preventDefault(); // Escape doesn't close the egg page
  });
  const getSnakes = () => {
    if (!charmCard.classList.contains('page')) charmCard.close();
    onInstall();
  };
  charmCard.querySelector('.c-add').addEventListener('click', getSnakes);
  charmCard.querySelector('.c-back').addEventListener('click', getSnakes);
  charmCard.querySelector('.c-copy').addEventListener('click', () => onCopyCharm());
  byHand.querySelector('textarea').addEventListener('focus', (e) => e.target.select());
  // The unlock card: the picker, then "Keep this color?", then "Your egg!" (spec 8.11, Picking the color). Closing it
  // before Keep keeps nothing. The color lives here until Keep hands it to main.js.
  // The picker opens on a random hue at its middle lightness, so the egg starts in a color the sliders show and Pick
  // works straight away.
  const freshPick = (random = Math.random) => ({ hue: Math.floor(random() * 360), light: 0.5 });
  let pick = { hue: 0, light: 0.5 }; // set afresh each time the card opens (no random draw here: it would shift the
  // seeded randomness that ?screen= and the screen pictures rely on)
  const unlockEgg = unlockCard.querySelector('.c-egg');
  const unlockStage = (stage, head) => {
    for (const st of ['pick', 'sure', 'done']) unlockCard.classList.toggle(st, st === stage);
    unlockCard.querySelector('h2').textContent = head;
    unlockCard.querySelector('.u-copied').hidden = true;
  };
  const drawPick = () => {
    const color = pickedColor(pick.hue, pick.light);
    unlockEgg.innerHTML = eggSvg(color);
    const [hk, lk] = unlockCard.querySelectorAll('.u-knob');
    const lightStrip = unlockCard.querySelector('.u-light');
    lightStrip.style.setProperty('--mid', '#' + pickedColor(pick.hue, 0.5));
    lightStrip.style.setProperty('--dark', '#' + pickedColor(pick.hue, 0));
    unlockCard.querySelector('.u-hue').setAttribute('aria-valuenow', Math.round(pick.hue));
    lightStrip.setAttribute('aria-valuenow', Math.round(pick.light * 100));
    hk.style.left = `${(pick.hue / 360) * 100}%`;
    lk.style.left = `${pick.light * 100}%`;
    hk.style.background = '#' + pickedColor(pick.hue, 0.5);
    lk.style.background = '#' + color;
  };
  // A strip works by a tap or a drag: where the finger is along it sets the value. With a keyboard, the arrow keys
  // move it a step (Page Up and Down, a bigger one), Home and End to its ends.
  const slide = (el, set, get) => {
    el.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02, PageUp: 0.1, PageDown: -0.1 }[e.key];
      const to = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : step !== undefined ? get() + step : null;
      if (to === null) return;
      e.preventDefault();
      set(Math.max(0, Math.min(1, to)));
      drawPick();
    });
    const go = (e) => {
      const r = el.getBoundingClientRect();
      set(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
      drawPick();
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture?.(e.pointerId);
      go(e);
      el.onpointermove = go;
    });
    const stop = () => (el.onpointermove = null);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  };
  slide(unlockCard.querySelector('.u-hue'), (t) => (pick.hue = t * 359), () => pick.hue / 359);
  slide(unlockCard.querySelector('.u-light'), (t) => (pick.light = t), () => pick.light);
  const showSure = () => {
    unlockStage('sure', 'Keep this color?');
    unlockEgg.innerHTML = eggSvg(pickedColor(pick.hue, pick.light));
  };
  unlockCard.querySelector('.u-pickbtn').addEventListener('click', () => showSure());
  const pickAgain = () => {
    unlockStage('pick', 'You’ve unlocked an egg!');
    drawPick();
  };
  unlockCard.querySelector('.u-back').addEventListener('click', () => pickAgain());
  unlockCard.querySelector('.u-keep').addEventListener('click', () => onKeepColor(pickedColor(pick.hue, pick.light)));
  unlockCard.querySelector('.u-share').addEventListener('click', () => onShareCharm());
  // Escape does what a tap outside does: on "Keep this color?" it goes back to the colors; elsewhere it closes the card.
  unlockCard.addEventListener('cancel', (e) => {
    if (!unlockCard.classList.contains('sure')) return;
    e.preventDefault();
    pickAgain();
  });

  // Your own egg in its nest shares it.
  shelfEl.querySelector('.own').addEventListener('click', () => {
    if (!title.classList.contains('out')) onShareCharm();
  });

  // shelf: null for none (a browser tab, spec 8.10), or { own, received, unlock, paste }. unlock: the ribbon under the
  // Best, "You've unlocked an egg!", until a color is kept. The shelf shows only with an egg on it; paste shows the
  // paste button, with its hint while there's no egg on it.
  const drawShelf = (shelf) => {
    const own = shelf?.own ?? null;
    const unlock = own === null && !!shelf?.unlock;
    const received = shelf?.received ?? [];
    const on = own !== null || received.length > 0;
    pasteEl.hidden = !shelf?.paste;
    pasteEl.querySelector('.t-hint').hidden = on;
    title.classList.toggle('app', !!shelf);
    slot.querySelector('.t-unlock')?.remove();
    if (unlock) slot.insertAdjacentHTML('beforeend', unlockRibbon(!unlockTapped));
    slot.classList.toggle('unlocking', unlock);
    shelfEl.hidden = !on;
    if (!on) return;
    shelfEl.classList.toggle('has-own', own !== null);
    const ownEl = shelfEl.querySelector('.own');
    ownEl.hidden = own === null;
    ownEl.innerHTML = own ? wobblingEgg(own) + nestSvg() : '';
    const eggs = shelfEl.querySelector('.eggs');
    eggs.style.setProperty('--gaps', Math.max(1, received.length - 1));
    // Oldest first, so each newer egg is drawn in front of the one before.
    eggs.innerHTML = received.map((e, i) => wobblingEgg(e, `;--i:${i}`)).join('');
  };

  endExit.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (endExit.classList.contains('ready')) onExit();
  });
  end.addEventListener('pointerdown', (e) => e.stopPropagation());

  // "Exit this Game?" (spec 8.6), in the pause screen's place. A tap outside, or Escape, goes back to the pause screen.
  // Taps count once the card has been up for EXIT_SETTLE, so the second tap of a double tap on Exit does nothing.
  exitCard.querySelector('.exit').innerHTML = EXIT;
  exitCard.querySelector('.resume').innerHTML = KEEP_PLAYING;
  let exitSettle = null;
  function askExit() {
    if (exitCard.open) return;
    center.classList.add('asking');
    exitCard.classList.remove('ready');
    clearTimeout(exitSettle);
    exitSettle = setTimeout(() => exitCard.classList.add('ready'), EXIT_SETTLE);
    exitCard.showModal();
  }
  exitCard.addEventListener('close', () => center.classList.remove('asking'));
  exitCard.addEventListener('pointerdown', (e) => e.stopPropagation());
  exitCard.addEventListener('keydown', (e) => e.stopPropagation());
  exitCard.addEventListener('click', (e) => {
    if (!exitCard.classList.contains('ready')) return;
    if (e.target.closest('.exit')) onExit();
    else if (e.target.closest('.resume')) onResume();
    else if (e.target === exitCard) exitCard.close();
  });

  let shown = { fill: -1, grown: -1, secs: -1, hurry: null };
  let cur = null;

  function setCenter(html, cls = 'enter above') {
    center.innerHTML = html ? `<div class="big ${cls}">${html}</div>` : '';
    return center.firstElementChild;
  }

  return {
    // ---- the title screen. The slot shows at most one thing: best, the Best Score ({ score, round }), or else for a
    // browser tab that can install the game, guide (see install.js): what installing gives and the install button.
    // shelf: the shelf of Charms (spec 8.11), or null for none.
    showTitle({ best = null, guide = null, shelf = null } = {}) {
      clearTimeout(titleOut);
      slot.innerHTML = best ? `<div class="line e-best">${bestHtml(best)}</div>` : guide ? installHtml(guide) : '';
      drawShelf(shelf);
      note.hidden = true;
      closeAbout();
      document.body.classList.remove('egg-page');
      strip.hidden = true;
      title.classList.remove('out');
      title.inert = false;
      title.hidden = false;
      showVersion('title', true);
    },
    // The title screen fading out to take a new version (spec 10): nothing on it can be pressed meanwhile. false: back.
    titleInert(on) {
      title.inert = on;
      if (on && title.contains(document.activeElement)) document.activeElement.blur();
    },
    // Play: the title screen fades out over 0.32 s.
    hideTitle() {
      closeAbout();
      title.classList.add('out');
      // Nothing on it can be pressed while it fades, not even from the keyboard. The browser takes focus off an inert
      // element only at its next frame, so let it go now.
      title.inert = true;
      if (title.contains(document.activeElement)) document.activeElement.blur();
      showVersion('title', false);
      titleOut = setTimeout(() => (title.hidden = true), 320);
    },
    showSettings: openSettings,
    // The steering the settings card shows as chosen: 'finger' or 'joystick'.
    setSteering(steering) {
      steeringInUse = steering;
      check(steering);
    },
    showAbout() {
      if (!about.open) about.showModal();
    },
    // The install steps card for a guide (see install.js), over the title screen.
    // egg: from the egg page, so installing also saves the egg.
    showInstall(guide, { egg = false } = {}) {
      const g = INSTALL[guide];
      install.setAttribute('aria-label', g.title);
      install.querySelector('h2').textContent = g.title;
      install.querySelector('.why').textContent = egg ? INSTALL_WHY_EGG : INSTALL_WHY;
      install.querySelector('.steps').style.setProperty('--rows', Math.ceil(g.steps.length / 2)); // two columns, wider than tall
      install.querySelector('.steps').innerHTML = g.steps
        .map((s) =>
          s.sym
            ? `<li><div class="k${s.sym === 'snakesIcon' ? ' app' : ''}">${SYM[s.sym]}</div><div>${s.html}</div></li>`
            : `<li class="bare"><div>${s.html}</div></li>`,
        )
        .join('');
      if (!install.open) install.showModal();
    },
    // The browser's own prompt installed the game: the slot says what's left, opening it from the Home Screen.
    installed() {
      if (slot.querySelector('.t-install')) slot.innerHTML = `<div class="t-install"><div class="done">${INSTALL_DONE}</div></div>`;
    },
    // ---- Charms (spec 8.11)
    setShelf(shelf) {
      drawShelf(shelf);
    },
    // The unlock card, at the picker on a fresh random color.
    showUnlock() {
      pick = freshPick();
      unlockStage('pick', 'You’ve unlocked an egg!');
      drawPick();
      if (!unlockCard.open) unlockCard.showModal();
    },
    // For ?screen=: the picker with a color chosen, or "Keep this color?" for it.
    showUnlockPicked(hue, light, sure = false) {
      pick = { hue, light };
      drawPick();
      if (sure) showSure();
    },
    // After Keep: "Your egg!", wobbling, with Close and Share.
    showYourEgg(egg) {
      if (!unlockCard.open) unlockCard.showModal();
      unlockStage('done', 'Your egg!');
      unlockEgg.innerHTML = wobblingEgg(egg);
    },
    // Sharing your egg copied its link (where there's no Share sheet): on the "Your egg!" card, or over the title screen.
    charmLinkShared() {
      if (unlockCard.open) unlockCard.querySelector('.u-copied').hidden = false;
      else this.charmNote('copied');
    },
    // A friend's egg arriving. tab: false in the Home Screen app (only Add egg). In a browser tab, "Copy egg link", with guide
    // (see install.js) for adding Snakes to the Home Screen, or null where this browser can't. page: the egg page, where
    // this browser can install Snakes: the whole screen, with no title screen behind it and no Close. On Android, where a tab
    // means Snakes most likely isn't installed and the tab has already saved the egg for the app, it leads with adding
    // Snakes, and says the egg is waiting in the app.
    showArrival(egg, { tab = false, guide = null, page = false } = {}) {
      charmCard.classList.toggle('tab', tab);
      charmCard.classList.toggle('page', tab && page);
      document.body.classList.toggle('egg-page', tab && page);
      charmCard.classList.toggle('have', tab && guide !== 'android');
      charmCard.classList.toggle('noguide', !guide); // it says where Snakes can be added instead
      charmCard.classList.remove('copied');
      byHand.hidden = true;
      charmCard.querySelector('.c-egg').innerHTML = wobblingEgg(egg);
      if (guide) charmCard.querySelector('.c-add').innerHTML = `${SYM.addHome}<span>${INSTALL[guide].button}</span>`;
      if (!charmCard.open) charmCard.showModal();
    },
    // "Copy egg link" copied the link: the two pictures, Open Snakes → Tap Paste link (on a laptop, with no Snakes app,
    // where to open the link instead). Given the link instead, copying failed: it shows in a box to copy by hand.
    charmLinkCopied(byHandLink = null) {
      charmCard.classList.add('copied');
      byHand.hidden = byHandLink === null;
      if (byHandLink !== null) byHand.querySelector('textarea').value = byHandLink;
    },
    // Whether a card is open over the title screen (any dialog: About, Settings, the install steps, a Charm card, the paste box).
    cardOpen() {
      return document.querySelector('dialog[open]') !== null;
    },
    // Snakes came to the front: Paste link gives a quick wiggle (none when reduced motion is asked for, in the CSS).
    wigglePaste() {
      const b = pasteEl.querySelector('button');
      b.classList.remove('wiggle');
      void b.offsetWidth; // restart the animation
      b.classList.add('wiggle');
    },
    // Paste couldn't read the clipboard: a box to paste into by hand.
    showPasteBox() {
      pasteText.value = '';
      if (!pasteBox.open) pasteBox.showModal();
    },
    // A short line over the title screen for a few seconds, then it fades: one of CHARM_NOTES. stay: it stays until the
    // next line. null: none.
    charmNote(what, { stay = false } = {}) {
      toastTimers.forEach(clearTimeout);
      toastTimers = [];
      toast.hidden = what === null;
      if (what === null) return;
      toast.textContent = CHARM_NOTES[what];
      toast.classList.toggle('at-own', what === 'copied'); // only your own egg's link is copied over the title screen
      toast.classList.remove('fade');
      if (stay) return;
      toastTimers = [
        setTimeout(() => toast.classList.add('fade'), NOTE_SHOWN),
        setTimeout(() => (toast.hidden = true), NOTE_SHOWN + NOTE_FADE),
      ];
    },
    // Share copied the link (where there's no Share sheet): say so for a moment.
    linkCopied() {
      clearTimeout(noteOut);
      note.hidden = false;
      noteOut = setTimeout(() => (note.hidden = true), 1800);
    },

    // ---- top strip
    setRound(c) {
      cur = c;
      // No words in the strip (design.md, issue 125): the flag and the number, as on the Round start. A Special Round
      // shows its kind's symbol in the flag's place, as its Round start does.
      badge.innerHTML = `${c.special ? SYM[c.kind] : SYM.flag}<span>${c.n}</span>`;
      // A regular Round fills a bar toward the Goal; a Special Round has no Goal, so it counts the Length grown.
      track.hidden = goal.hidden = c.special;
      grown.hidden = !c.special;
      if (!c.special) goal.innerHTML = `<span>${c.r.goalLength}</span>`;
      goal.classList.remove('pop');
      clock.hidden = !c.limit;
      clock.classList.remove('hurry');
      shown = { fill: -1, grown: -1, secs: -1, hurry: null };
      if (c.special) grown.textContent = '+0';
      strip.hidden = false;
      fitStrip();
    },
    // Length now, and seconds left (null if untimed).
    updateStrip(L, left) {
      if (cur.special) {
        const g = lengthGained(cur.r.startLength, L);
        if (g !== shown.grown) {
          const was = grown.textContent.length;
          grown.textContent = `+${fmt(g)}`;
          shown.grown = g;
          if (grown.textContent.length !== was) fitStrip();
        }
      } else {
        const f = Math.max(0, Math.min(1, (L - cur.r.startLength) / (cur.r.goalLength - cur.r.startLength)));
        const fr = Math.round(f * 400) / 4;
        if (fr !== shown.fill) {
          fill.style.width = fr + '%';
          shown.fill = fr;
        }
      }
      if (left != null) {
        const secs = Math.max(0, Math.ceil(left));
        if (secs !== shown.secs) {
          clockNum.textContent = secs;
          shown.secs = secs;
        }
        clock.style.setProperty('--f', Math.max(0, left / cur.limit).toFixed(4));
        const hurry = left <= 10;
        if (hurry !== shown.hurry) {
          clock.classList.toggle('hurry', hurry);
          shown.hurry = hurry;
        }
        // Orange to red over the last 10 s.
        if (hurry) {
          const k = 1 - Math.max(0, left) / 10;
          clock.style.setProperty('--c', `rgb(255, ${Math.round(160 - 110 * k)}, ${Math.round(60 - 30 * k)})`);
        } else clock.style.setProperty('--c', '#dfe7ef');
      }
    },
    // The Lives in reserve, beside the Round badge. how: 'gain' or 'lose' to show the change.
    setLives(n, how = null) {
      const was = livesNum.textContent.length;
      livesNum.textContent = n;
      if (livesNum.textContent.length !== was) fitStrip();
      lives.classList.remove('gain', 'lose');
      if (how) replay(lives, how);
    },
    popFlag() {
      replay(goal, 'pop');
    },
    hideStrip() {
      strip.hidden = true;
    },
    // mode: 'pause' while a Round can be paused (before the first touch and while playing), 'play' while paused, null
    // otherwise. Its place in the strip stays either way.
    setPauseButton(mode) {
      if (mode === pauseMode) return;
      pauseMode = mode;
      pauseBtn.classList.toggle('off', !mode);
      if (mode) {
        pauseBtn.innerHTML = mode === 'play' ? SYM.play : SYM.pause;
        pauseBtn.setAttribute('aria-label', mode === 'play' ? 'Keep playing' : 'Pause');
      }
    },

    // ---- Round start: the big Round number (or a Special Round's kind), the drawn hand in a Game's first Round,
    // and Round 2's Boost demo. opts.mouse: show them for a mouse or trackpad, with an arrow pointer and the Space key;
    // opts.joystick: steering with the joystick.
    showIntro(c, opts = {}) {
      if (c.special) {
        setCenter(`${icon(c.kind, 'kind')}<div class="word">${KIND_WORD[c.kind]}</div>`);
      } else {
        setCenter(`<div class="row">${icon('flag', 'flag')}<div class="num">${c.n}</div></div><div class="word">Round</div>`);
      }
      hands(c, opts);
      showVersion('intro', c.firstOfGame);
    },
    // At the first touch the number shrinks into the strip.
    hideIntro() {
      showVersion('intro', false);
      const el = center.firstElementChild;
      if (el) {
        el.classList.remove('enter');
        el.classList.add('leave');
        setTimeout(() => el.remove(), 380);
      }
      hands(null);
      setTimeout(() => {
        badge.classList.remove('arrive');
        void badge.offsetWidth;
        badge.classList.add('arrive');
      }, 250);
    },

    // ---- paused (the ⏸ button, leaving the app, or turning the iPad). A touch anywhere on the Arena also
    // keeps playing. Exit asks first, with a card, so a stray tap can't throw a Game away.
    showPause() {
      showVersion('pause', true);
      dim.classList.add('on');
      hands(null); // the drawn hands come back with the Round start, if the Round is still waiting
      // "Paused" above the waiting head and the buttons below it, so neither covers the head or its ring (spec 8.6).
      const el = setCenter(
        `<div class="ptop"><div class="pausebig">${SYM.pause}</div><div class="word">Paused</div></div>` +
          `<div class="pbtns"><button class="pbtn resume">${KEEP_PLAYING}</button><button class="pbtn exit">${EXIT}</button></div>`,
        'enter pause',
      );
      el.querySelector('.resume').addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        onResume();
      });
      // A click, not a pointerdown: the rest of that same tap would land on the card, or outside it.
      el.querySelector('.exit').addEventListener('click', askExit);
    },
    askExit,
    hidePause() {
      showVersion('pause', false);
      dim.classList.remove('on');
      if (exitCard.open) {
        // Keep playing on the card: the pause screen under it goes too, without showing again.
        center.innerHTML = '';
        exitCard.close();
        return;
      }
      const el = center.firstElementChild;
      if (el) {
        el.classList.remove('enter');
        el.classList.add('shrink');
        setTimeout(() => el.remove(), 320);
      }
    },
    // Exit on the card: the card and the pause screen go, and the dimmed Arena stays for the fade.
    hideExit() {
      center.innerHTML = '';
      exitCard.close();
    },

    // ---- the card for a Round that scores (about 5 s, Arena frozen): a clear, or a Special Round's end at its
    // bell or at a death. Playtest feedback: words help here. Line by line: the Length gained, then for a clear
    // the speed bonus with the time against the Target Time, or for a Special Round its multiplier; this Round's
    // points; then those points fly into the Score.
    // In a Round that earns a Life, a last row then adds "Extra life", whose +1 flies into the strip's Lives.
    // outcome: 'cleared', or for a Special Round 'bell' or 'died'. lives: the Lives in reserve after this Round;
    // earned: how many it earned (1 or 0). Returns how long it lasts, in seconds: until a second after the Score has
    // finished counting up, or after the Life has landed in the strip.
    celebrate({ c, outcome, time, points, before, after, lives: livesAfter = null, earned = 0 }) {
      const FLY_AT = 3.5; // the points leave "Round N"
      const FLY = 0.7; // … land in the Score
      const COUNT = 0.9; // … and the Score counts up
      const HOLD = 1; // then the card stays this long before the next Round
      const LIFE_AT = FLY_AT + FLY + COUNT; // the "Extra life" row, once the Score has counted up
      const LIFE_FLY = 0.3; // … its +1 leaves for the strip
      const LIFE = 1; // the "Extra life" row, until the +1 has landed
      const special = c.special;
      if (!special) this.popFlag();
      const title = special ? `${KIND_WORD[c.kind]} over!` : 'Round cleared!';
      const why = outcome === 'died' ? '<div class="sub">A bigger Snake got you</div>' : '';
      const secs = (t) => `${t} seconds`;
      const fast = points.speed > 0;
      // The times as the speed bonus counts them: yours rounded up, Target Time rounded down (#27).
      const second = special
        ? ''
        : `<div class="row r2">${icon('lightning')}<div class="lab">Speed bonus<div class="sub">Your time: ${secs(Math.ceil(time))}</div><div class="sub">Target time: ${secs(Math.floor(c.target))}</div></div><div class="val ${fast ? '' : 'none'}">+0</div></div>`;
      underStrip();
      center.innerHTML = `<div class="big cel-wrap"><div class="cel">
        <div class="row r1">${icon(special ? c.kind : 'flag', 'flag')}<div class="lab">${title}${why}</div><div class="val">+${fmt(points.gained)}</div>${special ? `<div class="mult">×${points.mult}</div>` : ''}</div>
        ${second}
        <div class="row r3 sum"><div class="lab">Round ${c.n}</div><div class="val">+${fmt(points.total)}</div></div>
        <div class="row r4 total">${icon('star')}<div class="lab">Score</div><div class="val">${fmt(before)}</div></div>
        ${earned ? `<div class="row r5 earn">${icon('life')}<div class="lab">Extra life</div><div class="val">+${earned}</div></div>` : ''}
      </div></div>`;
      const q = (sel) => center.querySelector(sel);
      const show = (sel) => q(sel).classList.add('in');
      setTimeout(() => show('.r1'), 150);
      setTimeout(() => {
        if (special) show('.mult');
        else {
          show('.r2');
          if (fast) countUp(q('.r2 .val'), 0, points.speed, 600, '+');
        }
      }, 1100);
      setTimeout(() => show('.r3'), 2100);
      setTimeout(() => show('.r4'), 2900);
      // This Round's points fly down into the Score, which counts up.
      setTimeout(() => {
        fly(`+${fmt(points.total)}`, q('.r3 .val').getBoundingClientRect(), q('.r4 .val').getBoundingClientRect(), {
          scale: 0.7,
          opacity: 0.2,
          ms: FLY * 1000,
          done: () => {
            q('.r4').classList.add('bump');
            countUp(q('.r4 .val'), before, after, COUNT * 1000);
          },
        });
      }, FLY_AT * 1000);
      if (!earned) return FLY_AT + FLY + COUNT + HOLD;
      // The Life earned: its row, then its +1 flies up into the strip's Lives, which sparkle.
      setTimeout(() => show('.r5'), LIFE_AT * 1000);
      setTimeout(() => {
        const val = q('.r5 .val');
        if (!val) return;
        fly(`+${earned}`, val.getBoundingClientRect(), livesNum.getBoundingClientRect(), {
          scale: 0.5,
          opacity: 0.4,
          ms: (LIFE - LIFE_FLY) * 1000,
          done: () => {
            this.setLives(livesAfter, 'gain');
            sparkle(lives, 12, 30);
          },
        });
      }, (LIFE_AT + LIFE_FLY) * 1000);
      return LIFE_AT + LIFE + HOLD;
    },

    // ---- the "life lost" card (spec 8.9): a regular Round failed with a Life in reserve, which it spends. The failed
    // Round's progress bar ("so close"), the tiny Snake with the Lives dropping by one, and "Try again!". No button: the
    // same Round comes again by itself. o: { start, goal, length, timeout, lives } (lives: the Lives left after this).
    lifeLost(o) {
      const DROP_AT = 0.8; // the number drops by one, here and in the strip
      underStrip();
      center.innerHTML = `<div class="big cel-wrap"><div class="cel lost">
        <div class="row r1 e-bar">${barHtml(o)}</div>
        <div class="row r2 lives">${icon('life')}<div class="num">${o.lives + 1}</div></div>
        <div class="row r3 again">Try again!</div>
      </div></div>`;
      const q = (sel) => center.querySelector(sel);
      const show = (sel) => q(sel)?.classList.add('in');
      setTimeout(() => show('.r1'), 100);
      setTimeout(() => show('.r2'), 350);
      setTimeout(() => {
        const num = q('.r2 .num');
        if (!num) return;
        num.textContent = o.lives;
        replay(num, 'drop');
        this.setLives(o.lives, 'lose');
      }, DROP_AT * 1000);
      setTimeout(() => show('.r3'), (DROP_AT + 0.4) * 1000);
    },

    clearCenter() {
      center.innerHTML = '';
      hands(null);
      dim.classList.remove('on');
      showVersion('intro', false);
      showVersion('pause', false);
    },
    fade(on) {
      fade.classList.toggle('on', on);
    },
    // The next new Game opens version n (newer, or older after a rollback); null: it stays in this one.
    setNextVersion(n) {
      versionEl.textContent = n === null ? running : `${running} (update to v${n} available)`;
    },

    // ---- end screen. o: { round, start, goal, length, timeout, score, best: {score, round}, newBest }
    showEnd(o) {
      this.clearCenter();
      showVersion('end', true);
      strip.hidden = true;
      const q = (s) => end.querySelector(s);
      q('.e-round').innerHTML = `${icon('flag', 'flag')}<div class="num">${o.round}</div><div class="word">Round</div>`;
      q('.e-bar').innerHTML = barHtml(o);
      q('.e-score').innerHTML = `${icon('star')}<div class="num">${fmt(o.score)}</div><div class="word">Score</div>`;
      const shownBest = o.newBest ? o.oldBest : o.best;
      const bestLine = end.querySelector('.e-best');
      bestLine.innerHTML = bestHtml(shownBest);
      bestLine.classList.remove('new');
      endExit.classList.remove('ready');
      end.hidden = false;
      // A new Best Score: the Score flies up into the crown, which bounces and sparkles, and shows the new Best.
      if (o.newBest) {
        setTimeout(() => {
          fly(fmt(o.score), q('.e-score .num').getBoundingClientRect(), q('.e-best .num').getBoundingClientRect(), {
            ms: 720,
            done: () => {
              bestLine.innerHTML = bestHtml(o.best);
              bestLine.classList.add('new');
              const crown = bestLine.querySelector('.crown');
              crown.classList.add('bounce');
              sparkle(crown);
            },
          });
        }, 500);
      }
      // Exit appears after 1 s; only a new tap on it counts.
      setTimeout(() => endExit.classList.add('ready'), o.newBest ? 1500 : 1000);
    },
    hideEnd() {
      showVersion('end', false);
      end.hidden = true;
    },
  };
}
