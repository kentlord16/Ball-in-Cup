import { describe, expect, it } from 'vitest';
import { ARCADE, PRO, Sim, type SimEvent, type ToyConfig } from '../src/physics';

const G = 9.81;

/** Flick the phone straight up: accelerate up for T, decelerate for T. Returns all events. */
function flick(cfg: ToyConfig, A: number, T: number, gain: number, gScale: number, secs = 3) {
  const sim = new Sim(cfg);
  const dt = 1 / 60;
  const events: SimEvent[] = [];
  let maxUp = 0;
  for (let t = 0; t < secs; t += dt) {
    const phoneAy = t < T ? -A : t < 2 * T ? A : 0; // y down: negative = up
    events.push(...sim.step(dt, { x: 0, y: G * gScale - gain * phoneAy }));
    maxUp = Math.max(maxUp, -sim.local().y);
  }
  return { sim, events, maxUp, types: events.map((e) => e.type) };
}

describe('ball in cup physics', () => {
  it('a ball left alone just hangs on its string', () => {
    const sim = new Sim(ARCADE);
    for (let i = 0; i < 300; i++) sim.step(1 / 60, { x: 0, y: G });
    const a = sim.anchorWorld();
    expect(sim.phase).toBe('hanging');
    expect(Math.hypot(sim.p.x - a.x, sim.p.y - a.y)).toBeCloseTo(ARCADE.L, 3);
    expect(sim.p.y).toBeGreaterThan(a.y);
  });

  it('the string never stretches', () => {
    const { sim } = flick(PRO, 60, 0.1, 1, 1);
    const a = sim.anchorWorld();
    expect(Math.hypot(sim.p.x - a.x, sim.p.y - a.y)).toBeLessThanOrEqual(PRO.L + 1e-6);
  });

  it('a tiny jiggle does not launch the ball', () => {
    const r = flick(ARCADE, 4, 0.05, 3, 0.85);
    expect(r.types).not.toContain('launch');
  });

  it('a good flick in arcade mode lands the ball in the cup', () => {
    const r = flick(ARCADE, 20, 0.08, 3, 0.85);
    expect(r.types).toContain('launch');
    expect(r.types).toContain('catch');
    expect(r.sim.phase).toBe('caught');
    expect(r.sim.inCup()).toBe(true);
  });

  it('flinging way too hard is a miss', () => {
    const r = flick(ARCADE, 40, 0.12, 3, 0.85);
    expect(r.types).toContain('launch');
    expect(r.types).toContain('miss');
  });

  it('in pro mode a straight pull bonks the cup: you have to swing', () => {
    const r = flick(PRO, 25, 0.12, 1, 1);
    expect(r.types).not.toContain('catch');
  });

  it('a caught ball can be dumped and then hangs again', () => {
    const r = flick(ARCADE, 20, 0.08, 3, 0.85);
    r.sim.dump(1);
    expect(r.sim.phase).toBe('dumping');
    for (let i = 0; i < 240; i++) r.sim.step(1 / 60, { x: 0, y: G });
    expect(r.sim.phase).toBe('hanging');
  });

  it('a moving cup drags the ball along (touch mode)', () => {
    const sim = new Sim(ARCADE);
    for (let i = 1; i <= 60; i++) sim.step(1 / 60, { x: 0, y: G }, { x: i * 0.002, y: 0 });
    for (let i = 0; i < 300; i++) sim.step(1 / 60, { x: 0, y: G }, { x: 0.12, y: 0 });
    expect(sim.p.x).toBeCloseTo(0.12 + sim.anchor.x, 1);
  });
});
