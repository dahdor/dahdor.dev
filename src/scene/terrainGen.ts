import * as THREE from 'three';

// Deterministic 2D/3D procedural value noise & FBM for sculpting true 3D Precambrian tepuy rock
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

// Dynamically find the exact cliff lip Z where evaluateRimDistance(x, z) crosses 0.0
// so Salto Angel ALWAYS pours cleanly proud of the sculpted rock surface!
function findExactCliffLip(x: number): THREE.Vector3 {
  let lipZ = -5.0;
  for (let z = -12.0; z <= 6.0; z += 0.05) {
    if (evaluateRimDistance(x, z) >= 0.0) {
      lipZ = z;
      break;
    }
  }
  // Sample plateau lip height just behind rim edge and place cascade cleanly in front of rock
  const lipY = sampleLandscapeHeight(x, lipZ - 0.85).y - 0.25;
  return new THREE.Vector3(x, lipY, lipZ + 0.65);
}

export const FALLS_LIP = findExactCliffLip(0.4);
export const FALLS_BASE_Y = 3.8;

/**
 * Evaluates the exact signed distance to the sculpted Auyan-tepuy prow & Devil's Canyon amphitheater rim.
 * Negative = on the summit plateau; 0 = sheer vertical cliff face; Positive = outside in the canyon / talus.
 */
export function evaluateRimDistance(x: number, z: number): number {
  // Sweeping horseshoe prow facing +Z (toward viewer), with a dramatic recessed amphitheater around x=0.4 for Salto Angel
  const prowCurveZ =
    -7.5
    + Math.exp(-Math.pow((x - 0.5) / 15.0, 2)) * 3.8       // Central colossal prow jutting forward
    - Math.exp(-Math.pow((x - 0.4) / 4.2, 2)) * 2.8        // Deep recessed vertical alcove right behind Salto Angel
    + Math.exp(-Math.pow((x + 18.0) / 11.5, 2)) * 7.8      // Dramatic western bastion wall framing left side
    + Math.exp(-Math.pow((x - 21.0) / 12.5, 2)) * 6.5;     // Sunlit eastern canyon flank framing right side

  // Natural jagged quartzite buttresses & fissures along the cliff face
  const crag =
    (fbm2(x * 0.13 + 3.1, z * 0.07 + 1.7, 4) - 0.5) * 3.8 +
    (ridged2(x * 0.30 + 8.4, 2.3, 3) - 0.45) * 1.45;

  // Back wall closes off far north; eastern prow drops off dramatically around x ~ +24 into golden dawn sky
  const frontDist = z - (prowCurveZ + crag);
  const backDist = -34.0 - z + (fbm2(x * 0.08, 9.1, 3) - 0.5) * 5.5;
  const leftDist = -38.0 - x + (fbm2(z * 0.08, 4.2, 3) - 0.5) * 5.5;
  const rightDist = x - (24.5 + (fbm2(z * 0.09, 7.1, 3) - 0.5) * 4.5);

  return Math.max(frontDist, backDist, leftDist, rightDist);
}

/**
 * Evaluates exact terrain elevation at (x, z) for both mesh construction and rainforest tree placement.
 */
export function sampleLandscapeHeight(x: number, z: number): {
  y: number;
  rimDist: number;
  isCliff: number;
} {
  const d = evaluateRimDistance(x, z);

  // Authentic flat-topped Precambrian Roraima sandstone summit plateau (~1,000m sheer drop scale)
  const summitBase = 22.8;
  const summitRelief =
    (fbm2(x * 0.068 + 1.2, z * 0.068 - 2.4, 4) - 0.46) * 2.1 +
    (ridged2(x * 0.15, z * 0.15, 3) - 0.42) * 0.65;

  // River gorge notch carved into the summit leading straight to Salto Angel's lip (x ~ 0.4)
  const riverNotch =
    Math.exp(-Math.pow((x - 0.4) / 1.55, 2)) *
    smoothstep(-22.0, -5.0, z) *
    (1.0 - smoothstep(-3.0, 1.0, z)) *
    1.6;

  const plateauY = summitBase + summitRelief - riverNotch;

  // Sheer vertical sandstone wall dropping rapidly from plateau (d <= 0) to talus apron (d ~ 2.2)
  const cliffDrop = smoothstep(-0.45, 2.25, d);

  // Forested talus apron sloping gracefully from cliff foot (y ~ 7.4) down into the Churun valley (y ~ 1.0)
  const talusDecay = Math.exp(-Math.max(0, d - 1.5) * 0.085);
  const talusY =
    1.0 +
    7.6 * talusDecay +
    (fbm2(x * 0.11 + 5.2, z * 0.11 + 2.8, 4) - 0.42) * 2.4 * (0.45 + 0.55 * talusDecay);

  // Subtle flanking canyon ridges in the foreground & distant rolling Gran Sabana foothills
  const valleyHills =
    smoothstep(10.0, 32.0, d) *
    (fbm2(x * 0.045 - 3.3, z * 0.045 + 6.7, 4) * 4.6 +
      Math.exp(-Math.pow((x + 28.0) / 14.0, 2)) * 3.4 +
      Math.exp(-Math.pow((x - 36.0) / 18.0, 2)) * 2.8);

  // Churun River valley channel winding naturally through the center foreground
  const riverCenterX = -1.5 + Math.sin(z * 0.09) * 4.5;
  const riverCarve = Math.exp(-Math.pow((x - riverCenterX) / 5.5, 2)) * smoothstep(4.0, 16.0, d) * 1.6;

  const lowerY = Math.max(0.2, talusY + valleyHills - riverCarve);
  const y = plateauY * (1.0 - cliffDrop) + lowerY * cliffDrop;
  const isCliff = cliffDrop * (1.0 - smoothstep(2.0, 4.0, d));

  return { y, rimDist: d, isCliff };
}

/**
 * Builds the high-resolution 3D sculpted Auyan-tepuy & Devil's Canyon amphitheater mesh.
 * Uses non-uniform vertex concentration right around the Salto Angel prow and sheer walls
 * plus true 3D horizontal displacement (overhangs & stepped quartzite ledges!).
 */
export function buildTepuyGeometry(segX = 280, segZ = 240): THREE.BufferGeometry {
  const width = 124;
  const depth = 112;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;

  // Store custom vertex attribute: (rimDist, cliffFactor, wetness) for rich photoreal shading
  const meta = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    // Non-linear grid warp concentrates vertex resolution tightly on the hero prow & Salto Angel cliff
    const u = pos.getX(i) / (width * 0.5); // -1..1
    const v = pos.getZ(i) / (depth * 0.5); // -1..1

    const warpedU = Math.sign(u) * Math.pow(Math.abs(u), 1.32);
    const warpedV = Math.sign(v) * Math.pow(Math.abs(v), 1.25);

    let x = warpedU * (width * 0.5);
    let z = warpedV * (depth * 0.5) - 4.0;

    const { y: baseY, rimDist, isCliff } = sampleLandscapeHeight(x, z);
    let y = baseY;

    // True 3D sculptural rock ledges & overhangs along the sheer cliff face!
    if (isCliff > 0.02) {
      // Stepped horizontal Precambrian sandstone strata shelves protruding/recessing in Z & X
      const ledgeStep = Math.sin(y * 1.45 + fbm2(x * 0.15, z * 0.15, 2) * 1.6);
      const columnCrack = ridged2(x * 0.55 + 2.1, y * 0.12, 3) - 0.5;
      const push = (ledgeStep * 0.42 + columnCrack * 0.65) * isCliff;

      // Approximate outward cliff normal in XZ via central difference of rimDist
      const eps = 0.25;
      const nx = evaluateRimDistance(x + eps, z) - evaluateRimDistance(x - eps, z);
      const nz = evaluateRimDistance(x, z + eps) - evaluateRimDistance(x, z - eps);
      const nLen = Math.hypot(nx, nz) || 1.0;

      x += (nx / nLen) * push;
      z += (nz / nLen) * push;
      y += ledgeStep * 0.16 * isCliff;
    }

    pos.setXYZ(i, x, y, z);

    // Wet dark rock splash zone directly behind Salto Angel
    const distToFalls = Math.hypot(x - FALLS_LIP.x, z - (FALLS_LIP.z - 0.8));
    const wetness =
      Math.exp(-Math.pow(distToFalls / 3.8, 2)) *
      smoothstep(FALLS_BASE_Y - 1.0, FALLS_BASE_Y + 3.0, y) *
      (1.0 - smoothstep(FALLS_LIP.y - 0.5, FALLS_LIP.y + 1.0, y));

    meta[i * 3 + 0] = rimDist;
    meta[i * 3 + 1] = isCliff;
    meta[i * 3 + 2] = wetness;
  }

  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates deterministic world transforms for thousands of tropical rainforest tree crowns
 * carpeting the lower talus slopes & Churun canyon floor to establish authentic 1,000m scale.
 */
export function buildCanopyTransforms(maxTrees = 5600): {
  matrices: Float32Array;
  colors: Float32Array;
  count: number;
} {
  const matrices = new Float32Array(maxTrees * 16);
  const colors = new Float32Array(maxTrees * 3);
  const dummy = new THREE.Object3D();
  let placed = 0;

  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let attempt = 0; attempt < maxTrees * 5 && placed < maxTrees; attempt++) {
    const x = (rand() - 0.44) * 92.0;
    const z = -12.0 + rand() * 54.0;
    const { y, rimDist, isCliff } = sampleLandscapeHeight(x, z);

    if (rimDist < 1.8 || isCliff > 0.28 || y > 10.6 || y < 0.7) continue;

    const distPool = Math.hypot(x - FALLS_LIP.x, z - (FALLS_LIP.z + 2.8));
    if (distPool < 2.6) continue;

    const hR = sampleLandscapeHeight(x + 0.5, z).y;
    const hF = sampleLandscapeHeight(x, z + 0.5).y;
    const slope = Math.hypot(hR - y, hF - y) / 0.5;
    if (slope > 1.45) continue;

    // Dense, lush overlapping umbrella-shaped tropical rainforest canopy blanket (zero gaps!)
    const s = 0.72 + rand() * 0.95;
    dummy.position.set(x, y + s * 0.12, z);
    dummy.rotation.set(
      (rand() - 0.5) * 0.16,
      rand() * Math.PI * 2,
      (rand() - 0.5) * 0.16,
    );
    dummy.scale.set(
      s * (1.38 + rand() * 0.55),
      s * (0.36 + rand() * 0.22),
      s * (1.38 + rand() * 0.55),
    );
    dummy.updateMatrix();
    dummy.matrix.toArray(matrices, placed * 16);

    const tint = rand();
    const warmCanopy = rand() > 0.85 ? 0.020 : 0.0;
    colors[placed * 3 + 0] = 0.014 + tint * 0.028 + warmCanopy;
    colors[placed * 3 + 1] = 0.052 + tint * 0.056 + warmCanopy * 0.45;
    colors[placed * 3 + 2] = 0.015 + (1.0 - tint) * 0.020;
    placed++;
  }

  return {
    matrices: matrices.subarray(0, placed * 16),
    colors: colors.subarray(0, placed * 3),
    count: placed,
  };
}

/**
 * Builds a distant Gran Sabana horizon tepuy & savanna ridge silhouette fading into the golden eastern dawn.
 */
export function buildDistantHorizonTepuy(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(140, 68, 72, 32);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    // Distant tabletop companion tepuy + rolling savanna foothills far east-northeast
    const wx = lx + 82.0;
    const wz = lz - 58.0;
    const edgeFade = smoothstep(68.0, 38.0, Math.abs(lx)) * smoothstep(33.0, 18.0, Math.abs(lz));
    const dMesa = Math.max(Math.abs(lx - 2.0) - 24.0, Math.abs(lz) - 10.0)
      + (fbm2(lx * 0.09 + 2.0, lz * 0.09, 3) - 0.5) * 6.5;
    const mesa = (1.0 - smoothstep(-1.5, 4.5, dMesa)) * 18.5;
    const ridge = fbm2(lx * 0.05 + 5.1, lz * 0.05 + 1.3, 3) * 5.2 * Math.exp(-Math.pow(lx / 46.0, 2));
    pos.setXYZ(i, wx, (mesa + ridge) * edgeFade - (1.0 - edgeFade) * 2.5, wz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a true parabolic free-fall waterfall trajectory ribbon curving outward from the cliff lip
 * and widening naturally as water disperses into wind-blown mist over its 979m plunge.
 */
export function buildWaterfallRibbon(
  lip: THREE.Vector3,
  dropHeight: number,
  topWidth: number,
  bottomWidth: number,
  forwardThrow: number,
  lateralDrift: number,
  segsY = 44,
): THREE.BufferGeometry {
  const segsX = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const t = iy / segsY; // 0 at lip -> 1 at canyon base
    // True free-fall arc: rapid outward curve near lip, vertical plunge with gentle crosswind drift below
    const y = lip.y - t * dropHeight;
    const z = lip.z + Math.pow(t, 0.55) * forwardThrow;
    const xCenter = lip.x + Math.pow(t, 1.7) * lateralDrift;
    const halfW = (topWidth + (bottomWidth - topWidth) * Math.pow(t, 0.85)) * 0.5;

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX; // 0..1 across width
      const s = u * 2.0 - 1.0; // -1..1
      // Subtle convex cylindrical arch so the water sheet has 3D roundness from side angles
      const archZ = Math.cos(s * Math.PI * 0.5) * halfW * 0.28;
      positions.push(xCenter + s * halfW, y, z + archZ);
      uvs.push(u, 1.0 - t);
    }
  }

  const stride = segsX + 1;
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
