// All custom GLSL shaders follow strict ANGLE D3D11 WebGL2 rules:
// - Single-return helper functions (prevents ANGLE warning X4000)
// - No isnan()/isinf(), no pow(negative, p), clamped exp()
// - Shared ACES Filmic tonemapping + linear->sRGB + post-sRGB IGN dither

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

float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float n0 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n0 * n0; p = rot * p * 2.12; a *= 0.5;
  float n1 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n1 * n1; p = rot * p * 2.11; a *= 0.5;
  float n2 = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
  v += a * n2 * n2; p = rot * p * 2.09; a *= 0.5;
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
  float elev = clamp(dir.y, -0.25, 1.0);
  vec3 L = normalize(uSunDir);

  // Rich Tonada por Ella dawn palette: deep crisp twilight-indigo upper sky -> warm rose -> golden sunrise horizon
  vec3 zenithCol   = vec3(0.016, 0.032, 0.072);
  vec3 upperSkyCol = vec3(0.052, 0.086, 0.160);
  vec3 midSkyCol   = vec3(0.165, 0.145, 0.185);
  vec3 roseBand    = vec3(0.460, 0.235, 0.165);
  vec3 dawnGold    = vec3(1.050, 0.500, 0.185);

  vec3 sky = mix(midSkyCol, upperSkyCol, smoothstep(0.05, 0.22, elev));
  sky = mix(sky, zenithCol, smoothstep(0.18, 0.52, elev));

  // Warm sunrise glow concentrated tightly along the horizon
  float horiz = 1.0 - smoothstep(-0.08, 0.20, abs(elev));
  float sunCos = max(dot(dir, L), 0.0);
  vec2 dirXZ = normalize(dir.xz + vec2(0.0001));
  vec2 sunXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dirXZ, sunXZ), 0.0), 2.0);

  sky = mix(sky, roseBand, horiz * (0.42 + 0.48 * azWarm));
  sky += dawnGold * pow(horiz, 1.4) * (0.20 + 0.80 * azWarm) * 0.72;

  // Sun Mie halo + crisp golden sunrise glow
  float mie = pow(sunCos, 10.0) * 0.55 + pow(sunCos, 54.0) * 1.15;
  float disc = smoothstep(0.9988, 0.9997, sunCos) * 2.4;
  sky += vec3(1.18, 0.60, 0.24) * mie;
  sky += vec3(1.65, 1.12, 0.62) * disc;

  // Sculptural dawn stratocumulus high clouds catching amber undersides
  float cloudMask = smoothstep(0.02, 0.14, elev) * (1.0 - smoothstep(0.28, 0.58, elev));
  vec2 cloudUV = dir.xz / max(dir.y + 0.15, 0.15) * 0.95 + vec2(uTime * 0.006, -uTime * 0.003);
  float cBase = fbm4(cloudUV * 1.5);
  float cDetail = fbm4(cloudUV * 3.2 + vec2(cBase * 1.1, -cBase * 0.6));
  float cloudShape = smoothstep(0.42, 0.76, cBase * 0.55 + cDetail * 0.45) * cloudMask;
  vec3 cloudDark = vec3(0.075, 0.095, 0.145);
  vec3 cloudLit  = vec3(1.18, 0.58, 0.25);
  vec3 cloudCol  = mix(cloudDark, cloudLit, clamp(0.18 + 0.82 * pow(sunCos, 1.8) * (0.5 + 0.5 * cDetail), 0.0, 1.0));
  sky = mix(sky, cloudCol, cloudShape * 0.68);

  // Seamless warm-slate mist sea below horizon (matches terrain horizon fog identically — zero dark band!)
  vec3 horizonSea = mix(vec3(0.155, 0.145, 0.175), vec3(0.54, 0.29, 0.17), 0.25 + 0.75 * azWarm);
  sky = mix(sky, horizonSea, smoothstep(0.02, -0.10, elev));

  vec3 col = linearToSrgb(acesFilm(sky));
  col += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const TERRAIN_VERT = /* glsl */ `
precision highp float;
uniform sampler2D uDemTex;
uniform float uDemSize;
uniform float uTerrainHeight;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vElev;

float unpackHeight(vec2 texelCoord) {
  vec2 uv = (clamp(texelCoord, vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  vec4 s = texture2D(uDemTex, uv);
  return (s.r * 255.0 + s.g) / 256.0;
}

float sampleHeightBilinear(vec2 uv) {
  vec2 p = clamp(uv, 0.0, 1.0) * (uDemSize - 1.0);
  vec2 i = floor(p);
  vec2 f = fract(p);
  float h00 = unpackHeight(i);
  float h10 = unpackHeight(i + vec2(1.0, 0.0));
  float h01 = unpackHeight(i + vec2(0.0, 1.0));
  float h11 = unpackHeight(i + vec2(1.0, 1.0));
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}

void main() {
  vUv = uv;
  float h = sampleHeightBilinear(uv);
  vElev = h;

  vec3 pos = position;
  pos.y += h * uTerrainHeight;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const TERRAIN_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uDemTex;
uniform float uDemSize;
uniform float uTerrainSize;
uniform float uTerrainHeight;
uniform vec3 uSunDir;
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vElev;

${GLSL_COMMON}

float unpackHeight(vec2 texelCoord) {
  vec2 uv = (clamp(texelCoord, vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  vec4 s = texture2D(uDemTex, uv);
  return (s.r * 255.0 + s.g) / 256.0;
}

float sampleHeightBilinear(vec2 uv) {
  vec2 p = clamp(uv, 0.0, 1.0) * (uDemSize - 1.0);
  vec2 i = floor(p);
  vec2 f = fract(p);
  float h00 = unpackHeight(i);
  float h10 = unpackHeight(i + vec2(1.0, 0.0));
  float h01 = unpackHeight(i + vec2(0.0, 1.0));
  float h11 = unpackHeight(i + vec2(1.0, 1.0));
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}

float sampleAO(vec2 uv) {
  vec2 p = clamp(uv, 0.0, 1.0) * (uDemSize - 1.0);
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 uv00 = (clamp(i, vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  vec2 uv10 = (clamp(i + vec2(1.0, 0.0), vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  vec2 uv01 = (clamp(i + vec2(0.0, 1.0), vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  vec2 uv11 = (clamp(i + vec2(1.0, 1.0), vec2(0.0), vec2(uDemSize - 1.0)) + 0.5) / uDemSize;
  float a00 = texture2D(uDemTex, uv00).b;
  float a10 = texture2D(uDemTex, uv10).b;
  float a01 = texture2D(uDemTex, uv01).b;
  float a11 = texture2D(uDemTex, uv11).b;
  return mix(mix(a00, a10, f.x), mix(a01, a11, f.x), f.y);
}

void main() {
  // High-res analytical normal from 16-bit Copernicus DEM
  float eps = 1.0 / uDemSize;
  float hL = sampleHeightBilinear(vUv - vec2(eps, 0.0)) * uTerrainHeight;
  float hR = sampleHeightBilinear(vUv + vec2(eps, 0.0)) * uTerrainHeight;
  float hD = sampleHeightBilinear(vUv - vec2(0.0, eps)) * uTerrainHeight;
  float hU = sampleHeightBilinear(vUv + vec2(0.0, eps)) * uTerrainHeight;

  float cell = uTerrainSize / uDemSize;
  vec3 N = normalize(vec3((hL - hR) / (2.0 * cell), 1.0, (hU - hD) / (2.0 * cell)));

  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float ao = sampleAO(vUv);

  // Sculpted Precambrian Roraima rock fracture (crisp craggy ledges + vertical columns, NOT soft stripes)
  float rockWarp = fbm4(vWorldPos.xz * 0.45) * 0.55;
  float cliffCoordX = (vWorldPos.x * 0.72 + vWorldPos.z * 0.69);
  float ledges = ridgedFbm(vec2(cliffCoordX * 0.65, vWorldPos.y * 2.8 + rockWarp));
  float microGrain = fbm4(vec2(cliffCoordX * 3.8, vWorldPos.y * 7.5));
  float vertFissures = ridgedFbm(vec2(cliffCoordX * 2.6, vWorldPos.y * 0.55));
  float waterStain = fbm4(vec2(cliffCoordX * 1.9 + 4.0, vWorldPos.y * 0.25));

  float cliffMask = smoothstep(0.11, 0.34, slope);

  // Crisp rocky normal perturbation on vertical faces & plateau crevices
  vec3 cliffBump = vec3(
    (vertFissures - 0.5) * 0.52 + (microGrain - 0.5) * 0.22,
    (ledges - 0.5) * 0.58 + (microGrain - 0.5) * 0.18,
    (vertFissures - 0.5) * 0.48 - (microGrain - 0.5) * 0.22
  );
  vec3 plateauBump = vec3(
    (fbm4(vWorldPos.xz * 2.6) - 0.5) * 0.26,
    0.0,
    (fbm4(vWorldPos.xz * 2.6 + vec2(7.1, 3.3)) - 0.5) * 0.26
  );
  N = normalize(N + cliffBump * cliffMask * 0.65 + plateauBump * (1.0 - cliffMask) * 0.45);

  // Authentic Auyan-tepuy material palette (deep moody shadow + blazing rust-ochre sunlit cliff)
  // 1. Deep lush Gran Sabana rainforest canopy in valley & canyon floor
  float canopyMacro = fbm4(vWorldPos.xz * 0.75);
  float canopyMicro = vnoise(vWorldPos.xz * 5.5);
  vec3 jungleCol = mix(vec3(0.016, 0.042, 0.022), vec3(0.042, 0.088, 0.036), canopyMacro * 0.7 + canopyMicro * 0.3);

  // 2. Chiseled Roraima quartzite cliffs (deep iron-rust, burnt sienna, warm terracotta, dark rain-stained basalt)
  vec3 deepRust   = vec3(0.24, 0.085, 0.045);
  vec3 ochreCliff = vec3(0.56, 0.215, 0.088);
  vec3 amberLedge = vec3(0.76, 0.345, 0.135);
  vec3 stainDark  = vec3(0.065, 0.048, 0.045);

  vec3 cliffCol = mix(deepRust, ochreCliff, clamp(ledges * 0.8 + microGrain * 0.35, 0.0, 1.0));
  cliffCol = mix(cliffCol, amberLedge, smoothstep(0.58, 0.88, ledges) * 0.65);
  // Characteristic dark mineral/cyanobacteria vertical streaking down sheer tepuy walls
  cliffCol = mix(cliffCol, stainDark, smoothstep(0.46, 0.74, waterStain) * 0.68);
  cliffCol *= 0.78 + 0.34 * vertFissures;

  // 3. Summit plateau (weathered dark black-algae quartzite + pockets of dark highland moss)
  float plateauMask = smoothstep(0.44, 0.64, vElev) * (1.0 - smoothstep(0.06, 0.24, slope));
  float summTex = fbm4(vWorldPos.xz * 1.35);
  vec3 summitCol = mix(vec3(0.048, 0.045, 0.046), vec3(0.088, 0.105, 0.056), smoothstep(0.38, 0.72, summTex));

  vec3 albedo = mix(jungleCol, cliffCol, cliffMask);
  albedo = mix(albedo, summitCol, plateauMask * 0.90);

  // Mossy talus apron hugging cliff bases
  float talusBand = smoothstep(0.08, 0.34, vElev) * (1.0 - smoothstep(0.32, 0.50, vElev)) * (1.0 - cliffMask);
  albedo = mix(albedo, vec3(0.028, 0.064, 0.028), talusBand * 0.65);

  // Dramatic low-angle Tonada por Ella dawn lighting
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotl = max(dot(N, L), 0.0);

  // Strong elevation horizon shadow: deep canyons stay in cool blue-emerald dawn shadow while upper cliffs ignite!
  float sunReach = smoothstep(0.18, 0.54, vElev + ndotl * 0.22);
  vec3 sunColor = vec3(2.85, 1.18, 0.42);
  vec3 direct = albedo * sunColor * pow(ndotl, 1.12) * sunReach * (0.28 + 0.72 * ao);

  // Cool twilight-indigo sky ambient in deep shadows (gives genuine cinematic contrast!)
  vec3 coolSky = vec3(0.040, 0.068, 0.118);
  vec3 warmBounce = vec3(0.145, 0.085, 0.065);
  float skyFacing = clamp(N.y * 0.6 + 0.4, 0.0, 1.0);
  vec3 ambient = albedo * mix(coolSky, warmBounce, smoothstep(-0.1, 0.75, dot(N, L)) * 0.45) * skyFacing * (0.24 + 0.76 * ao);

  // Subtle molten-amber grazing rim along sunlit cliff rims
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 rim = vec3(1.15, 0.48, 0.18) * fres * cliffMask * sunReach * 0.42;

  vec3 color = direct + ambient + rim;

  // Dense moody valley mist pooling inside Canon del Diablo & jungle floor
  float mistNoise = fbm4(vWorldPos.xz * 0.16 + vec2(uTime * 0.014, uTime * 0.006));
  float valleyMist = smoothstep(0.32, 0.01, vElev + (mistNoise - 0.5) * 0.14);
  float viewSun = pow(max(dot(-V, L), 0.0), 3.2);
  vec3 valleyMistCol = mix(vec3(0.055, 0.075, 0.110), vec3(0.58, 0.30, 0.16), 0.25 + 0.75 * viewSun);
  color = mix(color, valleyMistCol, valleyMist * 0.76);

  // Atmospheric aerial perspective matching Sky horizonSea identically (zero square plane seam!)
  float dist = length(cameraPosition - vWorldPos);
  float distFog = 1.0 - exp(clamp(-dist * 0.017, -20.0, 0.0));
  float radialFade = smoothstep(0.35, 0.48, length(vUv - 0.5));
  float fogAmt = clamp(max(distFog * 0.65, radialFade), 0.0, 1.0);
  vec2 viewXZ = normalize((-V).xz + vec2(0.0001));
  vec2 sunXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(viewXZ, sunXZ), 0.0), 2.0);
  vec3 fogCol = mix(vec3(0.155, 0.145, 0.175), vec3(0.54, 0.29, 0.17), 0.25 + 0.75 * azWarm);
  color = mix(color, fogCol, fogAmt);

  vec3 outCol = linearToSrgb(acesFilm(color));
  outCol += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(outCol, 1.0);
}
`;

export const CLOUD_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const CLOUD_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uSunDir;
uniform float uOpacity;
uniform float uSeed;
uniform float uScale;

varying vec2 vUv;
varying vec3 vWorldPos;

${GLSL_COMMON}

void main() {
  vec2 centered = vUv - 0.5;
  float radial = 1.0 - smoothstep(0.16, 0.48, length(centered));

  vec2 drift = vec2(uTime * 0.014, uTime * 0.006);
  vec2 p = vUv * uScale + drift + vec2(uSeed * 3.7, uSeed * 2.1);
  float n1 = fbm4(p);
  float n2 = fbm4(p * 2.2 + vec2(n1 * 0.95, -n1 * 0.65) - drift * 0.4);
  float wisp = smoothstep(0.34, 0.74, n1 * 0.45 + n2 * 0.55) * radial;

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float forwardScatter = pow(max(dot(-V, L), 0.0), 4.5);

  // Billowing white-gold dawn clouds with cool twilight-blue bases (matches Tonada por Ella 02:48!)
  vec3 shadowBase = vec3(0.075, 0.095, 0.145);
  vec3 crispTop   = vec3(0.72, 0.64, 0.60);
  vec3 goldenRim  = vec3(1.45, 0.78, 0.36);

  vec3 col = mix(shadowBase, crispTop, smoothstep(0.25, 0.78, n2));
  col = mix(col, goldenRim, clamp(forwardScatter * 0.85 + smoothstep(0.55, 0.90, n1) * 0.35, 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(col));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, wisp * uOpacity);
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

varying vec2 vUv;
varying vec3 vWorldPos;

${GLSL_COMMON}

void main() {
  float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
  // Tight concentrated stream at cliff lip fanning gracefully into windblown mist halfway down
  float spread = mix(0.22, 0.95, pow(1.0 - vUv.y, 0.85));
  float ribbon = smoothstep(1.0 - spread, 1.0, edge);
  float core = smoothstep(0.68, 0.98, edge) * smoothstep(0.15, 0.85, vUv.y);

  // Continuous downward falling water veil
  float flow1 = fbm4(vec2(vUv.x * 7.0, vUv.y * 5.5 + uTime * 1.35));
  float flow2 = vnoise(vec2(vUv.x * 16.0, vUv.y * 14.0 + uTime * 2.4));
  float streaks = smoothstep(0.18, 0.78, flow1 * 0.65 + flow2 * 0.35);

  float topMask = smoothstep(1.0, 0.84, vUv.y);
  float botMask = smoothstep(0.0, 0.32, vUv.y);
  float alpha = (ribbon * streaks * 0.76 + core * 0.44) * topMask * botMask;

  // Catch bright golden sunrise illumination on the falling mist plume
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float sunGlow = 0.5 + 0.5 * pow(max(dot(-V, L), 0.0), 2.2);
  vec3 mistCol = mix(vec3(0.82, 0.88, 0.96), vec3(1.55, 1.08, 0.66), 0.58 * sunGlow);

  vec3 srgb = linearToSrgb(acesFilm(mistCol));
  gl_FragColor = vec4(srgb, clamp(alpha, 0.0, 0.94));
}
`;

export const RAY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const RAY_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;

${GLSL_COMMON}

void main() {
  // Smooth zero fade at all 4 UV edges so quad boundaries are never visible from any orbit angle
  float edgeX = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
  float edgeY = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
  float beam = pow(max(sin(vUv.x * 10.5 + 0.6) * 0.5 + 0.5, 0.0), 2.8);
  float shimmer = 0.84 + 0.16 * sin(uTime * 0.22 + vUv.x * 3.5);
  float alpha = edgeX * edgeY * (0.28 + 0.72 * beam) * shimmer * 0.085;
  vec3 col = linearToSrgb(acesFilm(vec3(1.45, 0.82, 0.36)));
  gl_FragColor = vec4(col, alpha);
}
`;
