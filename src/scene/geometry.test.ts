import { describe, expect, test } from 'bun:test';
import { demUvToWorld, SALTO_ANGEL, TERRAIN_HEIGHT, TERRAIN_SIZE } from './AuyanScene';
import { COPY } from '../i18n';

describe('Auyan-tepuy scene geometry & invariants', () => {
  test('Salto Angel lip sits significantly higher than canyon plunge base', () => {
    const lip = demUvToWorld(SALTO_ANGEL.lipUV[0], SALTO_ANGEL.lipUV[1], SALTO_ANGEL.lipH);
    const base = demUvToWorld(SALTO_ANGEL.baseUV[0], SALTO_ANGEL.baseUV[1], SALTO_ANGEL.baseH);
    expect(lip.y - base.y).toBeGreaterThan(2.5);
    expect(Math.abs(lip.x)).toBeLessThan(TERRAIN_SIZE * 0.5);
    expect(Math.abs(lip.z)).toBeLessThan(TERRAIN_SIZE * 0.5);
    expect(lip.y).toBeLessThanOrEqual(TERRAIN_HEIGHT);
  });

  test('bilingual EN/ES dictionaries expose identical keys', () => {
    expect(Object.keys(COPY.en).sort()).toEqual(Object.keys(COPY.es).sort());
  });
});
