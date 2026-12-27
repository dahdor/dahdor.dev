import { describe, expect, test } from 'bun:test';

import {
  allocateCrimsonPulseSlot,
  evaluatePulseUniforms,
  MAX_CONCURRENT_PULSES,
  PULSE_COOLDOWN_SEC,
  PULSE_DURATION_SEC,
} from './pulse';

describe('Lacquer Crimson pulse wave pool', () => {
  test('rapid triggers never overwrite or evict an in-flight wave', () => {
    const slots = new Array<number>(MAX_CONCURRENT_PULSES).fill(-100);
    let lastFired = -100;
    const launchedStarts: number[] = [];

    for (let step = 0; step <= 100; step++) {
      const now = step * 0.05;
      const beforeActive = slots.filter((t) => now - t >= 0 && now - t <= PULSE_DURATION_SEC);
      const res = allocateCrimsonPulseSlot(slots, now, lastFired);
      lastFired = res.lastFiredSec;
      if (res.fired) launchedStarts.push(now);
      for (const activeT of beforeActive) {
        expect(slots).toContain(activeT);
      }
    }

    expect(launchedStarts.length).toBeGreaterThanOrEqual(8);
  });

  test('respects cooldown and evaluates smooth bounded fade envelope', () => {
    const slots = new Array<number>(MAX_CONCURRENT_PULSES).fill(-100);
    const first = allocateCrimsonPulseSlot(slots, 1.0, -100);
    expect(first.fired).toBe(true);

    const tooSoon = allocateCrimsonPulseSlot(
      slots,
      1.0 + PULSE_COOLDOWN_SEC * 0.5,
      first.lastFiredSec,
    );
    expect(tooSoon.fired).toBe(false);

    const out = {
      ys: new Float32Array(MAX_CONCURRENT_PULSES),
      progs: new Float32Array(MAX_CONCURRENT_PULSES),
      strs: new Float32Array(MAX_CONCURRENT_PULSES),
    };

    evaluatePulseUniforms(slots, 1.0 + PULSE_DURATION_SEC * 0.5, out);
    expect(out.strs[0]).toBeCloseTo(1.0, 5);
    expect(out.ys[0]).toBeGreaterThan(10);
    expect(out.progs[0]).toBeGreaterThan(0.5);

    evaluatePulseUniforms(slots, 1.0 + PULSE_DURATION_SEC + 0.1, out);
    expect(out.strs[0]).toBe(0);
    expect(out.ys[0]).toBe(-20);
  });
});
