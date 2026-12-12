import './style.css';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { ARCADE, PRO, Sim, type SimEvent, type Vec } from './physics';
import { Motion, G } from './input';
import { Renderer } from './render';
import { SKINS } from './skins';
import { setMuted, sfxCatch, sfxHit, sfxMiss, sfxWhoosh, sfxYank, unlockAudio } from './audio';

// ---------- settings & stats ----------

type Mode = 'arcade' | 'pro';
type Power = 'gentle' | 'normal' | 'wild';

interface Save {
  best: { arcade: number; pro: number };
  total: number;
  mode: Mode;
  power: Power;
  skin: string;
  sound: boolean;
}

const KEY = 'ballincup.v1';
const save: Save = {
  best: { arcade: 0, pro: 0 },
  total: 0,
  mode: 'arcade',
  power: 'normal',
  skin: 'wood',
  sound: true,
  ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Save>),
};
const persist = () => localStorage.setItem(KEY, JSON.stringify(save));

const MODES = {
  arcade: { cfg: ARCADE, gain: 3, gScale: 0.85, touchGain: 2.2 },
  pro: { cfg: PRO, gain: 1, gScale: 1, touchGain: 1.4 },
};
const POWER: Record<Power, number> = { gentle: 1.4, normal: 1, wild: 0.72 };

// ---------- DOM ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const streakEl = $('streak');
const streakNum = streakEl.querySelector('b')!;
const statsEl = $('stats');
const hintEl = $('hint');
const menu = $('menu');
const menuBtn = $('menuBtn');
const playMotion = $<HTMLButtonElement>('playMotion');
const playTouch = $<HTMLButtonElement>('playTouch');
const menuNote = $('menuNote');

const renderer = new Renderer(canvas);
const motion = new Motion();
let sim = new Sim(MODES[save.mode].cfg);
let skin = SKINS.find((s) => s.id === save.skin) ?? SKINS[0];

let streak = 0;
let misses = 0;
let launches = 0;
let playing = false;
let controls: 'motion' | 'touch' = 'touch';
let dumpTimer = 0;

setMuted(!save.sound);

function updateHud() {
  streakNum.textContent = String(streak);
  statsEl.textContent = `Best ${save.best[save.mode]} · Total ${save.total}${save.mode === 'pro' ? ' · PRO' : ''}`;
  document.body.dataset.skin = skin.id;
}

function hint(text: string, ms = 0) {
  if (text) hintEl.textContent = text; // keep old text while it fades out
  hintEl.classList.toggle('show', !!text);
  if (ms) {
    const mine = text;
    setTimeout(() => {
      if (hintEl.textContent === mine) hint('');
    }, ms);
  }
}

function buzz(kind: 'light' | 'medium' | 'heavy' | 'success' | 'error') {
  if (Capacitor.isNativePlatform()) {
    if (kind === 'success') void Haptics.notification({ type: NotificationType.Success });
    else if (kind === 'error') void Haptics.notification({ type: NotificationType.Error });
    else
      void Haptics.impact({
        style: kind === 'light' ? ImpactStyle.Light : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Heavy,
      });
  } else if (navigator.vibrate) {
    navigator.vibrate(
      kind === 'success' ? [30, 40, 60] : kind === 'error' ? [80, 60, 80] : kind === 'heavy' ? 40 : kind === 'medium' ? 20 : 8,
    );
  }
}

// ---------- silly words ----------

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const CATCH = ['NICE!', 'CUPPED!', 'CLUNK!', 'SWEET!', 'IN THE CUP!', 'NOTHING BUT CUP', 'YESSS', 'CLEAN!', 'BOOM!'];
const BOUNCY = ['LUCKY BOUNCE', 'RATTLED IN!', 'IT COUNTS!', 'UGLY BUT IN'];
const MISS = ['nope', 'womp womp', 'so close (not really)', 'gravity 1, you 0', 'the cup is the round thing', 'try again', 'oof', 'swing and a miss'];
const BONK = ['BONK!', 'BONK!', 'THWACK', 'ow', 'BONK!'];
const MILESTONES: Record<number, string> = {
  3: 'HAT TRICK!',
  5: 'ON FIRE 🔥',
  10: 'UNSTOPPABLE',
  15: 'CUP WIZARD',
  25: 'CERTIFIED LEGEND',
  50: 'PLEASE GO OUTSIDE',
  100: 'TOUCH GRASS',
};

function onEvents(events: SimEvent[]) {
  for (const e of events) {
    switch (e.type) {
      case 'hit':
        sfxHit(e.strength, e.part === 'inside');
        if (e.strength > 0.8) buzz(e.strength > 1.8 ? 'medium' : 'light');
        if (e.strength > 1.5) renderer.bump(e.strength * 2);
        break;
      case 'yank':
        sfxYank(e.strength);
        if (e.strength > 1.2) buzz('light');
        break;
      case 'launch':
        launches++;
        sfxWhoosh();
        if (launches === 1) hint('');
        break;
      case 'catch': {
        streak++;
        save.total++;
        misses = 0;
        const best = streak > save.best[save.mode];
        if (best) save.best[save.mode] = streak;
        persist();
        const top: Vec = { x: sim.cup.x, y: sim.cup.y - sim.cfg.H - 0.03 };
        renderer.clearPopups('miss');
        let big = false;
        if (e.aroundTheWorld) {
          renderer.popup('AROUND THE WORLD!', top, '#8e24aa', 1.1);
          big = true;
        } else if (MILESTONES[streak]) {
          renderer.popup(MILESTONES[streak], top, '#e53935', 1.15);
          big = true;
        } else {
          renderer.popup(e.bounces > 1 ? pick(BOUNCY) : pick(CATCH), top, '#2e7d32');
        }
        if (best && streak > 1 && !big) {
          setTimeout(() => renderer.popup('NEW BEST!', { x: top.x, y: top.y + 0.04 }, '#f57c00', 0.8), 350);
        }
        renderer.confetti({ x: sim.cup.x, y: sim.cup.y - sim.cfg.H }, big ? 140 : 60);
        renderer.bump(big ? 10 : 5);
        sfxCatch(big);
        buzz('success');
        dumpTimer = 1.3;
        streakEl.classList.remove('pulse');
        void streakEl.offsetWidth;
        streakEl.classList.add('pulse');
        break;
      }
      case 'miss': {
        const lost = streak;
        streak = 0;
        misses++;
        const at = { x: sim.p.x, y: sim.p.y - 0.05 };
        if (e.bonked) renderer.popup(pick(BONK), at, '#d84315', 1, 'miss');
        else renderer.popup(pick(MISS), at, '#6d4c41', 0.75, 'miss');
        if (lost >= 3) {
          setTimeout(() => renderer.popup(`streak of ${lost} ☠️`, { x: sim.cup.x, y: sim.cup.y - 0.08 }, '#c62828', 0.8), 250);
        }
        if (lost > 0) {
          sfxMiss();
          buzz('error');
        }
        if (misses === 4) hint(controls === 'motion' ? 'Tip: tilt a little to swing, then flick UP. Move the phone to get under the ball.' : 'Tip: drag the cup up fast and stop, then chase the ball.', 5000);
        if (misses === 8 && save.mode === 'arcade' && save.power !== 'gentle' && controls === 'motion') {
          hint('Flicks not launching it? Try Power: Gentle in the menu ☰', 5000);
        }
        break;
      }
    }
  }
  updateHud();
}

// ---------- cup position (touch / mouse) ----------

let cupTarget: Vec = { x: 0, y: 0 };
let drag: { id: number; sx: number; sy: number; cx: number; cy: number } | null = null;
let lastCupV: Vec = { x: 0, y: 0 };

function clampCup(p: Vec): Vec {
  const r = renderer;
  const halfW = r.W / 2 / r.s - 0.05;
  return {
    x: Math.max(-halfW, Math.min(halfW, p.x)),
    y: Math.max(-r.origin.y / r.s + 0.06, Math.min((r.H - r.origin.y) / r.s - 0.11, p.y)),
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!playing || drag) return;
  unlockAudio();
  drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: cupTarget.x, cy: cupTarget.y };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  cupTarget = clampCup({
    x: drag.cx + (e.clientX - drag.sx) / renderer.s,
    y: drag.cy + (e.clientY - drag.sy) / renderer.s,
  });
});
const endDrag = (e: PointerEvent) => {
  if (drag && e.pointerId === drag.id) drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// keyboard: space / up arrow does a tiny auto-flick (handy on a laptop)
let keyFlick = 0;
window.addEventListener('keydown', (e) => {
  if (!playing) return;
  if (e.code === 'Space' || e.code === 'ArrowUp') {
    keyFlick = 0.12;
    e.preventDefault();
  }
});

// ---------- main loop ----------

let last = performance.now();
let idleT = 0;

function frame(now: number) {
  const dt = Math.min(1 / 30, Math.max(1 / 240, (now - last) / 1000));
  last = now;
  const m = MODES[save.mode];

  // keyboard flick: cup shoots up then stops
  if (keyFlick > 0) {
    keyFlick -= dt;
    cupTarget = clampCup({ x: cupTarget.x, y: cupTarget.y + (keyFlick > 0.06 ? -1 : 1) * 1.4 * dt });
  }

  // in motion mode the cup drifts home when you are not dragging it
  if (controls === 'motion' && !drag && keyFlick <= 0) {
    const k = Math.min(1, dt * 3);
    cupTarget = { x: cupTarget.x * (1 - k), y: cupTarget.y * (1 - k) };
  }

  // the menu shows an idle demo: the toy gently sways
  if (!playing) {
    idleT += dt;
    cupTarget = { x: Math.sin(idleT * 1.3) * 0.02, y: Math.sin(idleT * 2.1) * 0.006 };
  }

  let g: Vec =
    playing && controls === 'motion' && motion.receiving
      ? motion.read(m.gain * POWER[save.power], m.gScale, dt)
      : { x: 0, y: G * m.gScale };

  // touch mode: amplify the cup's own acceleration a bit so finger flicks feel punchy
  const cupV = { x: (cupTarget.x - sim.cup.x) / dt, y: (cupTarget.y - sim.cup.y) / dt };
  if (playing) {
    const amp = (controls === 'touch' ? m.touchGain * POWER[save.power] : 1.6) - 1;
    let ax = ((cupV.x - lastCupV.x) / dt) * amp;
    let ay = ((cupV.y - lastCupV.y) / dt) * amp;
    const mag = Math.hypot(ax, ay);
    if (mag > 80) {
      ax *= 80 / mag;
      ay *= 80 / mag;
    }
    g = { x: g.x - ax, y: g.y - ay };
  }
  lastCupV = cupV;

  const events = sim.step(dt, g, cupTarget);
  if (playing) onEvents(events);

  if (sim.phase === 'caught') {
    dumpTimer -= dt;
    if (dumpTimer <= 0) sim.dump(Math.random() < 0.5 ? -1 : 1);
  }

  renderer.draw(sim, skin, g, dt);
  requestAnimationFrame(frame);
}

// ---------- menu ----------

function syncMenu() {
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === save.mode));
  document.querySelectorAll<HTMLButtonElement>('[data-power]').forEach((b) => b.classList.toggle('on', b.dataset.power === save.power));
  document.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => b.classList.toggle('on', b.dataset.skin === skin.id));
  $('sound').textContent = save.sound ? '🔊 Sound on' : '🔇 Sound off';
  playMotion.textContent = playing && controls === 'motion' ? 'Resume' : '📱 Play: flick your phone';
  playTouch.textContent = playing && controls === 'touch' ? 'Resume' : '👆 Play with touch';
  updateHud();
}

function setMode(mode: Mode) {
  if (mode === save.mode) return;
  save.mode = mode;
  persist();
  sim.setConfig(MODES[mode].cfg);
  sim.reset();
  streak = 0;
  syncMenu();
}

document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode as Mode)));
document.querySelectorAll<HTMLButtonElement>('[data-power]').forEach(
  (b) =>
    (b.onclick = () => {
      save.power = b.dataset.power as Power;
      persist();
      syncMenu();
    }),
);
document.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach(
  (b) =>
    (b.onclick = () => {
      skin = SKINS.find((s) => s.id === b.dataset.skin) ?? SKINS[0];
      save.skin = skin.id;
      persist();
      syncMenu();
    }),
);
$('sound').onclick = () => {
  save.sound = !save.sound;
  setMuted(!save.sound);
  persist();
  syncMenu();
};

let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake() {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (wl && !wakeLock) wakeLock = await wl.request('screen');
  } catch {
    /* not supported: fine */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && playing) {
    wakeLock = null;
    void keepAwake();
  }
});

function start(mode: 'motion' | 'touch') {
  unlockAudio();
  const resuming = playing && controls === mode;
  controls = mode;
  playing = true;
  menu.classList.add('hidden');
  document.body.classList.remove('menu-open');
  menuNote.textContent = '';
  void keepAwake();
  if (!resuming) {
    streak = 0;
    misses = 0;
    launches = 0;
    cupTarget = { x: 0, y: 0 };
    sim.cup = { x: 0, y: 0 };
    sim.reset();
    hint(
      mode === 'motion'
        ? 'Hold your phone upright. Flick it UP to toss the ball, then catch it in the cup!'
        : 'Drag anywhere to move the cup. Yank it UP and stop to toss the ball!',
    );
  }
  updateHud();
}

playMotion.onclick = async () => {
  unlockAudio();
  const ok = await motion.start();
  if (!ok) {
    menuNote.textContent = 'Motion sensors are not available here (or permission was denied). Play with touch instead!';
    return;
  }
  start('motion');
  // no sensor data after a moment (desktop browser)? fall back to touch
  setTimeout(() => {
    if (controls === 'motion' && !motion.receiving) {
      controls = 'touch';
      hint('No motion sensor found: drag the cup instead. Yank it UP and stop!', 6000);
    }
  }, 1200);
};
playTouch.onclick = () => start('touch');
menuBtn.onclick = () => {
  syncMenu();
  menu.classList.remove('hidden');
  document.body.classList.add('menu-open');
};

window.addEventListener('resize', () => {
  renderer.resize();
  cupTarget = clampCup(cupTarget);
});

syncMenu();
requestAnimationFrame((t) => {
  last = t;
  frame(t);
});

if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
  void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
