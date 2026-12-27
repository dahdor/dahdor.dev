export const PULSE_DURATION_SEC = 2.4;
export const PULSE_COOLDOWN_SEC = 0.42;
export const MAX_CONCURRENT_PULSES = 6;

export interface PulseUniformBuffers {
  ys: Float32Array;
  progs: Float32Array;
  strs: Float32Array;
}

/**
 * Allocates a finished wave slot for a new Lacquer Crimson pulse.
 * Active waves are never evicted mid-flight, even under rapid input.
 */
export function allocateCrimsonPulseSlot(
  slots: number[],
  nowSec: number,
  lastFiredSec: number,
): { fired: boolean; lastFiredSec: number } {
  if (nowSec - lastFiredSec < PULSE_COOLDOWN_SEC) {
    return { fired: false, lastFiredSec };
  }
  for (let i = 0; i < slots.length; i++) {
    const age = nowSec - slots[i]!;
    if (age < 0 || age > PULSE_DURATION_SEC) {
      slots[i] = nowSec;
      return { fired: true, lastFiredSec: nowSec };
    }
  }
  return { fired: false, lastFiredSec };
}

/**
 * Evaluates elevation, normalized progress, and envelope strength for all 6 concurrent pulse slots.
 */
export function evaluatePulseUniforms(
  slots: readonly number[],
  elapsedSec: number,
  out: PulseUniformBuffers,
): void {
  for (let i = 0; i < MAX_CONCURRENT_PULSES; i++) {
    const startSec = slots[i] ?? -100;
    const age = elapsedSec - startSec;
    if (age >= 0 && age <= PULSE_DURATION_SEC) {
      const p = age / PULSE_DURATION_SEC;
      const eased = 1.0 - (1.0 - p) ** 2.2;
      out.progs[i] = eased;
      out.ys[i] = -0.5 + eased * 26.5;
      const fadeIn = Math.min(1.0, p / 0.12);
      const fadeOut = Math.min(1.0, (1.0 - p) / 0.28);
      out.strs[i] = fadeIn * fadeOut;
    } else {
      out.ys[i] = -20;
      out.progs[i] = 0;
      out.strs[i] = 0;
    }
  }
}
