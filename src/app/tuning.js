// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE: the grown-ups' tuning settings for Power-ups (issue "Power-ups prototype"). A long press on the version
// corner (shown at the start of a Game, while paused and on the end screen) opens them. They change
// src/logic/power-ups.js's `tuning` at once and are kept on this iPad for the next launch. How many Power-ups
// there are and where they appear take effect from the next Round.

import { tuning, DEFAULTS } from '../logic/power-ups.js';

const KEY = 'snakes-power-ups-prototype-tuning';
const LONG_PRESS = 800; // ms

// [key, label, step, unit]
const GROUPS = [
  ['Abilities', [
    ['speedMult', 'Super Speed: speed ×', 0.1, ''],
    ['speedTime', 'Super Speed lasts', 1, 's'],
    ['magnetReach', 'Super Magnet: reach ×', 0.5, ''],
    ['magnetPull', 'Super Magnet: pull ×', 0.1, ''],
    ['magnetTime', 'Super Magnet lasts', 1, 's'],
    ['warn', 'Blinks for the last', 0.5, 's'],
  ]],
  ['In the Arena', [
    ['size', 'Size (radius)', 5, ''],
    ['area', 'One per … square units', 250_000, ''],
    ['min', 'At least', 1, ''],
    ['delay', 'Next one after', 1, 's'],
    ['wall', 'Away from the wall', 50, ''],
    ['heads', 'Away from every head', 50, ''],
  ]],
  ['Bots', [
    ['worth', 'Worth, as Food', 1, ''],
    ['passive', 'Passive ×', 0.25, ''],
    ['easy', 'Easy ×', 0.25, ''],
    ['medium', 'Medium ×', 0.25, ''],
    ['good', 'Good ×', 0.25, ''],
  ]],
];

const CSS = `
#tuning { position: fixed; inset: 0; z-index: 30; display: flex; align-items: center; justify-content: center;
  background: rgba(4,6,9,0.75); touch-action: pan-y; }
#tuning .card { background: #1b2230; color: #e8edf3; border-radius: 16px; padding: 14px 18px; max-height: 92vh;
  overflow: auto; width: min(92vw, 860px); font: 14px/1.3 system-ui, sans-serif; -webkit-overflow-scrolling: touch; }
#tuning h2 { margin: 0 0 4px; font-size: 18px; }
#tuning .note { color: #9aa6b4; font-size: 12px; margin: 0 0 8px; }
#tuning .cols { display: flex; flex-wrap: wrap; gap: 4px 22px; }
#tuning .col { flex: 1 1 250px; }
#tuning h3 { margin: 8px 0 4px; font-size: 13px; color: #9aa6b4; text-transform: uppercase; letter-spacing: 0.05em; }
#tuning .row { display: flex; align-items: center; gap: 6px; padding: 3px 0; }
#tuning .row .lab { flex: 1; font-size: 13px; }
#tuning .row .val { width: 64px; text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
#tuning .row.changed .val { color: #ffd166; }
#tuning button { font: inherit; color: #fff; background: #2f3a4e; border: 0; border-radius: 10px; min-width: 40px;
  height: 36px; touch-action: manipulation; }
#tuning .foot { display: flex; gap: 12px; justify-content: flex-end; margin-top: 12px; }
#tuning .foot button { padding: 0 18px; }
#tuning .foot .done { background: #3fa34d; }
`;

// Called once at startup: loads what was kept, and makes the version corner open the settings on a long press.
export function initTuning(versionEl) {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const k of Object.keys(DEFAULTS)) if (Number.isFinite(kept[k])) tuning[k] = kept[k];
  } catch {
    // nothing kept, or no storage: the starting values
  }
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  versionEl.style.pointerEvents = 'auto';
  versionEl.style.touchAction = 'none';
  let timer = null;
  const cancel = () => clearTimeout(timer);
  versionEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    cancel();
    timer = setTimeout(open, LONG_PRESS);
  });
  versionEl.addEventListener('pointerup', cancel);
  versionEl.addEventListener('pointercancel', cancel);
  versionEl.addEventListener('pointerleave', cancel);
}

const fmt = (k, v) => (k === 'area' ? `${(v / 1e6).toFixed(2)}M` : String(Math.round(v * 100) / 100));

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(tuning));
  } catch {
    // no storage: the values last until the app closes
  }
}

function open() {
  if (document.getElementById('tuning')) return;
  const el = document.createElement('div');
  el.id = 'tuning';
  const cols = GROUPS.map(
    ([title, rows]) =>
      `<div class="col"><h3>${title}</h3>` +
      rows
        .map(([k, label, , unit]) =>
          `<div class="row" data-k="${k}"><span class="lab">${label}</span>` +
          `<button data-d="-1">−</button><span class="val" data-unit="${unit}"></span><button data-d="1">+</button></div>`)
        .join('') +
      '</div>',
  ).join('');
  el.innerHTML =
    '<div class="card"><h2>Power-ups: grown-ups’ settings</h2>' +
    '<p class="note">Prototype. Changes work at once, except how many there are and where they appear, which start ' +
    'with the next Round. They’re kept on this iPad. Yellow: changed from the starting value.</p>' +
    `<div class="cols">${cols}</div>` +
    '<div class="foot"><button class="reset">Starting values</button><button class="done">Done</button></div></div>';
  const steps = Object.fromEntries(GROUPS.flatMap(([, rows]) => rows.map(([k, , st]) => [k, st])));
  const show = () => {
    for (const row of el.querySelectorAll('.row')) {
      const k = row.dataset.k;
      const val = row.querySelector('.val');
      val.textContent = fmt(k, tuning[k]) + (val.dataset.unit ? ` ${val.dataset.unit}` : '');
      row.classList.toggle('changed', tuning[k] !== DEFAULTS[k]);
    }
  };
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('done')) {
      el.remove();
      return;
    }
    if (b.classList.contains('reset')) Object.assign(tuning, DEFAULTS);
    else {
      const k = b.closest('.row').dataset.k;
      const st = steps[k];
      tuning[k] = Math.max(k === 'area' || k === 'size' ? st : 0, Math.round((tuning[k] + Number(b.dataset.d) * st) / st) * st);
      tuning[k] = Math.round(tuning[k] * 1000) / 1000;
    }
    save();
    show();
  });
  // The page stops touchmove everywhere (no scrolling the game); let the settings scroll.
  el.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
  show();
  document.body.appendChild(el);
}
