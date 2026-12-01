// PROTOTYPE playtest log for grown-ups: every Game played on this device, kept in local storage, shown
// (and copied as text) by holding the version number in the corner for a second, or pressing L.

import { BEST_KEY } from './game.js';

const KEY = 'round-loop.playtestLog';
const MAX_GAMES = 200;
const $ = (sel) => document.querySelector(sel);

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(games) {
  try {
    localStorage.setItem(KEY, JSON.stringify(games.slice(-MAX_GAMES)));
  } catch {}
}

// Adds or updates a Game record (matched by its id).
export function recordGame(rec) {
  const games = load();
  const i = games.findIndex((g) => g.id === rec.id);
  if (i >= 0) games[i] = rec;
  else games.push(rec);
  save(games);
}

const OUTCOME = { cleared: 'cleared', died: 'died', timeout: 'time out', quit: 'left unfinished' };
const s0 = (x) => (x == null ? '–' : `${Math.round(x)} s`);

export function logText(games = load()) {
  if (!games.length) return 'No Games yet.';
  const out = [];
  for (const g of [...games].reverse()) {
    const d = new Date(g.at);
    const when = `${d.toLocaleDateString('en-CA')} ${d.toTimeString().slice(0, 5)}`;
    const head = `${when} · v${g.version} · reached Round ${g.reached} · Score ${g.score}${g.newBest ? ' (new Best)' : ''}${g.startRound > 1 ? ` · started at Round ${g.startRound}` : ''}${g.bot ? ` · played by a ${g.bot} Par Bot` : ''}`;
    out.push(head);
    for (const r of g.rounds) {
      const kind = r.kind === 'regular' ? '' : ` ${r.kind}`;
      const pts = r.points ? ` +${r.points.clear}+${r.points.speed}` : '';
      const len = r.outcome === 'cleared' ? '' : ` at Length ${Math.floor(r.length)} of ${r.goal}${r.cause ? `, ${r.cause}` : ''}`;
      const extras = [
        r.limit ? `limit ${s0(r.limit)}` : '',
        r.bitten ? `Bitten ${r.bitten}×` : '',
        r.pauses ? `paused ${r.pauses}×` : '',
        r.turns ? `iPad turned ${r.turns}×` : '',
        r.fps ? `${r.fps} fps (slowest ${r.fpsLow})` : '',
      ]
        .filter(Boolean)
        .join(', ');
      out.push(`  Round ${r.round}${kind}: ${OUTCOME[r.outcome] ?? r.outcome} in ${s0(r.time)} (Par ${s0(r.par)})${pts}${len}${extras ? ` · ${extras}` : ''}`);
    }
    out.push('');
  }
  return out.join('\n');
}

export function setupLogPanel({ onOpen, onClose }) {
  const panel = $('#log');
  const ver = $('#version');
  const open = () => {
    $('#log-text').textContent = logText();
    panel.hidden = false;
    onOpen?.();
  };
  const close = () => {
    panel.hidden = true;
    onClose?.();
  };
  let t = null;
  ver.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    ver.classList.add('pressing');
    t = setTimeout(() => {
      ver.classList.remove('pressing');
      open();
    }, 1000);
  });
  const cancel = () => {
    clearTimeout(t);
    ver.classList.remove('pressing');
  };
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) ver.addEventListener(ev, cancel);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'l' || e.key === 'L') panel.hidden ? open() : close();
    if (e.key === 'Escape' && !panel.hidden) close();
  });
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  $('#log-close').addEventListener('click', close);
  $('#log-copy').addEventListener('click', async () => {
    const b = $('#log-copy');
    try {
      await navigator.clipboard.writeText(logText());
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Select the text and copy it';
    }
    setTimeout(() => (b.textContent = 'Copy'), 2000);
  });
  $('#log-clear').addEventListener('click', () => {
    if (!confirm('Clear the whole playtest log?')) return;
    save([]);
    $('#log-text').textContent = logText();
  });
  $('#log-best').addEventListener('click', () => {
    if (!confirm('Reset the Best Score on this iPad?')) return;
    try {
      localStorage.removeItem(BEST_KEY);
    } catch {}
  });
  return { isOpen: () => !panel.hidden };
}
