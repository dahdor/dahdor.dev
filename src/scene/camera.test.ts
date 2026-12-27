import { describe, expect, test } from 'bun:test';

import * as THREE from 'three';

import { HERO_ORBIT, ORBIT_BOUNDS, resolveSafeCameraPosition, shortestArcAzimuth } from './camera';
import { evaluateRimDistance, sampleLandscapeHeight } from './terrain';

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

  test('360-degree collision resolver never clips cliff walls or terrain at minimum zoom (desktop & mobile)', () => {
    const targets = [new THREE.Vector3(0.6, 10.6, -7.8), new THREE.Vector3(2.4, 10.6, -7.8)];
    const out = new THREE.Vector3();

    for (const target of targets) {
      for (let ia = 0; ia < 72; ia++) {
        const az = (ia / 72) * Math.PI * 2;
        for (const el of [-0.04, 0.05, 0.15, 0.3, 0.45, 0.62]) {
          const pos = resolveSafeCameraPosition(target, az, el, ORBIT_BOUNDS.minDistance, out);
          expect(pos).toBe(out);
          const h = sampleLandscapeHeight(pos.x, pos.z).y;
          expect(pos.y).toBeGreaterThanOrEqual(h + 3.5);
          if (pos.y < 26.5) {
            expect(evaluateRimDistance(pos.x, pos.z)).toBeGreaterThanOrEqual(5.8);
          }
        }
      }
    }
  });
});
