import { describe, expect, test } from 'bun:test';
import {
  buildHorizonBasin,
  buildLidarCloud,
  buildTepuyGeometry,
  buildWaterfallParticles,
  evaluateWaterfallTrajectory,
  FALLS_BASE_Y,
  FALLS_LIP,
} from './terrainGen';
import {
  BASIN_FRAG,
  FALLS_FRAG,
  LIDAR_FRAG,
  SKY_FRAG,
  TEPUY_FRAG,
} from './shaders';
import { DRAW_CALL_COUNT } from './AuyanScene';
import { COPY } from '../i18n';

describe('Topographic Monument (Direction C) geometry & shader invariants', () => {
  test('sculpted tepuy has sheer drop from summit plateau down to seamless basin skirt', () => {
    const geo = buildTepuyGeometry(48, 40);
    const pos = geo.attributes.position;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    expect(maxY - minY).toBeGreaterThan(18);
    expect(minY).toBeLessThan(0.5);
    expect(FALLS_LIP.y - FALLS_BASE_Y).toBeGreaterThan(15);
    expect(geo.attributes.aMeta).toBeDefined();
    expect(geo.attributes.aMeta.count).toBe(pos.count);
  });

  test('GPU LiDAR particle cloud populates ~12,000 points highlighting cornice, buttresses & amphitheater', () => {
    const geo = buildLidarCloud(12000);
    const pos = geo.attributes.position;
    const meta = geo.attributes.aLidar;
    expect(pos.count).toBe(12000);
    expect(meta.count).toBe(12000);

    let corniceCount = 0;
    let buttressCount = 0;
    for (let i = 0; i < meta.count; i++) {
      const kind = meta.getY(i);
      if (kind === 0) corniceCount++;
      if (kind === 1) buttressCount++;
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
    expect(corniceCount).toBeGreaterThan(3500);
    expect(buttressCount).toBeGreaterThan(3500);
  });

  test('luminous particle Salto Angel builds 3,200 parabolic stream & base mist spark particles', () => {
    const geo = buildWaterfallParticles(3200);
    expect(geo.attributes.position.count).toBe(3200);
    expect(geo.attributes.aFall.count).toBe(3200);
    expect(geo.attributes.aFallExtra.count).toBe(3200);

    const top = evaluateWaterfallTrajectory(0);
    const mid = evaluateWaterfallTrajectory(0.5);
    const bot = evaluateWaterfallTrajectory(1.0);
    expect(top.y).toBeCloseTo(FALLS_LIP.y, 2);
    expect(bot.y).toBeCloseTo(FALLS_BASE_Y, 2);
    expect(mid.z).toBeGreaterThan(top.z);
    expect(bot.z).toBeGreaterThan(mid.z);
  });

  test('360-degree horizon basin sculpts concentric floor and distant Gran Sabana tepuy silhouettes', () => {
    const geo = buildHorizonBasin(24, 72);
    const pos = geo.attributes.position;
    const basin = geo.attributes.aBasin;
    let maxDistantY = -Infinity;
    let tepuyVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > maxDistantY) maxDistantY = y;
      if (basin.getY(i) > 0.5) tepuyVerts++;
    }
    expect(maxDistantY).toBeGreaterThan(12);
    expect(tepuyVerts).toBeGreaterThan(30);
    expect(geo.index?.count).toBeGreaterThan(1000);
  });

  test('single-pass GPU draw-call budget & ANGLE WebGL2 shader guards hold', () => {
    expect(DRAW_CALL_COUNT).toBeLessThanOrEqual(6);
    const frags = [SKY_FRAG, TEPUY_FRAG, BASIN_FRAG, LIDAR_FRAG, FALLS_FRAG];
    for (const src of frags) {
      expect(src).not.toMatch(/\bisnan\s*\(/);
      expect(src).not.toMatch(/\bisinf\s*\(/);
      expect(src).not.toMatch(/\bfbm[345]\s*\(/);
      expect(src).toContain('acesFilm');
      expect(src).toContain('linearToSrgb');
    }
  });

  test('bilingual EN/ES dictionaries expose identical keys', () => {
    expect(Object.keys(COPY.en).sort()).toEqual(Object.keys(COPY.es).sort());
  });
});
