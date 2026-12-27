import { describe, expect, test } from 'bun:test';

import { ORBIT_BOUNDS } from './camera';
import {
  buildConnectedWaterfallRibbon,
  buildHorizonBasin,
  buildLidarCloud,
  buildOrographicMistVeils,
  buildTepuyGeometry,
  buildThermalMotes,
  buildWaterfallParticles,
  evaluateConnectedWaterfallPath,
  evaluateRimDistance,
  FALLS_BASE_Y,
  FALLS_LIP,
  INNER_DISC_RADIUS,
  MONUMENT_CENTER_X,
  MONUMENT_CENTER_Z,
  SISTER_TEPUYS,
  WATERFALL_ANCHOR,
} from './terrain';

describe('Auyan-tepuy & Gran Sabana procedural geometry invariants', () => {
  test('sculpted tepuy has sheer drop from summit plateau down to valley floor', () => {
    const geo = buildTepuyGeometry(48, 40);
    const pos = geo.attributes.position!;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    expect(maxY - minY).toBeGreaterThan(18);
    expect(minY).toBeLessThan(1.5);
    expect(FALLS_LIP.y - FALLS_BASE_Y).toBeGreaterThan(15);
    expect(geo.attributes.aMeta).toBeDefined();
    expect(geo.attributes.aMeta!.count).toBe(pos.count);
  });

  test('LiDAR point cloud populates cornice and cliff buttresses with finite coordinates', () => {
    const tepuy = buildTepuyGeometry(112, 96);
    const geo = buildLidarCloud(12000, undefined, tepuy);
    const pos = geo.attributes.position!;
    const meta = geo.attributes.aLidar!;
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

  test('connected summit stream and Salto Angel ribbon anchor physically on stone brink', () => {
    const ribbon = buildConnectedWaterfallRibbon(16, 32);
    expect(ribbon.attributes.position!.count).toBeGreaterThan(500);
    expect(ribbon.index?.count).toBeGreaterThan(2000);

    const streamEnd = evaluateConnectedWaterfallPath(0).pos;
    const fallStart = evaluateConnectedWaterfallPath(0.001).pos;
    expect(streamEnd.distanceTo(fallStart)).toBeLessThan(0.25);
    expect(Math.abs(evaluateRimDistance(FALLS_LIP.x, FALLS_LIP.z) + 0.4)).toBeLessThan(0.2);

    const basePt = evaluateConnectedWaterfallPath(1.0).pos;
    expect(basePt.y).toBeLessThanOrEqual(FALLS_BASE_Y);
    expect(WATERFALL_ANCHOR.dropHeight).toBeGreaterThan(15);

    const mist = buildWaterfallParticles(520);
    expect(mist.attributes.position!.count).toBe(520);
  });

  test('360-degree horizon basin sculpts sister tepuys with analytic unit normals', () => {
    const geo = buildHorizonBasin(24, 72);
    const pos = geo.attributes.position!;
    const basin = geo.attributes.aBasin!;
    let maxDistantY = Number.NEGATIVE_INFINITY;
    let tepuyVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > maxDistantY) maxDistantY = y;
      if (basin.getY(i) > 0.5) tepuyVerts++;
    }
    expect(maxDistantY).toBeGreaterThan(12);
    expect(tepuyVerts).toBeGreaterThan(30);
    expect(geo.index?.count).toBeGreaterThan(1000);

    const norm = geo.attributes.normal!;
    expect(norm.count).toBe(pos.count);
    for (let i = 0; i < norm.count; i += 17) {
      const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      expect(Math.abs(len - 1)).toBeLessThan(0.01);
    }
  });

  test('inner monument disc and outer sister tepuys have strictly disjoint footprints', () => {
    const innerGeo = buildTepuyGeometry(48, 40);
    const innerPos = innerGeo.attributes.position!;
    let maxInnerR = 0;
    for (let i = 0; i < innerPos.count; i++) {
      const r = Math.hypot(
        innerPos.getX(i) - MONUMENT_CENTER_X,
        innerPos.getZ(i) - MONUMENT_CENTER_Z,
      );
      if (r > maxInnerR) maxInnerR = r;
    }
    expect(maxInnerR).toBeLessThanOrEqual(INNER_DISC_RADIUS + 0.5);

    for (const m of SISTER_TEPUYS) {
      for (const [vx, vz] of m.verts) {
        const r = Math.hypot(vx - MONUMENT_CENTER_X, vz - MONUMENT_CENTER_Z);
        expect(r).toBeGreaterThan(INNER_DISC_RADIUS + 12.0);
        expect(r).toBeGreaterThan(ORBIT_BOUNDS.maxDistance + 12.0);
      }
    }
  });

  test('atmospheric layers populate 420 thermal motes and 3D orographic mist veils', () => {
    const motes = buildThermalMotes(420);
    expect(motes.attributes.position!.count).toBe(420);
    expect(motes.attributes.aMote!.count).toBe(420);

    const mist = buildOrographicMistVeils();
    expect(mist.attributes.position!.count).toBeGreaterThan(1500);
    expect(mist.attributes.aMist!.count).toBe(mist.attributes.position!.count);
  });
});
