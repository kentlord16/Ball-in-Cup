// Ball-in-cup physics. Units are meters and seconds, y points DOWN (screen style).
//
// The simulation runs in the frame of the toy you are holding (= the phone).
// If the phone accelerates by `a`, the ball feels a pseudo-force of `-a`, so the
// caller passes in one "effective gravity" vector: real gravity (which also tilts
// with the phone) minus the phone's own acceleration. Jerk the phone up and stop,
// and the ball keeps going: exactly like the real toy.
//
// The cup can also be moved directly (touch / mouse mode); it is then a moving
// kinematic body and the string anchor moves with it.

export interface Vec {
  x: number;
  y: number;
}

export interface ToyConfig {
  /** string length */
  L: number;
  /** ball radius */
  r: number;
  /** inner half-width of the cup */
  w: number;
  /** cup depth (base to rim) */
  H: number;
  /** wall thickness */
  t: number;
  /** how far the rim flares outwards */
  flare: number;
  handleLen: number;
  handleR: number;
  /** bounciness of wood on wood */
  restitution: number;
  /** tangential damping on contact (0..1 per impact) */
  friction: number;
  /** arcade assist: steers a falling ball towards the cup (m/s² per m) */
  magnet: number;
  /** arcade assist: sideways push that curls a rising ball around the cup (m/s²) */
  guide: number;
  /** arcade assist: how hard the magnet cancels sideways drift (1/s) */
  magnetDamp: number;
  /** relative speed under which a ball in the cup counts as settled */
  settleSpeed: number;
  /** how long it has to stay settled (s) */
  settleTime: number;
}

const base = {
  L: 0.125,
  r: 0.016,
  H: 0.036,
  t: 0.008,
  flare: 0.005,
  handleLen: 0.085,
  handleR: 0.0075,
  restitution: 0.38,
  friction: 0.12,
};

export const ARCADE: ToyConfig = { ...base, w: 0.031, magnet: 220, magnetDamp: 14, guide: 70, settleSpeed: 0.45, settleTime: 0.12 };
export const PRO: ToyConfig = { ...base, w: 0.0245, magnet: 0, magnetDamp: 0, guide: 0, settleSpeed: 0.3, settleTime: 0.2 };

export type Phase = 'hanging' | 'flying' | 'caught' | 'dumping';

export type SimEvent =
  | { type: 'hit'; strength: number; part: 'cup' | 'inside' | 'handle' }
  | { type: 'yank'; strength: number }
  | { type: 'launch' }
  | { type: 'catch'; aroundTheWorld: boolean; airTime: number; bounces: number }
  | { type: 'miss'; bonked: boolean };

interface Capsule {
  a: Vec;
  b: Vec;
  R: number;
  part: 'cup' | 'inside' | 'handle';
}

const SUBSTEP = 1 / 600;

export class Sim {
  cfg: ToyConfig;
  /** ball position / velocity (world) */
  p: Vec = { x: 0, y: 0 };
  v: Vec = { x: 0, y: 0 };
  /** cup base position / velocity (world) */
  cup: Vec = { x: 0, y: 0 };
  cupV: Vec = { x: 0, y: 0 };
  phase: Phase = 'hanging';
  /** ball spin angle, for drawing */
  spin = 0;
  airTime = 0;
  caughtFor = 0;
  private settle = 0;
  private turned = 0;
  private lastAngle = 0;
  private bounces = 0;
  private bonked = false;
  private peak = 0;
  private caps: Capsule[] = [];
  readonly anchor: Vec;

  constructor(cfg: ToyConfig) {
    this.cfg = cfg;
    this.anchor = { x: cfg.handleR, y: 0.026 };
    this.build();
    this.reset();
  }

  setConfig(cfg: ToyConfig) {
    this.cfg = cfg;
    this.build();
  }

  private build() {
    const { w, t, H, flare, handleLen, handleR } = this.cfg;
    const ox = w + t / 2; // wall centre line
    const neck = handleR + 0.004;
    this.caps = [
      // walls (flared at the top)
      { a: { x: -ox, y: -t / 2 }, b: { x: -ox - flare, y: -H }, R: t / 2, part: 'cup' },
      { a: { x: ox, y: -t / 2 }, b: { x: ox + flare, y: -H }, R: t / 2, part: 'cup' },
      // floor of the cup
      { a: { x: -ox, y: -t / 2 }, b: { x: ox, y: -t / 2 }, R: t / 2, part: 'inside' },
      // bell-shaped underside narrowing into the handle
      { a: { x: -ox, y: -t / 2 }, b: { x: -neck, y: 0.014 }, R: t / 2, part: 'cup' },
      { a: { x: ox, y: -t / 2 }, b: { x: neck, y: 0.014 }, R: t / 2, part: 'cup' },
      // handle
      { a: { x: 0, y: 0.014 }, b: { x: 0, y: 0.014 + handleLen }, R: handleR, part: 'handle' },
    ];
  }

  /** Ball hanging still under the cup. */
  reset() {
    const { L, r, handleR, handleLen } = this.cfg;
    // hang straight down, or against the handle if the string is too short to clear it
    const clearsHandle = this.anchor.y + L - r > 0.014 + handleLen + handleR;
    const dx = clearsHandle ? 0 : handleR + r + 0.001 - this.anchor.x;
    this.p = { x: this.cup.x + this.anchor.x + dx, y: this.cup.y + this.anchor.y + Math.sqrt(L * L - dx * dx) };
    this.v = { x: this.cupV.x, y: this.cupV.y };
    this.phase = 'hanging';
    this.settle = 0;
    this.caughtFor = 0;
  }

  anchorWorld(): Vec {
    return { x: this.cup.x + this.anchor.x, y: this.cup.y + this.anchor.y };
  }

  /** Ball position relative to the cup base. */
  local(): Vec {
    return { x: this.p.x - this.cup.x, y: this.p.y - this.cup.y };
  }

  /** Is the ball centre inside the cup's bowl? */
  inCup(): boolean {
    const { w, t, H, r } = this.cfg;
    const l = this.local();
    return Math.abs(l.x) < w + 0.002 && l.y < -t + 0.002 && l.y > -H - r * 0.4;
  }

  /** Pop a caught ball back out so the next round can start. */
  dump(dir = 1) {
    if (this.phase !== 'caught') return;
    this.phase = 'dumping';
    this.v = { x: this.cupV.x + dir * 0.55, y: this.cupV.y - 1.25 };
  }

  /**
   * Advance by `dt` seconds. `g` is the effective gravity in the toy's frame.
   * The cup moves linearly from its current position to `cupTo` over the step.
   */
  step(dt: number, g: Vec, cupTo?: Vec): SimEvent[] {
    const events: SimEvent[] = [];
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    const h = dt / n;
    const from = { ...this.cup };
    const to = cupTo ?? from;
    this.cupV = { x: (to.x - from.x) / dt, y: (to.y - from.y) / dt };
    for (let i = 1; i <= n; i++) {
      this.cup = { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n };
      this.substep(h, g, events);
    }
    this.track(dt, events);
    return events;
  }

  private substep(h: number, g: Vec, events: SimEvent[]) {
    const c = this.cfg;
    let ax = g.x;
    const ay = g.y;

    if (c.magnet > 0 || c.guide > 0) {
      const l = this.local();
      const relVy = this.v.y - this.cupV.y;
      // Arcade assist 1: a ball shooting up past the cup is nudged outwards so it
      // curls around the rim instead of smacking the underside.
      const clear = c.w + c.t + c.flare + c.r + 0.004;
      if (
        c.guide > 0 &&
        this.phase !== 'caught' &&
        this.phase !== 'dumping' &&
        relVy < -0.8 &&
        l.y > -c.H - c.r &&
        l.y < this.anchor.y + 0.05 &&
        Math.abs(l.x) < clear
      ) {
        ax += (l.x >= 0 ? 1 : -1) * c.guide;
      }
      // Arcade assist 2: a falling ball above the cup drifts towards its centre.
      if (c.magnet > 0 && this.phase === 'flying' && relVy > 0 && l.y < -c.H && l.y > -c.H - 0.12 && Math.abs(l.x) < 0.08) {
        ax += -l.x * c.magnet - (this.v.x - this.cupV.x) * c.magnetDamp;
      }
    }

    this.v.x += ax * h;
    this.v.y += ay * h;
    this.p.x += this.v.x * h;
    this.p.y += this.v.y * h;

    // Collide with the toy.
    for (const cap of this.caps) {
      const A = { x: this.cup.x + cap.a.x, y: this.cup.y + cap.a.y };
      const B = { x: this.cup.x + cap.b.x, y: this.cup.y + cap.b.y };
      const abx = B.x - A.x;
      const aby = B.y - A.y;
      const len2 = abx * abx + aby * aby;
      let u = ((this.p.x - A.x) * abx + (this.p.y - A.y) * aby) / len2;
      u = Math.max(0, Math.min(1, u));
      const qx = A.x + abx * u;
      const qy = A.y + aby * u;
      let dx = this.p.x - qx;
      let dy = this.p.y - qy;
      const dist = Math.hypot(dx, dy);
      const minD = cap.R + c.r;
      if (dist >= minD) continue;
      if (dist < 1e-9) {
        dx = 0;
        dy = -1;
      } else {
        dx /= dist;
        dy /= dist;
      }
      this.p.x = qx + dx * minD;
      this.p.y = qy + dy * minD;
      const rvx = this.v.x - this.cupV.x;
      const rvy = this.v.y - this.cupV.y;
      const vn = rvx * dx + rvy * dy;
      if (vn < 0) {
        const tx = rvx - vn * dx;
        const ty = rvy - vn * dy;
        // soft contacts don't bounce (lets the ball settle instead of buzzing)
        const e = -vn < 0.25 ? 0 : c.restitution;
        const nx = tx * (1 - c.friction) - vn * e * dx;
        const ny = ty * (1 - c.friction) - vn * e * dy;
        this.v.x = nx + this.cupV.x;
        this.v.y = ny + this.cupV.y;
        if (-vn > 0.35) {
          events.push({ type: 'hit', strength: -vn, part: cap.part });
          if (this.phase === 'flying') {
            this.bounces++;
            if (cap.part === 'cup') this.bonked = true;
          }
        }
      }
    }

    // The string: inextensible, only pulls.
    const an = this.anchorWorld();
    const sx = this.p.x - an.x;
    const sy = this.p.y - an.y;
    const d = Math.hypot(sx, sy);
    if (d > c.L) {
      const nx = sx / d;
      const ny = sy / d;
      this.p.x = an.x + nx * c.L;
      this.p.y = an.y + ny * c.L;
      const vr = (this.v.x - this.cupV.x) * nx + (this.v.y - this.cupV.y) * ny;
      if (vr > 0) {
        this.v.x -= nx * vr * 1.12;
        this.v.y -= ny * vr * 1.12;
        if (vr > 0.6) events.push({ type: 'yank', strength: vr });
      }
    }

    // very light air drag + rolling spin
    this.v.x *= 1 - 0.05 * h;
    this.v.y *= 1 - 0.05 * h;
    this.spin += ((this.v.x - this.cupV.x) / c.r) * h;
  }

  private track(dt: number, events: SimEvent[]) {
    const c = this.cfg;
    const l = this.local();
    const rel = Math.hypot(this.v.x - this.cupV.x, this.v.y - this.cupV.y);
    const angle = Math.atan2(l.y - this.anchor.y, l.x - this.anchor.x);

    switch (this.phase) {
      case 'hanging':
        // ball got above the string's knot: it's in the air
        if (l.y < this.anchor.y - 0.012) {
          this.phase = 'flying';
          this.airTime = 0;
          this.turned = 0;
          this.bounces = 0;
          this.bonked = false;
          this.lastAngle = angle;
          this.settle = 0;
          this.peak = l.y;
          events.push({ type: 'launch' });
        }
        break;
      case 'flying': {
        this.airTime += dt;
        this.peak = Math.min(this.peak, l.y);
        let da = angle - this.lastAngle;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        this.turned += da;
        this.lastAngle = angle;
        if (this.inCup() && rel < c.settleSpeed) {
          this.settle += dt;
          if (this.settle >= c.settleTime) {
            this.phase = 'caught';
            this.caughtFor = 0;
            events.push({
              type: 'catch',
              aroundTheWorld: Math.abs(this.turned) > Math.PI * 1.75,
              airTime: this.airTime,
              bounces: this.bounces,
            });
          }
        } else {
          this.settle = 0;
        }
        const relVy = this.v.y - this.cupV.y;
        if (l.y > this.anchor.y + c.L * 0.55 && relVy > 0) {
          this.phase = 'hanging';
          // only a real toss (ball got up to the rim) counts as a miss; a big swing doesn't
          if (this.peak < -c.H + c.r || this.bonked) events.push({ type: 'miss', bonked: this.bonked });
        }
        break;
      }
      case 'caught':
        this.caughtFor += dt;
        if (!this.inCup()) {
          // tossed it straight out of the cup again? keep playing
          this.phase = l.y < -c.H ? 'flying' : 'hanging';
          this.airTime = 0;
          this.turned = 0;
          this.bounces = 0;
          this.bonked = false;
          this.lastAngle = angle;
          this.peak = l.y;
        }
        break;
      case 'dumping':
        if (l.y > this.anchor.y + 0.03) this.phase = 'hanging';
        break;
    }
  }
}
