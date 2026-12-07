// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// A throwaway mock of the title screen (issue #51), drawn over the real game page. Not game code: it only
// places the elements decided on #51 so they can be looked at. mock.mjs injects it into the game page for
// screenshots; standalone.html carries it inline over a screenshot of the Arena.
//
// titleMock(state, sym) builds the screen. sym holds the game's crown and flag symbols (src/app/symbols.js).
// States: app-best, app-best-big, tab-empty, tab-install (a placeholder for #72's card), about, link-copied.

(() => {
  const svg = (body, cls = '') => `<svg class="sym ${cls}" viewBox="0 0 100 100" aria-hidden="true">${body}</svg>`;
  const ICON = {
    // Share: an arrow leaving an open box.
    share: svg(
      `<path d="M32 40 H22 V88 H78 V40 H68" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>
       <path d="M50 64 V10 M31 28 L50 9 L69 28" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>`,
      'share',
    ),
    // About: an "i" in a circle.
    about: svg(
      `<circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" stroke-width="7"/>
       <circle cx="50" cy="29" r="7" fill="currentColor"/><rect x="44" y="42" width="12" height="36" rx="5" fill="currentColor"/>`,
      'about',
    ),
    close: svg(`<path d="M24 24 L76 76 M76 24 L24 76" stroke="currentColor" stroke-width="10" stroke-linecap="round"/>`),
    plus: svg(
      `<rect x="10" y="10" width="80" height="80" rx="22" fill="none" stroke="currentColor" stroke-width="7"/>
       <path d="M50 30 V70 M30 50 H70" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>`,
    ),
  };

  const CSS = `
  #t-dim { position: fixed; inset: 0; z-index: 3; background: rgba(4,6,9,0.55); pointer-events: none; }
  #t-title { position: fixed; z-index: 4; top: calc(var(--sat) + 12px); bottom: calc(var(--sab) + 12px);
    left: calc(var(--sal) + 16px); right: calc(var(--sar) + 16px); display: flex; align-items: center; justify-content: center; }
  .t-col { display: flex; flex-direction: column; align-items: center; gap: min(2.2vmin, 16px); text-shadow: 0 3px 10px rgba(0,0,0,0.7); }
  .t-pre, .t-post { font-size: min(5.2vmin, 32px); color: var(--ink); line-height: 1; }
  .t-name { font-size: min(21vmin, 160px); color: var(--me); line-height: 0.95; letter-spacing: -0.01em; }
  .t-post { margin-bottom: min(2vmin, 14px); }
  /* Under the title: Play right below it, then the slot (Best or install card), then Share. Where the screen is
     wider than tall, one row of three columns instead: the slot, Play, Share. */
  .t-row { display: flex; flex-direction: column; align-items: center; gap: min(2.5vmin, 18px); }
  .t-play { order: 1; } .t-slot { order: 2; } .t-share { order: 3; }
  .t-slot:empty { display: none; }
  @media (min-aspect-ratio: 1/1) {
    .t-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center;
      gap: min(4vmin, 40px); width: calc(100vw - var(--sal) - var(--sar) - 32px); }
    .t-slot, .t-play, .t-share { grid-row: 1; }
    .t-slot { grid-column: 1; } .t-play { grid-column: 2; } .t-share { grid-column: 3; }
    .t-slot, .t-share { justify-self: center; }
    .t-slot:empty { display: block; }
    /* The Best sits beside Play, so it's smaller than on the end screen. */
    .t-slot .e-best .icon { width: min(7vmin, 48px); height: min(7vmin, 48px); }
    .t-slot .e-best .num { font-size: min(6.5vmin, 46px); }
    .t-slot .e-best .word { font-size: min(3vmin, 18px); }
    .t-slot .e-best .of { font-size: min(3.6vmin, 24px); }
  }
  .t-slot .line, .t-slot .t-install { margin: 0; }
  .t-btn { display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .t-btn button { border: 0; border-radius: 50%; color: #fff; touch-action: none; }
  .t-btn .word { font-size: min(4vmin, 22px); color: #c9d2dc; }
  .t-play button { border-radius: 999px; font: inherit; font-size: min(9vmin, 52px); padding: 0.3em 1.3em 0.34em;
    background: #3fa34d; box-shadow: 0 6px 0 #2a7434; text-shadow: 0 2px 0 rgba(0,0,0,0.2); }
  .t-share button { width: min(13vmin, 72px); height: min(13vmin, 72px); padding: min(3vmin, 17px);
    background: #3a4556; box-shadow: 0 4px 0 #252d39; }
  .t-note { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(100% + 8px); white-space: nowrap;
    font-size: min(3.6vmin, 18px); background: #e8edf2; color: #10131a; padding: 6px 14px; border-radius: 999px; text-shadow: none; }
  .t-share { position: relative; }
  #t-about { position: fixed; z-index: 4; top: calc(var(--sat) + 12px); right: calc(var(--sar) + 16px);
    display: flex; flex-direction: column; align-items: center; gap: 3px; color: var(--muted); opacity: 0.85; }
  #t-about button { width: 44px; height: 44px; padding: 8px; border: 0; border-radius: 50%; background: rgba(255,255,255,0.08); color: inherit; }
  #t-about .word { font-size: 12px; font-weight: 600; }
  .t-install { display: flex; align-items: center; gap: 12px; max-width: min(80vmin, 420px); padding: 10px 16px;
    border-radius: 18px; background: rgba(22,28,38,0.92); border: 2px dashed #4a5a70; font-size: min(3.6vmin, 18px);
    color: #dfe7ef; text-shadow: none; font-weight: 600; margin-bottom: min(1.5vmin, 10px); }
  .t-install .sym { flex: none; width: 32px; height: 32px; color: #7fd6ff; }
  .t-install small { display: block; color: var(--muted); font-size: 0.8em; margin-top: 2px; }
  #t-card-wrap { position: fixed; inset: 0; z-index: 7; display: flex; align-items: center; justify-content: center; background: rgba(4,6,9,0.55); }
  .t-card { position: relative; width: min(84vmin, 480px); box-sizing: border-box; padding: 22px 26px 24px;
    background: rgba(22,28,38,0.96); border: 2px solid var(--line); border-radius: 24px;
    font-size: min(3.6vmin, 17px); font-weight: 600; line-height: 1.4; color: #dfe7ef; }
  .t-card h2 { margin: 0 0 10px; font-size: 1.6em; color: var(--me); }
  .t-card p { margin: 0 0 10px; }
  .t-card a { color: #7fd6ff; text-decoration: underline; text-underline-offset: 3px; }
  .t-card .muted { color: var(--muted); }
  .t-card .x { position: absolute; top: 12px; right: 12px; width: 40px; height: 40px; padding: 11px; border: 0;
    border-radius: 50%; background: rgba(255,255,255,0.1); color: #fff; }
  `;

  const fmt = (n) => n.toLocaleString('en-US');

  window.titleMock = (state, sym) => {
    if (!document.getElementById('t-css')) {
      const style = document.createElement('style');
      style.id = 't-css';
      style.textContent = CSS;
      document.head.append(style);
    }
    for (const id of ['t-dim', 't-title', 't-about', 't-card-wrap']) document.getElementById(id)?.remove();
    // The game's own Round start, hand and strip give way to the title screen.
    for (const sel of ['#center', '#hand', '#strip', '#dim']) {
      const el = document.querySelector(sel);
      if (el) el.style.visibility = 'hidden';
    }
    const version = document.getElementById('version');
    if (version) {
      version.textContent = 'v42';
      version.hidden = false;
      version.style.zIndex = 8;
    }

    const app = state.startsWith('app');
    const best = state === 'app-best-big' ? { score: 123456, round: 87 } : { score: 1234, round: 9 };
    let slot = '';
    if (app)
      slot = `<div class="line e-best"><div class="icon crown">${sym.crown}</div><div class="num">${fmt(best.score)}</div>
        <div class="word">Best</div><div class="of"><div class="icon flag">${sym.flag}</div><span>${best.round}</span></div></div>`;
    if (state === 'tab-install')
      slot = `<div class="t-install">${ICON.plus}<div>Add Snakes to the Home Screen to keep your Best
        <small>Placeholder for the install card (#72)</small></div></div>`;

    const add = (html) => document.body.insertAdjacentHTML('beforeend', html);
    add(`<div id="t-dim"></div>`);
    add(`<div id="t-title"><div class="t-col">
      <div class="t-pre">The Game Where</div>
      <div class="t-name">Snakes</div>
      <div class="t-post">Eat Each Other</div>
      <div class="t-row">
        <div class="t-slot">${slot}</div>
        <div class="t-btn t-play"><button>Play</button></div>
        <div class="t-btn t-share">${state === 'link-copied' ? '<div class="t-note">Link copied</div>' : ''}
          <button aria-label="Share">${ICON.share}</button><div class="word">Share</div></div>
      </div>
    </div></div>`);
    add(`<div id="t-about"><button aria-label="About">${ICON.about}</button><div class="word">About</div></div>`);
    if (state === 'about')
      add(`<div id="t-card-wrap"><div class="t-card">
        <button class="x" aria-label="Close">${ICON.close}</button>
        <h2>Snakes</h2>
        <p>Made by The Snakes contributors. The Power-ups were drawn by the kids.</p>
        <p>The code is free software under the <a href="#">GNU GPL, version 3 or later</a>.<br>
        The art is shared under <a href="#">CC BY-SA 4.0</a>.</p>
        <p class="muted">Includes PixiJS, under the <a href="#">MIT License</a>.</p>
        <p>All of it, with every license: <a href="#">github.com/djspoons/snakes</a></p>
      </div></div>`);
  };
})();
