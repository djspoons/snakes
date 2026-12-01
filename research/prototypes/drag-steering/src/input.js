// PROTOTYPE input: turns touches into the same control a Bot outputs, { angle, boost }.
// Steering: absolute (head turns toward the finger) or relative (joystick from where the finger first touched).
// Boost: a second finger held anywhere, pushing past the joystick's outer ring, or double-tap and hold.

const DEADZONE = 10; // px
const DOUBLE_TAP_GAP = 300; // ms between lifting and touching again
const EDGE_BAND = 44; // px: where iPad system edge swipes start

export class Input {
  constructor(el, cfg) {
    this.cfg = cfg;
    this.pointers = new Map(); // id -> { x, y, t }
    this.steerId = null;
    this.anchor = null; // relative steering origin
    this.steerBoost = false; // double-tap-and-hold
    this.lastUp = -1e9;
    this.keyBoost = false;
    this.onFirstTouch = null;
    this.onAnyTouch = null;
    this.stats = { absolute: { steer: 0, edge: 0, boosts: 0 }, relative: { steer: 0, edge: 0, boosts: 0 } };
    this._wasBoost = false;
    this.lastControl = { angle: null, boost: false };

    const opts = { passive: false };
    el.addEventListener('pointerdown', (e) => this._down(e), opts);
    el.addEventListener('pointermove', (e) => this._move(e), opts);
    el.addEventListener('pointerup', (e) => this._up(e), opts);
    el.addEventListener('pointercancel', (e) => this._up(e), opts);
    el.addEventListener('lostpointercapture', (e) => this._up(e), opts);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.key === 'Shift') {
        this.keyBoost = true;
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.key === 'Shift') this.keyBoost = false;
    });
    window.addEventListener('blur', () => this.reset());
  }

  reset() {
    this.pointers.clear();
    this.steerId = null;
    this.anchor = null;
    this.steerBoost = false;
    this.keyBoost = false;
  }

  _down(e) {
    e.preventDefault();
    try {
      e.target.setPointerCapture(e.pointerId);
    } catch {}
    const now = performance.now();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });
    this.onAnyTouch?.();
    if (this.steerId == null) {
      this.steerId = e.pointerId;
      this.anchor = { x: e.clientX, y: e.clientY };
      this.steerBoost = this.cfg.boost === 'doubletap' && now - this.lastUp < DOUBLE_TAP_GAP;
      this.onFirstTouch?.();
    }
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    p.x = e.clientX;
    p.y = e.clientY;
  }

  _up(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (e.pointerId === this.steerId) {
      this.lastUp = performance.now();
      this.steerId = null;
      this.steerBoost = false;
      // Another finger still down takes over steering, from where it is now.
      const next = this.pointers.entries().next();
      if (!next.done) {
        const [id, p] = next.value;
        this.steerId = id;
        this.anchor = { x: p.x, y: p.y };
      } else this.anchor = null;
    }
  }

  get ringRadius() {
    return this.cfg.ring;
  }
  get followRadius() {
    return this.cfg.boost === 'ring' ? this.cfg.ring + 45 : this.cfg.ring;
  }

  // head: where the Player's head is on screen (px); dt for stats.
  control(head, dt, screenW, screenH) {
    const cfg = this.cfg;
    const finger = this.steerId != null ? this.pointers.get(this.steerId) : null;
    let angle = null;
    let boost = this.keyBoost;
    this.ringBoost = false;
    if (finger) {
      if (cfg.steer === 'absolute') {
        const dx = finger.x - head.x;
        const dy = finger.y - head.y;
        if (Math.hypot(dx, dy) > DEADZONE * 1.5) angle = Math.atan2(dy, dx);
      } else {
        let dx = finger.x - this.anchor.x;
        let dy = finger.y - this.anchor.y;
        let d = Math.hypot(dx, dy);
        const follow = this.followRadius;
        if (d > follow) {
          // floating joystick: the origin trails the finger so it never needs to travel far
          this.anchor.x = finger.x - (dx / d) * follow;
          this.anchor.y = finger.y - (dy / d) * follow;
          dx = finger.x - this.anchor.x;
          dy = finger.y - this.anchor.y;
          d = follow;
        }
        if (d > DEADZONE) angle = Math.atan2(dy, dx);
        if (cfg.boost === 'ring' && d > this.ringRadius) {
          boost = true;
          this.ringBoost = true;
        }
      }
      if (cfg.boost === 'finger2' && this.pointers.size >= 2) boost = true;
      if (cfg.boost === 'doubletap' && this.steerBoost) boost = true;

      const st = this.stats[cfg.steer];
      st.steer += dt;
      if (finger.x < EDGE_BAND || finger.y < EDGE_BAND || finger.x > screenW - EDGE_BAND || finger.y > screenH - EDGE_BAND) st.edge += dt;
    }
    if (boost && !this._wasBoost) this.stats[cfg.steer].boosts++;
    this._wasBoost = boost;
    this.lastControl = { angle, boost };
    return this.lastControl;
  }

  // What the HUD needs to draw the finger / joystick.
  view() {
    const finger = this.steerId != null ? this.pointers.get(this.steerId) : null;
    return {
      finger,
      anchor: this.anchor,
      extra: [...this.pointers.entries()].filter(([id]) => id !== this.steerId).map(([, p]) => p),
      edgeBand: EDGE_BAND,
    };
  }
}
