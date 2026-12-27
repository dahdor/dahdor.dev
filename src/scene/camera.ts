import { Vector3 } from 'three';

import { evaluateRimDistance, sampleGranSabanaField, sampleLandscapeHeight } from './terrain';

export interface OrbitTarget {
  azimuth: number;
  elevation: number;
  distance: number;
}

export const HERO_ORBIT: OrbitTarget = {
  azimuth: -0.22,
  elevation: 0.175,
  distance: 64.5,
};

export const ORBIT_BOUNDS = {
  minElevation: -0.04,
  maxElevation: 0.58,
  maxRenderElevation: 0.62,
  minDistance: 36.0,
  maxDistance: 82.0,
} as const;

/**
 * Unwraps an arbitrary 360-degree azimuth so interpolating toward targetAzimuth
 * always takes the shortest angular path (within [-pi, pi]).
 */
export function shortestArcAzimuth(currentAzimuth: number, targetAzimuth: number): number {
  const twoPi = Math.PI * 2;
  const delta = ((((currentAzimuth - targetAzimuth + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return targetAzimuth + delta;
}

function sampleWorldTerrainY(x: number, z: number): number {
  return Math.max(sampleLandscapeHeight(x, z).y, sampleGranSabanaField(x, z, true).y);
}

/**
 * Resolves a collision-free camera position for any (azimuth, elevation, distance),
 * keeping the near plane outside the sheer cliff perimeter and above all terrain including sister tepuys.
 */
export function resolveSafeCameraPosition(
  lookTarget: Vector3,
  az: number,
  el: number,
  dist: number,
  out: Vector3 = new Vector3(),
): Vector3 {
  const sinAz = Math.sin(az);
  const cosAz = Math.cos(az);
  const cosEl = Math.cos(el);
  const sinEl = Math.sin(el);

  let effectiveDist = dist;
  let cx = lookTarget.x + sinAz * cosEl * effectiveDist;
  let cy = Math.max(4.4, lookTarget.y + sinEl * effectiveDist);
  let cz = lookTarget.z + cosAz * cosEl * effectiveDist;

  const cliffClearance = 6.2;
  const summitClearHeight = 26.8;
  if (cy < summitClearHeight) {
    for (let step = 0; step < 28; step++) {
      if (evaluateRimDistance(cx, cz) >= cliffClearance) break;
      effectiveDist += 1.6;
      cx = lookTarget.x + sinAz * cosEl * effectiveDist;
      cy = Math.max(4.4, lookTarget.y + sinEl * effectiveDist);
      cz = lookTarget.z + cosAz * cosEl * effectiveDist;
      if (cy >= summitClearHeight) break;
    }
  }

  const footprint = 3.2;
  const maxTerrainY = Math.max(
    sampleWorldTerrainY(cx, cz),
    sampleWorldTerrainY(cx + footprint, cz),
    sampleWorldTerrainY(cx - footprint, cz),
    sampleWorldTerrainY(cx, cz + footprint),
    sampleWorldTerrainY(cx, cz - footprint),
  );
  cy = Math.max(cy, maxTerrainY + 3.8);

  return out.set(cx, cy, cz);
}
