// SPDX-FileCopyrightText: 2026 The Snakes contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// PROTOTYPE, throwaway (issue 152, map issue 148): where Charms sit on the title screen, and how the Player's own
// egg differs from the ones friends sent. Three structurally different placements, each with 0 to 30 received eggs.
// window.charmMock({ variant: 'A'|'B'|'C', received: n, own: true|false }) draws them over the title screen.
(() => {
  const COLOURS = ['#ff5d8f', '#4cc9f0', '#7bd389', '#ff8c42', '#8b7bff', '#2ec4b6', '#ffd23f', '#f2f2f2', '#ff4d4d', '#9ad1ff'];
  const OWN = '#e85dff';
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (h, to, t) => '#' + hex(h).map((v, i) => Math.round(v + (hex(to)[i] - v) * t).toString(16).padStart(2, '0')).join('');
  let uid = 0;
  // The speckled egg settled on issue 149, in a 100x120 box.
  function egg(c, size, delay = 0) {
    const id = 'ce' + ++uid, d = mix(c, '#000000', 0.5);
    const sp = [[38, 40, 3], [60, 34, 2.5], [48, 58, 3.5], [66, 66, 2.6], [32, 74, 2.4], [56, 84, 3], [44, 96, 2], [72, 48, 1.8]];
    return `<svg class="cegg" viewBox="0 0 100 120" width="${size}" height="${size * 1.2}" style="animation-delay:${delay}s">
      <defs><radialGradient id="${id}" cx="38%" cy="30%" r="78%"><stop offset="0" stop-color="${mix(c, '#ffffff', 0.55)}"/><stop offset="0.45" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, '#000000', 0.45)}"/></radialGradient>
      <clipPath id="${id}c"><path d="M50 6 C76 6 92 52 92 76 C92 102 74 116 50 116 C26 116 8 102 8 76 C8 52 24 6 50 6Z"/></clipPath></defs>
      <path d="M50 6 C76 6 92 52 92 76 C92 102 74 116 50 116 C26 116 8 102 8 76 C8 52 24 6 50 6Z" fill="url(#${id})"/>
      <g clip-path="url(#${id}c)" fill="${d}" opacity="0.55">${sp.map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.8}"/>`).join('')}</g>
      <ellipse cx="36" cy="30" rx="6" ry="11" fill="#fff" opacity="0.35" transform="rotate(-25 36 30)"/></svg>`;
  }
  // A little nest of twigs under an egg: the Player's own egg sits in one.
  function nest(w) {
    let tw = '';
    for (let i = 0; i < 9; i++) tw += `<path d="M${6 + i * 10} ${18 + (i % 2) * 3} q${20} ${-10 + (i % 3) * 4} ${36} ${2}" stroke="${i % 2 ? '#a07040' : '#7a5230'}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
    return `<svg class="cnest" viewBox="0 0 120 34" width="${w}" height="${w * 0.28}"><ellipse cx="60" cy="22" rx="56" ry="11" fill="#5a3b20"/>${tw}</svg>`;
  }
  const css = `
    #charm-layer { position: fixed; inset: 0; z-index: 5; pointer-events: none; }
    #charm-layer .cegg { display: block; transform-origin: 50% 90%; animation: cwob 4.2s ease-in-out infinite; filter: drop-shadow(0 3px 3px rgba(0,0,0,.5)); }
    @keyframes cwob { 0%, 80%, 100% { transform: rotate(0); } 84% { transform: rotate(-8deg); } 88% { transform: rotate(7deg); } 92% { transform: rotate(-3deg); } 96% { transform: rotate(1deg); } }
    #charm-layer .own { position: absolute; display: flex; flex-direction: column; align-items: center; }
    #charm-layer .own .cnest { margin-top: -14%; }
    #charm-layer .shelf { position: absolute; display: flex; align-items: flex-end; justify-content: center; flex-wrap: wrap-reverse; }
    #charm-layer .plank { position: absolute; height: 8px; border-radius: 4px; background: linear-gradient(#6b4a2b, #3e2a17); box-shadow: 0 4px 8px rgba(0,0,0,.5); }
    #charm-layer .pile { position: absolute; }
    #charm-layer .pile > svg, #charm-layer .scatter > svg { position: absolute; }
  `;
  window.charmMock = ({ variant = 'A', received = 5, own = true } = {}) => {
    document.getElementById('charm-layer')?.remove();
    if (!document.getElementById('charm-css')) {
      const s = document.createElement('style'); s.id = 'charm-css'; s.textContent = css; document.head.append(s);
    }
    const L = document.createElement('div'); L.id = 'charm-layer'; document.body.append(L);
    const W = innerWidth, H = innerHeight, vmin = Math.min(W, H), wide = W > H;
    const cs = getComputedStyle(document.documentElement);
    const px = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
    const sat = px('--sat'), sab = px('--sab');
    const cols = (i) => COLOURS[i % COLOURS.length];
    const rnd = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
    const share = document.querySelector('.t-share')?.getBoundingClientRect();
    const slot = document.querySelector('.t-slot')?.getBoundingClientRect();
    const play = document.querySelector('.t-play')?.getBoundingClientRect();

    if (variant === 'A') {
      // A. A shelf along the bottom: received eggs stand in a row on a plank; your own egg sits in its nest at the left end.
      // One row: when the plank is full, eggs overlap, each a little to the right of the one before, newest in front.
      const size = Math.min(vmin * 0.075, 46);
      const bottom = sab + 14, left = W * 0.08, width = W * 0.84;
      L.insertAdjacentHTML('beforeend', `<div class="plank" style="left:${left}px;width:${width}px;bottom:${bottom}px"></div>`);
      const ownW = own ? size * 1.9 : 0;
      if (own) L.insertAdjacentHTML('beforeend', `<div class="own" style="left:${left + 6}px;bottom:${bottom + 4}px">${egg(OWN, size * 1.25)}${nest(ownW)}</div>`);
      const x0 = left + ownW + 18, room = width - ownW - 24 - size;
      const step = received > 1 ? Math.min(size * 1.35, room / (received - 1)) : 0;
      L.insertAdjacentHTML('beforeend', `<div class="pile" style="left:${x0}px;bottom:${bottom + 7}px;width:${room + size}px;height:${size * 1.2}px">${
        Array.from({ length: received }, (_, i) => egg(cols(i), size, rnd(i) * 4).replace('<svg ', `<svg style="left:${i * step}px;bottom:0;animation-delay:${rnd(i) * 4}s" `)).join('')}</div>`);
    } else if (variant === 'B') {
      // B. A corner pile, top left (About is top right): your own egg big in its nest, received eggs heaped beside and
      // around it, getting smaller as there are more.
      const size = Math.min(vmin * 0.07, 42);
      const x0 = 18, y0 = sat + 14;
      if (own) L.insertAdjacentHTML('beforeend', `<div class="own" style="left:${x0}px;top:${y0}px">${egg(OWN, size * 1.4)}${nest(size * 2.1)}</div>`);
      const pile = document.createElement('div'); pile.className = 'pile';
      pile.style.left = `${x0 + (own ? size * 2.3 : 0)}px`; pile.style.top = `${y0}px`;
      const s = received > 12 ? size * 0.7 : size, per = Math.max(3, Math.floor((wide ? W * 0.22 : W * 0.26) / (s * 0.9)));
      pile.innerHTML = Array.from({ length: received }, (_, i) => {
        const r = Math.floor(i / per), c = i % per;
        return egg(cols(i), s, rnd(i) * 4).replace('<svg ', `<svg style="left:${c * s * 0.9 + (r % 2) * s * 0.45}px;top:${r * s * 1.05}px;animation-delay:${rnd(i) * 4}s" `);
      }).join('');
      L.append(pile);
    } else {
      // C. Scattered on the Arena: received eggs lie about the dimmed Arena around the edges, away from the buttons;
      // your own egg sits in its nest right by the slot (next to the Best).
      const size = Math.min(vmin * 0.065, 40);
      const boxes = [share, slot, play].filter(Boolean);
      const head = document.querySelector('.t-head')?.getBoundingClientRect();
      if (head) boxes.push(head);
      const hits = (x, y) => boxes.some((b) => x > b.left - size * 1.5 && x < b.right + size * 0.5 && y > b.top - size * 1.6 && y < b.bottom + size * 0.6);
      const sc = document.createElement('div'); sc.className = 'scatter'; sc.style.cssText = 'position:absolute;inset:0';
      let placed = 0, tries = 0;
      const spots = [];
      while (placed < received && tries < 4000) {
        tries++;
        const x = 20 + rnd(tries * 3.1) * (W - 40 - size), y = sat + 70 + rnd(tries * 7.7) * (H - sat - sab - 90 - size * 1.2);
        if (hits(x, y) || spots.some(([a, b]) => Math.hypot(a - x, b - y) < size * 1.5)) continue;
        spots.push([x, y]);
        sc.insertAdjacentHTML('beforeend', egg(cols(placed), size, rnd(placed) * 4).replace('<svg ', `<svg style="left:${x}px;top:${y}px;transform:rotate(${(rnd(placed * 5) - 0.5) * 40}deg)" `));
        placed++;
      }
      L.append(sc);
      if (own) {
        const anchor = wide ? play : share;
        const ox = wide ? anchor.left - size * 3.4 : anchor.left - size * 3.6, oy = wide ? anchor.top + anchor.height / 2 - size * 1.3 : anchor.top - size * 0.2;
        L.insertAdjacentHTML('beforeend', `<div class="own" style="left:${ox}px;top:${oy}px">${egg(OWN, size * 1.35)}${nest(size * 2.1)}</div>`);
      }
    }
  };
})();
