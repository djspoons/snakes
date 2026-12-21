// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Diagnostics mode (spec 14): a grown-ups' readout of how the game is running. On the left, what changes as you
// play: the frame rate, and under it whether Counts are sent (spec 16). On the right, what was measured once: this launch's start-up times, shown only while the
// game is still (the title screen, waiting for the first touch, or paused). A triple tap on the Round badge, or on
// "Snakes" on the title screen, turns it on or off, and the device keeps the choice until the next triple tap.
// The taps on the badge aren't taken from the game: they reach the Arena like any other touch, so they also steer,
// and the first one starts a waiting Round or resumes a paused one.

const KEY = 'snakes.diagnostics';
const TAPS = 3;
const GAP_MS = 500; // the most time between one tap and the next
const WINDOW_MS = 1000; // the frame rate is counted over a second

// storage: localStorage, or null when the device blocks it (then the mode lasts until the page closes).
// targets: the elements where a triple tap lands (the Round badge, the title); only those showing count.
// readout: the element that shows the frame rate. startup: the element that shows the start-up times (optional).
// crossing: the Share crossing button, shown while a crossing the recorder caught is kept (optional; issue 200).
export function createDiagnostics({ storage, targets, readout, startup = null, crossing = null }) {
  let on = false;
  try {
    on = storage?.getItem(KEY) === '1';
  } catch {
    // blocked site data: starts off
  }

  // The current second: when it started and the frames drawn in it, and when the last frame was drawn. start and
  // last are null until the next frame.
  let start = null;
  let last = null;
  let frames = 0;
  let fps = null; // the last whole second
  let lowest = null; // the lowest second so far in this Round
  let still = false; // waiting for the first touch, or paused
  let counting = ''; // the Counts line, from src/app/counts.js
  let crossings = 0; // crossings the recorder caught and the device keeps (src/logic/crossings.js)
  // How long the Snakes took to place, in ms of JavaScript (spec 14), and PixiJS to draw: this second's sum, count and
  // worst, and the last whole second's line.
  let msSum = 0, msN = 0, msMax = 0, pxSum = 0, pxMax = 0;
  let drawing = '';

  function show() {
    readout.hidden = !on;
    if (startup) startup.hidden = !(on && still && startup.textContent);
    if (crossing) crossing.hidden = !(on && crossings > 0);
    if (!on) return;
    const rate = fps === null ? '… fps' : lowest === null ? `${fps} fps now` : `${fps} fps now · ${lowest} lowest this Round`;
    readout.textContent = [rate, drawing, counting].filter(Boolean).join('\n');
  }
  function restartWindow() {
    start = last = null;
    frames = 0;
    msSum = msN = msMax = pxSum = pxMax = 0;
  }
  function record(rate) {
    if (msN) drawing = `Snakes ${(msSum / msN).toFixed(1)} ms (${msMax.toFixed(1)} worst) · PixiJS ${(pxSum / msN).toFixed(1)} ms (${pxMax.toFixed(1)} worst)`;
    msSum = msN = msMax = pxSum = pxMax = 0;
    fps = rate;
    lowest = lowest === null ? rate : Math.min(lowest, rate);
    show();
  }

  function toggle() {
    on = !on;
    try {
      if (on) storage?.setItem(KEY, '1');
      else storage?.removeItem(KEY);
    } catch {
      // the choice lasts until the page closes
    }
    restartWindow();
    fps = lowest = null;
    show();
  }

  // The triple tap: three touches on a target, one after another, each within GAP_MS of the one before. A touch
  // that lands while another is still on a target starts the count again, so fingers pressed on it together
  // aren't taps. It listens on the window before the game does, and lets every touch go on.
  let taps = 0;
  let lastTap = -Infinity;
  const held = new Set(); // touches on a target not yet lifted
  const over = (el, e) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!targets.some((el) => over(el, e))) {
        taps = 0;
        return;
      }
      const together = held.size > 0;
      held.add(e.pointerId);
      if (together) {
        taps = 0;
        return;
      }
      taps = e.timeStamp - lastTap <= GAP_MS ? taps + 1 : 1;
      lastTap = e.timeStamp;
      if (taps === TAPS) {
        taps = 0;
        toggle();
      }
    },
    { capture: true },
  );
  // A touch is lifted when it ends, or when the page stops following it, as the game's own input decides.
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(type, (e) => held.delete(e.pointerId), { capture: true });
  }
  window.addEventListener('blur', () => held.clear());

  // Time spent in the background isn't frames that were slow, and touches don't outlast it.
  document.addEventListener('visibilitychange', () => {
    restartWindow();
    held.clear();
  });

  show();

  return {
    // Called once per drawn frame.
    frame(now = performance.now()) {
      if (!on) return;
      if (start === null) {
        start = last = now;
        frames = 0;
        return;
      }
      const gap = now - last;
      last = now;
      if (gap >= WINDOW_MS) {
        // A frame that took a second or more is a slow second of its own. The frames before it, in less than a
        // second, are too few to read, so a new second starts.
        record(Math.round(WINDOW_MS / gap));
        start = now;
        frames = 0;
        return;
      }
      frames++;
      if (now - start < WINDOW_MS) return;
      record(Math.round((frames * 1000) / (now - start)));
      start = now;
      frames = 0;
    },
    // How long, in ms of JavaScript, the Snakes took to place this frame, and PixiJS to draw the frame before.
    snakeMs(ms, pixi = 0) {
      if (!on) return;
      msSum += ms;
      msN++;
      msMax = Math.max(msMax, ms);
      pxSum += pixi;
      pxMax = Math.max(pxMax, pixi);
    },
    // A new Round: the lowest starts again, from the Round's first whole second.
    newRound() {
      restartWindow();
      lowest = null;
      show();
    },
    // Whether the game is still (waiting for the first touch, or paused): the start-up times show only then.
    setStill(s) {
      if (s === still) return;
      still = s;
      show();
    },
    // The Counts line (src/app/counts.js), under the frame rate.
    setCounting(text) {
      counting = text;
      show();
    },
    // How many crossings the device keeps: the Share crossing button shows while there are any.
    setCrossings(n) {
      crossings = n;
      show();
    },
    // The start-up times' text (src/app/startup.js).
    setStartup(text) {
      if (!startup) return;
      startup.textContent = text;
      show();
    },
    get on() {
      return on;
    },
  };
}
