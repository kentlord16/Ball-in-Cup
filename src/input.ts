// Turns the phone's motion sensors into the "effective gravity" the ball feels.

import type { Vec } from './physics';

export const G = 9.81;

interface Sample {
  /** acceleration including gravity, device axes (x right, y up) */
  ig: Vec;
  /** linear acceleration without gravity (null if the browser does not provide it) */
  lin: Vec | null;
}

export class Motion {
  active = false;
  /** set once real sensor data has arrived */
  receiving = false;
  private sum: Sample = { ig: { x: 0, y: 0 }, lin: { x: 0, y: 0 } };
  private count = 0;
  private hasLin = true;
  private last: Sample | null = null;
  private gravityLP: Vec = { x: 0, y: G };
  /** +1 for spec-following browsers, -1 for ones with flipped axes */
  private sign = 1;
  private calib: number[] = [];

  /** Must be called from a tap (iOS asks for permission). */
  async start(): Promise<boolean> {
    const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
      .DeviceMotionEvent;
    if (!DME) return false;
    if (typeof DME.requestPermission === 'function') {
      try {
        if ((await DME.requestPermission()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    if (!this.active) window.addEventListener('devicemotion', this.onMotion);
    this.active = true;
    return true;
  }

  stop() {
    window.removeEventListener('devicemotion', this.onMotion);
    this.active = false;
    this.receiving = false;
  }

  private onMotion = (e: DeviceMotionEvent) => {
    const ig = e.accelerationIncludingGravity;
    if (!ig || ig.x == null || ig.y == null) return;
    const a = e.acceleration;
    const igV = toScreen({ x: ig.x, y: ig.y });
    let lin: Vec | null = null;
    if (a && a.x != null && a.y != null) lin = toScreen({ x: a.x, y: a.y });
    else this.hasLin = false;

    // Auto-detect browsers that report the axes upside down: people start
    // the game holding the phone upright, so "up" should read positive.
    if (this.calib.length < 20) {
      this.calib.push(igV.y);
      if (this.calib.length === 20) {
        const avg = this.calib.reduce((s, v) => s + v, 0) / 20;
        if (avg < -4) this.sign = -1;
      }
    }

    this.receiving = true;
    this.sum.ig.x += igV.x;
    this.sum.ig.y += igV.y;
    if (lin && this.sum.lin) {
      this.sum.lin.x += lin.x;
      this.sum.lin.y += lin.y;
    }
    this.count++;
  };

  /**
   * Effective gravity in SCREEN coordinates (y down), averaged over the samples
   * since the last call. `gain` amplifies the phone's own movement (arcade fun),
   * `gScale` scales plain gravity.
   */
  read(gain: number, gScale: number, dt: number): Vec {
    let s: Sample;
    if (this.count > 0) {
      s = {
        ig: { x: this.sum.ig.x / this.count, y: this.sum.ig.y / this.count },
        lin: this.hasLin && this.sum.lin ? { x: this.sum.lin.x / this.count, y: this.sum.lin.y / this.count } : null,
      };
      this.last = s;
    } else if (this.last) {
      s = this.last;
    } else {
      return { x: 0, y: G * gScale };
    }
    this.sum = { ig: { x: 0, y: 0 }, lin: { x: 0, y: 0 } };
    this.count = 0;

    const ig = { x: s.ig.x * this.sign, y: s.ig.y * this.sign };
    let lin: Vec;
    if (s.lin) {
      lin = { x: s.lin.x * this.sign, y: s.lin.y * this.sign };
    } else {
      // no separate linear acceleration: estimate gravity with a low-pass filter
      const k = Math.min(1, dt * 4);
      this.gravityLP.x += (ig.x - this.gravityLP.x) * k;
      this.gravityLP.y += (ig.y - this.gravityLP.y) * k;
      lin = { x: ig.x - this.gravityLP.x, y: ig.y - this.gravityLP.y };
    }
    // reaction to gravity (points "up" in device axes, y up)
    const grav = { x: ig.x - lin.x, y: ig.y - lin.y };
    // The ball feels: gravity (= -reaction) minus the phone's acceleration.
    // Device y is up, screen y is down, so flip y.
    let gx = -grav.x * gScale - lin.x * gain;
    let gy = grav.y * gScale + lin.y * gain;
    // a phone lying flat has no in-screen gravity: keep a little so the ball still hangs
    const inPlane = Math.hypot(grav.x, grav.y);
    if (inPlane < G * 0.35) gy += (G * 0.35 - inPlane) * gScale;
    const m = Math.hypot(gx, gy);
    const cap = 90;
    if (m > cap) {
      gx *= cap / m;
      gy *= cap / m;
    }
    return { x: gx, y: gy };
  }
}

/** Rotate a device-axes vector (x right, y up) into the current screen's axes. */
function toScreen(v: Vec): Vec {
  const angle =
    (screen.orientation && typeof screen.orientation.angle === 'number'
      ? screen.orientation.angle
      : (window as unknown as { orientation?: number }).orientation ?? 0) *
    (Math.PI / 180);
  if (!angle) return v;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y };
}
