import { describe, expect, test } from 'bun:test';

import { DRAW_CALL_COUNT } from '../AuyanScene';
import { MONUMENT_CENTER_X, MONUMENT_CENTER_Z } from '../terrain';
import { MONUMENT_CENTER_GLSL } from './common';
import {
  BASIN_FRAG,
  BASIN_VERT,
  MIST_VEIL_FRAG,
  MIST_VEIL_VERT,
  SKY_FRAG,
  SKY_VERT,
  TEPUY_FRAG,
  TEPUY_VERT,
} from './environment';
import {
  FALLS_FRAG,
  FALLS_VERT,
  LIDAR_FRAG,
  LIDAR_VERT,
  MOTES_FRAG,
  MOTES_VERT,
  WATERFALL_RIBBON_FRAG,
  WATERFALL_RIBBON_VERT,
} from './particles';

describe('WebGL2 / ANGLE D3D11 shader invariants', () => {
  test('all 8 vertex and fragment shaders honor ANGLE D3D11 guards', () => {
    const vertexShaders = [
      SKY_VERT,
      TEPUY_VERT,
      BASIN_VERT,
      MIST_VEIL_VERT,
      LIDAR_VERT,
      WATERFALL_RIBBON_VERT,
      FALLS_VERT,
      MOTES_VERT,
    ];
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

    expect(DRAW_CALL_COUNT).toBe(fragmentShaders.length);
    expect(vertexShaders.length).toBe(fragmentShaders.length);

    for (const src of [...vertexShaders, ...fragmentShaders]) {
      expect(src).not.toMatch(/\bisnan\s*\(/);
      expect(src).not.toMatch(/\bisinf\s*\(/);
      expect(src).not.toMatch(/\bfbm[345]\s*\(/);
    }
    for (const src of fragmentShaders) {
      expect(src).toContain('acesFilm');
      expect(src).toContain('linearToSrgb');
    }
  });

  test('GLSL monument center constant stays synced with terrain.ts', () => {
    expect(MONUMENT_CENTER_GLSL).toContain(MONUMENT_CENTER_X.toFixed(1));
    expect(MONUMENT_CENTER_GLSL).toContain(MONUMENT_CENTER_Z.toFixed(1));
  });
});
