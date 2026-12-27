import { describe, expect, test } from 'bun:test';

import { Vector3 } from 'three';

import { HERO_ORBIT, ORBIT_BOUNDS, resolveSafeCameraPosition, shortestArcAzimuth } from './camera';
import { evaluateRimDistance, sampleGranSabanaField, sampleLandscapeHeight } from './terrain';

describe('camera orbit & 360-degree terrain collision invariants', () => {
  test('shortestArcAzimuth unwraps any multi-turn angle within [-pi, pi] of target', () => {
    const target = HERO_ORBIT.azimuth;
    for (const turns of [-5, -2, -1, 0, 1, 2, 5]) {
      for (let k = -3; k <= 3; k++) {
        const current = target + turns * Math.PI * 2 + k * 0.7;
        const unwrapped = shortestArcAzimuth(current, target);
        expect(Math.abs(unwrapped - target)).toBeLessThanOrEqual(Math.PI + 1e-9);
        const modDiff = Math.abs(Math.sin((unwrapped - current) * 0.5));
        expect(modDiff).toBeLessThan(1e-9);
      }
    }
  });

  test('360-degree collision resolver never clips cliff walls, valleys, or sister tepuys at any zoom (desktop & mobile)', () => {
    const targets = [new Vector3(0.6, 10.6, -7.8), new Vector3(2.4, 10.6, -7.8)];
    const distances = [ORBIT_BOUNDS.minDistance, 52.0, 68.0, ORBIT_BOUNDS.maxDistance];
    const out = new Vector3();

    for (const target of targets) {
      for (const dist of distances) {
        for (let ia = 0; ia < 72; ia++) {
          const az = (ia / 72) * Math.PI * 2;
          for (const el of [-0.04, 0.05, 0.15, 0.3, 0.45, 0.62]) {
            const pos = resolveSafeCameraPosition(target, az, el, dist, out);
            expect(pos).toBe(out);
            const h = Math.max(
              sampleLandscapeHeight(pos.x, pos.z).y,
              sampleGranSabanaField(pos.x, pos.z, true).y,
            );
            expect(pos.y).toBeGreaterThanOrEqual(h + 3.5);
            if (pos.y < 26.5) {
              expect(evaluateRimDistance(pos.x, pos.z)).toBeGreaterThanOrEqual(5.8);
            }
          }
        }
      }
    }
  });
});
