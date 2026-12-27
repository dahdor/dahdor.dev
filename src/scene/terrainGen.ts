import * as THREE from 'three';

// Deterministic 2D procedural value noise, FBM, and polygon SDF for CPU sculpting of Auyan-tepuy.
// (Zero multi-octave FBM in fragment shaders — single-pass WebGL2 stays whisper-light.)
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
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

export function fbm2(x: number, y: number, octaves = 5): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    v += amp * noise2(x * freq, y * freq);
    const nx = x * 0.8 - y * 0.6;
    const ny = x * 0.6 + y * 0.8;
    x = nx;
    y = ny;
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
  return v < min ? min : v > max ? max : v;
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
  let minDistSq = Infinity;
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

// Center of the tepuy massif & exact circular boundary radius between inner monument & outer Gran Sabana basin
export const MONUMENT_CENTER_X = -2.0;
export const MONUMENT_CENTER_Z = -11.0;
export const INNER_DISC_RADIUS = 50.0;

/**
 * Asymmetric 9-vertex angular geological planform inspired by real Auyan-tepuy's
 * towering Peñón prow & sweeping diagonal southeastern flank (zero symmetric cleft/box!).
 * Salto Angel pours cleanly off the dramatic sunlit front-eastern cliff face around x = 3.2.
 */
const AUYAN_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [-24.5, 5.2],   // Sharp jutting western bastion prow
  [-11.5, 1.4],   // Wide asymmetric terrace step
  [6.8, -2.6],    // Long sweeping sheer cliff wall (Salto Angel brink sits along this clean face!)
  [21.2, 1.8],    // Dramatic eastern sunlit corner prow
  [24.8, -9.5],   // Eastern sheer flank
  [14.5, -24.8],  // Northeast high ridge spur
  [-4.0, -30.5],  // Broad northern summit shoulder
  [-22.5, -22.0], // Northwest stepped plateau flank
  [-29.5, -6.5],  // Far western buttress
];

/**
 * Evaluates the exact signed distance to the asymmetric Auyan-tepuy massif rim.
 * Negative = summit plateau; 0 = sheer cliff brink; Positive = canyon / talus apron.
 */
export function evaluateRimDistance(x: number, z: number): number {
  const base = polygonSDF2D(x, z, AUYAN_POLYGON);
  // Keep cliff perimeter sharp & architectural with organic quartzite buttresses,
  // tapering noise gently right at the Salto Angel cliff face so the waterfall lip is crisp.
  const lipQuiet = 1.0 - 0.55 * Math.exp(-(Math.pow(x - 3.2, 2) + Math.pow(z + 1.8, 2)) / 24.0);
  const crag =
    ((fbm2(x * 0.085 + 2.7, z * 0.085 - 1.9, 4) - 0.48) * 3.8 +
      (ridged2(x * 0.21 + 6.1, z * 0.21 + 3.4, 3) - 0.45) * 1.35) *
    lipQuiet;
  return base + clamp(crag, -2.6, 2.6);
}

/**
 * Shared continuous Gran Sabana valley, rolling hills, escarpment & sister-tepuy heightfield.
 * Used identically by both the inner Auyan-tepuy mesh outer skirt and the 360-degree basin mesh
 * so there is ZERO circular plate seam and the entire surrounding landscape is rich, living topography!
 */
interface SisterTepuyDef {
  verts: ReadonlyArray<readonly [number, number]>;
  height: number;
  seed: number;
}

export const SISTER_TEPUYS: ReadonlyArray<SisterTepuyDef> = [
  // 1. Dramatic eastern sunrise sentinel mesa (like Ptari-tepuy / Kukenán catching morning gold)
  {
    verts: [
      [78, -28], [104, -40], [116, -24], [108, -2], [86, 4], [74, -12],
    ],
    height: 19.5,
    seed: 1.7,
  },
  // 2. Jagged northwest distant massif behind Auyan-tepuy (cleanly outside r = 50 inner disc)
  {
    verts: [
      [-68, -92], [-36, -104], [-14, -94], [-22, -74], [-50, -72], [-76, -80],
    ],
    height: 20.5,
    seed: 4.3,
  },
  // 3. Northeast terraced escarpment spur framing the back-right sunrise (cleanly outside r = 50)
  {
    verts: [
      [24, -102], [58, -110], [78, -90], [64, -74], [34, -76], [18, -86],
    ],
    height: 18.0,
    seed: 7.9,
  },
  // 4. Sweeping western canyon mesa wall (breaks the far-left empty horizon!)
  {
    verts: [
      [-108, -24], [-86, -34], [-78, -10], [-88, 18], [-114, 12], [-118, -8],
    ],
    height: 17.5,
    seed: 11.2,
  },
  // 5. Southern-southeast rolling tabular ridge far across the Churun valley
  {
    verts: [
      [34, 72], [68, 66], [84, 82], [70, 98], [38, 94], [24, 82],
    ],
    height: 14.5,
    seed: 15.6,
  },
  // 6. Southwest jagged Gran Sabana ridge
  {
    verts: [
      [-82, 58], [-52, 52], [-42, 72], [-58, 90], [-88, 82],
    ],
    height: 15.0,
    seed: 19.1,
  },
];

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

  // Fade gently to 0 inside Auyan-tepuy's core footprint (r < 32) and toward far horizon edge (r > 180)
  const innerMask = smoothstep(26.0, 44.0, r);
  const farMask = 1.0 - smoothstep(166.0, 202.0, r);

  // Multi-scale rolling Gran Sabana savanna hills, canyon ridges, and eroded sandstone benches
  const macroHills = fbm2(x * 0.022 + 3.4, z * 0.022 - 2.1, 4);
  const midRidges = ridged2(x * 0.044 - 5.2, z * 0.044 + 4.7, 3);
  const fineTerraces = fbm2(x * 0.088 + 1.1, z * 0.088 + 6.3, 3);

  // Subtle carved valley trough along Rio Churun's meandering path so the river sits in a true natural valley!
  const riverDz = z - 4.0;
  const riverCenterX = 3.5 - riverDz * 0.42 + Math.sin(riverDz * 0.145) * 3.8 + Math.sin(riverDz * 0.065 + 0.9) * 2.4;
  const riverCarve =
    riverDz > -2.0
      ? Math.exp(-Math.pow((x - riverCenterX) / 9.5, 2)) * smoothstep(-2.0, 12.0, riverDz) * 0.72
      : 0.0;

  let valleyY =
    (Math.pow(macroHills, 1.35) * 6.8 + midRidges * 3.8 + (fineTerraces - 0.42) * 1.45) *
    (1.0 - riverCarve) *
    innerMask *
    farMask;

  // Subsidiary mid-ground stepped sandstone foothills around the canyon (r ~ 50..90)
  const foothillBand = smoothstep(42.0, 62.0, r) * (1.0 - smoothstep(95.0, 128.0, r));
  const spurRidges = Math.pow(ridged2(x * 0.036 + 9.2, z * 0.036 - 4.4, 3), 1.65) * 5.2 * foothillBand * (1.0 - riverCarve);
  valleyY += spurRidges;

  // Evaluate crisp, jagged, asymmetric sister tepuys with smooth cliff transitions & talus slopes (outer basin only!)
  let maxMesaY = 0;
  let maxMask = 0;
  if (includeSisterTepuys) {
    for (const m of SISTER_TEPUYS) {
      const rawD = polygonSDF2D(x, z, m.verts);
      if (rawD > 26.0) continue;
      const crag =
        (fbm2(x * 0.075 + m.seed, z * 0.075 - m.seed * 0.7, 3) - 0.48) * 4.4 +
        (ridged2(x * 0.16 - m.seed, z * 0.16 + m.seed, 3) - 0.45) * 1.5;
      const d = rawD + clamp(crag, -2.8, 2.8);

      const cliffDrop = smoothstep(-0.8, 4.0, d);
      const summitRel = (fbm2(x * 0.06 + m.seed, z * 0.06, 3) - 0.45) * 2.0 * smoothstep(0.0, 2.5, -d);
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

/**
 * Evaluates exact terrain elevation at (x, z) for mesh construction, waterfall anchoring,
 * and LiDAR point sampling. Blends seamlessly into the continuous 360-degree Gran Sabana field!
 */
export function sampleLandscapeHeight(x: number, z: number): {
  y: number;
  rimDist: number;
  isCliff: number;
  ridge: number;
} {
  const d = evaluateRimDistance(x, z);

  // Authentic flat-topped Precambrian Roraima sandstone summit plateau (~1,000m sheer drop scale)
  const summitTilt = clamp((-x - 4.0) * 0.045, -0.7, 1.15);
  const summitBase = 22.4 + summitTilt;
  const summitRelief =
    (fbm2(x * 0.058 + 1.4, z * 0.058 - 2.2, 4) - 0.46) * 1.85 +
    (ridged2(x * 0.14 + 3.1, z * 0.14 - 0.8, 3) - 0.42) * 0.55;

  const interiorWeight = smoothstep(0.0, 2.2, -d);
  const plateauY = summitBase + summitRelief * interiorWeight;

  // Sheer vertical sandstone wall dropping sharply from plateau (d <= 0) to talus apron (d ~ 2.4)
  const cliffDrop = smoothstep(-0.45, 2.45, d);

  // Talus apron sloping gracefully from cliff foot (y ~ 7.2) into the rolling Gran Sabana valleys
  const talusDecay = Math.exp(-Math.max(0, d - 1.3) * 0.092);
  const talusRelief =
    (fbm2(x * 0.095 + 5.2, z * 0.095 + 2.8, 4) - 0.44) * 2.1 * (0.35 + 0.65 * talusDecay);
  const talusY = 0.4 + 7.2 * talusDecay + talusRelief;

  const radialFromCenter = Math.hypot(x - MONUMENT_CENTER_X, z - MONUMENT_CENTER_Z);
  const talusFade = 1.0 - smoothstep(32.0, 46.0, radialFromCenter);
  const sabana = sampleGranSabanaField(x, z, false);

  // Seamless union of Auyan-tepuy talus skirt with the continuous Gran Sabana valley floor (zero sister-tepuy overlap!)
  const lowerY = Math.max(talusY * talusFade, sabana.y);

  const y = plateauY * (1.0 - cliffDrop) + lowerY * cliffDrop;
  const isCliff = cliffDrop * (1.0 - smoothstep(2.0, 3.8, d));

  const ridge = clamp(
    ridged2(x * 0.30 + 2.1, z * 0.30 - 1.3, 3) * 0.92 +
      (1.0 - smoothstep(0.0, 1.35, Math.abs(d))) * 0.36,
    0.0,
    1.0,
  );

  return { y, rimDist: d, isCliff, ridge };
}

/**
 * Evaluates the exact 3D sculpted surface point (including subtle quartzite buttress relief)
 * and approximate outward unit normal in XZ.
 */
function sampleSculptedPoint(x: number, z: number): {
  x: number;
  y: number;
  z: number;
  rimDist: number;
  isCliff: number;
  ridge: number;
  nx: number;
  nz: number;
} {
  const { y: baseY, rimDist, isCliff, ridge } = sampleLandscapeHeight(x, z);
  let sx = x;
  let sy = baseY;
  let sz = z;
  let nx = 0;
  let nz = 1;

  if (isCliff > 0.015) {
    const ledgeStep = Math.sin(sy * 0.78 + fbm2(x * 0.10, z * 0.10, 2) * 1.0);
    const columnCrack = ridged2(x * 0.34 + 2.1, sy * 0.08, 3) - 0.5;
    const push = (ledgeStep * 0.13 + columnCrack * 0.25) * isCliff;

    const eps = 0.35;
    const gx = evaluateRimDistance(x + eps, z) - evaluateRimDistance(x - eps, z);
    const gz = evaluateRimDistance(x, z + eps) - evaluateRimDistance(x, z - eps);
    const gLen = Math.hypot(gx, gz) || 1.0;
    nx = gx / gLen;
    nz = gz / gLen;

    sx += nx * push;
    sz += nz * push;
    sy += ledgeStep * 0.05 * isCliff;
  }

  return { x: sx, y: sy, z: sz, rimDist, isCliff, ridge, nx, nz };
}

export interface WaterfallAnchor {
  lip: THREE.Vector3;       // Exact physical rock cliff brink point (d = 0)
  outDir: THREE.Vector3;    // Unit horizontal outward cliff normal at brink
  sideDir: THREE.Vector3;   // Unit horizontal tangent across waterfall width
  basePos: THREE.Vector3;   // Exact terrain impact point at the plunge pool base
  dropHeight: number;
}

/**
 * Finds the exact physical rock brink where evaluateRimDistance(x, z) crosses 0.0
 * along the sunlit front-eastern sheer wall so Salto Angel pours DIRECTLY off solid stone
 * with zero air gap from any 360-degree camera angle!
 */
function computeWaterfallAnchor(): WaterfallAnchor {
  const anchorX = 3.2;
  // Locate the exact top plateau cornice edge (d = -0.40) right before the sheer cliff drops
  // so the summit stream glides C1-smoothly over the physical stone edge with zero kink or air gap!
  let lipZ = -2.0;
  for (let z = -12.0; z <= 8.0; z += 0.02) {
    if (evaluateRimDistance(anchorX, z) >= -0.40) {
      lipZ = z;
      break;
    }
  }

  // Exact outward cliff normal in XZ via central difference of signed distance
  const eps = 0.25;
  const gx = evaluateRimDistance(anchorX + eps, lipZ) - evaluateRimDistance(anchorX - eps, lipZ);
  const gz = evaluateRimDistance(anchorX, lipZ + eps) - evaluateRimDistance(anchorX, lipZ - eps);
  const gLen = Math.hypot(gx, gz) || 1.0;
  const outDir = new THREE.Vector3(gx / gLen, 0, gz / gLen).normalize();
  const sideDir = new THREE.Vector3(outDir.z, 0, -outDir.x).normalize();

  // Exact top-cornice position hugging solid summit stone
  const brinkY = sampleLandscapeHeight(anchorX, lipZ).y;
  const lip = new THREE.Vector3(anchorX, brinkY + 0.09, lipZ);

  // Determine exact plunge pool impact point on the lower talus floor
  const throwDist = 5.4;
  const driftSide = 0.85;
  const impactX = lip.x + outDir.x * throwDist + sideDir.x * driftSide;
  const impactZ = lip.z + outDir.z * throwDist + sideDir.z * driftSide;
  const impactY = sampleLandscapeHeight(impactX, impactZ).y;
  const basePos = new THREE.Vector3(impactX, impactY, impactZ);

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
 * Evaluates a point along the continuous connected Salto Angel trajectory:
 *  - s in [-1, 0]: Winding highland summit stream (Rio Gauja) hugging the plateau stone surface
 *                  approaching asymmetrically from the back-left toward the physical cliff brink.
 *  - s in [0, 1]:  Tangential curve cleanly OVER the physical cliff lip (s=0) into a sweeping
 *                  parabolic 979m free-fall landing smoothly inside the plunge pool (s=1).
 */
export function evaluateConnectedWaterfallPath(s: number): {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  halfWidth: number;
} {
  const { lip, outDir, sideDir, basePos } = WATERFALL_ANCHOR;

  if (s <= 0) {
    // s = -1 (11 units back on summit plateau) -> s = 0 (physical cliff brink)
    const u = -s; // 0 at brink -> 1 far back on plateau
    const distBack = u * 11.5;
    // Asymmetric natural river meander coming from back-left (zero straight symmetrical slit!)
    const meander = Math.sin(u * Math.PI * 1.15) * 2.4 + u * u * 3.8;
    const wx = lip.x - outDir.x * distBack - sideDir.x * meander;
    const wz = lip.z - outDir.z * distBack - sideDir.z * meander;
    const surfY = sampleLandscapeHeight(wx, wz).y;
    const pos = new THREE.Vector3(wx, surfY + 0.09, wz);

    // Numerical forward tangent along flow direction
    const u2 = Math.max(0, u - 0.02);
    const d2 = u2 * 11.5;
    const m2 = Math.sin(u2 * Math.PI * 1.15) * 2.4 + u2 * u2 * 3.8;
    const wx2 = lip.x - outDir.x * d2 - sideDir.x * m2;
    const wz2 = lip.z - outDir.z * d2 - sideDir.z * m2;
    const surfY2 = sampleLandscapeHeight(wx2, wz2).y;
    const tangent = new THREE.Vector3(wx2 - wx, surfY2 - surfY, wz2 - wz).normalize();

    const halfWidth = 0.62 + u * 0.45;
    return { pos, tangent, halfWidth };
  }

  // s in (0, 1]: C1-smooth parabolic free-fall arc curving tangentially off the stone brink (zero step, zero air gap!)
  const t = clamp(s, 0, 1);
  // Smooth horizontal launch velocity clears the vertical wall naturally (v0_horiz * t^0.68)
  const throwForward = (0.38 * t + 0.62 * Math.pow(t, 0.66)) * 5.4;
  const sideDrift = Math.pow(t, 1.55) * 0.85;
  // Pure quadratic gravity launch (dy/dt = 0 at t=0!) so river bends silk-smoothly over the lip!
  const dropSpan = lip.y - (basePos.y - 0.35);
  const y = lip.y - Math.pow(t, 1.92) * dropSpan;
  const x = lip.x + outDir.x * throwForward + sideDir.x * sideDrift;
  const z = lip.z + outDir.z * throwForward + sideDir.z * sideDrift;

  const pos = new THREE.Vector3(x, y, z);

  const tNext = Math.min(1, t + 0.015);
  const tf2 = (0.38 * tNext + 0.62 * Math.pow(tNext, 0.66)) * 5.4;
  const sd2 = Math.pow(tNext, 1.55) * 0.85;
  const y2 = lip.y - Math.pow(tNext, 1.92) * dropSpan;
  const x2 = lip.x + outDir.x * tf2 + sideDir.x * sd2;
  const z2 = lip.z + outDir.z * tf2 + sideDir.z * sd2;
  const tangent = new THREE.Vector3(x2 - x, y2 - y, z2 - z).normalize();

  // Tight luminous stream at the brink widening gracefully into a silky windblown veil below
  const halfWidth = 0.62 + Math.pow(t, 0.82) * 1.48;
  return { pos, tangent, halfWidth };
}

// Keep legacy trajectory helper exported for geometry tests
export function evaluateWaterfallTrajectory(
  t: number,
  _lip: THREE.Vector3 = FALLS_LIP,
  _dropHeight: number = WATERFALL_ANCHOR.dropHeight,
): THREE.Vector3 {
  return evaluateConnectedWaterfallPath(clamp(t, 0, 1)).pos;
}

/**
 * Builds ONE single-draw-call merged 2-layer connected water geometry:
 *  - Layer 0: Continuous luminous summit river flowing across plateau -> curving over physical lip -> main silk plunge
 *  - Layer 1: Soft outer gossamer veil starting right at the brink -> billowing silk mist shroud down to plunge pool
 */
export function buildConnectedWaterfallRibbon(segsStream = 28, segsFall = 52): THREE.BufferGeometry {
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

      // Compute clean horizontal right vector perpendicular to flow & up
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0));
      if (right.lengthSq() < 0.001) {
        right.copy(sideDir);
      } else {
        right.normalize();
        if (right.dot(sideDir) < 0) right.negate();
      }
      // Outward arch normal for 3D volumetric cylinder roundness on the vertical cascade
      const archNormal = new THREE.Vector3().crossVectors(right, tangent).normalize();
      if (archNormal.dot(outDir) < 0 && s > 0.05) archNormal.negate();

      const hw = halfWidth * widthScale;
      const isFalling = smoothstep(-0.02, 0.14, s);

      for (let ix = 0; ix <= segsX; ix++) {
        const u = ix / segsX;
        const k = u * 2.0 - 1.0; // -1..1
        // Smooth cylindrical arch on the vertical drop; terrain-hugging sheet on the summit river!
        const arch = Math.cos(k * Math.PI * 0.5) * hw * 0.26 * isFalling;
        const ox = right.x * (k * hw) + archNormal.x * (arch + outOffset * isFalling);
        const oy = right.y * (k * hw) + archNormal.y * (arch + outOffset * isFalling);
        const oz = right.z * (k * hw) + archNormal.z * (arch + outOffset * isFalling);

        positions.push(pos.x + ox, pos.y + oy, pos.z + oz);
        // uv.x = cross-stream (0..1), uv.y = signed path coordinate s (-1 summit -> 0 lip -> +1 base)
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

  // Layer 0: Connected summit river + primary luminous Salto Angel cascade (continuous from s=-1 to s=+1!)
  appendStrip(-1.0, 0.0, segsStream, 1.0, 0.0, 0.0);
  appendStrip(0.0, 1.0, segsFall, 1.0, 0.0, 0.0);
  // Layer 1: Secondary wider outer gossamer silk veil billowing down the drop
  appendStrip(0.0, 1.0, segsFall, 1.48, 0.28, 1.0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layers, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the sleek 3D sculpted Auyan-tepuy obsidian monolith mesh mapped onto a smooth
 * circular disc (exact boundary r = INNER_DISC_RADIUS = 50.0) with high vertex density
 * over the asymmetric cliff walls & Salto Angel brink and ZERO overlap with outer sister tepuys!
 */
export function buildTepuyGeometry(segX = 240, segZ = 200): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(2, 2, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;

  // aMeta: x = rimDist, y = ridgeSalience, z = fallsGlowProx
  const meta = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const u = pos.getX(i); // -1..1
    const v = pos.getZ(i); // -1..1

    // Elliptical squircle-to-disc mapping: crisp singularity-free quads in center, exact circle at r = INNER_DISC_RADIUS
    const xUnit = u * Math.sqrt(Math.max(0, 1.0 - 0.5 * v * v));
    const zUnit = v * Math.sqrt(Math.max(0, 1.0 - 0.5 * u * u));
    const rUnit = Math.hypot(xUnit, zUnit);
    const rScale = rUnit > 1e-6 ? Math.pow(rUnit, 1.14) / rUnit : 1.0;

    const rawX = xUnit * rScale * INNER_DISC_RADIUS + MONUMENT_CENTER_X;
    const rawZ = zUnit * rScale * INNER_DISC_RADIUS + MONUMENT_CENTER_Z;

    const pt = sampleSculptedPoint(rawX, rawZ);
    const finalY = pt.y;

    pos.setXYZ(i, pt.x, finalY, pt.z);

    // Subtle warm reflected waterfall glow on recessed cliff wall directly behind Salto Angel
    const distToFalls = Math.hypot(pt.x - FALLS_LIP.x, pt.z - FALLS_LIP.z);
    const fallsProx =
      Math.exp(-Math.pow(distToFalls / 5.2, 2)) *
      smoothstep(FALLS_BASE_Y - 1.5, FALLS_BASE_Y + 2.5, finalY) *
      (1.0 - smoothstep(FALLS_LIP.y - 0.2, FALLS_LIP.y + 1.2, finalY));

    meta[i * 3 + 0] = pt.rimDist;
    meta[i * 3 + 1] = pt.ridge;
    meta[i * 3 + 2] = fallsProx;
  }

  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the ~12,000-point GPU LiDAR sculpture cloud highlighting the asymmetric
 * summit cornice, vertical buttress ridges, and stepped quartzite cliff strata.
 */
export function buildLidarCloud(
  targetCount = 12000,
  sunDir: THREE.Vector3 = new THREE.Vector3(0.86, 0.22, 0.46).normalize(),
): THREE.BufferGeometry {
  const positions = new Float32Array(targetCount * 3);
  const lidarAttr = new Float32Array(targetCount * 4);
  const rand = makeRng(202607);

  let placed = 0;

  const pushPoint = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    kind: number,
    size: number,
  ) => {
    if (placed >= targetCount) return;
    const nLen = Math.hypot(nx, ny, nz) || 1.0;
    const unx = nx / nLen;
    const uny = ny / nLen;
    const unz = nz / nLen;
    const lift = kind === 0 ? 0.06 : kind === 1 ? 0.09 : 0.07;
    positions[placed * 3 + 0] = px + unx * lift;
    positions[placed * 3 + 1] = py + uny * lift;
    positions[placed * 3 + 2] = pz + unz * lift;

    const sunDot = unx * sunDir.x + uny * sunDir.y + unz * sunDir.z;
    const elevBoost = smoothstep(3.5, 16.0, py + sunDot * 4.0);
    const sunFactor = clamp(smoothstep(-0.25, 0.72, sunDot) * elevBoost, 0.0, 1.0);

    lidarAttr[placed * 4 + 0] = sunFactor;
    lidarAttr[placed * 4 + 1] = kind;
    lidarAttr[placed * 4 + 2] = rand();
    lidarAttr[placed * 4 + 3] = size;
    placed++;
  };

  const approxNormal = (x: number, z: number): [number, number, number] => {
    const e = 0.35;
    const hL = sampleLandscapeHeight(x - e, z).y;
    const hR = sampleLandscapeHeight(x + e, z).y;
    const hB = sampleLandscapeHeight(x, z - e).y;
    const hF = sampleLandscapeHeight(x, z + e).y;
    return [hL - hR, 2.0 * e, hB - hF];
  };

  // 1. Summit cornice & cliff rim tracing (~38%)
  const corniceQuota = Math.floor(targetCount * 0.38);
  let tries = 0;
  while (placed < corniceQuota && tries < corniceQuota * 24) {
    tries++;
    const x = MONUMENT_CENTER_X + (rand() - 0.5) * 66.0;
    const z = MONUMENT_CENTER_Z + (rand() - 0.5) * 48.0;
    const d = evaluateRimDistance(x, z);
    if (d < -1.45 || d > 0.42) continue;
    const heroWeight = z > -14.0 ? 0.92 : 0.50;
    if (rand() > heroWeight) continue;

    const pt = sampleSculptedPoint(x, z);
    if (pt.y < 16.5) continue;
    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 0, 0.95 + rand() * 0.75);
  }

  // 2. Vertical buttress ridges & stepped quartzite cliff strata (~44%)
  const buttressQuota = Math.floor(targetCount * 0.82);
  tries = 0;
  while (placed < buttressQuota && tries < targetCount * 24) {
    tries++;
    const x = MONUMENT_CENTER_X + (rand() - 0.5) * 70.0;
    const z = MONUMENT_CENTER_Z + (rand() - 0.5) * 52.0;
    const d = evaluateRimDistance(x, z);
    if (d < -0.35 || d > 2.75) continue;

    const pt = sampleSculptedPoint(x, z);
    if (pt.isCliff < 0.14 || pt.y < 6.0 || pt.y > 23.0) continue;
    const ridgeWeight = smoothstep(0.28, 0.78, pt.ridge);
    const strataLine = Math.abs(Math.sin(pt.y * 1.45));
    const acceptProb = 0.24 + 0.52 * ridgeWeight + 0.24 * (1.0 - strataLine);
    if (rand() > acceptProb) continue;

    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 1, 0.78 + rand() * 0.85);
  }

  // 3. Talus ridges & summit plateau architectural telemetry (~18%)
  tries = 0;
  while (placed < targetCount && tries < targetCount * 16) {
    tries++;
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand() * 1.0) * 44.0;
    const x = MONUMENT_CENTER_X + Math.cos(ang) * rad;
    const z = MONUMENT_CENTER_Z + Math.sin(ang) * rad;
    const pt = sampleSculptedPoint(x, z);
    if (pt.y < 1.2) continue;
    if (pt.rimDist > 2.2 && pt.ridge < 0.36 && rand() > 0.25) continue;

    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 3, 0.72 + rand() * 0.65);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, placed * 3), 3));
  geo.setAttribute('aLidar', new THREE.BufferAttribute(lidarAttr.subarray(0, placed * 4), 4));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds subtle, refined luminous mist wisps & golden plunge-basin sparks (~1,200 points)
 * that complement the continuous silky Salto Angel ribbon (zero confetti look, zero base ring!).
 */
export function buildWaterfallParticles(count = 1200): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  // aFall: x = phase, y = speed, z = lateral (-1..1), w = role (0 = delicate wind mist, 1 = plunge bloom)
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
    fallAttr[i * 4 + 1] = isPlunge ? 0.055 + rand() * 0.055 : 0.14 + rand() * 0.10;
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aFall', new THREE.BufferAttribute(fallAttr, 4));
  geo.setAttribute('aFallExtra', new THREE.BufferAttribute(extraAttr, 2));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds ~420 fine thermal updraft motes distributed across the 360-degree canyon & sky volume
 * around Auyan-tepuy for instant 3D parallax depth and living dawn atmosphere (1 draw call).
 */
export function buildThermalMotes(count = 420): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  // aMote: x = phase, y = driftSpeed, z = size, w = warmthSeed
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aMote', new THREE.BufferAttribute(moteAttr, 4));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds 1 single-draw-call merged geometry of 14 sculpted 3D orographic canyon mist veils
 * (neblina) wrapping gracefully around Auyan-tepuy's flanks and drifting through the wide
 * Gran Sabana valleys for authentic 3D parallax motion (zero flat billboard cards, zero rock clipping!).
 */
export function buildOrographicMistVeils(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  // aMist: x = phase, y = driftSpeed, z = warmthBias, w = opacityScale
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

  // Sculpted 3D cloud-mist arcs positioned in open canyon airspace around the massif & valleys
  const veils: ReadonlyArray<VeilSpec> = [
    // Eastern sunlit prow mid-cliff orographic cloud ribbons (hero foreground-right!)
    { radius: 34.5, angleStart: -0.45, angleSpan: 1.05, baseY: 9.8, riseY: 2.8, halfWidth: 6.2, tilt: 0.26, arch: 1.1, speed: 0.068, phase: 0.12, warmth: 0.95, opacity: 0.92 },
    { radius: 42.0, angleStart: -0.25, angleSpan: 1.15, baseY: 14.5, riseY: 2.4, halfWidth: 6.8, tilt: 0.22, arch: 1.2, speed: 0.056, phase: 0.48, warmth: 0.92, opacity: 0.84 },
    // Front-left western bastion mid-altitude cloud bank curling past the sheer cliff
    { radius: 36.5, angleStart: 2.15, angleSpan: 1.00, baseY: 11.8, riseY: 2.2, halfWidth: 6.4, tilt: 0.24, arch: 1.1, speed: 0.060, phase: 0.71, warmth: 0.36, opacity: 0.84 },
    { radius: 44.5, angleStart: 1.75, angleSpan: 1.10, baseY: 6.8, riseY: 1.9, halfWidth: 7.4, tilt: 0.20, arch: 1.0, speed: 0.048, phase: 0.29, warmth: 0.44, opacity: 0.86 },
    // Northern & back canyon mist ribbons drifting cleanly between Auyan-tepuy and sister tepuys
    { radius: 46.0, angleStart: -2.15, angleSpan: 1.30, baseY: 10.6, riseY: 2.4, halfWidth: 8.2, tilt: 0.22, arch: 1.2, speed: 0.052, phase: 0.63, warmth: 0.60, opacity: 0.88 },
    { radius: 56.0, angleStart: -1.35, angleSpan: 1.25, baseY: 8.2, riseY: 2.0, halfWidth: 9.0, tilt: 0.20, arch: 1.2, speed: 0.046, phase: 0.87, warmth: 0.80, opacity: 0.86 },
    { radius: 62.0, angleStart: -2.85, angleSpan: 1.20, baseY: 12.8, riseY: 2.0, halfWidth: 8.8, tilt: 0.22, arch: 1.2, speed: 0.050, phase: 0.19, warmth: 0.48, opacity: 0.80 },
    // Wide Gran Sabana valley floor mist currents wrapping 360 degrees at low canyon altitude
    { radius: 54.0, angleStart: 0.45, angleSpan: 1.35, baseY: 5.4, riseY: 1.6, halfWidth: 8.8, tilt: 0.16, arch: 1.0, speed: 0.044, phase: 0.35, warmth: 0.76, opacity: 0.86 },
    { radius: 68.0, angleStart: 1.35, angleSpan: 1.45, baseY: 6.2, riseY: 1.8, halfWidth: 9.8, tilt: 0.18, arch: 1.1, speed: 0.040, phase: 0.54, warmth: 0.42, opacity: 0.82 },
    { radius: 74.0, angleStart: -0.70, angleSpan: 1.40, baseY: 7.0, riseY: 2.2, halfWidth: 10.6, tilt: 0.18, arch: 1.2, speed: 0.042, phase: 0.91, warmth: 0.90, opacity: 0.86 },
    { radius: 82.0, angleStart: -2.45, angleSpan: 1.50, baseY: 7.8, riseY: 2.0, halfWidth: 11.2, tilt: 0.18, arch: 1.2, speed: 0.038, phase: 0.08, warmth: 0.54, opacity: 0.80 },
    // Gentle mid-high canyon flank wisps catching golden dawn light (kept below sky silhouette edge)
    { radius: 40.5, angleStart: -0.85, angleSpan: 0.95, baseY: 18.2, riseY: 1.6, halfWidth: 6.4, tilt: 0.22, arch: 0.9, speed: 0.068, phase: 0.41, warmth: 0.96, opacity: 0.72 },
    { radius: 44.0, angleStart: -2.55, angleSpan: 1.05, baseY: 17.8, riseY: 1.5, halfWidth: 6.8, tilt: 0.22, arch: 0.9, speed: 0.062, phase: 0.77, warmth: 0.56, opacity: 0.68 },
    { radius: 49.0, angleStart: 2.55, angleSpan: 0.95, baseY: 16.5, riseY: 1.6, halfWidth: 6.8, tilt: 0.20, arch: 0.9, speed: 0.058, phase: 0.24, warmth: 0.40, opacity: 0.70 },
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
        const k = v * 2.0 - 1.0; // -1..1 across mist width
        const archY = Math.sin(v * Math.PI) * veil.arch;

        let px = cx + radX * (k * veil.halfWidth * Math.cos(veil.tilt));
        let pz = cz + radZ * (k * veil.halfWidth * Math.cos(veil.tilt));
        let py = cy + k * veil.halfWidth * Math.sin(veil.tilt) + archY;

        // Push gently outward if a ribbon vertex approaches solid Auyan-tepuy cliff wall (zero rock slicing!)
        const rimD = evaluateRimDistance(px, pz);
        if (rimD < 3.6 && py < 24.5) {
          const push = 3.6 - rimD;
          px += radX * push;
          pz += radZ * push;
        }
        // Keep cleanly above rolling valley terrain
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aMist', new THREE.Float32BufferAttribute(mistAttr, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds 1 single-draw-call merged geometry of ~36 laminar potential-flow aerodynamic wind streamlines
 * ("Living Instrument" edition) curving silk-smoothly around Auyan-tepuy's physical envelope and
 * lifting gently on canyon thermal updrafts — zero kinks, zero zigzags, pure cartographic airflow!
 */
export function buildWindStreamlines(streamCount = 36): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  // aStream: x = phase, y = speed, z = warmthBias, w = tierWeight
  const streamAttr: number[] = [];
  const indices: number[] = [];

  const rand = makeRng(6232026);
  // Northeast Venezuelan trade-wind base vector blowing across the massif toward front-west
  const windX = -0.86;
  const windZ = 0.51;
  const perpX = -windZ;
  const perpZ = windX;

  // Smooth aerodynamic obstacle envelope around Auyan-tepuy (analytical dipole potential flow — guaranteed C-infinity smooth!)
  const obsR = 29.5;
  const steps = 54;
  const span = 128.0;

  for (let i = 0; i < streamCount; i++) {
    // Distribute lanes cleanly across front canyon, eastern prow, summit thermal crest, and northern corridor
    const lane = (i / Math.max(streamCount - 1, 1)) * 2.0 - 1.0; // -1..1
    // Avoid exact stagnation line (|lateral| < 4) for lower tiers so flow splits cleanly left/right
    const tier = i % 3; // 0 = lower canyon, 1 = sheer cliff face, 2 = high summit thermal crest
    let lateral = lane * 54.0 + (rand() - 0.5) * 4.5;
    if (tier < 2 && Math.abs(lateral) < 6.5) {
      lateral = lateral >= 0 ? 6.5 + rand() * 4.0 : -6.5 - rand() * 4.0;
    }

    const baseY =
      tier === 0 ? 7.5 + rand() * 5.8 : tier === 1 ? 14.0 + rand() * 7.5 : 24.8 + rand() * 5.2;

    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= steps; s++) {
      const f = s / steps; // 0..1 along trade-wind axis
      const uAlong = (f - 0.5) * span;

      // Analytical 2D potential flow streamline deflection around cylinder of radius obsR:
      // psi = y_0 * (1 - R^2 / r^2) -> smooth lateral displacement around the massif!
      const distApprox = Math.hypot(uAlong, lateral);
      const lowAltFactor = tier === 2 ? 0.22 : 1.0;
      const deflectMag = (obsR * obsR) / Math.max(distApprox * distApprox + 190.0, 220.0);
      const sideSign = lateral >= 0 ? 1.0 : -1.0;
      const latDisplaced = lateral + sideSign * Math.min(26.0, deflectMag * 28.0) * lowAltFactor;

      // Subtle aerodynamic wave & orographic updraft lift right as the stream passes Auyan-tepuy
      const overMassif = Math.exp(-(uAlong * uAlong) / 980.0) * Math.exp(-(lateral * lateral) / 1400.0);
      const waveY = Math.sin(f * Math.PI * 2.0 + i * 0.65) * 0.85;
      const liftY = overMassif * (tier === 2 ? 4.8 : tier === 1 ? 3.2 : 2.1);

      const wx = MONUMENT_CENTER_X + windX * uAlong + perpX * latDisplaced;
      const wz = MONUMENT_CENTER_Z + windZ * uAlong + perpZ * latDisplaced;
      let wy = baseY + liftY + waveY;

      // Keep streamlines cleanly above the massif & valley floor with smooth margin
      const groundH = Math.max(sampleLandscapeHeight(wx, wz).y, sampleGranSabanaField(wx, wz, true).y);
      if (wy < groundH + 2.4) {
        wy = groundH + 2.4;
      }
      pts.push(new THREE.Vector3(wx, wy, wz));
    }

    // 4-pass Laplacian curve smoothing guarantees silk-smooth curvature with zero sharp inflections
    for (let pass = 0; pass < 4; pass++) {
      for (let s = 1; s < steps; s++) {
        const prev = pts[s - 1]!;
        const curr = pts[s]!;
        const next = pts[s + 1]!;
        curr.x = curr.x * 0.5 + (prev.x + next.x) * 0.25;
        curr.y = curr.y * 0.5 + (prev.y + next.y) * 0.25;
        curr.z = curr.z * 0.5 + (prev.z + next.z) * 0.25;
      }
    }

    // Extrude crisp hairline 3D ribbon tilted gracefully for visibility from both low and elevated camera angles
    const phase = rand();
    const speed = 0.095 + rand() * 0.055;
    const warmth = clamp(0.32 + (lateral < 0 ? 0.52 : 0.18) + (baseY / 32.0) * 0.30, 0.0, 1.0);
    const tierWeight = tier === 1 ? 1.0 : tier === 0 ? 0.88 : 0.82;
    const halfWidth = tier === 1 ? 0.145 : 0.120;

    const baseVertex = positions.length / 3;
    const twistAngle = 0.65 + (i % 5) * 0.35;
    const ct = Math.cos(twistAngle);
    const st = Math.sin(twistAngle);

    for (let s = 0; s <= steps; s++) {
      const p = pts[s]!;
      const pPrev = pts[Math.max(0, s - 1)]!;
      const pNext = pts[Math.min(steps, s + 1)]!;
      const tang = new THREE.Vector3().subVectors(pNext, pPrev).normalize();
      const side0 = new THREE.Vector3().crossVectors(tang, new THREE.Vector3(0, 1, 0));
      if (side0.lengthSq() < 0.001) side0.set(1, 0, 0);
      else side0.normalize();
      const up0 = new THREE.Vector3().crossVectors(side0, tang).normalize();

      const binormX = side0.x * ct + up0.x * st;
      const binormY = side0.y * ct + up0.y * st;
      const binormZ = side0.z * ct + up0.z * st;

      const u = s / steps;
      positions.push(
        p.x - binormX * halfWidth,
        p.y - binormY * halfWidth,
        p.z - binormZ * halfWidth,
      );
      uvs.push(u, 0.0);
      streamAttr.push(phase, speed, warmth, tierWeight);

      positions.push(
        p.x + binormX * halfWidth,
        p.y + binormY * halfWidth,
        p.z + binormZ * halfWidth,
      );
      uvs.push(u, 1.0);
      streamAttr.push(phase, speed, warmth, tierWeight);
    }

    for (let s = 0; s < steps; s++) {
      const a = baseVertex + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aStream', new THREE.Float32BufferAttribute(streamAttr, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a rich, continuous 360-degree Gran Sabana topographic world mesh (r=49.5 -> 204)
 * meeting the inner Auyan-tepuy circular disc cleanly with ZERO Z-fighting and exact analytic
 * finite-difference vertex normals across all rolling valleys & 6 sculpted sister tepuys!
 */
export function buildHorizonBasin(radialSegs = 120, angularSegs = 320): THREE.BufferGeometry {
  const rMin = INNER_DISC_RADIUS - 0.5;
  const rMax = 204.0;

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  // aBasin: x = radialDist, y = tepuyMask (0 = rolling Gran Sabana terrain, 1 = sculpted sister tepuy)
  const basinAttr = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const nEps = 0.55;
  let ptr = 0;
  for (let ir = 0; ir <= radialSegs; ir++) {
    const tr = ir / radialSegs;
    const r = rMin + (rMax - rMin) * Math.pow(tr, 1.24);

    for (let ia = 0; ia <= angularSegs; ia++) {
      const ta = ia / angularSegs;
      const angle = ta * Math.PI * 2;
      const wx = MONUMENT_CENTER_X + Math.cos(angle) * r;
      const wz = MONUMENT_CENTER_Z + Math.sin(angle) * r;

      const sabana = sampleGranSabanaField(wx, wz, true);
      // Tiny 0.5-unit seam collar tucked barely below the inner disc perimeter so there is zero gap & zero Z-fighting
      const innerTuck = (1.0 - smoothstep(INNER_DISC_RADIUS - 0.4, INNER_DISC_RADIUS + 0.35, r)) * -0.05;
      const wy = sabana.y + innerTuck;

      positions[ptr * 3 + 0] = wx;
      positions[ptr * 3 + 1] = wy;
      positions[ptr * 3 + 2] = wz;

      // Exact analytic finite-difference normals prevent coarse polar triangle faceting on steep sister tepuy walls
      const hL = sampleGranSabanaField(wx - nEps, wz, true).y;
      const hR = sampleGranSabanaField(wx + nEps, wz, true).y;
      const hB = sampleGranSabanaField(wx, wz - nEps, true).y;
      const hF = sampleGranSabanaField(wx, wz + nEps, true).y;
      const nx = hL - hR;
      const ny = 2.0 * nEps;
      const nz = hB - hF;
      const nLen = Math.hypot(nx, ny, nz) || 1.0;

      normals[ptr * 3 + 0] = nx / nLen;
      normals[ptr * 3 + 1] = ny / nLen;
      normals[ptr * 3 + 2] = nz / nLen;

      basinAttr[ptr * 2 + 0] = r;
      basinAttr[ptr * 2 + 1] = sabana.tepuyMask;
      ptr++;
    }
  }

  const stride = angularSegs + 1;
  for (let ir = 0; ir < radialSegs; ir++) {
    for (let ia = 0; ia < angularSegs; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aBasin', new THREE.BufferAttribute(basinAttr, 2));
  geo.setIndex(indices);
  return geo;
}
