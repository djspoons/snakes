// PROTOTYPE DOM overlay: the HUD strip, the grown-ups' settings panel (long-press the gear) and the result card.

import { CHOICES, SLIDERS, TOGGLES, RESTART_KEYS, defaults, toSearch, shortLabel } from './config.js';

const $ = (sel) => document.querySelector(sel);

export function createUI(cfg, { onRestart, onReplay, getStats }) {
  const gear = $('#gear');
  const lengthEl = $('#length');
  const labelEl = $('#label');
  const fpsEl = $('#fps');
  const panel = $('#panel');
  const result = $('#result');

  // Long-press the gear so a child doesn't open the panel by accident. Key "s" also opens it.
  let pressT = null;
  gear.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    gear.classList.add('pressing');
    pressT = setTimeout(() => {
      gear.classList.remove('pressing');
      openPanel();
    }, 600);
  });
  const cancelPress = () => {
    clearTimeout(pressT);
    gear.classList.remove('pressing');
  };
  gear.addEventListener('pointerup', cancelPress);
  gear.addEventListener('pointerleave', cancelPress);
  gear.addEventListener('pointercancel', cancelPress);
  window.addEventListener('keydown', (e) => {
    if (e.key === 's' || e.key === 'S') panel.hidden ? openPanel() : closePanel();
    if (e.key === 'Escape') closePanel();
  });

  function changed(key) {
    history.replaceState(null, '', location.pathname + toSearch(cfg));
    labelEl.textContent = shortLabel(cfg);
    fpsEl.hidden = !cfg.fps;
    syncNotes();
    if (RESTART_KEYS.has(key)) onRestart();
  }

  // ---- build the panel
  const body = $('#panel-body');
  const choiceTitles = { steer: 'Steering', boost: 'Boost gesture', rule: 'Body hit' };
  for (const [key, opts] of Object.entries(CHOICES)) {
    const sec = document.createElement('section');
    sec.innerHTML = `<h3>${choiceTitles[key]}</h3>`;
    const seg = document.createElement('div');
    seg.className = 'seg';
    for (const [id, label] of opts) {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.key = key;
      b.dataset.id = id;
      b.addEventListener('click', () => {
        cfg[key] = id;
        syncChoices();
        changed(key);
      });
      seg.appendChild(b);
    }
    sec.appendChild(seg);
    if (key === 'boost') {
      const note = document.createElement('p');
      note.className = 'note';
      note.id = 'ring-note';
      note.textContent = 'The outer ring only exists with relative steering: with absolute steering this gesture does nothing. Laptop: hold Space or Shift.';
      sec.appendChild(note);
    }
    body.appendChild(sec);
  }
  function syncChoices() {
    body.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', cfg[b.dataset.key] === b.dataset.id));
  }
  function syncNotes() {
    $('#ring-note').classList.toggle('warn', cfg.boost === 'ring' && cfg.steer === 'absolute');
  }

  const tsec = document.createElement('section');
  tsec.innerHTML = '<h3>Switches</h3>';
  for (const [key, label] of TOGGLES) {
    const row = document.createElement('label');
    row.className = 'toggle';
    row.innerHTML = `<input type="checkbox"> <span>${label}${RESTART_KEYS.has(key) ? ' <em>(restarts)</em>' : ''}</span>`;
    const box = row.querySelector('input');
    box.checked = cfg[key];
    box.addEventListener('change', () => {
      cfg[key] = box.checked;
      changed(key);
    });
    row._sync = () => (box.checked = cfg[key]);
    tsec.appendChild(row);
  }
  body.appendChild(tsec);

  const ssec = document.createElement('section');
  ssec.innerHTML = '<h3>Numbers to tune</h3>';
  const sliderRows = [];
  for (const [key, label, , min, max, step, unit, restart] of SLIDERS) {
    const row = document.createElement('div');
    row.className = 'slider';
    row.innerHTML = `<div class="sl-top"><span>${label}${restart ? ' <em>(restarts)</em>' : ''}</span><b></b></div><input type="range" min="${min}" max="${max}" step="${step}">`;
    const input = row.querySelector('input');
    const out = row.querySelector('b');
    const sync = () => {
      input.value = cfg[key];
      out.textContent = `${+Number(cfg[key]).toFixed(2)} ${unit}`;
    };
    sync();
    input.addEventListener('input', () => {
      cfg[key] = Number(input.value);
      sync();
      if (!restart) changed(key);
    });
    input.addEventListener('change', () => {
      if (restart) changed(key);
    });
    sliderRows.push(sync);
    ssec.appendChild(row);
  }
  body.appendChild(ssec);

  const stats = document.createElement('section');
  stats.innerHTML = '<h3>What happened so far</h3><div id="stats"></div>';
  body.appendChild(stats);

  $('#btn-restart').addEventListener('click', () => {
    closePanel();
    onRestart();
  });
  $('#btn-defaults').addEventListener('click', () => {
    Object.assign(cfg, defaults());
    syncChoices();
    sliderRows.forEach((f) => f());
    tsec.querySelectorAll('label').forEach((r) => r._sync());
    changed('worst');
  });
  $('#btn-close').addEventListener('click', closePanel);
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  function openPanel() {
    renderStats();
    panel.hidden = false;
  }
  function closePanel() {
    panel.hidden = true;
  }
  function renderStats() {
    const s = getStats();
    const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) + '%' : '–');
    const row = (name, st) =>
      `<tr><td>${name}</td><td>${Math.round(st.steer)} s</td><td>${pct(st.edge, st.steer)}</td><td>${st.boosts}</td></tr>`;
    $('#stats').innerHTML = `
      <table>
        <tr><th>Steering</th><th>Time steering</th><th>Finger near an edge</th><th>Boosts</th></tr>
        ${row('Absolute', s.input.absolute)}${row('Relative', s.input.relative)}
      </table>
      <p>Games: ${s.games} · Player deaths: head-on ${s.deaths.headon}, body ${s.deaths.body}, bitten to death ${s.deaths.bite} · Bites by the Player: ${s.bites} · Longest Length: ${Math.round(s.best)}</p>
      <p>Frame rate: ${Math.round(s.fps)} fps (Safari caps at 60, or 30 in Low Power Mode) · game logic ${s.timing.logic.toFixed(1)} ms + drawing ${s.timing.draw.toFixed(1)} ms per frame (budget 16.7) · Snakes: ${s.snakes} · Food on the field: ${s.food}</p>`;
  }
  setInterval(() => {
    if (!panel.hidden) renderStats();
  }, 1000);

  syncChoices();
  changed('');

  // ---- result card
  let replayReady = false;
  $('#replay').addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (replayReady) onReplay();
  });
  result.addEventListener('pointerdown', (e) => e.stopPropagation());

  let shownLen = -1;
  let fpsAcc = 0;
  let fpsN = 0;
  return {
    frame(world, fps) {
      const L = Math.floor(world.player.L);
      if (L !== shownLen) {
        lengthEl.textContent = L;
        shownLen = L;
      }
      fpsAcc += fps;
      fpsN++;
      if (fpsN >= 30) {
        fpsEl.textContent = `${Math.round(fpsAcc / fpsN)} fps`;
        fpsAcc = fpsN = 0;
      }
    },
    showResult(L) {
      $('#result-len').textContent = Math.floor(L);
      result.hidden = false;
      replayReady = false;
      $('#replay').classList.remove('ready');
      setTimeout(() => {
        replayReady = true;
        $('#replay').classList.add('ready');
      }, 1000);
    },
    hideResult() {
      result.hidden = true;
    },
  };
}
