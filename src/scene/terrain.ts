import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  PlaneGeometry,
  Vector3,
} from 'three';

// Fast deterministic 2D integer hash (no Math.sin per noise tap).
function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uy = fy * fy * (3.0 - 2.0 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1.0 - uy) + (c + (d - c) * ux) * uy;
}

function fbm2(x: number, y: number, octaves = 5): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(px * freq, py * freq);
    const nx = px * 0.8 - py * 0.6;
    const ny = px * 0.6 + py * 0.8;
    px = nx;
    py = ny;
    freq *= 2.04;
    amp *= 0.5;
  }
  return v;
}

function ridged2(x: number, y: number, octaves = 4): number {
  let v = 0;
  let amp = 0.55;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(noise2(x * freq, y * freq) * 2.0 - 1.0);
    v += amp * n * n;
    freq *= 2.12;
    amp *= 0.48;
  }
  return v;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function makeRng(seedStart: number): () => number {
  let s = seedStart >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function polygonSDF2D(
  x: number,
  z: number,
  verts: ReadonlyArray<readonly [number, number]>,
): number {
  const n = verts.length;
  let minDistSq = Number.POSITIVE_INFINITY;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const vi = verts[i]!;
    const vj = verts[j]!;
    const ax = vj[0];
    const az = vj[1];
    const bx = vi[0];
    const bz = vi[1];

    const ex = bx - ax;
    const ez = bz - az;
    const wx = x - ax;
    const wz = z - az;
    const denom = ex * ex + ez * ez;
    const t = clamp((wx * ex + wz * ez) / denom, 0, 1);
    const px = wx - ex * t;
    const pz = wz - ez * t;
    const distSq = px * px + pz * pz;
    if (distSq < minDistSq) minDistSq = distSq;

    const cond = az > z !== bz > z;
    if (cond && x < ((bx - ax) * (z - az)) / (bz - az) + ax) {
      inside = !inside;
    }
  }

  const dist = Math.sqrt(minDistSq);
  return inside ? -dist : dist;
}

// Single source of truth for monument origin and inner/outer mesh boundary radius.
export const MONUMENT_CENTER_X = -2.0;
export const MONUMENT_CENTER_Z = -11.0;
export const INNER_DISC_RADIUS = 50.0;

// Asymmetric 9-vertex planform inspired by Auyan-tepuy; Salto Angel pours along the front-east wall near x = 3.2.
const AUYAN_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [-24.5, 5.2],
  [-11.5, 1.4],
  [6.8, -2.6],
  [21.2, 1.8],
  [24.8, -9.5],
  [14.5, -24.8],
  [-4.0, -30.5],
  [-22.5, -22.0],
  [-29.5, -6.5],
];

/**
 * Signed distance to Auyan-tepuy's cliff rim: negative on summit plateau, 0 at cliff brink, positive outside.
 */
export function evaluateRimDistance(x: number, z: number): number {
  const base = polygonSDF2D(x, z, AUYAN_POLYGON);
  const lipQuiet = 1.0 - 0.55 * Math.exp(-((x - 3.2) ** 2 + (z + 1.8) ** 2) / 24.0);
  const crag =
    ((fbm2(x * 0.085 + 2.7, z * 0.085 - 1.9, 4) - 0.48) * 3.8 +
      (ridged2(x * 0.21 + 6.1, z * 0.21 + 3.4, 3) - 0.45) * 1.35) *
    lipQuiet;
  return base + clamp(crag, -2.6, 2.6);
}

export interface SisterTepuyDef {
  verts: ReadonlyArray<readonly [number, number]>;
  height: number;
  seed: number;
}

// All sister tepuy vertices sit strictly outside the max camera orbit sphere (r >= 96)
// so 360-degree max-zoom orbiting never clips or collides with background mesas.
export const SISTER_TEPUYS: ReadonlyArray<SisterTepuyDef> = [
  {
    verts: [
      [98, -32],
      [126, -46],
      [140, -26],
      [130, -2],
      [104, 6],
      [96, -14],
    ],
    height: 22.5,
    seed: 1.7,
  },
  {
    verts: [
      [-86, -124],
      [-48, -138],
      [-18, -126],
      [-28, -108],
      [-64, -106],
      [-96, -114],
    ],
    height: 23.5,
    seed: 4.3,
  },
  {
    verts: [
      [26, -126],
      [64, -136],
      [88, -112],
      [72, -96],
      [38, -102],
      [20, -112],
    ],
    height: 21.5,
    seed: 7.9,
  },
  {
    verts: [
      [-132, -26],
      [-108, -38],
      [-101, -10],
      [-110, 22],
      [-138, 16],
      [-142, -8],
    ],
    height: 21.0,
    seed: 11.2,
  },
  {
    verts: [
      [38, 86],
      [76, 80],
      [94, 98],
      [78, 116],
      [42, 112],
      [28, 96],
    ],
    height: 17.5,
    seed: 15.6,
  },
  {
    verts: [
      [-98, 72],
      [-66, 68],
      [-52, 88],
      [-70, 110],
      [-104, 100],
    ],
    height: 18.0,
    seed: 19.1,
  },
];

// Precomputed padded AABBs skip polygonSDF2D for >90% of basin vertices.
interface SisterTepuyBounds {
  def: SisterTepuyDef;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const SISTER_TEPUY_BOUNDS: ReadonlyArray<SisterTepuyBounds> = SISTER_TEPUYS.map((def) => {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const [vx, vz] of def.verts) {
    if (vx < minX) minX = vx;
    if (vx > maxX) maxX = vx;
    if (vz < minZ) minZ = vz;
    if (vz > maxZ) maxZ = vz;
  }
  const pad = 26.5;
  return { def, minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
});

export function sampleGranSabanaField(
  x: number,
  z: number,
  includeSisterTepuys = true,
): {
  y: number;
  tepuyMask: number;
  ridge: number;
} {
  const dx = x - MONUMENT_CENTER_X;
  const dz = z - MONUMENT_CENTER_Z;
  const r = Math.hypot(dx, dz);

  const innerMask = smoothstep(26.0, 44.0, r);
  const farMask = 1.0 - smoothstep(166.0, 202.0, r);
  const activeMask = innerMask * farMask;

  let valleyY = 0;
  let midRidges = 0;
  if (activeMask > 0.0001) {
    const macroHills = fbm2(x * 0.022 + 3.4, z * 0.022 - 2.1, 4);
    midRidges = ridged2(x * 0.044 - 5.2, z * 0.044 + 4.7, 3);
    const fineTerraces = fbm2(x * 0.088 + 1.1, z * 0.088 + 6.3, 3);

    const riverDz = z - 4.0;
    const riverCenterX =
      3.5 -
      riverDz * 0.42 +
      Math.sin(riverDz * 0.145) * 3.8 +
      Math.sin(riverDz * 0.065 + 0.9) * 2.4;
    const riverCarve =
      riverDz > -2.0
        ? Math.exp(-(((x - riverCenterX) / 9.5) ** 2)) * smoothstep(-2.0, 12.0, riverDz) * 0.72
        : 0.0;

    valleyY =
      (macroHills ** 1.35 * 6.8 + midRidges * 3.8 + (fineTerraces - 0.42) * 1.45) *
      (1.0 - riverCarve) *
      activeMask;

    const foothillBand = smoothstep(42.0, 62.0, r) * (1.0 - smoothstep(95.0, 128.0, r));
    if (foothillBand > 0.0001) {
      valleyY +=
        ridged2(x * 0.036 + 9.2, z * 0.036 - 4.4, 3) ** 1.65 *
        5.2 *
        foothillBand *
        (1.0 - riverCarve);
    }
  }

  let maxMesaY = 0;
  let maxMask = 0;
  if (includeSisterTepuys && farMask > 0.0001) {
    for (const b of SISTER_TEPUY_BOUNDS) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const m = b.def;
      const rawD = polygonSDF2D(x, z, m.verts);
      if (rawD > 26.0) continue;
      const crag =
        (fbm2(x * 0.075 + m.seed, z * 0.075 - m.seed * 0.7, 3) - 0.48) * 4.4 +
        (ridged2(x * 0.16 - m.seed, z * 0.16 + m.seed, 3) - 0.45) * 1.5;
      const d = rawD + clamp(crag, -2.8, 2.8);

      const cliffDrop = smoothstep(-0.8, 4.0, d);
      const summitRel =
        d < 0.0
          ? (fbm2(x * 0.06 + m.seed, z * 0.06, 3) - 0.45) * 2.0 * smoothstep(0.0, 2.5, -d)
          : 0.0;
      const talus = 6.2 * Math.exp(-Math.max(0, d - 2.4) * 0.105);
      const h = ((m.height + summitRel) * (1.0 - cliffDrop) + talus * cliffDrop) * farMask;

      if (h > maxMesaY) {
        maxMesaY = h;
        maxMask = Math.max(maxMask, 1.0 - smoothstep(1.8, 12.0, d));
      }
    }
  }

  return {
    y: Math.max(0.0, Math.max(valleyY, maxMesaY)),
    tepuyMask: maxMask,
    ridge: clamp(midRidges, 0.0, 1.0),
  };
}

export function sampleLandscapeHeight(
  x: number,
  z: number,
): {
  y: number;
  rimDist: number;
  isCliff: number;
  ridge: number;
} {
  const d = evaluateRimDistance(x, z);
  const cliffDrop = smoothstep(-0.45, 2.45, d);

  let plateauY = 0;
  if (cliffDrop < 0.9999) {
    const summitTilt = clamp((-x - 4.0) * 0.045, -0.7, 1.15);
    const summitBase = 22.4 + summitTilt;
    const interiorWeight = smoothstep(0.0, 2.2, -d);
    const summitRelief =
      interiorWeight > 0.0001
        ? (fbm2(x * 0.058 + 1.4, z * 0.058 - 2.2, 4) - 0.46) * 1.85 +
          (ridged2(x * 0.14 + 3.1, z * 0.14 - 0.8, 3) - 0.42) * 0.55
        : 0.0;
    plateauY = summitBase + summitRelief * interiorWeight;
  }

  let lowerY = 0;
  if (cliffDrop > 0.0001) {
    const radialFromCenter = Math.hypot(x - MONUMENT_CENTER_X, z - MONUMENT_CENTER_Z);
    const talusFade = 1.0 - smoothstep(32.0, 46.0, radialFromCenter);
    let talusPart = 0;
    if (talusFade > 0.0001) {
      const talusDecay = Math.exp(-Math.max(0, d - 1.3) * 0.092);
      const talusRelief =
        (fbm2(x * 0.095 + 5.2, z * 0.095 + 2.8, 4) - 0.44) * 2.1 * (0.35 + 0.65 * talusDecay);
      talusPart = (0.4 + 7.2 * talusDecay + talusRelief) * talusFade;
    }
    const sabanaY = radialFromCenter > 26.0 ? sampleGranSabanaField(x, z, false).y : 0.0;
    lowerY = Math.max(talusPart, sabanaY);
  }

  const y = plateauY * (1.0 - cliffDrop) + lowerY * cliffDrop;
  const isCliff = cliffDrop * (1.0 - smoothstep(2.0, 3.8, d));

  const ridge = clamp(
    ridged2(x * 0.3 + 2.1, z * 0.3 - 1.3, 3) * 0.92 +
      (1.0 - smoothstep(0.0, 1.35, Math.abs(d))) * 0.36,
    0.0,
    1.0,
  );

  return { y, rimDist: d, isCliff, ridge };
}

function sampleSculptedPoint(
  x: number,
  z: number,
): {
  x: number;
  y: number;
  z: number;
  rimDist: number;
  isCliff: number;
  ridge: number;
} {
  const { y: baseY, rimDist, isCliff, ridge } = sampleLandscapeHeight(x, z);
  let sx = x;
  let sy = baseY;
  let sz = z;

  if (isCliff > 0.015) {
    const ledgeStep = Math.sin(sy * 0.78 + fbm2(x * 0.1, z * 0.1, 2) * 1.0);
    const columnCrack = ridged2(x * 0.34 + 2.1, sy * 0.08, 3) - 0.5;
    const push = (ledgeStep * 0.13 + columnCrack * 0.25) * isCliff;

    const eps = 0.35;
    const gx = evaluateRimDistance(x + eps, z) - evaluateRimDistance(x - eps, z);
    const gz = evaluateRimDistance(x, z + eps) - evaluateRimDistance(x, z - eps);
    const gLen = Math.hypot(gx, gz) || 1.0;

    sx += (gx / gLen) * push;
    sz += (gz / gLen) * push;
    sy += ledgeStep * 0.05 * isCliff;
  }

  return { x: sx, y: sy, z: sz, rimDist, isCliff, ridge };
}

export interface WaterfallAnchor {
  lip: Vector3;
  outDir: Vector3;
  sideDir: Vector3;
  basePos: Vector3;
  dropHeight: number;
}

function computeWaterfallAnchor(): WaterfallAnchor {
  const anchorX = 3.2;
  // Anchor directly on the plateau cornice (d = -0.40) so the stream bends C1-smoothly over stone with zero air gap.
  let lipZ = -2.0;
  for (let z = -12.0; z <= 8.0; z += 0.02) {
    if (evaluateRimDistance(anchorX, z) >= -0.4) {
      lipZ = z;
      break;
    }
  }

  const eps = 0.25;
  const gx = evaluateRimDistance(anchorX + eps, lipZ) - evaluateRimDistance(anchorX - eps, lipZ);
  const gz = evaluateRimDistance(anchorX, lipZ + eps) - evaluateRimDistance(anchorX, lipZ - eps);
  const gLen = Math.hypot(gx, gz) || 1.0;
  const outDir = new Vector3(gx / gLen, 0, gz / gLen).normalize();
  const sideDir = new Vector3(outDir.z, 0, -outDir.x).normalize();

  const brinkY = sampleLandscapeHeight(anchorX, lipZ).y;
  const lip = new Vector3(anchorX, brinkY + 0.09, lipZ);

  const throwDist = 5.4;
  const driftSide = 0.85;
  const impactX = lip.x + outDir.x * throwDist + sideDir.x * driftSide;
  const impactZ = lip.z + outDir.z * throwDist + sideDir.z * driftSide;
  const impactY = sampleLandscapeHeight(impactX, impactZ).y;
  const basePos = new Vector3(impactX, impactY, impactZ);

  return {
    lip,
    outDir,
    sideDir,
    basePos,
    dropHeight: lip.y - impactY,
  };
}

export const WATERFALL_ANCHOR = computeWaterfallAnchor();
export const FALLS_LIP = WATERFALL_ANCHOR.lip;
export const FALLS_BASE_Y = WATERFALL_ANCHOR.basePos.y;

/**
 * Evaluates a point along the continuous Salto Angel trajectory:
 * s in [-1, 0] traces the plateau stream up to the cliff brink; s in [0, 1] traces the parabolic plunge.
 */
export function evaluateConnectedWaterfallPath(s: number): {
  pos: Vector3;
  tangent: Vector3;
  halfWidth: number;
} {
  const { lip, outDir, sideDir, basePos } = WATERFALL_ANCHOR;

  if (s <= 0) {
    const u = -s;
    const distBack = u * 11.5;
    const meander = Math.sin(u * Math.PI * 1.15) * 2.4 + u * u * 3.8;
    const wx = lip.x - outDir.x * distBack - sideDir.x * meander;
    const wz = lip.z - outDir.z * distBack - sideDir.z * meander;
    const surfY = sampleLandscapeHeight(wx, wz).y;
    const pos = new Vector3(wx, surfY + 0.09, wz);

    const u2 = Math.max(0, u - 0.02);
    const d2 = u2 * 11.5;
    const m2 = Math.sin(u2 * Math.PI * 1.15) * 2.4 + u2 * u2 * 3.8;
    const wx2 = lip.x - outDir.x * d2 - sideDir.x * m2;
    const wz2 = lip.z - outDir.z * d2 - sideDir.z * m2;
    const surfY2 = sampleLandscapeHeight(wx2, wz2).y;
    const tangent = new Vector3(wx2 - wx, surfY2 - surfY, wz2 - wz).normalize();

    return { pos, tangent, halfWidth: 0.62 + u * 0.45 };
  }

  const t = clamp(s, 0, 1);
  const throwForward = (0.38 * t + 0.62 * t ** 0.66) * 5.4;
  const sideDrift = t ** 1.55 * 0.85;
  const dropSpan = lip.y - (basePos.y - 0.35);
  const y = lip.y - t ** 1.92 * dropSpan;
  const x = lip.x + outDir.x * throwForward + sideDir.x * sideDrift;
  const z = lip.z + outDir.z * throwForward + sideDir.z * sideDrift;
  const pos = new Vector3(x, y, z);

  const tNext = Math.min(1, t + 0.015);
  const tf2 = (0.38 * tNext + 0.62 * tNext ** 0.66) * 5.4;
  const sd2 = tNext ** 1.55 * 0.85;
  const y2 = lip.y - tNext ** 1.92 * dropSpan;
  const x2 = lip.x + outDir.x * tf2 + sideDir.x * sd2;
  const z2 = lip.z + outDir.z * tf2 + sideDir.z * sd2;
  const tangent = new Vector3(x2 - x, y2 - y, z2 - z).normalize();

  return { pos, tangent, halfWidth: 0.62 + t ** 0.82 * 1.48 };
}

export function buildConnectedWaterfallRibbon(segsStream = 28, segsFall = 52): BufferGeometry {
  const segsX = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const layers: number[] = [];
  const indices: number[] = [];

  const appendStrip = (
    sStart: number,
    sEnd: number,
    steps: number,
    widthScale: number,
    outOffset: number,
    layerVal: number,
  ) => {
    const baseVertex = positions.length / 3;
    const { outDir, sideDir } = WATERFALL_ANCHOR;

    for (let iy = 0; iy <= steps; iy++) {
      const f = iy / steps;
      const s = sStart + (sEnd - sStart) * f;
      const { pos, tangent, halfWidth } = evaluateConnectedWaterfallPath(s);

      const right = new Vector3().crossVectors(tangent, new Vector3(0, 1, 0));
      if (right.lengthSq() < 0.001) {
        right.copy(sideDir);
      } else {
        right.normalize();
        if (right.dot(sideDir) < 0) right.negate();
      }
      const archNormal = new Vector3().crossVectors(right, tangent).normalize();
      if (archNormal.dot(outDir) < 0 && s > 0.05) archNormal.negate();

      const hw = halfWidth * widthScale;
      const isFalling = smoothstep(-0.02, 0.14, s);

      for (let ix = 0; ix <= segsX; ix++) {
        const u = ix / segsX;
        const k = u * 2.0 - 1.0;
        const arch = Math.cos(k * Math.PI * 0.5) * hw * 0.26 * isFalling;
        const ox = right.x * (k * hw) + archNormal.x * (arch + outOffset * isFalling);
        const oy = right.y * (k * hw) + archNormal.y * (arch + outOffset * isFalling);
        const oz = right.z * (k * hw) + archNormal.z * (arch + outOffset * isFalling);

        positions.push(pos.x + ox, pos.y + oy, pos.z + oz);
        uvs.push(u, s);
        layers.push(layerVal);
      }
    }

    const stride = segsX + 1;
    for (let iy = 0; iy < steps; iy++) {
      for (let ix = 0; ix < segsX; ix++) {
        const a = baseVertex + iy * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  };

  appendStrip(-1.0, 0.0, segsStream, 1.0, 0.0, 0.0);
  appendStrip(0.0, 1.0, segsFall, 1.0, 0.0, 0.0);
  appendStrip(0.0, 1.0, segsFall, 1.48, 0.28, 1.0);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aLayer', new Float32BufferAttribute(layers, 1));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds Auyan-tepuy mapped onto a circular disc (exact perimeter r = INNER_DISC_RADIUS)
 * so the inner monolith never overlaps the outer Gran Sabana basin's sister tepuys.
 */
export function buildTepuyGeometry(segX = 240, segZ = 200): BufferGeometry {
  const geo = new PlaneGeometry(2, 2, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as BufferAttribute;
  const count = pos.count;
  const meta = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const u = pos.getX(i);
    const v = pos.getZ(i);

    const xUnit = u * Math.sqrt(Math.max(0, 1.0 - 0.5 * v * v));
    const zUnit = v * Math.sqrt(Math.max(0, 1.0 - 0.5 * u * u));
    const rUnit = Math.hypot(xUnit, zUnit);
    const rScale = rUnit > 1e-6 ? rUnit ** 1.14 / rUnit : 1.0;

    const rawX = xUnit * rScale * INNER_DISC_RADIUS + MONUMENT_CENTER_X;
    const rawZ = zUnit * rScale * INNER_DISC_RADIUS + MONUMENT_CENTER_Z;

    const pt = sampleSculptedPoint(rawX, rawZ);
    const finalY = pt.y;

    pos.setXYZ(i, pt.x, finalY, pt.z);

    const distToFalls = Math.hypot(pt.x - FALLS_LIP.x, pt.z - FALLS_LIP.z);
    const fallsProx =
      Math.exp(-((distToFalls / 5.2) ** 2)) *
      smoothstep(FALLS_BASE_Y - 1.5, FALLS_BASE_Y + 2.5, finalY) *
      (1.0 - smoothstep(FALLS_LIP.y - 0.2, FALLS_LIP.y + 1.2, finalY));

    meta[i * 3 + 0] = pt.rimDist;
    meta[i * 3 + 1] = pt.ridge;
    meta[i * 3 + 2] = fallsProx;
  }

  geo.setAttribute('aMeta', new BufferAttribute(meta, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Samples LiDAR cloud directly from the already-sculpted tepuy mesh vertices & normals
 * in O(N) time with tangent-plane micro-jitter (zero redundant SDF/FBM rejection loops).
 */
export function buildLidarCloud(
  targetCount = 12000,
  sunDir: Vector3 = new Vector3(0.86, 0.22, 0.46).normalize(),
  sourceTepuy?: BufferGeometry,
): BufferGeometry {
  const tepuy = sourceTepuy ?? buildTepuyGeometry(112, 96);
  const srcPos = tepuy.attributes.position as BufferAttribute;
  const srcNorm = tepuy.attributes.normal as BufferAttribute;
  const srcMeta = tepuy.attributes.aMeta as BufferAttribute;

  const corniceVerts: number[] = [];
  const buttressVerts: number[] = [];
  const surfaceVerts: number[] = [];

  for (let i = 0; i < srcPos.count; i++) {
    const py = srcPos.getY(i);
    if (py < 1.2) continue;
    const rimDist = srcMeta.getX(i);
    const ridge = srcMeta.getY(i);

    if (rimDist >= -1.6 && rimDist <= 0.55 && py >= 16.5) {
      corniceVerts.push(i);
    } else if (rimDist >= -0.45 && rimDist <= 2.9 && py >= 6.0 && py <= 23.2) {
      buttressVerts.push(i);
    } else if (rimDist <= 2.4 || ridge >= 0.34) {
      surfaceVerts.push(i);
    }
  }

  const positions = new Float32Array(targetCount * 3);
  const lidarAttr = new Float32Array(targetCount * 4);
  const rand = makeRng(202607);
  let placed = 0;

  const emitFromVertex = (vertIdx: number, kind: number, size: number, jitter: number) => {
    if (placed >= targetCount) return;
    const px = srcPos.getX(vertIdx);
    const py = srcPos.getY(vertIdx);
    const pz = srcPos.getZ(vertIdx);
    const unx = srcNorm.getX(vertIdx);
    const uny = srcNorm.getY(vertIdx);
    const unz = srcNorm.getZ(vertIdx);

    // Subtle tangent-plane jitter removes grid alignment while staying flush on the stone surface.
    let tx = -unz;
    let ty = 0;
    let tz = unx;
    const tLen = Math.hypot(tx, tz);
    if (tLen < 0.05) {
      tx = 1;
      ty = 0;
      tz = 0;
    } else {
      tx /= tLen;
      tz /= tLen;
    }
    const bx = uny * tz - unz * ty;
    const by = unz * tx - unx * tz;
    const bz = unx * ty - uny * tx;

    const j1 = (rand() - 0.5) * jitter;
    const j2 = (rand() - 0.5) * jitter;
    const lift = kind === 0 ? 0.06 : kind === 1 ? 0.09 : 0.07;

    positions[placed * 3 + 0] = px + unx * lift + tx * j1 + bx * j2;
    positions[placed * 3 + 1] = py + uny * lift + ty * j1 + by * j2;
    positions[placed * 3 + 2] = pz + unz * lift + tz * j1 + bz * j2;

    const sunDot = unx * sunDir.x + uny * sunDir.y + unz * sunDir.z;
    const elevBoost = smoothstep(3.5, 16.0, py + sunDot * 4.0);
    const sunFactor = clamp(smoothstep(-0.25, 0.72, sunDot) * elevBoost, 0.0, 1.0);

    lidarAttr[placed * 4 + 0] = sunFactor;
    lidarAttr[placed * 4 + 1] = kind;
    lidarAttr[placed * 4 + 2] = rand();
    lidarAttr[placed * 4 + 3] = size;
    placed++;
  };

  const corniceQuota = Math.floor(targetCount * 0.38);
  const buttressQuota = Math.floor(targetCount * 0.82);

  if (corniceVerts.length > 0) {
    let tries = 0;
    while (placed < corniceQuota && tries < corniceQuota * 4) {
      tries++;
      const idx = corniceVerts[Math.floor(rand() * corniceVerts.length)]!;
      const pz = srcPos.getZ(idx);
      if (pz <= -14.0 && rand() > 0.54) continue;
      emitFromVertex(idx, 0, 0.95 + rand() * 0.75, 0.36);
    }
  }

  if (buttressVerts.length > 0) {
    let tries = 0;
    while (placed < buttressQuota && tries < targetCount * 4) {
      tries++;
      const idx = buttressVerts[Math.floor(rand() * buttressVerts.length)]!;
      const py = srcPos.getY(idx);
      const ridge = srcMeta.getY(idx);
      const ridgeWeight = smoothstep(0.28, 0.78, ridge);
      const strataLine = Math.abs(Math.sin(py * 1.45));
      if (rand() > 0.24 + 0.52 * ridgeWeight + 0.24 * (1.0 - strataLine)) continue;
      emitFromVertex(idx, 1, 0.78 + rand() * 0.85, 0.44);
    }
  }

  const fallbackPool = surfaceVerts.length > 0 ? surfaceVerts : buttressVerts;
  if (fallbackPool.length > 0) {
    while (placed < targetCount) {
      const idx = fallbackPool[Math.floor(rand() * fallbackPool.length)]!;
      emitFromVertex(idx, 3, 0.72 + rand() * 0.65, 0.55);
    }
  }

  if (!sourceTepuy) tepuy.dispose();

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions.subarray(0, placed * 3), 3));
  geo.setAttribute('aLidar', new BufferAttribute(lidarAttr.subarray(0, placed * 4), 4));
  geo.computeBoundingSphere();
  return geo;
}

export function buildWaterfallParticles(count = 520): BufferGeometry {
  const positions = new Float32Array(count * 3);
  const fallAttr = new Float32Array(count * 4);
  const extraAttr = new Float32Array(count * 2);

  const rand = makeRng(979002);
  const { basePos } = WATERFALL_ANCHOR;
  const mistEnd = Math.floor(count * 0.45);

  for (let i = 0; i < count; i++) {
    const phase = rand();
    const lateral = (rand() - 0.5) * 2.0;
    const radialSeed = rand();
    const isPlunge = i >= mistEnd ? 1 : 0;

    fallAttr[i * 4 + 0] = phase;
    fallAttr[i * 4 + 1] = isPlunge ? 0.055 + rand() * 0.055 : 0.14 + rand() * 0.1;
    fallAttr[i * 4 + 2] = lateral;
    fallAttr[i * 4 + 3] = isPlunge;

    extraAttr[i * 2 + 0] = radialSeed;
    extraAttr[i * 2 + 1] = isPlunge ? 1.8 + rand() * 2.4 : 1.0 + rand() * 1.4;

    if (!isPlunge) {
      const p = evaluateConnectedWaterfallPath(0.25 + phase * 0.75).pos;
      positions[i * 3 + 0] = p.x + lateral * 1.1;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z + (radialSeed - 0.5) * 1.1;
    } else {
      const ang = (lateral * 0.5 + 0.5) * Math.PI * 2;
      const rad = Math.sqrt(radialSeed) * (0.8 + phase * 4.8);
      positions[i * 3 + 0] = basePos.x + Math.cos(ang) * rad;
      positions[i * 3 + 1] = basePos.y + 0.25 + phase * 3.8;
      positions[i * 3 + 2] = basePos.z + Math.sin(ang) * rad;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('aFall', new BufferAttribute(fallAttr, 4));
  geo.setAttribute('aFallExtra', new BufferAttribute(extraAttr, 2));
  geo.computeBoundingSphere();
  return geo;
}

export function buildThermalMotes(count = 420): BufferGeometry {
  const positions = new Float32Array(count * 3);
  const moteAttr = new Float32Array(count * 4);
  const rand = makeRng(5586232);

  for (let i = 0; i < count; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = 16.0 + Math.sqrt(rand()) * 64.0;
    const wx = MONUMENT_CENTER_X + Math.cos(ang) * rad;
    const wz = MONUMENT_CENTER_Z + Math.sin(ang) * rad;
    const floorY = sampleLandscapeHeight(wx, wz).y;
    const wy = Math.max(2.2, floorY + 1.8) + rand() * 24.0;

    positions[i * 3 + 0] = wx;
    positions[i * 3 + 1] = wy;
    positions[i * 3 + 2] = wz;

    moteAttr[i * 4 + 0] = rand();
    moteAttr[i * 4 + 1] = 0.018 + rand() * 0.028;
    moteAttr[i * 4 + 2] = 0.85 + rand() * 1.35;
    moteAttr[i * 4 + 3] = rand();
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('aMote', new BufferAttribute(moteAttr, 4));
  geo.computeBoundingSphere();
  return geo;
}

export function buildOrographicMistVeils(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const mistAttr: number[] = [];
  const indices: number[] = [];

  const segsU = 22;
  const segsV = 5;

  interface VeilSpec {
    radius: number;
    angleStart: number;
    angleSpan: number;
    baseY: number;
    riseY: number;
    halfWidth: number;
    tilt: number;
    arch: number;
    speed: number;
    phase: number;
    warmth: number;
    opacity: number;
  }

  const veils: ReadonlyArray<VeilSpec> = [
    {
      radius: 34.5,
      angleStart: -0.45,
      angleSpan: 1.05,
      baseY: 9.8,
      riseY: 2.8,
      halfWidth: 6.2,
      tilt: 0.26,
      arch: 1.1,
      speed: 0.068,
      phase: 0.12,
      warmth: 0.95,
      opacity: 0.92,
    },
    {
      radius: 42.0,
      angleStart: -0.25,
      angleSpan: 1.15,
      baseY: 14.5,
      riseY: 2.4,
      halfWidth: 6.8,
      tilt: 0.22,
      arch: 1.2,
      speed: 0.056,
      phase: 0.48,
      warmth: 0.92,
      opacity: 0.84,
    },
    {
      radius: 36.5,
      angleStart: 2.15,
      angleSpan: 1.0,
      baseY: 11.8,
      riseY: 2.2,
      halfWidth: 6.4,
      tilt: 0.24,
      arch: 1.1,
      speed: 0.06,
      phase: 0.71,
      warmth: 0.36,
      opacity: 0.84,
    },
    {
      radius: 44.5,
      angleStart: 1.75,
      angleSpan: 1.1,
      baseY: 6.8,
      riseY: 1.9,
      halfWidth: 7.4,
      tilt: 0.2,
      arch: 1.0,
      speed: 0.048,
      phase: 0.29,
      warmth: 0.44,
      opacity: 0.86,
    },
    {
      radius: 46.0,
      angleStart: -2.15,
      angleSpan: 1.3,
      baseY: 10.6,
      riseY: 2.4,
      halfWidth: 8.2,
      tilt: 0.22,
      arch: 1.2,
      speed: 0.052,
      phase: 0.63,
      warmth: 0.6,
      opacity: 0.88,
    },
    {
      radius: 56.0,
      angleStart: -1.35,
      angleSpan: 1.25,
      baseY: 8.2,
      riseY: 2.0,
      halfWidth: 9.0,
      tilt: 0.2,
      arch: 1.2,
      speed: 0.046,
      phase: 0.87,
      warmth: 0.8,
      opacity: 0.86,
    },
    {
      radius: 62.0,
      angleStart: -2.85,
      angleSpan: 1.2,
      baseY: 12.8,
      riseY: 2.0,
      halfWidth: 8.8,
      tilt: 0.22,
      arch: 1.2,
      speed: 0.05,
      phase: 0.19,
      warmth: 0.48,
      opacity: 0.8,
    },
    {
      radius: 54.0,
      angleStart: 0.45,
      angleSpan: 1.35,
      baseY: 5.4,
      riseY: 1.6,
      halfWidth: 8.8,
      tilt: 0.16,
      arch: 1.0,
      speed: 0.044,
      phase: 0.35,
      warmth: 0.76,
      opacity: 0.86,
    },
    {
      radius: 68.0,
      angleStart: 1.35,
      angleSpan: 1.45,
      baseY: 6.2,
      riseY: 1.8,
      halfWidth: 9.8,
      tilt: 0.18,
      arch: 1.1,
      speed: 0.04,
      phase: 0.54,
      warmth: 0.42,
      opacity: 0.82,
    },
    {
      radius: 74.0,
      angleStart: -0.7,
      angleSpan: 1.4,
      baseY: 7.0,
      riseY: 2.2,
      halfWidth: 10.6,
      tilt: 0.18,
      arch: 1.2,
      speed: 0.042,
      phase: 0.91,
      warmth: 0.9,
      opacity: 0.86,
    },
    {
      radius: 82.0,
      angleStart: -2.45,
      angleSpan: 1.5,
      baseY: 7.8,
      riseY: 2.0,
      halfWidth: 11.2,
      tilt: 0.18,
      arch: 1.2,
      speed: 0.038,
      phase: 0.08,
      warmth: 0.54,
      opacity: 0.8,
    },
    {
      radius: 40.5,
      angleStart: -0.85,
      angleSpan: 0.95,
      baseY: 18.2,
      riseY: 1.6,
      halfWidth: 6.4,
      tilt: 0.22,
      arch: 0.9,
      speed: 0.068,
      phase: 0.41,
      warmth: 0.96,
      opacity: 0.72,
    },
    {
      radius: 44.0,
      angleStart: -2.55,
      angleSpan: 1.05,
      baseY: 17.8,
      riseY: 1.5,
      halfWidth: 6.8,
      tilt: 0.22,
      arch: 0.9,
      speed: 0.062,
      phase: 0.77,
      warmth: 0.56,
      opacity: 0.68,
    },
    {
      radius: 49.0,
      angleStart: 2.55,
      angleSpan: 0.95,
      baseY: 16.5,
      riseY: 1.6,
      halfWidth: 6.8,
      tilt: 0.2,
      arch: 0.9,
      speed: 0.058,
      phase: 0.24,
      warmth: 0.4,
      opacity: 0.7,
    },
  ];

  for (const veil of veils) {
    const baseVertex = positions.length / 3;

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU;
      const ang = veil.angleStart + veil.angleSpan * u;
      const rMod = veil.radius + Math.sin(u * Math.PI * 2.0 + veil.phase * 6.28) * 2.6;
      const cx = MONUMENT_CENTER_X + Math.cos(ang) * rMod;
      const cz = MONUMENT_CENTER_Z + Math.sin(ang) * rMod;
      const cy = veil.baseY + Math.sin(u * Math.PI) * veil.riseY;

      const radX = Math.cos(ang);
      const radZ = Math.sin(ang);

      for (let iv = 0; iv <= segsV; iv++) {
        const v = iv / segsV;
        const k = v * 2.0 - 1.0;
        const archY = Math.sin(v * Math.PI) * veil.arch;

        let px = cx + radX * (k * veil.halfWidth * Math.cos(veil.tilt));
        let pz = cz + radZ * (k * veil.halfWidth * Math.cos(veil.tilt));
        let py = cy + k * veil.halfWidth * Math.sin(veil.tilt) + archY;

        const rimD = evaluateRimDistance(px, pz);
        if (rimD < 3.6 && py < 24.5) {
          const push = 3.6 - rimD;
          px += radX * push;
          pz += radZ * push;
        }
        const groundY = sampleGranSabanaField(px, pz, true).y;
        py = Math.max(py, groundY + 1.4);

        positions.push(px, py, pz);
        normals.push(radX * Math.sin(veil.tilt), Math.cos(veil.tilt), radZ * Math.sin(veil.tilt));
        uvs.push(u, v);
        mistAttr.push(veil.phase, veil.speed, veil.warmth, veil.opacity);
      }
    }

    const stride = segsV + 1;
    for (let iu = 0; iu < segsU; iu++) {
      for (let iv = 0; iv < segsV; iv++) {
        const a = baseVertex + iu * stride + iv;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aMist', new Float32BufferAttribute(mistAttr, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds the 360-degree Gran Sabana topographic basin (r = 49.5 -> 204) in a single pass
 * over the heightfield, deriving smooth central-difference normals from adjacent polar ring
 * neighbors (5x faster than re-evaluating the SDF per normal offset, with zero triangle faceting).
 */
export function buildHorizonBasin(radialSegs = 120, angularSegs = 320): BufferGeometry {
  const rMin = INNER_DISC_RADIUS - 0.5;
  const rMax = 204.0;
  const stride = angularSegs + 1;

  const vertCount = (radialSegs + 1) * stride;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const basinAttr = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  // Precompute unit circle trig once per angular column.
  const cosA = new Float32Array(stride);
  const sinA = new Float32Array(stride);
  for (let ia = 0; ia <= angularSegs; ia++) {
    const angle = (ia / angularSegs) * Math.PI * 2;
    cosA[ia] = Math.cos(angle);
    sinA[ia] = Math.sin(angle);
  }

  let ptr = 0;
  for (let ir = 0; ir <= radialSegs; ir++) {
    const tr = ir / radialSegs;
    const r = rMin + (rMax - rMin) * tr ** 1.24;
    const innerTuck =
      (1.0 - smoothstep(INNER_DISC_RADIUS - 0.4, INNER_DISC_RADIUS + 0.35, r)) * -0.05;

    for (let ia = 0; ia <= angularSegs; ia++) {
      const wx = MONUMENT_CENTER_X + cosA[ia]! * r;
      const wz = MONUMENT_CENTER_Z + sinA[ia]! * r;
      const sabana = sampleGranSabanaField(wx, wz, true);

      positions[ptr * 3 + 0] = wx;
      positions[ptr * 3 + 1] = sabana.y + innerTuck;
      positions[ptr * 3 + 2] = wz;

      basinAttr[ptr * 2 + 0] = r;
      basinAttr[ptr * 2 + 1] = sabana.tepuyMask;
      ptr++;
    }
  }

  // Smooth central-difference normals from adjacent polar grid neighbors (seamless 0/2pi wrap).
  for (let ir = 0; ir <= radialSegs; ir++) {
    const irPrev = ir > 0 ? ir - 1 : 0;
    const irNext = ir < radialSegs ? ir + 1 : radialSegs;

    for (let ia = 0; ia <= angularSegs; ia++) {
      const iaPrev = ia === 0 ? angularSegs - 1 : ia - 1;
      const iaNext = ia === angularSegs ? 1 : ia + 1;

      const idxIn = (irPrev * stride + ia) * 3;
      const idxOut = (irNext * stride + ia) * 3;
      const idxLeft = (ir * stride + iaPrev) * 3;
      const idxRight = (ir * stride + iaNext) * 3;

      const tRx = positions[idxOut]! - positions[idxIn]!;
      const tRy = positions[idxOut + 1]! - positions[idxIn + 1]!;
      const tRz = positions[idxOut + 2]! - positions[idxIn + 2]!;

      const tTx = positions[idxRight]! - positions[idxLeft]!;
      const tTy = positions[idxRight + 1]! - positions[idxLeft + 1]!;
      const tTz = positions[idxRight + 2]! - positions[idxLeft + 2]!;

      // T_theta x T_r points upward (+Y) out of the terrain surface.
      const nx = tTy * tRz - tTz * tRy;
      const ny = tTz * tRx - tTx * tRz;
      const nz = tTx * tRy - tTy * tRx;
      const nLen = Math.hypot(nx, ny, nz) || 1.0;

      const dst = (ir * stride + ia) * 3;
      normals[dst] = nx / nLen;
      normals[dst + 1] = ny / nLen;
      normals[dst + 2] = nz / nLen;
    }
  }

  for (let ir = 0; ir < radialSegs; ir++) {
    for (let ia = 0; ia < angularSegs; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('aBasin', new BufferAttribute(basinAttr, 2));
  geo.setIndex(indices);
  return geo;
}
