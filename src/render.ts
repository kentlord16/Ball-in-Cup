import type { Sim, Vec } from './physics';
import type { Skin } from './skins';

interface Popup {
  tag: string;
  text: string;
  x: number;
  y: number;
  age: number;
  life: number;
  size: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
  rot: number;
  vr: number;
}

const ROPE_N = 16;
const CONFETTI = ['#e53935', '#fdd835', '#4fc3f7', '#43a047', '#ff7ad9', '#ffffff'];

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  private dpr = 1;
  /** pixels per meter */
  s = 1000;
  /** screen position of world origin (cup home) */
  origin: Vec = { x: 0, y: 0 };
  private rope: Vec[] = [];
  private ropePrev: Vec[] = [];
  private popups: Popup[] = [];
  private parts: Particle[] = [];
  private shake = 0;
  private time = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    // fit the whole reach of the string (±0.13 m sideways, -0.11..+0.16 m vertically)
    this.s = Math.min((this.W * 0.44) / 0.135, (this.H * 0.72) / 0.29);
    this.origin = { x: this.W / 2, y: this.H * 0.47 };
  }

  toScreen(p: Vec): Vec {
    return { x: this.origin.x + p.x * this.s, y: this.origin.y + p.y * this.s };
  }

  toWorld(x: number, y: number): Vec {
    return { x: (x - this.origin.x) / this.s, y: (y - this.origin.y) / this.s };
  }

  /** Floating text. A new popup replaces an older one with the same tag. */
  popup(text: string, at: Vec, color: string, size = 1, tag = text) {
    const p = this.toScreen(at);
    this.ctx.font = this.font(size);
    const half = this.ctx.measureText(text).width * 0.6 + 12;
    const x = Math.max(half, Math.min(this.W - half, p.x));
    this.popups = this.popups.filter((q) => q.tag !== tag);
    this.popups.push({ tag, text, x, y: p.y, age: 0, life: 1.3, size, color });
  }

  clearPopups(tag: string) {
    this.popups = this.popups.filter((q) => q.tag !== tag);
  }

  private font(size: number) {
    return `900 ${Math.round(34 * size)}px "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif`;
  }

  confetti(at: Vec, n = 60) {
    const p = this.toScreen(at);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = 300 + Math.random() * 700;
      this.parts.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        age: 0,
        life: 1.2 + Math.random() * 0.8,
        color: CONFETTI[i % CONFETTI.length],
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 20,
      });
    }
  }

  bump(amount: number) {
    this.shake = Math.min(14, this.shake + amount);
  }

  /** Physically-ish rope for looks: verlet chain pinned at the knot and the ball. */
  private updateRope(sim: Sim, g: Vec, dt: number) {
    const a = sim.anchorWorld();
    const b = sim.p;
    if (this.rope.length !== ROPE_N + 1) {
      this.rope = [];
      for (let i = 0; i <= ROPE_N; i++) {
        const t = i / ROPE_N;
        this.rope.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      this.ropePrev = this.rope.map((p) => ({ ...p }));
    }
    const seg = sim.cfg.L / ROPE_N;
    const h = Math.min(dt, 1 / 30);
    for (let i = 1; i < ROPE_N; i++) {
      const p = this.rope[i];
      const q = this.ropePrev[i];
      const vx = (p.x - q.x) * 0.97;
      const vy = (p.y - q.y) * 0.97;
      q.x = p.x;
      q.y = p.y;
      p.x += vx + g.x * h * h * 0.5;
      p.y += vy + g.y * h * h * 0.5;
    }
    this.rope[0] = { ...a };
    this.rope[ROPE_N] = { ...b };
    const { w, t, H, flare, handleR } = sim.cfg;
    const top = w + t + flare + 0.0015;
    const bottom = handleR + 0.004;
    for (let k = 0; k < 24; k++) {
      // keep the string outside the cup's wood (it may lie inside the bowl)
      for (let i = 1; i < ROPE_N; i++) {
        const p = this.rope[i];
        const lx = p.x - sim.cup.x;
        const ly = p.y - sim.cup.y;
        if (ly < -H - 0.002 || ly > 0.016) continue;
        if (ly < -t && Math.abs(lx) < w) continue; // inside the bowl
        const f = (ly + H) / (H + 0.016);
        const half = top + (bottom - top) * f * f;
        if (Math.abs(lx) < half) p.x = sim.cup.x + (lx >= 0 ? half : -half);
      }
      for (let i = 0; i < ROPE_N; i++) {
        const p = this.rope[i];
        const q = this.rope[i + 1];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        if (d <= seg) continue; // a string can go slack
        const diff = (d - seg) / d;
        const pinA = i === 0;
        const pinB = i + 1 === ROPE_N;
        const wa = pinA ? 0 : pinB ? 1 : 0.5;
        const wb = pinB ? 0 : pinA ? 1 : 0.5;
        p.x += dx * diff * wa;
        p.y += dy * diff * wa;
        q.x -= dx * diff * wb;
        q.y -= dy * diff * wb;
      }
    }
  }

  draw(sim: Sim, skin: Skin, g: Vec, dt: number) {
    this.time += dt;
    this.updateRope(sim, g, dt);
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // background
    const bg = c.createRadialGradient(this.W / 2, this.H * 0.45, 10, this.W / 2, this.H * 0.5, Math.max(this.W, this.H) * 0.8);
    bg.addColorStop(0, skin.bg[0]);
    bg.addColorStop(1, skin.bg[1]);
    c.fillStyle = bg;
    c.fillRect(0, 0, this.W, this.H);
    if (skin.id === 'party') this.discoLights();

    c.save();
    if (this.shake > 0.1) {
      c.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      this.shake *= Math.pow(0.002, dt);
    }
    c.translate(this.origin.x, this.origin.y);
    c.scale(this.s, this.s);

    // soft shadow of the toy
    c.fillStyle = skin.id === 'party' ? 'rgba(255,61,242,0.12)' : 'rgba(60,40,20,0.10)';
    c.beginPath();
    c.ellipse(sim.cup.x + 0.01, 0.2, 0.07, 0.012, 0, 0, Math.PI * 2);
    c.fill();

    const inside = sim.inCup();
    this.drawHandle(sim, skin);
    this.drawCupBack(sim, skin);
    if (inside) {
      // ball and the end of the string sit inside the bowl, behind its front wall
      this.drawBall(sim, skin);
      this.drawRope(skin);
      this.drawCupFront(sim, skin);
    } else {
      this.drawCupFront(sim, skin);
      this.drawRope(skin);
      this.drawBall(sim, skin);
    }
    c.restore();

    this.drawParticles(dt);
    this.drawPopups(dt, skin);
  }

  private wood(skin: Skin, x0: number, x1: number) {
    const gr = this.ctx.createLinearGradient(x0, 0, x1, 0);
    gr.addColorStop(0, skin.wood[2]);
    gr.addColorStop(0.3, skin.wood[1]);
    gr.addColorStop(0.55, skin.wood[0]);
    gr.addColorStop(1, skin.wood[2]);
    return gr;
  }

  private drawHandle(sim: Sim, skin: Skin) {
    const c = this.ctx;
    const { handleR, handleLen } = sim.cfg;
    const x = sim.cup.x;
    const y = sim.cup.y;
    c.fillStyle = this.wood(skin, x - handleR * 1.4, x + handleR * 1.4);
    c.beginPath();
    c.roundRect(x - handleR, y + 0.006, handleR * 2, handleLen + 0.008, handleR);
    c.fill();
    // little knob at the end
    c.beginPath();
    c.roundRect(x - handleR * 1.35, y + handleLen + 0.004, handleR * 2.7, 0.013, 0.004);
    c.fill();
  }

  private rim(sim: Sim) {
    const { w, t, H, flare } = sim.cfg;
    return { cx: sim.cup.x, cy: sim.cup.y - H, rx: w + t + flare, ry: 0.0075, irx: w + flare * 0.6, iry: 0.0048 };
  }

  private drawCupBack(sim: Sim, skin: Skin) {
    const c = this.ctx;
    const r = this.rim(sim);
    c.fillStyle = skin.wood[0];
    c.beginPath();
    c.ellipse(r.cx, r.cy, r.rx, r.ry, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = skin.inside;
    c.beginPath();
    c.ellipse(r.cx, r.cy + 0.0006, r.irx, r.iry, 0, 0, Math.PI * 2);
    c.fill();
  }

  private cupPath(sim: Sim) {
    const c = this.ctx;
    const { w, t, H, handleR } = sim.cfg;
    const r = this.rim(sim);
    const x = sim.cup.x;
    const y = sim.cup.y;
    const ox = w + t;
    const neck = handleR + 0.003;
    c.beginPath();
    // front half of the rim
    c.ellipse(r.cx, r.cy, r.rx, r.ry, 0, Math.PI, 0, true);
    // right side: flare in, belly out, then curve down into the neck
    c.bezierCurveTo(x + ox - 0.001, y - H + 0.012, x + ox + 0.002, y - 0.012, x + ox - 0.002, y - 0.004);
    c.quadraticCurveTo(x + ox - 0.006, y + 0.012, x + neck, y + 0.016);
    c.lineTo(x - neck, y + 0.016);
    c.quadraticCurveTo(x - ox + 0.006, y + 0.012, x - ox + 0.002, y - 0.004);
    c.bezierCurveTo(x - ox - 0.002, y - 0.012, x - ox + 0.001, y - H + 0.012, r.cx - r.rx, r.cy);
    c.closePath();
  }

  private drawCupFront(sim: Sim, skin: Skin) {
    const c = this.ctx;
    const { w, t, H } = sim.cfg;
    const x = sim.cup.x;
    const y = sim.cup.y;
    const ox = w + t + 0.006;
    this.cupPath(sim);
    c.fillStyle = this.wood(skin, x - ox, x + ox);
    if (skin.glow) {
      c.shadowColor = skin.glow;
      c.shadowBlur = 18;
    }
    c.fill();
    c.shadowBlur = 0;

    // painted bands
    if (skin.stripes.length) {
      c.save();
      this.cupPath(sim);
      c.clip();
      const top = y - H + 0.011;
      const band = 0.0085;
      skin.stripes.forEach((col, i) => {
        c.fillStyle = col;
        c.fillRect(x - ox, top + i * band, ox * 2, band);
      });
      // shading over the paint
      const sh = c.createLinearGradient(x - ox, 0, x + ox, 0);
      sh.addColorStop(0, 'rgba(0,0,0,0.25)');
      sh.addColorStop(0.5, 'rgba(255,255,255,0.12)');
      sh.addColorStop(1, 'rgba(0,0,0,0.28)');
      c.fillStyle = sh;
      c.fillRect(x - ox, top, ox * 2, band * skin.stripes.length);
      c.restore();
    } else {
      // wood grain
      c.save();
      this.cupPath(sim);
      c.clip();
      c.strokeStyle = 'rgba(120,80,40,0.18)';
      c.lineWidth = 0.0007;
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        const gx = x - ox + 0.012 + i * 0.011;
        c.moveTo(gx, y - H);
        c.bezierCurveTo(gx + 0.004, y - H * 0.6, gx - 0.004, y - H * 0.3, gx + 0.002, y + 0.02);
        c.stroke();
      }
      c.restore();
    }

    // rim highlight
    const r = this.rim(sim);
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.lineWidth = 0.0012;
    c.beginPath();
    c.ellipse(r.cx, r.cy, r.rx - 0.0008, r.ry - 0.0008, 0, Math.PI * 0.15, Math.PI * 0.85);
    c.stroke();
  }

  private drawRope(skin: Skin) {
    const c = this.ctx;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const path = () => {
      c.beginPath();
      c.moveTo(this.rope[0].x, this.rope[0].y);
      for (let i = 1; i < this.rope.length - 1; i++) {
        const mx = (this.rope[i].x + this.rope[i + 1].x) / 2;
        const my = (this.rope[i].y + this.rope[i + 1].y) / 2;
        c.quadraticCurveTo(this.rope[i].x, this.rope[i].y, mx, my);
      }
      const last = this.rope[this.rope.length - 1];
      c.lineTo(last.x, last.y);
    };
    c.strokeStyle = 'rgba(0,0,0,0.18)';
    c.lineWidth = 0.0034;
    path();
    c.stroke();
    c.strokeStyle = skin.string;
    if (skin.glow) {
      c.shadowColor = skin.string;
      c.shadowBlur = 8;
    }
    c.lineWidth = 0.0022;
    path();
    c.stroke();
    c.shadowBlur = 0;
    // knot
    c.fillStyle = skin.string;
    c.beginPath();
    c.arc(this.rope[0].x, this.rope[0].y, 0.0026, 0, Math.PI * 2);
    c.fill();
  }

  private drawBall(sim: Sim, skin: Skin) {
    const c = this.ctx;
    const r = sim.cfg.r;
    const { x, y } = sim.p;
    if (skin.glow) {
      c.shadowColor = skin.ball;
      c.shadowBlur = 25;
    }
    c.fillStyle = skin.ball;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.clip();
    c.translate(x, y);
    c.rotate(sim.spin);
    if (skin.ballBand) {
      c.strokeStyle = skin.ballBand;
      c.lineWidth = r * 0.42;
      c.beginPath();
      c.arc(r * 0.35, 0, r * 0.75, -1.1, 1.1);
      c.stroke();
    } else {
      // wood grain rings + the hole the string goes into
      c.strokeStyle = 'rgba(140,95,50,0.25)';
      c.lineWidth = r * 0.08;
      for (let i = 1; i <= 3; i++) {
        c.beginPath();
        c.ellipse(r * 0.9, 0, r * 0.4 * i, r * 0.9, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
    c.restore();
    // shading
    const sh = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    sh.addColorStop(0, 'rgba(255,255,255,0.55)');
    sh.addColorStop(0.35, 'rgba(255,255,255,0.0)');
    sh.addColorStop(1, 'rgba(0,0,0,0.28)');
    c.fillStyle = sh;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  private discoLights() {
    const c = this.ctx;
    const t = this.time;
    const cols = ['rgba(255,61,242,0.13)', 'rgba(0,229,255,0.12)', 'rgba(57,255,20,0.10)'];
    cols.forEach((col, i) => {
      const a = t * (0.6 + i * 0.25) + i * 2;
      const x = this.W / 2 + Math.cos(a) * this.W * 0.45;
      const y = this.H * 0.35 + Math.sin(a * 1.3) * this.H * 0.3;
      const g = c.createRadialGradient(x, y, 0, x, y, this.W * 0.6);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, this.W, this.H);
    });
  }

  private drawParticles(dt: number) {
    const c = this.ctx;
    this.parts = this.parts.filter((p) => (p.age += dt) < p.life);
    for (const p of this.parts) {
      p.vy += 1400 * dt;
      p.vx *= 1 - 1.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      c.save();
      c.globalAlpha = Math.min(1, (p.life - p.age) * 2);
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillStyle = p.color;
      c.fillRect(-5, -3, 10, 6);
      c.restore();
    }
  }

  private drawPopups(dt: number, skin: Skin) {
    const c = this.ctx;
    this.popups = this.popups.filter((p) => (p.age += dt) < p.life);
    for (const p of this.popups) {
      const k = p.age / p.life;
      const pop = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
      c.save();
      c.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      c.translate(p.x, p.y - k * 70);
      c.rotate(Math.sin(p.age * 9) * 0.05);
      c.scale(pop, pop);
      c.font = this.font(p.size);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 7;
      c.lineJoin = 'round';
      c.strokeStyle = skin.id === 'party' ? '#000' : '#fff';
      c.strokeText(p.text, 0, 0);
      c.fillStyle = p.color;
      c.fillText(p.text, 0, 0);
      c.restore();
    }
  }
}
