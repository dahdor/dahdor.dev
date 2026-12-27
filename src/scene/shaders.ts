// Photorealistic dawn shaders for the Salto Angel / Auyan-tepuy amphitheater.
// Strict ANGLE D3D11 WebGL2 guards: single-return helpers, no isnan/isinf, clamped exp(),
// shared ACES Filmic tonemapping + linear->sRGB + post-sRGB IGN dither.

const GLSL_COMMON = /* glsl */ `
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  v += a * vnoise(p); p = rot * p * 2.03; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.02; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.01; a *= 0.5;
  v += a * vnoise(p);
  return v;
}

float fbm5(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  v += a * vnoise(p); p = rot * p * 2.03; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.02; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.01; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.04; a *= 0.5;
  v += a * vnoise(p);
  return v;
}

float ridged4(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float n0 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n0 * n0; p = rot * p * 2.12; a *= 0.48;
  float n1 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n1 * n1; p = rot * p * 2.11; a *= 0.48;
  float n2 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n2 * n2; p = rot * p * 2.09; a *= 0.48;
  float n3 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n3 * n3;
  return v;
}

vec3 acesFilm(vec3 x) {
  vec3 a = x * (2.51 * x + 0.03);
  vec3 b = x * (2.43 * x + 0.59) + 0.14;
  return clamp(a / max(b, vec3(0.0001)), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float ignDither(vec2 fragCoord) {
  float n = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  return (n - 0.5) / 255.0;
}

// Shared atmospheric dawn fog color matching sky horizon identically from every angle
vec3 evalDawnFogColor(vec3 viewDir, vec3 sunDir) {
  float sunCos = max(dot(normalize(viewDir), normalize(sunDir)), 0.0);
  vec3 coolMist = vec3(0.115, 0.145, 0.215);
  vec3 warmMist = vec3(0.95, 0.48, 0.22);
  return mix(coolMist, warmMist, clamp(0.18 + 0.82 * pow(sunCos, 2.2), 0.0, 1.0));
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vWorldDir;

${GLSL_COMMON}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 L = normalize(uSunDir);
  float elev = clamp(dir.y, -0.35, 1.0);

  // Tonada por Ella heroic dawn sky: crisp cobalt-indigo zenith -> soft lavender-rose -> golden sunrise rim
  vec3 zenithCol = vec3(0.018, 0.044, 0.112);
  vec3 midBlue   = vec3(0.072, 0.125, 0.235);
  vec3 warmRose  = vec3(0.420, 0.245, 0.210);
  vec3 goldGlow  = vec3(1.180, 0.580, 0.220);

  vec3 sky = mix(midBlue, zenithCol, smoothstep(0.10, 0.62, elev));
  float horiz = 1.0 - smoothstep(-0.04, 0.30, max(elev, -0.04));

  float sunCos = max(dot(dir, L), 0.0);
  vec2 dirXZ = normalize(dir.xz + vec2(0.0001));
  vec2 sunXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dirXZ, sunXZ), 0.0), 2.0);

  sky = mix(sky, warmRose, horiz * (0.45 + 0.45 * azWarm));
  sky += goldGlow * pow(horiz, 1.45) * (0.18 + 0.82 * azWarm) * 0.78;

  // Solar scattering halo + dawn sun breaking near the eastern shoulder
  float mie = pow(sunCos, 8.0) * 0.55 + pow(sunCos, 46.0) * 1.35;
  float disc = smoothstep(0.9985, 0.9996, sunCos) * 2.8;
  sky += vec3(1.25, 0.68, 0.28) * mie;
  sky += vec3(1.75, 1.24, 0.72) * disc;

  // High backlit dawn stratocumulus clouds drifting across the upper sky
  float cMask = smoothstep(0.03, 0.18, elev) * (1.0 - smoothstep(0.45, 0.84, elev));
  vec2 cUV = dir.xz / max(dir.y + 0.18, 0.18) * 0.85 + vec2(uTime * 0.006, -uTime * 0.0025);
  float c1 = fbm5(cUV * 1.45);
  float c2 = fbm4(cUV * 3.1 + vec2(c1 * 1.15, -c1 * 0.65));
  float cloud = smoothstep(0.38, 0.76, c1 * 0.55 + c2 * 0.45) * cMask;
  vec3 cShadow = vec3(0.095, 0.120, 0.185);
  vec3 cSunlit = vec3(1.38, 0.76, 0.38);
  vec3 cCol = mix(cShadow, cSunlit, clamp(0.22 + 0.78 * pow(sunCos, 1.7) * (0.45 + 0.55 * c2), 0.0, 1.0));
  sky = mix(sky, cCol, cloud * 0.74);

  // Seamless hazy valley horizon below elev=0 (matches evalDawnFogColor identically)
  vec3 valleyHaze = evalDawnFogColor(vec3(dir.x, 0.0, dir.z), L);
  sky = mix(sky, valleyHaze, smoothstep(0.02, -0.10, elev));

  vec3 outCol = linearToSrgb(acesFilm(sky));
  outCol += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(outCol, 1.0);
}
`;

export const TEPUY_VERT = /* glsl */ `
attribute vec3 aMeta;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vMeta;

void main() {
  vMeta = aMeta;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const TEPUY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vMeta;

${GLSL_COMMON}

// Fast 3-octave FBM & ridged for high-FPS smooth analytical rock normals
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  v += a * vnoise(p); p = rot * p * 2.03; a *= 0.5;
  v += a * vnoise(p); p = rot * p * 2.02; a *= 0.5;
  v += a * vnoise(p);
  return v;
}

float ridged3(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float n0 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n0 * n0; p = rot * p * 2.12; a *= 0.48;
  float n1 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n1 * n1; p = rot * p * 2.11; a *= 0.48;
  float n2 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n2 * n2;
  return v;
}

// True 3D triplanar rock height field for smooth analytical normal perturbation
float sampleRockDetail(vec3 p, vec3 blendW) {
  float warp = fbm3(p.xz * 0.16) * 0.82;
  float hXY = ridged3(vec2(p.x * 0.36, p.y * 0.85 + warp)) * 0.65
            + fbm3(vec2(p.x * 1.45, p.y * 2.40 + warp)) * 0.35;
  float hZY = ridged3(vec2(p.z * 0.36, p.y * 0.85 + warp)) * 0.65
            + fbm3(vec2(p.z * 1.45, p.y * 2.40 + warp)) * 0.35;
  float hXZ = fbm3(p.xz * 0.48) * 0.6 + ridged3(p.xz * 1.35) * 0.4;
  return hXY * blendW.z + hZY * blendW.x + hXZ * blendW.y;
}

void main() {
  vec3 Ngeom = normalize(vNormal);
  vec3 blendW = abs(Ngeom);
  blendW = pow(blendW, vec3(4.0));
  blendW /= max(blendW.x + blendW.y + blendW.z, 0.0001);

  float rimDist = vMeta.x;
  float wetness = vMeta.z;
  float slope = 1.0 - clamp(Ngeom.y, 0.0, 1.0);
  float cliffMask = smoothstep(0.18, 0.48, slope) * smoothstep(2.8, 7.2, vWorldPos.y);

  // High-frequency procedural triplanar rock relief with smooth analytical central-difference normals
  // (zero 2x2 pixel-quad dFdx/dFdy blockiness!)
  float rockH = sampleRockDetail(vWorldPos, blendW);
  float microRock = fbm4(vec2((vWorldPos.x + vWorldPos.z) * 2.4, vWorldPos.y * 2.8));

  float e = 0.12;
  float hX = sampleRockDetail(vWorldPos + vec3(e, 0.0, 0.0), blendW) - rockH;
  float hY = sampleRockDetail(vWorldPos + vec3(0.0, e, 0.0), blendW) - rockH;
  float hZ = sampleRockDetail(vWorldPos + vec3(0.0, 0.0, e), blendW) - rockH;
  vec3 grad = vec3(hX, hY, hZ) / e;
  // Project gradient onto surface tangent plane for clean physical normal perturbation
  vec3 tangGrad = grad - Ngeom * dot(grad, Ngeom);
  float bumpStrength = mix(0.14, 0.42, cliffMask);
  vec3 N = normalize(Ngeom - tangGrad * bumpStrength);

  // Geological strata & dark vertical cyanobacteria water stains (iconic Auyan-tepuy texture!)
  float strata = fbm4(vec2(vWorldPos.y * 0.65 + fbm4(vWorldPos.xz * 0.08) * 1.4, (vWorldPos.x - vWorldPos.z) * 0.06));
  float fineBand = ridged4(vec2(vWorldPos.y * 1.85, (vWorldPos.x + vWorldPos.z) * 0.14));
  float vertStreaks = fbm4(vec2((vWorldPos.x * 0.8 + vWorldPos.z * 0.6) * 0.58, vWorldPos.y * 0.07));
  float darkStreakMask = smoothstep(0.45, 0.76, vertStreaks);

  // 1. Authentic Roraima Quartzite Sandstone Cliff Palette
  vec3 darkBasalt = vec3(0.048, 0.040, 0.042);
  vec3 rustIron   = vec3(0.26, 0.095, 0.048);
  vec3 ochreWall  = vec3(0.58, 0.245, 0.105);
  vec3 warmRose   = vec3(0.76, 0.380, 0.175);

  vec3 cliffCol = mix(rustIron, ochreWall, clamp(strata * 0.85 + microRock * 0.3, 0.0, 1.0));
  cliffCol = mix(cliffCol, warmRose, smoothstep(0.54, 0.86, fineBand) * 0.62);
  cliffCol = mix(cliffCol, darkBasalt, darkStreakMask * 0.72);
  cliffCol *= 0.74 + 0.42 * rockH;

  // Hanging moss & bromeliads clinging to horizontal micro-ledges on the sheer cliff!
  float shelfMoss = smoothstep(0.42, 0.78, N.y) * smoothstep(5.0, 19.0, vWorldPos.y) * smoothstep(0.32, 0.72, microRock);
  vec3 mossCol = mix(vec3(0.026, 0.068, 0.025), vec3(0.062, 0.125, 0.042), microRock);
  cliffCol = mix(cliffCol, mossCol, shelfMoss * 0.75);

  // 2. Weathered Summit Plateau (black-algae Precambrian rock + golden-emerald highland vegetation)
  float plateauMask = smoothstep(17.5, 20.5, vWorldPos.y) * (1.0 - smoothstep(0.12, 0.42, slope));
  float summFbm = fbm4(vWorldPos.xz * 0.28);
  vec3 summitCol = mix(vec3(0.052, 0.048, 0.050), vec3(0.075, 0.115, 0.048), smoothstep(0.36, 0.72, summFbm));

  // 3. Lush Gran Sabana Rainforest Floor & Talus Slopes (deep emerald canopy undergrowth)
  float jungleFbm = fbm5(vWorldPos.xz * 0.38);
  float jungleFine = vnoise(vWorldPos.xz * 3.2);
  vec3 jungleCol = mix(vec3(0.012, 0.046, 0.018), vec3(0.036, 0.095, 0.032), jungleFbm * 0.7 + jungleFine * 0.3);

  vec3 albedo = mix(jungleCol, cliffCol, cliffMask);
  albedo = mix(albedo, summitCol, plateauMask * 0.92);

  // Dark wet glistening rock directly behind Salto Angel plunge!
  albedo = mix(albedo, albedo * 0.34, wetness * 0.85);

  // Heroic Dawn Lighting
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  float ndotl = max(dot(N, L), 0.0);
  // Canyon self-shadowing: deep lower jungle & recessed alcove sit in rich cool dawn shadow while upper cliffs blaze!
  float elevSun = smoothstep(2.5, 13.5, vWorldPos.y + ndotl * 4.2);
  float cavityAO = clamp(0.42 + 0.58 * rockH, 0.25, 1.0) * mix(0.68, 1.0, smoothstep(-3.0, 2.5, rimDist + vWorldPos.y * 0.2));

  vec3 sunRadiance = vec3(2.85, 1.28, 0.48);
  vec3 direct = albedo * sunRadiance * pow(ndotl, 1.08) * elevSun * cavityAO;

  // Wet rock specular sheen behind the waterfall + subtle quartzite sparkle
  float specPow = mix(24.0, 72.0, wetness);
  float specAmt = mix(0.04, 0.35, wetness);
  float spec = pow(max(dot(N, H), 0.0), specPow) * specAmt * ndotl * elevSun;
  direct += vec3(1.35, 0.85, 0.48) * spec;

  // Rich twilight-blue sky hemisphere ambient + warm sandstone bounce light
  vec3 skyTop = vec3(0.055, 0.095, 0.175);
  vec3 warmBounce = vec3(0.165, 0.092, 0.062);
  float hemi = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 ambient = albedo * mix(warmBounce * 0.65, skyTop, hemi) * (0.45 + 0.55 * cavityAO);

  // Warm grazing sunrise rim along sunlit cliff silhouettes
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 rim = vec3(1.15, 0.52, 0.20) * fres * cliffMask * elevSun * 0.36;

  vec3 color = direct + ambient + rim;

  // Height-based canyon valley mist pooling gently in the deep jungle below (organic, zero hard cut!)
  float mistNoise = fbm4(vWorldPos.xz * 0.055 + vec2(uTime * 0.012, uTime * 0.005));
  float heightMist = exp(clamp(-(vWorldPos.y - 1.5 + (mistNoise - 0.5) * 3.2) * 0.22, -20.0, 0.0));
  vec3 mistCol = evalDawnFogColor(-V, L);
  color = mix(color, mistCol * 0.72, clamp(heightMist * 0.55, 0.0, 0.72));

  // Seamless atmospheric perspective fading distant ridges directly into sky horizon
  float dist = length(cameraPosition - vWorldPos);
  float distFog = 1.0 - exp(clamp(-max(dist - 22.0, 0.0) * 0.022, -20.0, 0.0));
  float edgeFade = smoothstep(42.0, 58.0, length(vWorldPos.xz));
  float fogAmt = clamp(max(distFog * 0.88, edgeFade), 0.0, 1.0);
  color = mix(color, mistCol, fogAmt);

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export const CANOPY_VERT = /* glsl */ `
attribute vec3 aColor;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vColor;

void main() {
  vColor = aColor;
  vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // Subtle tropical breeze rustling upper canopy crowns
  float sway = sin(uTime * 1.15 + instOrigin.x * 0.6 + instOrigin.z * 0.4) * 0.045 * max(position.y, 0.0);
  vec3 displaced = position + vec3(sway, 0.0, sway * 0.6);
  vec4 wp = modelMatrix * instanceMatrix * vec4(displaced, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const CANOPY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vColor;

${GLSL_COMMON}

void main() {
  vec3 Ngeom = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  // High-frequency lush tropical leaf-cluster micro-detail & soft botanical normal variation
  vec2 leafCoord = vWorldPos.xz * 3.2 + vec2(vWorldPos.y * 2.1, -vWorldPos.y * 1.7);
  float leafMacro = fbm4(vWorldPos.xz * 0.85);
  float leafFine  = fbm4(leafCoord);
  float leafMicro = vnoise(leafCoord * 3.4);
  float leafDapple = leafMacro * 0.38 + leafFine * 0.42 + leafMicro * 0.20;

  // Subtle organic normal wobble so foliage catches dappled dawn sun like thousands of leaves
  vec3 N = normalize(Ngeom + vec3((leafFine - 0.5) * 0.55, (leafMicro - 0.5) * 0.35, (leafMacro - 0.5) * 0.55));

  // Rich emerald/olive/moss rainforest variation with deep cool interior occlusion
  float crownTop = smoothstep(-0.35, 0.85, Ngeom.y);
  vec3 deepCanopy = vColor * vec3(0.45, 0.58, 0.55);
  vec3 sunlitLeaf = vColor * vec3(1.18, 1.32, 0.90);
  vec3 leafCol = mix(deepCanopy, sunlitLeaf, clamp(crownTop * 0.65 + leafDapple * 0.55, 0.0, 1.0));

  float ndotl = max(dot(N, L), 0.0);
  float wrapLight = max(dot(N, L) * 0.65 + 0.35, 0.0);
  float sss = pow(max(dot(-V, L), 0.0), 3.2) * 0.28 * crownTop;
  float sunReach = smoothstep(1.2, 8.8, vWorldPos.y + 2.8);

  vec3 direct = leafCol * vec3(2.15, 1.18, 0.44) * (ndotl * 0.58 + wrapLight * 0.20 + sss) * sunReach;
  vec3 ambient = leafCol * mix(vec3(0.022, 0.044, 0.072), vec3(0.075, 0.120, 0.155), crownTop);
  vec3 color = direct + ambient;

  // Seamless valley mist pooling softly across the lower rainforest floor
  float mistNoise = fbm4(vWorldPos.xz * 0.055 + vec2(uTime * 0.012, uTime * 0.005));
  float heightMist = exp(clamp(-(vWorldPos.y - 1.5 + (mistNoise - 0.5) * 3.2) * 0.22, -20.0, 0.0));
  vec3 mistCol = evalDawnFogColor(-V, L);
  color = mix(color, mistCol * 0.72, clamp(heightMist * 0.58, 0.0, 0.74));

  float dist = length(cameraPosition - vWorldPos);
  float distFog = 1.0 - exp(clamp(-max(dist - 22.0, 0.0) * 0.022, -20.0, 0.0));
  color = mix(color, mistCol, clamp(distFog * 0.88, 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export const DISTANT_TEPUY_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const DISTANT_TEPUY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
varying vec3 vWorldPos;
varying vec3 vNormal;
${GLSL_COMMON}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotl = max(dot(N, L), 0.0);
  vec3 rockCol = mix(vec3(0.06, 0.08, 0.13), vec3(0.45, 0.25, 0.16), ndotl * 0.75 + 0.15);
  vec3 fogCol = evalDawnFogColor(-V, L);
  float dist = length(cameraPosition - vWorldPos);
  // Heavily veiled in golden dawn atmospheric perspective so it reads as 15km away!
  float fogAmt = clamp(0.68 + 0.30 * smoothstep(55.0, 130.0, dist), 0.0, 0.96);
  vec3 color = mix(rockCol, fogCol, fogAmt);
  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export const WATERFALL_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATERFALL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uSeed;

varying vec2 vUv;
varying vec3 vWorldPos;

${GLSL_COMMON}

void main() {
  // vUv.y = 1 at cliff lip, 0 at plunge base
  float fallT = 1.0 - vUv.y;
  // Subtle organic wind wave displacing the gossamer veil horizontally near the bottom
  float windWave = (fbm4(vec2(vUv.y * 2.4 + uTime * 0.55, uSeed)) - 0.5) * 0.24 * fallT * fallT;
  float uShifted = vUv.x + windWave;
  float edge = 1.0 - abs(uShifted * 2.0 - 1.0);

  // Silky braided water filaments surging off the lip, atomizing into fine gossamer mist below
  float coreMask = smoothstep(0.08, 0.88, edge);
  float silk1 = fbm5(vec2(uShifted * 6.5 + uSeed, vUv.y * 2.6 + uTime * 0.88));
  float silk2 = fbm4(vec2(uShifted * 16.0 - uSeed * 0.7, vUv.y * 6.8 + uTime * 1.65));
  float fineMist = fbm4(vec2(uShifted * 4.2 + uTime * 0.14, vUv.y * 3.8 + uTime * 0.65));

  float upperBraids = smoothstep(0.24, 0.78, silk1 * 0.55 + silk2 * 0.45);
  float lowerGossamer = smoothstep(0.18, 0.72, fineMist * 0.65 + silk1 * 0.35) * 0.62;
  float bodyPattern = mix(upperBraids, lowerGossamer, smoothstep(0.32, 0.92, fallT));

  // Luminous white plunge surge right where the river leaps off the rock lip
  float lipSurge = smoothstep(0.82, 0.97, vUv.y) * smoothstep(0.22, 0.86, edge) * 0.52;

  float topFade = smoothstep(1.0, 0.94, vUv.y);
  float botFade = smoothstep(0.0, 0.34, vUv.y);
  float alpha = (coreMask * bodyPattern + lipSurge) * topFade * botFade * uOpacity;

  // Dawn light illuminating falling silk water & warm golden mist scatter
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float sunScatter = 0.52 + 0.48 * pow(max(dot(-V, L), 0.0), 2.0);
  vec3 waterCool = vec3(0.74, 0.84, 0.95);
  vec3 waterGold = vec3(1.62, 1.15, 0.68);
  vec3 col = mix(waterCool, waterGold, clamp(0.42 + 0.48 * sunScatter * (0.35 + 0.65 * vUv.y), 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(alpha, 0.0, 0.92));
}
`;

export const SPRAY_VERT = /* glsl */ `
attribute vec4 aSeed; // x=phase, y=speed, z=size, w=kind (0=wind-sheared mist, 1=plunge-basin mist)
uniform float uTime;
uniform vec3 uLipPos;
uniform float uDropHeight;
uniform float uPixelRatio;

varying float vAlpha;
varying float vKind;
varying float vSeed;

void main() {
  float phase = aSeed.x;
  float speed = aSeed.y;
  float baseSize = aSeed.z;
  float kind = aSeed.w;
  vKind = kind;
  vSeed = phase;

  float t = fract(phase + uTime * speed);
  vec3 pos = uLipPos;

  // Deterministic pseudo-random hashes per particle
  float h1 = fract(sin(phase * 191.3 + 1.7) * 43758.5453);
  float h2 = fract(sin(phase * 317.9 + 5.3) * 43758.5453);
  float h3 = fract(sin(phase * 523.1 + 9.1) * 43758.5453);

  if (kind < 0.5) {
    // Soft gossamer mist wisps peeling gently off the lower 70% of Salto Angel (zero crisp snowballs!)
    float fallPos = 0.18 + t * 0.84;
    float spread = 0.65 + fallPos * 3.4;
    pos.x += (h1 - 0.5) * spread + pow(fallPos, 1.65) * 1.15 + t * 0.9;
    pos.y -= fallPos * uDropHeight;
    pos.z += pow(fallPos, 0.55) * 2.55 + (h2 - 0.5) * spread * 0.65;
    vAlpha = smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.35, t) * 0.15;
  } else {
    // Filled volumetric plunge-pool mist billowing organically out of the canyon base (ZERO hollow ring!)
    float ang = h1 * 6.28318 + uTime * 0.06 * (h3 - 0.5);
    // sqrt(h2) fills the interior disk smoothly instead of concentrating particles on an outer circle!
    float rad = sqrt(h2) * (1.2 + t * 6.2);
    pos.x += cos(ang) * rad + 0.95 + t * 1.4;
    pos.y = uLipPos.y - uDropHeight + 0.2 + pow(t, 0.85) * (4.2 + h3 * 4.5);
    pos.z += sin(ang) * rad * 0.85 + 2.8;
    vAlpha = smoothstep(0.0, 0.28, t) * smoothstep(1.0, 0.32, t) * 0.18;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp((baseSize * uPixelRatio * 290.0) / dist, 12.0, 210.0);
}
`;

export const SPRAY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
varying float vAlpha;
varying float vKind;
varying float vSeed;

${GLSL_COMMON}

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float radial = smoothstep(1.0, 0.15, r);

  // Soft FBM cloud-wisp alpha modulation so every particle reads as delicate mist, never round dots!
  vec2 q = gl_PointCoord * 2.4 + vec2(vSeed * 9.7 + uTime * 0.05, vSeed * 5.3 - uTime * 0.08);
  float wisp = fbm4(q);
  float soft = radial * radial * smoothstep(0.24, 0.82, wisp);

  vec3 col = mix(vec3(1.18, 0.94, 0.72), vec3(0.98, 0.74, 0.54), vKind);
  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, soft * vAlpha);
}
`;

// TRUE DEPTH-SOFTENED VOLUMETRIC CLOUD BILLBOARDS (ZERO HARD INTERSECTION LINES!)
export const SOFT_CLOUD_VERT = /* glsl */ `
attribute vec4 aCloudData; // x=scaleX, y=scaleY, z=seed, w=opacity
attribute vec3 aCloudPos;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec2 vSeedOp;
varying float vViewZ;

void main() {
  vUv = uv;
  vSeedOp = aCloudData.zw;

  // Camera-facing soft volumetric billboard
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = aCloudPos + right * (position.x * aCloudData.x) + up * (position.y * aCloudData.y);

  vWorldPos = wp;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const SOFT_CLOUD_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uTime;
uniform vec3 uSunDir;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec2 vSeedOp;
varying float vViewZ;

${GLSL_COMMON}

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 0.0001);
}

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float r = length(centered);
  float radial = smoothstep(1.0, 0.12, r);

  float seed = vSeedOp.x;
  float baseOp = vSeedOp.y;

  // Organic drifting billowing cumulus cloud shape
  vec2 drift = vec2(uTime * 0.022, -uTime * 0.006);
  vec2 q = vUv * 2.6 + vec2(seed * 4.3, seed * 2.7) + drift;
  float n1 = fbm4(q);
  float n2 = fbm4(q * 2.1 + vec2(n1 * 0.9, -n1 * 0.6));
  float puff = smoothstep(0.26, 0.78, n1 * 0.55 + n2 * 0.45) * radial * radial;

  // Hardware Depth-Buffer Soft Particle Fade: ZERO hard cutting edge against rock walls!
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float rawDepth = texture2D(uDepthTex, screenUv).r;
  float sceneZ = linearizeDepth(rawDepth);
  float depthDelta = sceneZ - vViewZ;
  float softDepthFade = smoothstep(-1.5, 6.5, depthDelta);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float forward = pow(max(dot(-V, L), 0.0), 3.6);
  // Top-lit cloud puff shading (warm dawn amber tops, cool twilight-indigo undersides)
  float topLight = clamp(vUv.y * 0.75 + n2 * 0.4, 0.0, 1.0);
  vec3 shadowCol = vec3(0.095, 0.122, 0.185);
  vec3 creamCol  = vec3(0.86, 0.74, 0.66);
  vec3 goldEdge  = vec3(1.48, 0.80, 0.36);

  vec3 col = mix(shadowCol, creamCol, smoothstep(0.18, 0.85, topLight));
  col = mix(col, goldEdge, clamp(forward * 0.82 + smoothstep(0.58, 0.95, topLight) * 0.32, 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(col));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, clamp(puff * baseOp * softDepthFade, 0.0, 0.82));
}
`;
