import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  buildConnectedWaterfallRibbon,
  buildHorizonBasin,
  buildLidarCloud,
  buildOrographicMistVeils,
  buildTepuyGeometry,
  buildThermalMotes,
  buildWaterfallParticles,
  buildWindStreamlines,
  evaluateConnectedWaterfallPath,
  evaluateRimDistance,
  FALLS_BASE_Y,
  FALLS_LIP,
  INNER_DISC_RADIUS,
  MONUMENT_CENTER_X,
  MONUMENT_CENTER_Z,
  sampleLandscapeHeight,
  SISTER_TEPUYS,
  WATERFALL_ANCHOR,
} from './terrainGen';
import {
  BASIN_FRAG,
  FALLS_FRAG,
  LIDAR_FRAG,
  MIST_VEIL_FRAG,
  MOTES_FRAG,
  SKY_FRAG,
  TEPUY_FRAG,
  WATERFALL_RIBBON_FRAG,
  WIND_STREAM_FRAG,
} from './shaders';
import {
  allocateCrimsonPulseSlot,
  DRAW_CALL_COUNT,
  MAX_CONCURRENT_PULSES,
  PULSE_DURATION_SEC,
  resolveSafeCameraPosition,
} from './AuyanScene';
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
    expect(minY).toBeLessThan(1.5);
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

  test('connected summit stream & Salto Angel ribbon anchors physically at rock brink with zero air gap', () => {
    const ribbon = buildConnectedWaterfallRibbon(16, 32);
    expect(ribbon.attributes.position.count).toBeGreaterThan(500);
    expect(ribbon.index?.count).toBeGreaterThan(2000);

    const streamEnd = evaluateConnectedWaterfallPath(0).pos;
    const fallStart = evaluateConnectedWaterfallPath(0.001).pos;
    expect(streamEnd.distanceTo(fallStart)).toBeLessThan(0.25);
    // Physical rock cornice brink sits tightly on the plateau edge (d ~ -0.40, zero mid-air gap!)
    expect(Math.abs(evaluateRimDistance(FALLS_LIP.x, FALLS_LIP.z) + 0.4)).toBeLessThan(0.2);

    const basePt = evaluateConnectedWaterfallPath(1.0).pos;
    expect(basePt.y).toBeLessThanOrEqual(FALLS_BASE_Y);
    expect(WATERFALL_ANCHOR.dropHeight).toBeGreaterThan(15);

    const mist = buildWaterfallParticles(1200);
    expect(mist.attributes.position.count).toBe(1200);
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
    // Analytic normals attribute must be populated with valid unit vectors (zero polar cliff stalactites)
    const norm = geo.attributes.normal;
    expect(norm).toBeDefined();
    expect(norm.count).toBe(pos.count);
    for (let i = 0; i < norm.count; i += 17) {
      const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
      expect(Math.abs(len - 1)).toBeLessThan(0.01);
    }
  });

  test('inner monument disc and outer sister tepuys have strictly disjoint footprints (zero Z-fighting)', () => {
    const innerGeo = buildTepuyGeometry(48, 40);
    const innerPos = innerGeo.attributes.position;
    let maxInnerR = 0;
    for (let i = 0; i < innerPos.count; i++) {
      const r = Math.hypot(innerPos.getX(i) - MONUMENT_CENTER_X, innerPos.getZ(i) - MONUMENT_CENTER_Z);
      if (r > maxInnerR) maxInnerR = r;
    }
    // Inner tepuy disc stays tightly bounded at INNER_DISC_RADIUS (50)
    expect(maxInnerR).toBeLessThanOrEqual(INNER_DISC_RADIUS + 0.5);

    // Every vertex of all 6 sister tepuys sits well outside INNER_DISC_RADIUS (zero overlap / Z-fighting!)
    for (const m of SISTER_TEPUYS) {
      for (const [vx, vz] of m.verts) {
        const r = Math.hypot(vx - MONUMENT_CENTER_X, vz - MONUMENT_CENTER_Z);
        expect(r).toBeGreaterThan(INNER_DISC_RADIUS + 12.0);
      }
    }
  });

  test('living environment builds 420 thermal motes, 3D orographic mist veils, and SDF-deflected wind streamlines', () => {
    const motes = buildThermalMotes(420);
    expect(motes.attributes.position.count).toBe(420);
    expect(motes.attributes.aMote.count).toBe(420);

    const mist = buildOrographicMistVeils();
    expect(mist.attributes.position.count).toBeGreaterThan(1500);
    expect(mist.attributes.aMist.count).toBe(mist.attributes.position.count);

    const streams = buildWindStreamlines(36);
    expect(streams.attributes.position.count).toBeGreaterThan(3000);
    expect(streams.attributes.aStream.count).toBe(streams.attributes.position.count);
  });

  test('single-pass GPU draw-call budget & ANGLE WebGL2 shader guards hold', () => {
    expect(DRAW_CALL_COUNT).toBeLessThanOrEqual(8);
    const frags = [
      SKY_FRAG,
      TEPUY_FRAG,
      BASIN_FRAG,
      LIDAR_FRAG,
      WATERFALL_RIBBON_FRAG,
      FALLS_FRAG,
      MOTES_FRAG,
      MIST_VEIL_FRAG,
      WIND_STREAM_FRAG,
    ];
    for (const src of frags) {
      expect(src).not.toMatch(/\bisnan\s*\(/);
      expect(src).not.toMatch(/\bisinf\s*\(/);
      expect(src).not.toMatch(/\bfbm[345]\s*\(/);
      expect(src).toContain('acesFilm');
      expect(src).toContain('linearToSrgb');
    }
  });

  test('360-degree camera collision resolver never clips inside cliff walls or terrain at min zoom', () => {
    const target = new THREE.Vector3(0.6, 10.6, -7.8);
    for (let ia = 0; ia < 72; ia++) {
      const az = (ia / 72) * Math.PI * 2;
      for (const el of [-0.04, 0.05, 0.15, 0.30, 0.45, 0.62]) {
        const pos = resolveSafeCameraPosition(target, az, el, 36.0);
        const h = sampleLandscapeHeight(pos.x, pos.z).y;
        expect(pos.y).toBeGreaterThanOrEqual(h + 3.5);
        if (pos.y < 26.5) {
          expect(evaluateRimDistance(pos.x, pos.z)).toBeGreaterThanOrEqual(5.8);
        }
      }
    }
  });

  test('rapid crimson pulse triggers never overwrite or kill an in-flight wave', () => {
    const slots = new Array<number>(MAX_CONCURRENT_PULSES).fill(-100);
    let lastFired = -100;
    const launchedStarts: number[] = [];

    // Hammer triggers every 0.05s for 5 seconds
    for (let step = 0; step <= 100; step++) {
      const now = step * 0.05;
      const beforeActive = slots.filter((t) => now - t >= 0 && now - t <= PULSE_DURATION_SEC);
      const res = allocateCrimsonPulseSlot(slots, now, lastFired);
      lastFired = res.lastFiredSec;
      if (res.fired) launchedStarts.push(now);
      // Every wave that was already active before this press MUST still be in slots untouched!
      for (const activeT of beforeActive) {
        expect(slots).toContain(activeT);
      }
    }
    expect(launchedStarts.length).toBeGreaterThanOrEqual(8);
  });

  test('bilingual EN/ES dictionaries expose identical keys', () => {
    expect(Object.keys(COPY.en).sort()).toEqual(Object.keys(COPY.es).sort());
  });
});
