// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// The game page: a whole Game, Round after Round (spec sections 7 and 8). Wires the headless logic
// (src/logic), touch input, the renderer, the screens and versions.
// States: title (the title screen, over Round 1's Arena; Play) → waiting (Arena live, Snake waits for a new touch)
// → playing ⇄ paused → frozen (celebration) → next Round; or dying / time out in a regular Round → with a Life in
// reserve, frozen (the "life lost" card) → the same Round again; with none, the end screen, whose Exit leads
// back to the title screen. A Special Round ends at its bell or at a death (after dying) with its own card, then the
// next Round.

import { createRenderer } from './render.js';
import { Input } from './input.js';
import { createScreens } from './screens.js';
import { createDiagnostics } from './diagnostics.js';
import { createRecorder, keepRecord, loadRecords } from '../logic/crossings.js';
import { initVersions, checkNow, onNextVersion, playNextVersion } from './versions.js';
import { createWorld, step, start, roundStatus, inGrace } from '../logic/world.js';
import { endAbilities } from '../logic/power-ups.js';
import { makeBrain, botControl } from '../logic/bots.js';
import { SIM_DT, MAX_FRAME } from '../logic/rules.js';
import { createGame, nextRound, finishRound } from '../logic/game.js';
import { SCREENS, findScreen, mountPicker } from './screenshow.js';
import { loadBest, saveBest } from '../logic/best.js';
import { loadSettings, saveSettings } from '../logic/settings.js';
import { createStartup } from './startup.js';
import { createCounts } from './counts.js';
import { installGuide } from './install.js';
import { loadCharms, saveCharms, receiveCharm, charmInFragment, charmInText, charmLink, charmUnlocked, keepOwn } from '../logic/charms.js';
import { UPDATE_PRIORITY } from 'pixi.js';
import table from '../../docs/spec/rounds.json';

/* global __VERSION__, __PREVIEW__ */
const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev';
// A Preview Build (spec 14) is built for one pull request, to play before it merges: the pull request's number,
// or null in the game itself.
const PREVIEW = typeof __PREVIEW__ !== 'undefined' ? __PREVIEW__ : null;

// Grown-ups' testing aids (spec 14): ?round=N starts at Round N, ?sim=easy|medium|good|expert lets a Simulated Player play,
// ?screen=<name> opens one screen and holds it (src/app/screenshow.js), ?as=app acts as the Home Screen app, ?best=N
// takes N as the Best on the title screen. A Game started any of these ways, ?round=1
// included, never saves a Best Score, and neither does any Game in a Preview Build.
const params = new URLSearchParams(location.search);
// This launch's start-up times, for Diagnostics mode (src/app/startup.js).
const startup = createStartup();
startup.mark('main.js runs');
const roundParam = Number(params.get('round'));
const shown = params.has('screen') ? (findScreen(params.get('screen')) ?? SCREENS[0]) : null;
const hold = shown !== null; // nothing moves on by itself, and touches on the game do nothing
const roundAid = params.has('round') && Number.isInteger(roundParam) && roundParam >= 1; // ?round=1 counts too
const startRound = shown ? shown.round : roundAid ? Math.min(roundParam, 999) : 1;
const simSkill = !hold && ['easy', 'medium', 'good', 'expert'].includes(params.get('sim')) ? params.get('sim') : null;
// ?as=app: a browser tab acts as the Home Screen app (the slot's Best, the shelf of Charms, Paste link), for trying
// them on a Preview Build, which can't always be installed.
const asApp = params.get('as') === 'app';
// ?best=N: the title screen takes N as the Best Score (its slot, and unlocking the Player's egg), for trying the unlock
// without playing to it. Nothing is saved.
const bestParam = Number(params.get('best'));
const bestAid = params.has('best') && Number.isInteger(bestParam) && bestParam >= 0 ? Math.min(bestParam, 9999999) : null;
// ?skin=tiger, wolf, cute, eagle, humm, mtn or garter: the Player's Snake wears that hidden Skin; Bots keep Plain (spec 14). It
// changes only the look, so a Game played with it saves as usual. A ?screen= may put it on too.
const askedSkin = params.get('skin') ?? shown?.skin;
const playerSkin = ['tiger', 'wolf', 'cute', 'eagle', 'humm', 'mtn', 'garter'].includes(askedSkin) ? askedSkin : 'plain';
// ?back=fin or spikes: the Player's Snake wears Shark's fin or Fire's spikes on its back, over whatever Skin it wears,
// until the Shark and Fire Skins are built (spec 14). It changes only the look. A ?screen= may put it on too.
const askedBack = params.get('back') ?? shown?.back;
const backPart = askedBack === 'fin' ? 'dorsal-fin' : askedBack === 'spikes' ? 'spikes' : null;
// ?skinall=1, with ?skin= or ?back=: every Snake wears that Skin, Bots too, for checking the frame rate with a Skin's
// Parts on every Snake (spec 14). It changes only the look.
const skinAll = params.get('skinall') === '1' && (playerSkin !== 'plain' || backPart !== null);
// ?update=none: this page never takes another version by itself, not on the title screen, at Exit, or for a
// Charm link for a newer Snakes (spec 10, 14), so a version opened as game/v<N>/ stays. A reload or a cold start still
// goes through the launcher.
const noUpdate = params.get('update') === 'none';
const aid = roundAid || simSkill !== null || hold || asApp || noUpdate || bestAid !== null;
const testing = aid || PREVIEW !== null;
// ?round= and ?sim= start the Game straight away, and so does Exit after it; ?screen= sets up its own screen.
const skipTitle = roundAid || simSkill !== null || hold;

// The published game's address, marked as shared: Share always sends it, even from a Preview Build or with a testing
// aid (spec 8.10). The marker is the same for everyone and says only that the link was shared (spec 16).
const SHARED_URL = 'https://djspoons.github.io/snakes/game/?from=share';
// Opened from a shared link, or a Charm link: the marker is counted once and taken out of the address at once, so a
// reload doesn't count it again and Add to Home Screen saves the plain address (spec 16). A Charm link's #fragment,
// which holds the egg, stays (spec 8.11).
const fromShare = params.get('from') === 'share';
const fromCharm = params.get('from') === 'charm';
if (fromShare || fromCharm) {
  params.delete('from');
  const plain = new URL(location.href);
  plain.searchParams.delete('from');
  history.replaceState(history.state, '', plain.href);
}
// Whether this is the Home Screen app, not a browser tab. iPadOS can report a Home Screen app as fullscreen and not
// standalone (webkit.org/b/264218), so both count.
const homeScreenApp =
  asApp ||
  navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;

// Installing from a browser tab (spec 8.10, issue 142): which install steps fit this browser, if any. On Android the game
// installs only where the page's first script linked the manifest (spec 10). There, the browser's own install prompt
// opens from the title screen's button once the browser offers it; the first script cancels its banner and keeps the
// event, which can come before this module runs.
const installAs = installGuide({
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  canInstall: document.querySelector('link[rel="manifest"]') !== null,
  homeScreenApp,
});
let installPrompt = window.snakesInstallPrompt ?? null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
});

// localStorage itself can throw (blocked site data); the Best Score functions cope with a missing store.
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

// Counts (spec 16): only on GitHub Pages, never with a testing aid. A launch is counted once per browsing session, so a
// reload, or a new version taking over (spec 10), isn't another launch. Only a page that counts marks the session, and
// the game and Preview Builds each mark their own: a page that counted nothing, or counted to the other site, in the
// same tab doesn't stand in for this one's launch (Macroscope on #131).
const counts = createCounts({ preview: PREVIEW, aid });
// Whether this browsing session already counted `what` (a launch, or opening the install steps), marking it if not.
function countedBefore(what) {
  const key = `snakes.${what}` + (PREVIEW === null ? '' : '.preview');
  try {
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, '1');
  } catch {
    // no session storage: every page load counts again
  }
  return false;
}
if (counts.on && !countedBefore('launched')) counts.count(homeScreenApp ? 'launch-app' : 'launch-browser', { screen: true });
if (fromShare) counts.count('shared-link-opened');
if (fromCharm) counts.count('charm-link-opened');

// Charms (spec 8.11): what's kept under snakes.charms. A testing aid or a Preview Build never writes it (spec 14);
// there, an egg that arrives stays only while the page is open. Where storage holds a value this version can't read,
// or can't be read at all, there are no Charms to show.
const keepCharms = !testing;
let charms = loadCharms(storage);

const R = await createRenderer(document.getElementById('game'), { playerSkin, skinAll, backPart });
startup.mark('PixiJS ready');
const input = new Input(R.app.canvas);
const screens = createScreens({
  version: VERSION,
  preview: PREVIEW,
  onPlay: () => play(),
  onShare: () => share(),
  onInstall: () => install(),
  onSteering: (steering) => setSteering(steering, true),
  onPause: () => pause('button'),
  onResume: () => resume(),
  onExit: () => exitGame(),
  onPaste: () => paste(),
  onPasteText: (text) => arrive(charmInText(text), { added: true }),
  onCopyCharm: () => copyCharm(),
  onArrived: () => arrived(),
  onUnlock: () => screens.showUnlock(),
  onKeepColor: (color) => keepColor(color),
  onShareCharm: () => shareCharm(),
});

// The steering (spec 4.2), from the settings kept on this device, or as picked on the settings card (spec 8.12). A
// testing aid or a Preview Build never writes it: there, a pick lasts while the page is open. Only a change is counted.
function setSteering(steering, picked = false) {
  if (picked && steering === input.steering) return;
  input.steering = steering;
  screens.setSteering(steering);
  if (!picked) return;
  if (!testing) saveSettings(storage, { steering });
  counts.count(`steering-${steering}`);
}
setSteering(loadSettings(storage).steering);

// Diagnostics mode (spec 14): a triple tap on the Round badge, or on "Snakes" on the title screen, shows the frame
// rate, and the start-up times while the game is still.
const diagnostics = createDiagnostics({
  storage,
  targets: [document.getElementById('badge'), document.querySelector('#title .t-name')],
  readout: document.getElementById('diag'),
  startup: document.getElementById('diag-startup'),
  crossing: document.getElementById('diag-crossing'),
});
diagnostics.setCounting(counts.text());
diagnostics.setCrossings(loadRecords(storage).length);
document.getElementById('diag-crossing').addEventListener('click', () => shareCrossing());

// However the game was installed (the browser's prompt, or its menu), the slot then says what's left.
addEventListener('appinstalled', () => screens.installed());

initVersions(VERSION);
let nextVersion = null; // the version a new Game would open, when it isn't this one (spec 10)
onNextVersion((n) => {
  nextVersion = n;
  screens.setNextVersion(n);
});

let game = null;
let cur = null;
let world = null;
let state = 'none'; // title | waiting | playing | paused | dying | frozen | over
let leavingTitle = false; // Play was pressed: the title screen is fading out
let pausedFrom = null; // waiting | playing
let bestAtStart = null;
let seed = 0; // the Round's seed, for the crossing recorder
let recorder = null; // the crossing recorder, in Diagnostics mode (src/logic/crossings.js; issue 200)
let clockHeld = null; // ?screen= only: seconds left shown on the clock, whatever the time
const frameFns = []; // ?screen= only: run every frame, before drawing (see everyFrame below)

const LIFE_LOST_SECS = 2.5; // how long the "life lost" card shows before the same Round fades in (spec 8.9)

// Timers run on the game's clock, so they stop while the app is in the background.
const timers = [];
const after = (s, fn) => timers.push({ t: s, fn });

// A new Game: on the title screen, unless a testing aid starts it straight away.
function newGame(title = !skipTitle) {
  screens.hideEnd();
  timers.length = 0;
  game = createGame(table, { startRound });
  bestAtStart = loadBest(storage);
  beginRound();
  if (title) showTitle();
}

// The title screen, over the Game's first Round: its Arena, dimmed, without the Player's Snake. The slot shows the
// Best Score only in the Home Screen app, whose storage lasts; a browser tab's may be erased (spec 8.10).
function showTitle() {
  state = 'title';
  leavingTitle = false;
  timers.length = 0;
  screens.clearCenter();
  const best = titleBest();
  screens.showTitle({ best: homeScreenApp && best.score > 0 ? best : null, guide: installAs, shelf: shelf() });
}

// The Best the title screen goes by: what's kept, or with ?best=N, N.
const titleBest = () => (bestAid !== null ? { score: bestAid, round: Math.max(1, loadBest(storage).round) } : loadBest(storage));

// ---- Charms (spec 8.11)
// The shelf: only in the Home Screen app, since a tab never shows what it saves (spec 8.10). Once the Best unlocks the
// Player's egg, and until a color is kept, the unlock ribbon shows under the Best. Paste always shows,
// even with nothing on the shelf, since a tab's Charm card sends every kid to it.
const shelf = () => {
  if (!homeScreenApp || !charms.known) return null;
  const unlock = charms.own === null && charmUnlocked(titleBest().score);
  return { own: charms.own, received: charms.received, unlock, paste: true };
};

// The unlock card's Keep (spec 8.11): the Player's own egg, in color with a fresh tag, kept for good. Another page may
// have kept eggs meanwhile (Android shares storage with the tab), so start from what's kept now.
function keepColor(color) {
  if (keepCharms) charms = loadCharms(storage);
  if (!charms.known) return;
  charms = { ...keepOwn(charms, color), known: true };
  if (keepCharms) saveCharms(storage, charms);
  screens.setShelf(shelf());
  screens.showYourEgg(charms.own);
}

// Sharing your egg (spec 8.11): the Share sheet with its Charm link, always the published address, or where there's
// no sheet, or it won't open, the link copied. Counted once it's shared or copied (spec 16). As for Share, a tap while
// a sheet is unanswered copies instead.
let sharing = false; // a Share sheet (the game's, or an egg's) is open and unanswered: see share()
async function shareCharm() {
  if (!charms.own) return;
  const url = charmLink(charms.own);
  if (navigator.share && !sharing) {
    sharing = true;
    try {
      await navigator.share({ text: 'I sent you a Snake egg!', url });
      counts.count('charm-shared');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    } finally {
      sharing = false;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    screens.charmLinkShared();
    counts.count('charm-shared');
  } catch {
    // no clipboard either: nothing to say
  }
}

// An egg arriving from the address or by Paste: found is { egg } or { bad: true } (src/logic/charms.js). In the Home
// Screen app a new egg gets its card, and so does one a tab saved that the app hasn't shown yet; one it has shown
// arrives silently. A tab saves it, marked unseen for the app (on Android they share storage), and shows the egg page
// where this browser can install Snakes, or else its closable card, whether or not this tab saw the egg before.
// added: the kid already said yes, with Add egg in the paste box, so the egg goes straight onto the shelf with no card.
let arriving = null; // the egg on the card
let eggPage = false; // a tab shows the egg page: no title screen and no play (spec 8.11, Receiving)
function arrive(found, { added = false } = {}) {
  if (found.none) return screens.charmNote('none');
  if (found.bad) return screens.charmNote('bad');
  if (found.newer) return waitForNewer(found.code);
  // Another page may have kept eggs since this one loaded (on Android a tab and the installed app share storage), so
  // start from what's kept now. A page that keeps nothing goes on from what it holds.
  // Redraw the shelf from it too: an egg already kept there (by a tab, say) arrives silently, with no card to redraw it.
  if (keepCharms) {
    charms = loadCharms(storage);
    screens.setShelf(shelf());
  }
  const r = receiveCharm(charms, found.egg);
  if (r.result === 'own') return screens.charmNote('own');
  if (r.result === 'new') {
    charms = { ...r.charms, unseen: homeScreenApp ? charms.unseen : [...charms.unseen, found.egg.tag], known: charms.known };
    if (keepCharms) saveCharms(storage, charms);
  }
  arriving = found.egg;
  if (!homeScreenApp) {
    eggPage = installAs !== null;
    screens.showArrival(found.egg, { tab: true, guide: installAs, page: eggPage });
  } else if (added) arrived();
  else if (r.result === 'new' || charms.unseen.includes(found.egg.tag)) screens.showArrival(found.egg);
}

// A Charm link for a newer Snakes (spec 8.11): the title screen takes the next version as soon as one is ready (as
// switchVersion), with this link in its address, so the Charm arrives there. Meanwhile "Getting the newest Snakes…";
// after NEWER_WAIT seconds with none, or straight away offline, a line says it needs a newer Snakes.
const NEWER_WAIT = 10;
let forNewer = null; // the code of a Charm link waiting for a newer Snakes
let newerTimer = null;
function waitForNewer(code) {
  clearTimeout(newerTimer);
  const giveUp = () => {
    forNewer = null;
    if (state === 'title' && !leavingTitle) screens.charmNote('newer');
  };
  if (navigator.onLine === false || noUpdate) return giveUp();
  forNewer = code;
  screens.charmNote('getting', { stay: true });
  checkNow();
  // A version already ready keeps the link, for the title screen to take once nothing covers it; the wait goes on, in
  // case that offer is withdrawn meanwhile.
  const waited = () => {
    if (forNewer !== code) return;
    if (nextVersion === null) giveUp();
    else newerTimer = setTimeout(waited, NEWER_WAIT * 1000);
  };
  newerTimer = setTimeout(waited, NEWER_WAIT * 1000);
}

// The title screen takes a new version by itself (spec 10): once one is ready, and nothing covers the title screen (a
// card, the Share sheet, the browser's install prompt, or the iPad's Paste bubble), it fades out and the launcher opens
// that version on its title screen. Play pressed first wins: the update waits for the next title screen. The address
// keeps its #fragment, or takes a Charm link waiting for a newer Snakes. A Charm link already in the address has been
// received here, so the new version leaves it be.
let prompting = false; // the browser's own install prompt is open
let pasting = false; // reading the clipboard, which on the iPad can wait on its Paste bubble
const CHARM_DONE = 'snakes.charmDone'; // session storage: the #fragment's Charm that this tab has already received
let fragmentReceived = false; // the #fragment's Charm was received here (not one for a newer Snakes)
function switchVersion() {
  if (noUpdate || hold || eggPage || state !== 'title' || leavingTitle || nextVersion === null) return;
  if (sharing || prompting || pasting || screens.cardOpen()) return;
  leavingTitle = true;
  clearTimeout(newerTimer);
  const hash = forNewer === null ? location.hash : `#c=${forNewer}`;
  try {
    if (forNewer === null && fragmentReceived) sessionStorage.setItem(CHARM_DONE, location.hash);
  } catch {
    // no session storage: the Charm arrives again, as on a reload
  }
  screens.fade(true);
  screens.titleInert(true); // nothing on it opens during the fade
  after(0.32, () => {
    if (!playNextVersion(hash)) {
      leavingTitle = false; // the offer was withdrawn meanwhile
      screens.fade(false);
      screens.titleInert(false);
      try {
        sessionStorage.removeItem(CHARM_DONE);
      } catch {
        // no session storage
      }
      if (forNewer !== null) waitForNewer(forNewer);
    }
  });
}

// The Home Screen app's card closed (Add egg), or the paste box's Add egg was tapped: the egg is on the shelf, and every egg a tab saved counts as seen.
function arrived() {
  if (keepCharms) charms = loadCharms(storage);
  if (charms.unseen.length) {
    charms = { ...charms, unseen: [] };
    if (keepCharms) saveCharms(storage, charms);
  }
  screens.setShelf(shelf());
}

// Opened in the Home Screen app, with eggs a tab saved that it hasn't shown yet: the card for the newest of them.
function arriveUnseen() {
  if (!homeScreenApp || !charms.unseen.length) return;
  const tag = charms.unseen.at(-1);
  arriving = charms.received.find((e) => e.tag === tag);
  screens.showArrival(arriving);
}

// The paste button: the clipboard, if the browser lets the page read it; if not (Chrome on Android refuses
// with no prompt, issue 156), a box to paste into by hand.
async function paste() {
  if (state !== 'title' || leavingTitle) return;
  let text;
  pasting = true;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    if (state === 'title' && !leavingTitle) screens.showPasteBox();
    return;
  } finally {
    pasting = false;
  }
  // Reading can wait on the iPad's Paste bubble: if Play was pressed meanwhile, nothing opens over the Round.
  if (state === 'title' && !leavingTitle) arrive(charmInText(text));
}

// Each time Snakes comes to the front (opened, or switched back to) on the title screen, Paste link gives a quick
// wiggle (spec 8.11), so a kid back from a tab's "Copy egg link" sees it. Only where it shows: the Home Screen app.
function wigglePaste() {
  if (homeScreenApp && state === 'title' && !leavingTitle) screens.wigglePaste();
}

// "Copy egg link" in a tab: copy the egg's Charm link, to paste in the app.
async function copyCharm() {
  if (!arriving) return;
  try {
    await navigator.clipboard.writeText(charmLink(arriving));
    screens.charmLinkCopied();
  } catch {
    screens.charmLinkCopied(charmLink(arriving)); // no clipboard: the link, to copy by hand
  }
}

// The slot's install button (spec 8.10): the browser's own install prompt where it has offered one (Chrome on Android),
// or else the steps card. Counted once per browsing session (spec 16).
async function install() {
  if (state !== 'title' || leavingTitle) return;
  if (counts.on && !countedBefore('install-opened')) counts.count('install-opened');
  const offered = installAs === 'android' ? installPrompt : null;
  if (!offered) return screens.showInstall(installAs, { egg: eggPage });
  installPrompt = null; // the browser's prompt opens only once
  prompting = true;
  try {
    await offered.prompt();
    if ((await offered.userChoice).outcome === 'accepted') screens.installed();
  } catch {
    screens.showInstall(installAs, { egg: eggPage }); // the prompt wouldn't open: the steps instead
  } finally {
    prompting = false;
  }
}

// Play: the title screen fades out over 0.32 s, into the first Round waiting for its first touch.
function play() {
  if (hold || eggPage || state !== 'title' || leavingTitle) return;
  leavingTitle = true;
  forNewer = null; // a Charm link waiting for a newer Snakes is dropped: the kid went to play (spec 8.11)
  screens.charmNote(null);
  counts.count('game-started');
  screens.hideTitle();
  after(0.32, () => {
    leavingTitle = false;
    input.reset();
    screens.setRound(cur);
    screens.showIntro(cur, introOpts());
    state = 'waiting';
  });
}

// Share: the iPad's Share sheet with the game's address, or where there's none, or it won't open, the address copied.
// Nothing else goes with it (spec 8.10). Counted once it's shared or copied, not when the sheet is closed without
// sharing (spec 16).
// Firefox on Android opens the sheet once but never answers, and until a restart refuses every share after that as one
// already in progress. A sheet covers the button while it's open, so a tap while our share is unanswered means it
// never will be: copy then, without asking again.
async function share() {
  if (navigator.share && !sharing) {
    sharing = true;
    try {
      await navigator.share({ text: 'Play Snakes!', url: SHARED_URL });
      counts.count('link-shared');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return; // closed without sharing
      // refused (a share in progress, or not allowed): copy instead
    } finally {
      sharing = false;
    }
  }
  try {
    await navigator.clipboard.writeText(SHARED_URL);
    screens.linkCopied();
    counts.count('link-shared');
  } catch {
    // no clipboard either: nothing to say
  }
}

// Share crossing (Diagnostics mode, issue 200): the newest crossing the recorder kept, as a file through the Share
// sheet, to save or send for replaying; where files can't be shared, copied as text.
async function shareCrossing() {
  const rec = loadRecords(storage)[0];
  if (!rec) return;
  const text = JSON.stringify(rec);
  const name = `snakes-crossing-round-${rec.round}-${rec.seed}.json`;
  const btn = document.getElementById('diag-crossing');
  try {
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return; // closed without sharing
  }
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Copied';
    setTimeout(() => (btn.textContent = 'Share crossing'), 1500);
  } catch {
    // no clipboard either: nothing to say
  }
}

// The Round start's drawn demos are for a mouse or trackpad (an arrow pointer, and the Space key for Boost) after a
// press made with one, and for fingers after a finger or pen. Before any press (as with ?round=2), they go by the
// device's main pointer (spec 8.5).
const introOpts = () => ({
  mouse: input.lastPointer ? input.lastPointer === 'mouse' : matchMedia('(hover: hover) and (pointer: fine)').matches,
  joystick: input.steering === 'joystick',
});

function beginRound() {
  cur = nextRound(game);
  seed = hold ? 1000 + cur.n : (Math.random() * 2 ** 31) >>> 0;
  world = createWorld(cur.r, seed);
  recorder = null;
  if (simSkill) world.player.brain = makeBrain(world, simSkill, { simulatedPlayer: true });
  R.reset(world, cur.kind);
  input.reset();
  diagnostics.newRound();
  screens.clearCenter();
  screens.setRound(cur);
  screens.setLives(game.lives);
  screens.updateStrip(world.player.L, cur.limit);
  screens.showIntro(cur, introOpts());
  state = 'waiting';
  if (simSkill) after(0.8, startPlay);
}

function startPlay() {
  if (state !== 'waiting') return;
  start(world);
  // In Diagnostics mode, the Round is recorded from its first step, to catch a Snake crossing a body with nothing
  // happening; turned on later, from the next Round's.
  if (diagnostics.on && !hold) recorder = createRecorder({ round: cur.r, seed, n: cur.n, version: VERSION, sim: simSkill });
  state = 'playing';
  screens.hideIntro();
}

const elapsed = () => world.t - world.startT;
const timeLeft = () => (cur.limit ? (clockHeld ?? cur.limit - (world.started ? elapsed() : 0)) : null);

// Only a new touch starts a Round or resumes: pause() and beginRound() call input.reset(), which forgets
// fingers already on the glass. A touch that resumes doesn't also start a waiting Round (spec 8.6).
input.onFirstTouch = () => {
  if (hold) return;
  if (state === 'paused') resume();
  else if (state === 'waiting' && !simSkill) startPlay();
};

// why: 'button' (the ⏸, which also works before the first touch), 'away' (left the app), 'turn' (iPad turned).
function pause(why) {
  if (hold) return;
  if (state !== 'playing' && !(state === 'waiting' && why === 'button')) return;
  pausedFrom = state;
  state = 'paused';
  input.reset();
  screens.showPause();
}

// Back to playing, the touch that resumed (if it was one on the Arena) steers straight away. Back to waiting,
// it's forgotten, so only a touch after this one starts the Round. Fingers on the glass when the pause began
// were forgotten then.
function resume() {
  if (hold) return;
  if (state !== 'paused') return;
  state = pausedFrom;
  if (state === 'waiting') input.reset();
  screens.hidePause();
  if (state === 'waiting') after(0.3, () => state === 'waiting' && screens.showIntro(cur, introOpts()));
}

// Exit: the title screen, with a new Game at Round 1 behind it, in another version if the launcher would now open one
// (an update, or a rollback; spec 10). The reload that switches version lands on the title screen too. From the end
// screen it goes straight there. Left while paused (on "Exit this Game?"), the Game earns nothing more, and the Arena
// fades out first.
function exitGame() {
  if (hold) return;
  const stay = () => noUpdate || !playNextVersion(); // false: the launcher opens another version
  if (state === 'over') {
    if (stay()) newGame();
  } else if (state === 'paused') {
    counts.count(`game-left-round-${cur.n}`);
    state = 'frozen';
    timers.length = 0;
    screens.hideExit();
    screens.fade(true);
    after(0.32, () => {
      if (!stay()) return;
      newGame();
      screens.fade(false);
    });
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause('away');
  else wigglePaste();
});
matchMedia('(orientation: portrait)').addEventListener('change', () => pause('turn'));

// A clear, or a Special Round's end ('bell', or 'died' after the death hold): the Round's points go into the
// Score on its card, and the next Round follows.
function scoreRound(outcome) {
  state = 'frozen';
  endAbilities(world);
  const time = Math.min(elapsed(), cur.limit ?? Infinity);
  screens.updateStrip(world.player.L, cur.limit ? cur.limit - time : null);
  const before = game.score;
  const livesBefore = game.lives;
  const points = finishRound(game, outcome, time, world.player.L);
  // The Best Score is saved at every Round that adds points and takes the running total past it, with the
  // Round the Game has reached.
  if (!testing) saveBest(storage, game.score, cur.n + 1);
  if (outcome !== 'died') R.sparkle(world);
  // A Round that earns a Life says so on its card, and lasts longer.
  const earned = game.lives - livesBefore;
  const secs = screens.celebrate({ c: cur, outcome, time, points, before, after: game.score, lives: game.lives, earned });
  after(secs, nextRoundFade);
}

function nextRoundFade() {
  screens.fade(true);
  after(0.32, () => {
    beginRound();
    screens.fade(false);
  });
}

// A regular Round failed (after the death hold, or at a time out, whose freeze comes first): with a Life in reserve,
// it's spent, and the "life lost" card leads to the same Round again; with none, the Game ends. Spending a Life saves
// no Best Score and sends no Count.
function failRound(outcome) {
  state = 'frozen';
  endAbilities(world);
  screens.updateStrip(world.player.L, timeLeft());
  const L = world.player.L;
  finishRound(game, outcome, elapsed(), L);
  after(outcome === 'timeout' ? 0.9 : 0, () => (game.over ? endGame(outcome, L) : lifeLost(outcome, L)));
}

// The "life lost" card, then the same Round fades in, started fresh and waiting for its first touch.
function lifeLost(outcome, L) {
  screens.lifeLost({ start: cur.r.startLength, goal: cur.r.goalLength, length: L, timeout: outcome === 'timeout', lives: game.lives });
  after(LIFE_LOST_SECS, nextRoundFade);
}

function endGame(outcome, L) {
  state = 'over';
  counts.count(`game-ended-round-${cur.n}`);
  if (!testing) saveBest(storage, game.score, cur.n);
  const best = loadBest(storage);
  const newBest = !testing && game.score > 0 && game.score > bestAtStart.score;
  screens.showEnd({
    round: cur.n,
    start: cur.r.startLength,
    goal: cur.r.goalLength,
    length: L,
    timeout: outcome === 'timeout',
    score: game.score,
    best,
    oldBest: bestAtStart,
    newBest,
  });
  checkNow();
}

// Stop iPad Safari from scrolling, zooming or showing callouts. Two exceptions: where the About, Settings or a Charm card is taller than the
// screen, a finger scrolls it (spec 8.10); and the paste box keeps them all, so a long-press there can paste (spec 8.11).
for (const ev of ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(ev, (e) => {
    if (e.target.closest?.('textarea')) return;
    if (ev === 'touchmove' && e.target.closest?.('#about .t-card, #settings .t-card, #charm .t-card, #pastebox .t-card')) return;
    e.preventDefault();
  }, { passive: false });
}

const idle = { angle: null, boost: false };
function tick() {
  let ctl = idle;
  if (state === 'playing') {
    ctl = world.player.brain ? botControl(world, world.player, SIM_DT, inGrace(world)) : input.control(R.headScreen(world));
  }
  if (recorder && !diagnostics.on) recorder = null; // turned off: this Round is no longer recorded
  recorder?.before(world);
  step(world, SIM_DT, ctl);
  const caught = recorder?.after(world, ctl);
  if (caught) diagnostics.setCrossings(keepRecord(storage, caught).length);
  R.events(world);
  if (state !== 'playing' || hold) return;
  const st = roundStatus(world);
  if (st === 'died') {
    // The Snake turns into Remains; the Bots keep moving and the camera holds on the Arena.
    // A Special Round keeps what was grown: it still scores, and never ends the Game.
    state = 'dying';
    after(1.5, () => (cur.special ? scoreRound('died') : failRound('died')));
  } else if (st === 'cleared') scoreRound('cleared');
  else if (cur.limit && elapsed() >= cur.limit) {
    if (cur.special) scoreRound('bell');
    else failRound('timeout');
  }
}

let acc = 0;
R.app.ticker.add((ticker) => {
  diagnostics.frame();
  const dt = Math.min(MAX_FRAME, ticker.deltaMS / 1000);
  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].t -= dt;
    if (timers[i].t <= 0) {
      const fn = timers[i].fn;
      timers.splice(i, 1);
      fn();
    }
  }
  if (state === 'playing' || state === 'dying') {
    acc += dt;
    while (acc >= SIM_DT) {
      acc -= SIM_DT;
      tick();
      if (state !== 'playing' && state !== 'dying') {
        acc = 0;
        break;
      }
    }
  } else acc = 0;
  for (const fn of frameFns) fn(dt);
  R.draw(world, input, dt, { ring: state === 'waiting' || state === 'paused', hands: state === 'playing', player: state !== 'title' });
  diagnostics.snakeMs(R.snakeMs, R.pixiMs);
  if (state === 'waiting' || state === 'playing' || state === 'paused') screens.updateStrip(world.player.L, timeLeft());
  screens.setPauseButton(state === 'waiting' || state === 'playing' ? 'pause' : state === 'paused' ? 'play' : null);
  switchVersion();
  diagnostics.setStill(state === 'title' || state === 'waiting' || state === 'paused');
});

newGame();
wigglePaste();
// Opened from a Charm link (spec 8.11): its egg arrives over the title screen. A testing aid that skips the title
// screen, or sets up its own, leaves it alone.
// A Charm the page before this one already received, before the title screen took this version, isn't received again.
if (!skipTitle) {
  let done = null;
  try {
    done = sessionStorage.getItem(CHARM_DONE);
    sessionStorage.removeItem(CHARM_DONE);
  } catch {
    // no session storage
  }
  const found = done === location.hash ? null : charmInFragment(location.hash);
  fragmentReceived = done === location.hash || (found !== null && !found.newer);
  if (found) arrive(found);
  else arriveUnseen();
}
// After the renderer's own listener, so the frame has been drawn.
R.app.ticker.addOnce(
  () => {
    startup.mark('first frame drawn');
    diagnostics.setStartup(startup.text());
  },
  null,
  UPDATE_PRIORITY.UTILITY,
);

// ?screen=: set up the chosen screen through this hook, then show the picker.
if (shown) {
  shown.show({
    get world() {
      return world;
    },
    get cur() {
      return cur;
    },
    get game() {
      return game;
    },
    screens,
    renderer: R,
    version: VERSION,
    // Starts the Round with a Simulated Player at the wheel, and plays `seconds` of it at once.
    play(seconds = 0, skill = 'good') {
      world.player.brain = makeBrain(world, skill, { simulatedPlayer: true });
      startPlay();
      for (let k = 0; k < seconds / SIM_DT && world.player.alive; k++) {
        step(world, SIM_DT, botControl(world, world.player, SIM_DT, inGrace(world)));
      }
      R.reset(world, cur.kind); // the camera jumps to the Snake
    },
    // The title screen, with best (or null) in its slot, or for a browser tab, the install button for guide; and
    // shelf, the shelf of Charms ({ own, received, paste }), or null for none. Its Arena has no Bots: in play they
    // are only scenery there, and without them a change to how Snakes look leaves these screens alone.
    title(best = null, guide = null, shelf = null) {
      world.snakes = world.snakes.filter((s) => s.isPlayer);
      state = 'title';
      screens.clearCenter();
      screens.showTitle({ best, guide, shelf });
    },
    pause() {
      pausedFrom = state;
      state = 'paused';
      screens.showPause();
    },
    freeze() {
      state = 'frozen';
    },
    holdClock(secondsLeft) {
      clockHeld = secondsLeft;
    },
    // Runs fn(dt) every frame, to hold something in place (an ability that never runs out, say).
    everyFrame(fn) {
      frameFns.push(fn);
    },
  });
  if (params.get('bar') !== '0') mountPicker(shown);
}

// A read-only hook for the automated browser checks.
window.__game = {
  get state() {
    return state;
  },
  get world() {
    return world;
  },
  get game() {
    return game;
  },
  get cur() {
    return cur;
  },
};
