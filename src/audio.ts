// Tiny synthesized sound effects: no audio files needed.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
let lastHit = 0;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

export function setMuted(m: boolean) {
  muted = m;
}

function ready(): AudioContext | null {
  if (!ctx || !master || muted) return null;
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number) {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, q = 1, at = 0) {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime + at;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

/** wooden "tok" */
export function sfxHit(strength: number, inside: boolean) {
  const now = performance.now();
  if (now - lastHit < 40) return;
  lastHit = now;
  const v = Math.min(1, strength / 2.5);
  const f = inside ? 520 : 820;
  tone(f, 0.07, 'sine', 0.25 + v * 0.5, 0, f * 0.85);
  tone(f * 2.7, 0.03, 'triangle', 0.08 + v * 0.15);
  noise(0.03, 0.4 * v, 2400, 2);
}

export function sfxYank(strength: number) {
  const v = Math.min(1, strength / 3);
  noise(0.05, 0.15 + 0.3 * v, 900, 3);
}

export function sfxWhoosh() {
  noise(0.22, 0.35, 1400, 0.7);
}

export function sfxCatch(big: boolean) {
  // clunk + happy arpeggio
  tone(300, 0.12, 'sine', 0.8, 0, 200);
  noise(0.06, 0.5, 700, 1.5);
  const notes = big ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
  notes.forEach((n, i) => tone(n, 0.18, 'square', 0.12, 0.08 + i * 0.07));
  if (big) noise(0.9, 0.25, 3000, 0.4, 0.3); // crowd-ish "yeahhh"
}

export function sfxMiss() {
  // womp womp
  tone(392, 0.28, 'sawtooth', 0.18, 0, 370);
  tone(349, 0.5, 'sawtooth', 0.18, 0.3, 260);
}
