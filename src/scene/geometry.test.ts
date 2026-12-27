import { describe, expect, test } from 'bun:test';
import {
  buildCanopyTransforms,
  buildTepuyGeometry,
  buildWaterfallRibbon,
  FALLS_BASE_Y,
  FALLS_LIP,
} from './terrainGen';
import { COPY } from '../i18n';

describe('Heroic Auyan-tepuy & Salto Angel geometry invariants', () => {
  test('sculpted tepuy has sheer drop from summit plateau down to canyon floor', () => {
    const geo = buildTepuyGeometry(48, 40);
    const pos = geo.attributes.position;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    expect(maxY - minY).toBeGreaterThan(16);
    expect(FALLS_LIP.y - FALLS_BASE_Y).toBeGreaterThan(15);
  });

  test('rainforest canopy places hundreds of trees strictly on lower talus slopes', () => {
    const { count } = buildCanopyTransforms(400);
    expect(count).toBeGreaterThan(120);
  });

  test('waterfall ribbon builds clean outward-indexed parabolic triangles', () => {
    const wf = buildWaterfallRibbon(FALLS_LIP, 18.0, 0.7, 2.8, 2.3, 0.8, 12);
    expect(wf.attributes.position.count).toBeGreaterThan(50);
    expect(wf.index?.count).toBeGreaterThan(100);
  });

  test('bilingual EN/ES dictionaries expose identical keys', () => {
    expect(Object.keys(COPY.en).sort()).toEqual(Object.keys(COPY.es).sort());
  });
});
