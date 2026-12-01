// PROTOTYPE settings: every knob the playtest can switch or tune.
// Live in the URL (?steer=relative&boost=finger2...) so a combination can be shared as a link.

export const CHOICES = {
  steer: [
    ['absolute', 'Absolute: head turns toward the finger'],
    ['relative', 'Relative: joystick from where the finger first touched'],
  ],
  boost: [
    ['finger2', 'Hold a second finger anywhere'],
    ['ring', 'Push past the outer ring (relative only)'],
    ['doubletap', 'Double-tap and hold'],
  ],
  rule: [
    ['hitter', 'Hitter dies'],
    ['size', 'Size decides (Bite)'],
  ],
};

// [key, label, default, min, max, step, unit, restart?]
export const SLIDERS = [
  ['speed', 'Speed', 150, 60, 320, 5, 'px/s'],
  ['turn', 'Turn rate (small Snake)', 4, 1, 9, 0.1, 'rad/s'],
  ['falloff', 'Turn slow-down at full size', 2.5, 1, 8, 0.1, '×'],
  ['fullLength', 'Full size at Length', 250, 50, 500, 10, ''],
  ['sizeMargin', 'Size-decides margin', 0, 0, 100, 5, '%'],
  ['hitMargin', 'Collision margin (hit area smaller than drawn)', 25, 0, 60, 5, '%'],
  ['boostMult', 'Boost speed', 2.0, 1.2, 3.5, 0.1, '×'],
  ['boostMax', 'Boost budget (most stored)', 1, 0.25, 4, 0.25, 's'],
  ['boostRecharge', 'Time to recharge 1 s of Boost', 5, 1, 15, 0.5, 's'],
  ['ring', 'Joystick ring radius', 70, 30, 160, 5, 'px'],
  ['zoom', 'Zoom', 1.0, 0.5, 1.6, 0.05, '×'],
  ['startLength', 'Start Length', 10, 5, 60, 1, '', true],
  ['bots', 'Bots', 10, 0, 40, 1, '', true],
  ['food', 'Food amount', 1.0, 0.25, 3, 0.25, '×', true],
];

export const TOGGLES = [
  ['worst', 'Worst case (30 long Bots, full Food)', false, true],
  ['lenLabels', 'Length number by every Snake’s head', true],
  ['biteColors', 'Colour the numbers: green = you could Bite it, red = it could Bite you (size decides only)', false],
  ['fps', 'Show frame rate', false],
];

export const RESTART_KEYS = new Set([
  ...SLIDERS.filter((s) => s[7]).map((s) => s[0]),
  ...TOGGLES.filter((t) => t[3]).map((t) => t[0]),
]);

export function defaults() {
  const d = { steer: 'absolute', boost: 'finger2', rule: 'size' };
  for (const [k, , v] of SLIDERS) d[k] = v;
  for (const [k, , v] of TOGGLES) d[k] = v;
  return d;
}

export function fromSearch(search) {
  const cfg = defaults();
  const p = new URLSearchParams(search);
  for (const k of Object.keys(CHOICES)) {
    const v = p.get(k === 'steer' ? 'steer' : k);
    if (v && CHOICES[k].some(([id]) => id === v)) cfg[k] = v;
  }
  for (const [k, , , min, max] of SLIDERS) {
    if (p.has(k)) {
      const v = Number(p.get(k));
      if (Number.isFinite(v)) cfg[k] = Math.min(max, Math.max(min, v));
    }
  }
  for (const [k] of TOGGLES) if (p.has(k)) cfg[k] = p.get(k) === '1';
  return cfg;
}

export function toSearch(cfg) {
  const d = defaults();
  const p = new URLSearchParams();
  for (const k of Object.keys(d)) {
    if (cfg[k] === d[k]) continue;
    p.set(k, typeof cfg[k] === 'boolean' ? (cfg[k] ? '1' : '0') : String(cfg[k]));
  }
  const s = p.toString();
  return s ? '?' + s : '';
}

export function shortLabel(cfg) {
  const steer = cfg.steer === 'absolute' ? 'ABS' : 'REL';
  const boost = { finger2: '2-FINGER', ring: 'RING', doubletap: 'DBL-TAP' }[cfg.boost];
  const rule = cfg.rule === 'hitter' ? 'HITTER DIES' : 'SIZE DECIDES';
  return `${steer} · ${boost} · ${rule}${cfg.worst ? ' · WORST' : ''}`;
}
