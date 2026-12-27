import { describe, expect, test } from 'bun:test';

import { DRAW_CALL_COUNT } from '../AuyanScene';
import { MONUMENT_CENTER_X, MONUMENT_CENTER_Z } from '../terrain';
import { MONUMENT_CENTER_GLSL } from './common';
import { BASIN_FRAG, MIST_VEIL_FRAG, SKY_FRAG, TEPUY_FRAG } from './environment';
import { FALLS_FRAG, LIDAR_FRAG, MOTES_FRAG, WATERFALL_RIBBON_FRAG } from './particles';

describe('WebGL2 / ANGLE D3D11 shader invariants', () => {
  test('single-pass draw-call budget stays at 8 and every fragment shader honors ANGLE guards', () => {
    expect(DRAW_CALL_COUNT).toBe(8);

    const fragmentShaders = [
      SKY_FRAG,
      TEPUY_FRAG,
      BASIN_FRAG,
      MIST_VEIL_FRAG,
      LIDAR_FRAG,
      WATERFALL_RIBBON_FRAG,
      FALLS_FRAG,
      MOTES_FRAG,
    ];

    for (const src of fragmentShaders) {
      expect(src).not.toMatch(/\bisnan\s*\(/);
      expect(src).not.toMatch(/\bisinf\s*\(/);
      expect(src).not.toMatch(/\bfbm[345]\s*\(/);
      expect(src).toContain('acesFilm');
      expect(src).toContain('linearToSrgb');
    }
  });

  test('GLSL monument center constant stays synced with terrain.ts', () => {
    expect(MONUMENT_CENTER_GLSL).toContain(MONUMENT_CENTER_X.toFixed(1));
    expect(MONUMENT_CENTER_GLSL).toContain(MONUMENT_CENTER_Z.toFixed(1));
  });
});
