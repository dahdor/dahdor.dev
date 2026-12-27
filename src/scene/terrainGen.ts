import * as THREE from 'three';

// Deterministic 2D procedural value noise & FBM for CPU sculpting of Auyan-tepuy
// (Never run multi-octave FBM in fragment shaders — keep GPU single-pass and ultra-fast.)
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function makeRng(seedStart: number): () => number {
  let s = seedStart >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Center of the tepuy massif for radial basin concentric contours
export const MONUMENT_CENTER_X = -2.5;
export const MONUMENT_CENTER_Z = -10.5;

/**
 * Evaluates the exact signed distance to the sculpted Auyan-tepuy prow & Devil's Canyon amphitheater rim.
 * Negative = summit plateau; 0 = sheer vertical cliff rim; Positive = outside in the canyon / talus.
 */
export function evaluateRimDistance(x: number, z: number): number {
  // Sweeping horseshoe prow facing +Z (toward viewer), with deep recessed alcove at x=0.4 for Salto Angel
  const prowCurveZ =
    -7.5
    + Math.exp(-Math.pow((x - 0.5) / 15.0, 2)) * 3.8
    - Math.exp(-Math.pow((x - 0.4) / 4.2, 2)) * 2.9
    + Math.exp(-Math.pow((x + 17.0) / 10.5, 2)) * 7.2
    + Math.exp(-Math.pow((x - 19.5) / 11.5, 2)) * 6.0;

  // Natural vertical quartzite buttresses & fissures along all 360-degree faces
  const cragFront =
    (fbm2(x * 0.13 + 3.1, z * 0.07 + 1.7, 4) - 0.5) * 3.7 +
    (ridged2(x * 0.30 + 8.4, 2.3, 3) - 0.45) * 1.5;

  const cragBack =
    (fbm2(x * 0.10 + 11.2, 9.1, 3) - 0.5) * 4.8 +
    (ridged2(x * 0.24 - 4.1, 6.7, 3) - 0.45) * 1.25;

  const cragLeft =
    (fbm2(z * 0.10 + 2.3, 4.2, 3) - 0.5) * 4.6 +
    (ridged2(z * 0.25 + 1.4, 8.9, 3) - 0.45) * 1.2;

  const cragRight =
    (fbm2(z * 0.10 - 5.1, 7.1, 3) - 0.5) * 4.2 +
    (ridged2(z * 0.26 + 3.7, 2.8, 3) - 0.45) * 1.25;

  const frontDist = z - (prowCurveZ + cragFront);
  const backDist = -28.5 - z + cragBack;
  const leftDist = -30.5 - x + cragLeft;
  const rightDist = x - (23.5 + cragRight);

  return Math.max(frontDist, backDist, leftDist, rightDist);
}

/**
 * Evaluates exact terrain elevation at (x, z) for mesh construction and LiDAR point sampling.
 * Outer talus tapers smoothly to y = 0.0 so the monolith joins the 360-degree topographic basin seamlessly.
 */
export function sampleLandscapeHeight(x: number, z: number): {
  y: number;
  rimDist: number;
  isCliff: number;
  ridge: number;
} {
  const d = evaluateRimDistance(x, z);

  // Authentic flat-topped Precambrian Roraima sandstone summit plateau (~1,000m sheer drop scale)
  const summitBase = 22.8;
  const summitRelief =
    (fbm2(x * 0.068 + 1.2, z * 0.068 - 2.4, 4) - 0.46) * 2.0 +
    (ridged2(x * 0.15, z * 0.15, 3) - 0.42) * 0.62;

  // River gorge notch carved into the summit leading straight to Salto Angel's lip (x ~ 0.4)
  const riverNotch =
    Math.exp(-Math.pow((x - 0.4) / 1.55, 2)) *
    smoothstep(-22.0, -5.0, z) *
    (1.0 - smoothstep(-3.0, 1.0, z)) *
    1.65;

  const plateauY = summitBase + summitRelief - riverNotch;

  // Sheer vertical sandstone wall dropping cleanly from plateau (d <= 0) to talus apron (d ~ 2.75)
  const cliffDrop = smoothstep(-0.65, 2.75, d);

  // Talus apron sloping gracefully from cliff foot (y ~ 7.8) down toward the Churun basin (y -> 0)
  const talusDecay = Math.exp(-Math.max(0, d - 1.4) * 0.095);
  const talusRelief =
    (fbm2(x * 0.11 + 5.2, z * 0.11 + 2.8, 4) - 0.44) * 2.2 * (0.35 + 0.65 * talusDecay);
  const talusY = 0.55 + 7.5 * talusDecay + talusRelief;

  // Gentle flanking canyon ridges inside the inner basin
  const radialFromCenter = Math.hypot(x - MONUMENT_CENTER_X, z - MONUMENT_CENTER_Z);
  const outerTaper = 1.0 - smoothstep(38.0, 54.0, radialFromCenter);

  const valleyHills =
    smoothstep(9.0, 26.0, d) *
    outerTaper *
    (fbm2(x * 0.048 - 3.3, z * 0.048 + 6.7, 3) * 3.4 +
      Math.exp(-Math.pow((x + 25.0) / 13.0, 2)) * 2.4 +
      Math.exp(-Math.pow((x - 32.0) / 15.0, 2)) * 2.1);

  // Churun River valley channel winding through the foreground
  const riverCenterX = -1.2 + Math.sin(z * 0.09) * 4.2;
  const riverCarve =
    Math.exp(-Math.pow((x - riverCenterX) / 5.5, 2)) *
    smoothstep(4.0, 16.0, d) *
    1.35;

  const rawLowerY = Math.max(0.05, talusY + valleyHills - riverCarve);
  const lowerY = rawLowerY * outerTaper;

  const y = plateauY * (1.0 - cliffDrop) + lowerY * cliffDrop;
  const isCliff = cliffDrop * (1.0 - smoothstep(2.0, 4.0, d));

  // Vertical buttress ridge salience for architectural LiDAR & contour highlight emphasis
  const ridge = Math.min(
    1.0,
    Math.max(
      0.0,
      ridged2(x * 0.34 + 2.1, z * 0.34 - 1.3, 3) * 0.95 +
        (1.0 - smoothstep(0.0, 1.4, Math.abs(d))) * 0.35,
    ),
  );

  return { y, rimDist: d, isCliff, ridge };
}

// Dynamically locate the exact cliff lip Z where evaluateRimDistance(x, z) crosses 0.0
// so Salto Angel ALWAYS pours cleanly proud of the sculpted rock surface!
function findExactCliffLip(x: number): THREE.Vector3 {
  let lipZ = -5.0;
  for (let z = -12.0; z <= 6.0; z += 0.05) {
    if (evaluateRimDistance(x, z) >= 0.0) {
      lipZ = z;
      break;
    }
  }
  const lipY = sampleLandscapeHeight(x, lipZ - 0.85).y - 0.22;
  return new THREE.Vector3(x, lipY, lipZ + 0.62);
}

export const FALLS_LIP = findExactCliffLip(0.4);
export const FALLS_BASE_Y = 3.8;

/**
 * Evaluates the exact 3D sculpted surface point (including horizontal quartzite overhangs & strata steps)
 * and approximate outward unit normal for both mesh building and LiDAR point cloud placement.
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
    // Gentle architectural strata & smooth buttress fluting (avoids diagonal grid kinks on contours)
    const ledgeStep = Math.sin(sy * 0.78 + fbm2(x * 0.11, z * 0.11, 2) * 1.1);
    const columnCrack = ridged2(x * 0.36 + 2.1, sy * 0.08, 3) - 0.5;
    const push = (ledgeStep * 0.14 + columnCrack * 0.28) * isCliff;

    const eps = 0.35;
    const gx = evaluateRimDistance(x + eps, z) - evaluateRimDistance(x - eps, z);
    const gz = evaluateRimDistance(x, z + eps) - evaluateRimDistance(x, z - eps);
    const gLen = Math.hypot(gx, gz) || 1.0;
    nx = gx / gLen;
    nz = gz / gLen;

    sx += nx * push;
    sz += nz * push;
    sy += ledgeStep * 0.06 * isCliff;
  }

  return { x: sx, y: sy, z: sz, rimDist, isCliff, ridge, nx, nz };
}

/**
 * Builds the sleek 3D sculpted Auyan-tepuy obsidian monolith mesh with non-uniform vertex
 * concentration around the Salto Angel prow, sheer walls, and 360-degree cliff faces.
 */
export function buildTepuyGeometry(segX = 240, segZ = 200): THREE.BufferGeometry {
  const width = 122;
  const depth = 116;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;

  // aMeta: x = rimDist, y = ridgeSalience, z = fallsGlowProx
  const meta = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const u = pos.getX(i) / (width * 0.5); // -1..1
    const v = pos.getZ(i) / (depth * 0.5); // -1..1

    const warpedU = Math.sign(u) * Math.pow(Math.abs(u), 1.26);
    const warpedV = Math.sign(v) * Math.pow(Math.abs(v), 1.22);

    const rawX = warpedU * (width * 0.5) + MONUMENT_CENTER_X;
    const rawZ = warpedV * (depth * 0.5) + MONUMENT_CENTER_Z;

    const pt = sampleSculptedPoint(rawX, rawZ);

    // Subtly tuck outer skirt below basin plane at far perimeter so zero edge seam ever appears
    const radial = Math.hypot(pt.x - MONUMENT_CENTER_X, pt.z - MONUMENT_CENTER_Z);
    const skirtDrop = smoothstep(50.0, 58.0, radial) * 0.35;
    const finalY = pt.y - skirtDrop;

    pos.setXYZ(i, pt.x, finalY, pt.z);

    // Warm golden reflection zone behind Salto Angel plunge column
    const distToFalls = Math.hypot(pt.x - FALLS_LIP.x, pt.z - (FALLS_LIP.z - 0.6));
    const fallsProx =
      Math.exp(-Math.pow(distToFalls / 4.8, 2)) *
      smoothstep(FALLS_BASE_Y - 1.5, FALLS_BASE_Y + 2.5, finalY) *
      (1.0 - smoothstep(FALLS_LIP.y - 0.3, FALLS_LIP.y + 1.4, finalY));

    meta[i * 3 + 0] = pt.rimDist;
    meta[i * 3 + 1] = pt.ridge;
    meta[i * 3 + 2] = fallsProx;
  }

  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the ~12,000-point GPU LiDAR sculpture cloud highlighting:
 *  - Summit cornice & razor-sharp tabletop rim (~36%)
 *  - Dramatic vertical buttress ridges & strata ledges (~40%)
 *  - Recessed Salto Angel amphitheater & summit river gorge (~14%)
 *  - Architectural talus & canyon survey grid (~10%)
 */
export function buildLidarCloud(
  targetCount = 12000,
  sunDir: THREE.Vector3 = new THREE.Vector3(0.86, 0.22, 0.46).normalize(),
): THREE.BufferGeometry {
  const positions = new Float32Array(targetCount * 3);
  // aLidar: x = sunFactor (0..1), y = kind (0 cornice, 1 buttress, 2 amphitheater, 3 talus), z = phase, w = size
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
    // Hug the obsidian sculpture tightly with minimal outward offset so points never float off the rim
    const lift = kind === 0 ? 0.06 : kind === 1 ? 0.09 : 0.07;
    positions[placed * 3 + 0] = px + unx * lift;
    positions[placed * 3 + 1] = py + uny * lift;
    positions[placed * 3 + 2] = pz + unz * lift;

    const sunDot = unx * sunDir.x + uny * sunDir.y + unz * sunDir.z;
    const elevBoost = smoothstep(3.5, 16.0, py + sunDot * 4.0);
    const sunFactor = Math.max(0.0, Math.min(1.0, smoothstep(-0.25, 0.72, sunDot) * elevBoost));

    lidarAttr[placed * 4 + 0] = sunFactor;
    lidarAttr[placed * 4 + 1] = kind;
    lidarAttr[placed * 4 + 2] = rand();
    lidarAttr[placed * 4 + 3] = size;
    placed++;
  };

  // Helper to approximate surface normal via finite difference
  const approxNormal = (x: number, z: number): [number, number, number] => {
    const e = 0.35;
    const hL = sampleLandscapeHeight(x - e, z).y;
    const hR = sampleLandscapeHeight(x + e, z).y;
    const hB = sampleLandscapeHeight(x, z - e).y;
    const hF = sampleLandscapeHeight(x, z + e).y;
    return [hL - hR, 2.0 * e, hB - hF];
  };

  // 1. Summit cornice & cliff rim tracing (~36%)
  const corniceQuota = Math.floor(targetCount * 0.36);
  let tries = 0;
  while (placed < corniceQuota && tries < corniceQuota * 24) {
    tries++;
    const x = MONUMENT_CENTER_X + (rand() - 0.5) * 66.0;
    const z = MONUMENT_CENTER_Z + (rand() - 0.5) * 44.0;
    const d = evaluateRimDistance(x, z);
    if (d < -1.55 || d > 0.45) continue;
    // Denser along the hero front prow & sunlit eastern cornice
    const heroWeight = z > -14.0 ? 0.92 : 0.48;
    if (rand() > heroWeight) continue;

    const pt = sampleSculptedPoint(x, z);
    if (pt.y < 16.5) continue;
    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 0, 0.95 + rand() * 0.75);
  }

  // 2. Vertical buttress ridges & stepped quartzite cliff strata (~40%)
  const buttressQuota = Math.floor(targetCount * 0.76);
  tries = 0;
  while (placed < buttressQuota && tries < targetCount * 24) {
    tries++;
    const x = MONUMENT_CENTER_X + (rand() - 0.5) * 70.0;
    const z = MONUMENT_CENTER_Z + (rand() - 0.5) * 48.0;
    const d = evaluateRimDistance(x, z);
    if (d < -0.35 || d > 2.85) continue;

    const pt = sampleSculptedPoint(x, z);
    if (pt.isCliff < 0.14 || pt.y < 6.2 || pt.y > 22.8) continue;
    // Strongly favor dramatic protruding buttress ridges & stepped strata edges
    const ridgeWeight = smoothstep(0.28, 0.78, pt.ridge);
    const strataLine = Math.abs(Math.sin(pt.y * 1.45));
    const acceptProb = 0.22 + 0.55 * ridgeWeight + 0.23 * (1.0 - strataLine);
    if (rand() > acceptProb) continue;

    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 1, 0.78 + rand() * 0.85);
  }

  // 3. Recessed Salto Angel amphitheater & summit river gorge (~14%)
  const amphiQuota = Math.floor(targetCount * 0.90);
  tries = 0;
  while (placed < amphiQuota && tries < targetCount * 20) {
    tries++;
    const x = FALLS_LIP.x + (rand() - 0.5) * 20.0;
    const z = FALLS_LIP.z - 8.5 + rand() * 14.5;
    const d = evaluateRimDistance(x, z);
    const nearRimOrCliff = d > -2.6 && d < 3.0;
    const onRiverGorge = Math.abs(x - 0.4) < 2.2 && z < FALLS_LIP.z && z > -20.0 && d < 0.0;
    if (!nearRimOrCliff && !onRiverGorge) continue;

    const pt = sampleSculptedPoint(x, z);
    const [nx, ny, nz] = approxNormal(x, z);
    pushPoint(pt.x, pt.y, pt.z, nx, ny, nz, 2, 0.85 + rand() * 0.80);
  }

  // 4. Talus ridges & summit plateau architectural telemetry (~10% + fill any remainder)
  tries = 0;
  while (placed < targetCount && tries < targetCount * 16) {
    tries++;
    const ang = rand() * Math.PI * 2;
    const rad = Math.sqrt(rand()) * 44.0;
    const x = MONUMENT_CENTER_X + Math.cos(ang) * rad;
    const z = MONUMENT_CENTER_Z + Math.sin(ang) * rad;
    const pt = sampleSculptedPoint(x, z);
    if (pt.y < 1.2) continue;
    // Prefer ridge crests on talus or subtle summit plateau grid lines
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
 * Evaluates a point along the Salto Angel parabolic free-fall trajectory at normalized t in [0, 1].
 * Shared by CPU initial buffer placement (and tests) and mirrored identically in FALLS_VERT.
 */
export function evaluateWaterfallTrajectory(
  t: number,
  lip: THREE.Vector3 = FALLS_LIP,
  dropHeight: number = FALLS_LIP.y - FALLS_BASE_Y,
): THREE.Vector3 {
  const ct = Math.max(0, Math.min(1, t));
  const y = lip.y - (0.14 * ct + 0.86 * ct * ct) * dropHeight;
  const z = lip.z + Math.pow(Math.max(ct, 0.0001), 0.58) * 2.75;
  const x = lip.x + Math.pow(Math.max(ct, 0.0001), 1.65) * 1.05;
  return new THREE.Vector3(x, y, z);
}

/**
 * Builds the ~3,200-particle luminous Salto Angel buffer geometry.
 * Particle roles (aFall.w):
 *   0 = primary parabolic free-fall stream (~52%)
 *   1 = outer wind-sheared golden mist veil (~23%)
 *   2 = delicate eastern companion trickle (~5%)
 *   3 = shimmering golden mist sparks at the plunge base (~20%)
 */
export function buildWaterfallParticles(count = 3200): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  // aFall: x = phase, y = speed, z = lateralSeed (-1..1), w = role (0, 1, 2, 3)
  const fallAttr = new Float32Array(count * 4);
  // aFallExtra: x = radialSeed (0..1), y = sizeScale
  const extraAttr = new Float32Array(count * 2);

  const rand = makeRng(979001);
  const dropHeight = FALLS_LIP.y - FALLS_BASE_Y;

  const coreEnd = Math.floor(count * 0.52);
  const veilEnd = Math.floor(count * 0.75);
  const trickleEnd = Math.floor(count * 0.80);

  for (let i = 0; i < count; i++) {
    const phase = rand();
    const lateral = (rand() - 0.5) * 2.0; // -1..1
    const radialSeed = rand();

    let role = 3;
    let speed = 0.08 + rand() * 0.07;
    let sizeScale = 1.0 + rand() * 1.15;

    if (i < coreEnd) {
      role = 0;
      speed = 0.24 + rand() * 0.11;
      sizeScale = 0.85 + rand() * 1.05;
    } else if (i < veilEnd) {
      role = 1;
      speed = 0.17 + rand() * 0.10;
      sizeScale = 1.05 + rand() * 1.25;
    } else if (i < trickleEnd) {
      role = 2;
      speed = 0.21 + rand() * 0.09;
      sizeScale = 0.65 + rand() * 0.65;
    } else {
      role = 3;
      speed = 0.065 + rand() * 0.065;
      sizeScale = 1.15 + rand() * 1.55;
    }

    fallAttr[i * 4 + 0] = phase;
    fallAttr[i * 4 + 1] = speed;
    fallAttr[i * 4 + 2] = lateral;
    fallAttr[i * 4 + 3] = role;

    extraAttr[i * 2 + 0] = radialSeed;
    extraAttr[i * 2 + 1] = sizeScale;

    // Store t = phase snapshot in position attribute for accurate bounding spheres & geometry tests
    if (role < 3) {
      const lip =
        role === 2
          ? new THREE.Vector3(FALLS_LIP.x + 2.35, FALLS_LIP.y + 0.1, FALLS_LIP.z + 1.1)
          : FALLS_LIP;
      const p = evaluateWaterfallTrajectory(phase, lip, role === 2 ? dropHeight * 0.84 : dropHeight);
      const spread = (role === 0 ? 0.42 : role === 1 ? 0.95 : 0.22) * (0.35 + phase * 1.65);
      positions[i * 3 + 0] = p.x + lateral * spread;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z + (radialSeed - 0.5) * spread * 0.7;
    } else {
      const ang = (lateral * 0.5 + 0.5) * Math.PI * 2;
      const rad = Math.sqrt(radialSeed) * (0.9 + phase * 5.2);
      positions[i * 3 + 0] = FALLS_LIP.x + 1.05 + Math.cos(ang) * rad;
      positions[i * 3 + 1] = FALLS_BASE_Y + 0.15 + Math.pow(phase, 0.85) * 4.4;
      positions[i * 3 + 2] = FALLS_LIP.z + 2.75 + Math.sin(ang) * rad * 0.85;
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
 * Evaluates ghostly distant Gran Sabana tabletop tepuy silhouettes around all 360 degrees
 * of the horizon basin so every camera orbit angle is deliberate and finished.
 */
function sampleDistantGranSabanaHeight(angle: number, radius: number): { y: number; tepuyMask: number } {
  // Five iconic distant tabletop Gran Sabana massifs distributed around all 360 degrees:
  // [centerAngleRad, angularHalfWidth, innerR, outerR, summitHeight]
  const massifs: ReadonlyArray<[number, number, number, number, number]> = [
    [-0.22, 0.24, 134, 174, 21.0], // Hero east-northeast companion tepuy silhouetted in golden dawn sky!
    [0.72, 0.22, 136, 176, 16.5],  // Southeast Gran Sabana ridge
    [1.92, 0.28, 134, 178, 18.0],  // South-southwest distant tabletop wall
    [-2.48, 0.24, 132, 174, 16.0], // Western distant plateau
    [-1.42, 0.26, 136, 178, 18.5], // Northern far canyon massif behind Auyan-tepuy
  ];

  let maxH = 0;
  let maxMask = 0;

  for (const [cAng, halfW, rIn, rOut, height] of massifs) {
    let dAng = angle - cAng;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;

    // Organic craggy rim edge so distant tepuy flanks look sculpted, never boxy
    const edgeWave = (fbm2(angle * 7.5 + cAng * 2.1, radius * 0.03, 3) - 0.5) * 0.055;
    const angNorm = Math.abs(dAng) / Math.max(halfW + edgeWave, 0.05);
    const angEdge = 1.0 - smoothstep(0.68, 1.04, angNorm);
    const rMid = (rIn + rOut) * 0.5;
    const rHalf = (rOut - rIn) * 0.5;
    const radEdge = 1.0 - smoothstep(rHalf * 0.55, rHalf * 1.02, Math.abs(radius - rMid));

    // Classic sheer tabletop tepuy silhouette with gentle talus apron
    const talus = smoothstep(0.02, 0.35, angEdge * radEdge) * 0.28;
    const cliff = smoothstep(0.32, 0.56, angEdge * radEdge) * 0.72;
    const mesaProfile = Math.min(1.0, talus + cliff);
    const crownRelief = (fbm2(Math.cos(angle) * 8.0 + cAng * 3.0, radius * 0.04, 3) - 0.5) * 2.4;
    const h = Math.max(0, mesaProfile * (height + crownRelief));

    if (h > maxH) {
      maxH = h;
      maxMask = smoothstep(0.04, 0.45, mesaProfile);
    }
  }

  // Subtle low Gran Sabana rolling savanna foothills between distant tepuys
  const outerSavanna =
    smoothstep(82.0, 132.0, radius) *
    (1.0 - smoothstep(168.0, 194.0, radius)) *
    (fbm2(Math.cos(angle) * 4.2 + radius * 0.015, Math.sin(angle) * 4.2 - radius * 0.012, 3) * 3.2);

  return {
    y: Math.max(maxH, outerSavanna),
    tepuyMask: maxMask,
  };
}

/**
 * Builds a single unified 360-degree polar horizon basin mesh containing:
 *  - Receding concentric topographic contour rings from r=28 out to r=196
 *  - Ghostly distant Gran Sabana tepuy outlines around all 360 degrees
 */
export function buildHorizonBasin(radialSegs = 56, angularSegs = 216): THREE.BufferGeometry {
  const rMin = 28.0;
  const rMax = 196.0;

  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  // aBasin: x = radialDist, y = tepuyMask (0 = basin floor, 1 = distant tepuy)
  const basinAttr = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let ptr = 0;
  for (let ir = 0; ir <= radialSegs; ir++) {
    const tr = ir / radialSegs;
    // Quadratic radial spacing gives tighter resolution near inner contours & distant tepuy flanks
    const r = rMin + (rMax - rMin) * Math.pow(tr, 1.35);

    for (let ia = 0; ia <= angularSegs; ia++) {
      const ta = ia / angularSegs;
      const angle = ta * Math.PI * 2;
      const wx = MONUMENT_CENTER_X + Math.cos(angle) * r;
      const wz = MONUMENT_CENTER_Z + Math.sin(angle) * r;

      const { y: distantY, tepuyMask } = sampleDistantGranSabanaHeight(angle, r);

      // Keep inner skirt slightly tucked beneath tepuy talus until r=46, then rise seamlessly to y=0
      const innerTuck = (1.0 - smoothstep(32.0, 48.0, r)) * -0.22;
      const subtleRoll =
        smoothstep(52.0, 96.0, r) *
        (1.0 - smoothstep(160.0, 192.0, r)) *
        (fbm2(wx * 0.028, wz * 0.028, 2) - 0.5) *
        1.15;

      const wy = Math.max(innerTuck + subtleRoll, distantY);

      positions[ptr * 3 + 0] = wx;
      positions[ptr * 3 + 1] = wy;
      positions[ptr * 3 + 2] = wz;

      basinAttr[ptr * 2 + 0] = r;
      basinAttr[ptr * 2 + 1] = tepuyMask;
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
      // Upward-facing winding (+Y normal)
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aBasin', new THREE.BufferAttribute(basinAttr, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
