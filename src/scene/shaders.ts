// Direction C ("Topographic Monument") — Single-pass WebGL2 shaders for dahdor.dev.
// Architectural cartography & kinetic LiDAR sculpture of Auyan-tepuy & Salto Angel at golden dawn.
//
// Strict ANGLE D3D11 / WebGL2 guards:
//  - Single-return GLSL helpers only
//  - Zero isnan() / isinf()
//  - Zero pow(negative, p)
//  - Clamped exp() arguments
//  - Zero multi-octave fragment FBM noise (pure analytic math + fwidth anti-aliasing)
//  - Explicit ACES Filmic -> linearToSrgb -> post-sRGB IGN dither

const GLSL_COMMON = /* glsl */ `
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Lightweight 1-octave smooth value noise (shared by drifting sky clouds & silky waterfall filaments)
float vnoise1(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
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

// Exact shared 360-degree sunrise horizon color at elev=0 so sky, basin edge, and distant tepuys blend seamlessly
vec3 evalSkyHorizon(vec3 dir, vec3 sunDir) {
  vec2 dXZ = normalize(dir.xz + vec2(0.0001));
  vec2 sXZ = normalize(sunDir.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dXZ, sXZ), 0.0), 1.85);
  vec3 twilight   = vec3(0.0175, 0.0235, 0.0420);
  vec3 mutedRose  = vec3(0.2400, 0.0980, 0.1120);
  vec3 burntAmber = vec3(0.9200, 0.3400, 0.1080);
  vec3 dawnGold   = vec3(1.3200, 0.6200, 0.2100);
  vec3 col = mix(twilight, mutedRose, 0.24 + 0.56 * azWarm);
  col += burntAmber * (0.10 + 0.90 * azWarm) * 0.54;
  col += dawnGold * pow(azWarm, 1.55) * 0.44;
  return col;
}

// Shared winding Rio Churun outflow channel flowing out from Salto Angel's plunge pool across the basin
// Styled as crisp cartographic double-bank hairlines + delicate shimmering downstream core (matches Topographic Monument!)
float evalChurunRiverGlow(vec2 worldXZ, vec2 plungeXZ, float time) {
  float dz = worldXZ.y - plungeXZ.y;
  float forwardMask = smoothstep(0.6, 4.5, dz) * (1.0 - smoothstep(38.0, 88.0, dz));
  // Graceful S-meander curving away from the bottom-right HUD label toward open canyon foreground
  float centerX = plungeXZ.x - dz * 0.42 + sin(dz * 0.145) * 3.8 + sin(dz * 0.065 + 0.9) * 2.4;
  float halfW = 0.55 + smoothstep(0.0, 42.0, dz) * 1.15;
  float dist = abs(worldXZ.x - centerX);
  float fw = max(fwidth(dist), 0.02);
  // Crisp fwidth cartographic riverbank hairlines + subtle shimmering downstream current filaments
  float bankLine = 1.0 - smoothstep(0.0, 1.55, abs(dist - halfW) / max(fw, 0.045));
  float centerThread = 1.0 - smoothstep(0.0, 1.75, dist / max(fw * 1.3, 0.06));
  float currentPulse = 0.55 + 0.45 * sin(dz * 0.72 - time * 1.35 + sin(worldXZ.x * 0.9) * 1.2);
  float softFill = exp(clamp(-(dist * dist) / max(halfW * halfW * 0.75, 0.08), -20.0, 0.0)) * 0.24 * currentPulse;
  return (bankLine * 0.52 + centerThread * 0.28 * currentPulse + softFill) * forwardMask;
}

// Coherent moving dawn sun-breaks & cloud shadows drifting smoothly across the entire Gran Sabana in trade winds
float evalDawnCloudLight(vec2 worldXZ, float time) {
  vec2 wind = vec2(0.84, 0.54);
  vec2 perp = vec2(-0.54, 0.84);
  float along = dot(worldXZ, wind) * 0.0175 - time * 0.165;
  float across = dot(worldXZ, perp) * 0.0145 + time * 0.028;
  float w1 = vnoise1(vec2(along, across));
  float w2 = vnoise1(vec2(along * 2.15 + w1 * 0.8, across * 1.90 - time * 0.04));
  float sunBreak = smoothstep(0.24, 0.78, w1 * 0.64 + w2 * 0.36);
  return 0.62 + 0.64 * sunBreak;
}
`;

// ============================================================================
// 1. INTENTIONAL DEEP GRAPHIC DAWN SPACE (SKY DOME)
// ============================================================================
export const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vWorldDir;

${GLSL_COMMON}

float evalStarField(vec3 dir, float scale, float threshold, float time) {
  // Cube-projected zenith coordinates prevent polar pinching directly overhead
  vec2 uv = dir.xz / max(abs(dir.y) + 0.35, 0.35);
  vec2 gv = uv * scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float h = hash21(id);
  float present = step(threshold, h);
  vec2 jitter = (vec2(hash21(id + 17.3), hash21(id + 43.1)) - 0.5) * 0.62;
  float d = length(f - jitter);
  float twinkle = 0.72 + 0.28 * sin(time * (0.85 + fract(h * 19.7) * 1.6) + h * 62.8318);
  float core = smoothstep(0.11, 0.012, d);
  return present * core * twinkle;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 L = normalize(uSunDir);
  float elev = clamp(dir.y, -0.45, 1.0);

  // Deep ink-indigo zenith (#0A0D16 post-ACES) warming gently into muted-rose & burnt-amber sunrise horizon
  vec3 inkZenith  = vec3(0.0085, 0.0110, 0.0195);
  vec3 twilight   = vec3(0.0175, 0.0235, 0.0420);
  vec3 mutedRose  = vec3(0.2400, 0.0980, 0.1120);
  vec3 burntAmber = vec3(0.9200, 0.3400, 0.1080);
  vec3 dawnGold   = vec3(1.3200, 0.6200, 0.2100);

  vec2 dXZ = normalize(dir.xz + vec2(0.0001));
  vec2 sXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dXZ, sXZ), 0.0), 1.85);
  float sunCos = max(dot(dir, L), 0.0);

  vec3 sky = mix(twilight, inkZenith, smoothstep(0.07, 0.52, elev));

  // Luminous burnt-amber & muted-rose sunrise horizon glow wrapping deliberately around 360 degrees
  float horizBand = 1.0 - smoothstep(-0.01, 0.34, max(elev, -0.01));
  float lowBand = 1.0 - smoothstep(-0.01, 0.13, max(elev, -0.01));
  sky = mix(sky, mutedRose, horizBand * (0.24 + 0.56 * azWarm));
  sky += burntAmber * pow(max(horizBand, 0.0), 1.80) * (0.10 + 0.90 * azWarm) * 0.54;
  sky += dawnGold * pow(max(lowBand, 0.0), 2.0) * pow(azWarm, 1.55) * 0.44;

  // Restrained architectural solar scattering halo peeking low in the east
  float mie = pow(sunCos, 8.0) * 0.24 + pow(sunCos, 38.0) * 0.52;
  float softDisc = smoothstep(0.9975, 0.9996, sunCos) * 0.90;
  sky += vec3(1.15, 0.56, 0.22) * mie * smoothstep(-0.05, 0.06, elev);
  sky += vec3(1.55, 1.02, 0.56) * softDisc * smoothstep(-0.02, 0.04, elev);

  // Subtle diagonal pre-dawn twilight band & crisp multi-tier stars on the dark northwest side
  float bandAxis = abs(dir.x * 0.52 - dir.z * 0.46 + (elev - 0.26) * 0.72);
  float twilightBand = exp(clamp(-bandAxis * bandAxis * 12.0, -20.0, 0.0))
    * smoothstep(0.04, 0.22, elev) * (1.0 - azWarm * 0.85);
  float bandTex = 0.65 + 0.35 * vnoise1(dir.xz * 3.8 + vec2(1.4, -2.1));
  sky += vec3(0.022, 0.028, 0.052) * twilightBand * bandTex;

  // Living 2-layer drifting Gran Sabana trade-wind dawn cloud deck (analytic curved-dome projection!)
  vec2 windDir = vec2(0.84, 0.54);
  vec2 windPerp = vec2(-0.54, 0.84);
  float aboveH = smoothstep(-0.005, 0.028, elev);

  // Layer A: High windswept cirrus & altocumulus wisps broken into natural trade-wind filaments across 360 deg
  vec2 highUV = dir.xz / (max(elev, 0.0) + 0.165);
  float hAlong = dot(highUV, windDir) - uTime * 0.095;
  float hAcross = dot(highUV, windPerp);
  float hWarp = vnoise1(vec2(hAlong * 0.24, hAcross * 0.44) + vec2(3.1, 1.7));
  float hRaw1 = vnoise1(vec2(hAlong * 0.38 + hWarp * 1.25, hAcross * 0.92 - hWarp * 0.72));
  float hRaw2 = vnoise1(vec2(hAlong * 1.12 - hRaw1 * 1.35, hAcross * 2.35 + hWarp * 0.90 + uTime * 0.022));
  float hRaw3 = vnoise1(vec2(hAlong * 2.25 + hRaw2 * 0.85, hAcross * 4.40 - uTime * 0.030));
  float cirrusShape = hRaw1 * 0.48 + hRaw2 * 0.34 + hRaw3 * 0.18;
  float cirrusDensity = smoothstep(0.46, 0.82, cirrusShape)
    * smoothstep(0.016, 0.105, elev)
    * (1.0 - smoothstep(0.44, 0.78, elev));

  // Sun-underside lighting on cirrus: molten apricot-gold near sunrise, dusty rose-violet on twilight side
  float cirrusLit = clamp(azWarm * 0.70 + pow(sunCos, 3.8) * 0.62 + (1.0 - smoothstep(0.04, 0.28, elev)) * 0.18, 0.0, 1.0);
  vec3 cirrusDark = vec3(0.072, 0.056, 0.098);
  vec3 cirrusRose = vec3(0.460, 0.195, 0.215);
  vec3 cirrusGold = vec3(1.480, 0.790, 0.370);
  vec3 cirrusCol = mix(cirrusDark, cirrusRose, smoothstep(0.06, 0.56, cirrusLit));
  cirrusCol = mix(cirrusCol, cirrusGold, smoothstep(0.46, 1.0, cirrusLit));

  // Layer B: Low backlit Gran Sabana horizon cloud strata hovering above distant mesas
  vec2 lowUV = dir.xz / (max(elev, 0.0) + 0.095);
  float lAlong = dot(lowUV, windDir) - uTime * 0.052;
  float lAcross = dot(lowUV, windPerp);
  float lWarp = vnoise1(vec2(lAlong * 0.18, lAcross * 0.38) + vec2(8.4, 5.2));
  float lRaw1 = vnoise1(vec2(lAlong * 0.30 + lWarp * 0.95, lAcross * 0.82));
  float lRaw2 = vnoise1(vec2(lAlong * 0.88 - lWarp * 0.65, lAcross * 1.95));
  float lRaw = lRaw1 * 0.68 + lRaw2 * 0.32;
  float bankCore = smoothstep(0.47, 0.79, lRaw)
    * smoothstep(0.010, 0.054, elev)
    * (1.0 - smoothstep(0.145, 0.285, elev));
  float bankRim = smoothstep(0.42, 0.62, lRaw) * (1.0 - smoothstep(0.58, 0.78, lRaw))
    * (1.0 - smoothstep(0.03, 0.19, elev)) * aboveH;

  vec3 bankBelly = mix(vec3(0.036, 0.034, 0.062), vec3(0.360, 0.160, 0.142), azWarm * 0.82);
  vec3 bankSilver = mix(vec3(0.380, 0.175, 0.195), vec3(1.560, 0.880, 0.400), clamp(azWarm * 0.84 + pow(sunCos, 4.5) * 0.62, 0.0, 1.0));

  // Pinpoint dawn stars on twilight side — naturally occluded wherever drifting clouds pass in front!
  float cloudOcc = clamp(cirrusDensity * 0.82 + bankCore * 0.92, 0.0, 1.0);
  float starMask = smoothstep(0.055, 0.24, elev) * (1.0 - azWarm * 0.86) * (1.0 - cloudOcc);
  float s0 = evalStarField(dir, 26.0, 0.990, uTime * 0.6 + 1.3) * 1.15;
  float s1 = evalStarField(dir, 52.0, 0.985, uTime);
  float s2 = evalStarField(dir, 88.0, 0.991, uTime * 0.7 + 4.1) * 0.72;
  vec3 starCol = mix(vec3(0.66, 0.80, 1.05), vec3(1.12, 0.92, 0.72), hash21(floor(dir.xz * 70.0)));
  sky += starCol * (s0 + s1 + s2) * starMask * 0.95;

  // Composite living cloud layers smoothly into the dawn vault
  sky = mix(sky, cirrusCol, cirrusDensity * 0.52 * aboveH);
  sky = mix(sky, bankBelly, bankCore * 0.48);
  sky += bankSilver * (bankRim * (0.22 + 0.54 * azWarm) + cirrusDensity * pow(sunCos, 6.5) * 0.32);

  // Soft misty crepuscular dawn sunbeams fanning organically upward from behind the eastern tepuys
  vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), L) + vec3(0.0001, 0.0, 0.0));
  vec3 sunUp = cross(L, sunRight);
  float rayAng = atan(dot(dir, sunUp), dot(dir, sunRight));
  float shaft1 = 0.5 + 0.5 * sin(rayAng * 6.5 + uTime * 0.14);
  float shaft2 = 0.5 + 0.5 * sin(rayAng * 12.0 - uTime * 0.095 + 1.3);
  float shafts = pow(clamp(shaft1 * 0.62 + shaft2 * 0.38, 0.0, 1.0), 1.65)
    * pow(sunCos, 2.2)
    * (1.0 - cirrusDensity * 0.45)
    * smoothstep(0.0, 0.065, elev)
    * (1.0 - smoothstep(0.22, 0.48, elev));
  sky += vec3(1.12, 0.58, 0.24) * shafts * 0.16;

  // Seamless 360-degree distant Gran Sabana cordillera & flat-topped Pakaraima tepuy silhouettes on the far horizon!
  // Sampled on unit circle dXZ so there is ZERO atan seam anywhere around 360 degrees.
  float ridgeFarN = vnoise1(dXZ * 4.8 + vec2(2.3, -1.7)) * 0.60 + vnoise1(dXZ * 11.8 - vec2(4.1, 3.2)) * 0.40;
  float hCordillera = 0.005 + ridgeFarN * 0.038;
  float cordMask = 1.0 - smoothstep(hCordillera - 0.0045, hCordillera + 0.0045, elev);

  float mesaRaw = vnoise1(dXZ * 3.4 + vec2(7.8, 2.4)) * 0.66 + vnoise1(dXZ * 8.6 + vec2(-3.5, 5.1)) * 0.34;
  // Flat-topped mesa quantization so distant horizon reads unmistakably as Venezuela's tepuy country!
  float mesaStep = smoothstep(0.51, 0.59, mesaRaw);
  float hDistantTepuy = 0.003 + mesaStep * (0.032 + 0.020 * vnoise1(dXZ * 5.6 + vec2(1.1, 6.2)));
  float mesaMask = 1.0 - smoothstep(hDistantTepuy - 0.003, hDistantTepuy + 0.003, elev);
  float mesaRim = smoothstep(hDistantTepuy - 0.0055, hDistantTepuy - 0.0006, elev) * mesaMask * mesaStep;

  vec3 exactHorizon = evalSkyHorizon(dir, L);
  vec3 cordCol = mix(exactHorizon * 0.56, vec3(0.042, 0.036, 0.056), 0.40 - azWarm * 0.18);
  vec3 mesaCol = mix(exactHorizon * 0.42, vec3(0.028, 0.026, 0.042), 0.52 - azWarm * 0.20);
  vec3 mesaRimGold = mix(vec3(0.32, 0.16, 0.18), vec3(1.42, 0.74, 0.30), azWarm);

  float aboveGround = smoothstep(-0.025, 0.004, elev);
  // Subtle low-elevation atmospheric veil melting the base of the distant ranges smoothly into the Gran Sabana haze
  float baseMist = 1.0 - smoothstep(0.0, 0.022, elev);
  sky = mix(sky, mix(cordCol, exactHorizon * 0.78, baseMist * 0.55), cordMask * aboveGround * 0.56);
  sky = mix(sky, mix(mesaCol, exactHorizon * 0.72, baseMist * 0.45), mesaMask * aboveGround * 0.68);
  sky += mesaRimGold * mesaRim * aboveGround * (0.14 + 0.46 * azWarm);

  // Seamless lower hemisphere transition matching evalSkyHorizon identically
  sky = mix(sky, mix(exactHorizon, inkZenith, smoothstep(0.0, -0.24, elev)), smoothstep(0.004, -0.045, elev));

  vec3 srgb = linearToSrgb(acesFilm(sky));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

// ============================================================================
// 2. MONOLITHIC OBSIDIAN CONTOUR SCULPTURE (AUYAN-TEPUY)
// ============================================================================
export const TEPUY_VERT = /* glsl */ `
attribute vec3 aMeta; // x = rimDist, y = ridgeSalience, z = fallsGlowProx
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
uniform float uDatumY;
uniform float uPulseYs[6];
uniform float uPulseStrs[6];
uniform vec3 uPlungePos;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vMeta;

${GLSL_COMMON}

float evalPulseTrail(float wy, float py, float str) {
  float d = wy - py;
  return exp(clamp(-abs(d) * (d < 0.0 ? 0.72 : 2.9), -20.0, 0.0)) * str;
}

float evalPulseHairline(float wy, float py, float str, float fw) {
  float d = abs(wy - py);
  return (1.0 - smoothstep(0.0, 2.3, d / max(fw, 0.042))) * str;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float camDist = length(cameraPosition - vWorldPos);

  float rimDist = vMeta.x;
  float ridge = vMeta.y;
  float fallsProx = vMeta.z;

  float ndotl = max(dot(N, L), 0.0);
  float ndotv = max(dot(N, V), 0.0);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float cliffMask = smoothstep(0.18, 0.56, slope) * smoothstep(2.2, 7.2, vWorldPos.y);
  float corniceMask = 1.0 - smoothstep(0.0, 1.05, abs(rimDist));

  // 1. Sleek dark matte obsidian volume (#0D0F15) — velvety dark so luminous contours pop!
  vec3 obsidianCore   = vec3(0.0095, 0.0112, 0.0178);
  vec3 obsidianShadow = vec3(0.0145, 0.0180, 0.0285);
  vec3 obsidianWarm   = vec3(0.0360, 0.0225, 0.0175);

  // Living dawn cloud-shadow & golden sun-break drift gliding across Auyan-tepuy's cliff contours!
  float dawnCloudLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  float elevSun = smoothstep(2.0, 13.5, vWorldPos.y + ndotl * 4.5);
  float sunFace = clamp(smoothstep(-0.18, 0.68, dot(N, L)) * elevSun * dawnCloudLight, 0.0, 1.0);

  vec3 body = mix(obsidianCore, obsidianShadow, clamp(N.y * 0.35 + ridge * 0.28, 0.0, 1.0));
  body = mix(body, obsidianWarm, sunFace * (0.44 + 0.38 * cliffMask));

  // Restrained architectural Fresnel silhouette edge
  float fres = pow(max(1.0 - ndotv, 0.0), 4.2);
  vec3 rimTint = mix(vec3(0.045, 0.062, 0.098), vec3(0.28, 0.135, 0.058), sunFace);
  body += rimTint * fres * (0.20 + 0.30 * cliffMask);

  // 2. Razor-sharp luminous fwidth topographic elevation contours (major + minor)
  float minorCoord = vWorldPos.y / 0.48;
  float minorFw = max(fwidth(minorCoord), 0.0001);
  float minorDist = abs(fract(minorCoord - 0.5) - 0.5) / minorFw;
  float minorLine = 1.0 - smoothstep(0.0, 1.22, minorDist);

  float majorCoord = vWorldPos.y / 2.40;
  float majorFw = max(fwidth(majorCoord), 0.0001);
  float majorDist = abs(fract(majorCoord - 0.5) - 0.5) / majorFw;
  float majorLine = 1.0 - smoothstep(0.0, 1.65, majorDist);

  float minorFade = 1.0 - smoothstep(46.0, 96.0, camDist);
  float radialFromMonument = length(vWorldPos.xz - vec2(-2.0, -11.0));
  // Smoothly quiet ultra-fine cliff minor lines at the outer flat valley collar (r -> 50) to match BASIN_FRAG seamlessly
  float collarFade = 1.0 - smoothstep(41.0, 49.5, radialFromMonument) * (1.0 - cliffMask);
  float baseQuiet = smoothstep(0.15, 1.6, vWorldPos.y);
  float minorAmt = minorLine * minorFade * collarFade * (0.26 + 0.34 * cliffMask + 0.14 * corniceMask) * baseQuiet;
  float majorAmt = majorLine * (0.64 + 0.44 * cliffMask + 0.24 * corniceMask) * smoothstep(0.08, 0.9, vWorldPos.y);

  vec3 coolSteelMinor = vec3(0.115, 0.162, 0.258);
  vec3 coolSteelMajor = vec3(0.250, 0.338, 0.495);
  vec3 warmGoldMinor  = vec3(0.660, 0.315, 0.105);
  vec3 warmGoldMajor  = vec3(1.180, 0.575, 0.185);

  vec3 minorCol = mix(coolSteelMinor, warmGoldMinor, sunFace);
  vec3 majorCol = mix(coolSteelMajor, warmGoldMajor, sunFace);

  float lightBreath = 0.84 + 0.26 * dawnCloudLight;
  vec3 fallsTint = vec3(1.05, 0.62, 0.26) * fallsProx * 0.34;
  vec3 contourGlow = (minorCol * minorAmt + majorCol * majorAmt) * lightBreath + fallsTint * (minorAmt * 0.45 + majorAmt * 0.85 + 0.05);

  // Expanding luminous concentric water ripples + winding Rio Churun outflow on the canyon floor!
  float plungeR = length(vWorldPos.xz - uPlungePos.xz);
  float flatFloor = smoothstep(0.35, 0.88, N.y) * (1.0 - smoothstep(10.0, 14.5, vWorldPos.y));
  float plungeFlat = flatFloor * smoothstep(10.0, 0.5, plungeR);
  float ripPhase = plungeR * 0.58 - uTime * 0.52;
  float ripFw = max(fwidth(ripPhase), 0.002);
  float ripRing = 1.0 - smoothstep(0.0, 1.8, abs(fract(ripPhase) - 0.5) / ripFw);
  float plungeGlow = exp(clamp(-plungeR * 0.34, -20.0, 0.0)) * 0.28;
  float churunOutflow = evalChurunRiverGlow(vWorldPos.xz, uPlungePos.xz, uTime) * flatFloor;
  vec3 plungeAccent =
    vec3(1.25, 0.86, 0.46) * (ripRing * 0.38 + plungeGlow) * plungeFlat +
    vec3(1.08, 0.70, 0.38) * churunOutflow * 0.34;

  // 3. Signature dahdor Lacquer Crimson (#C8102E) interactive elevation datum sweep + recenter pulse
  vec3 crimsonCore = vec3(1.28, 0.020, 0.055);
  vec3 crimsonHalo = vec3(0.72, 0.014, 0.038);

  float dCursor = abs(vWorldPos.y - uDatumY);
  float cursorBand = exp(clamp(-dCursor * 2.1, -20.0, 0.0));
  float cursorFw = max(fwidth(vWorldPos.y), 0.002);
  float cursorHairline = 1.0 - smoothstep(0.0, 1.85, dCursor / max(cursorFw, 0.030));
  float cursorVisible = smoothstep(0.8, 2.5, vWorldPos.y);

  float pulseTrailSum = 0.0;
  float pulseHairSum = 0.0;
  for (int i = 0; i < 6; i++) {
    pulseTrailSum += evalPulseTrail(vWorldPos.y, uPulseYs[i], uPulseStrs[i]);
    pulseHairSum += evalPulseHairline(vWorldPos.y, uPulseYs[i], uPulseStrs[i], cursorFw);
  }
  float pulseTrail = clamp(pulseTrailSum, 0.0, 1.35);
  float pulseHairline = clamp(pulseHairSum, 0.0, 1.35);

  float contourBoost = clamp(minorLine * 0.75 + majorLine * 1.15, 0.0, 1.25);
  vec3 crimsonAccent =
    crimsonCore * (cursorHairline * 0.38 * cursorVisible + pulseHairline * 1.02) +
    crimsonHalo * (cursorBand * (0.12 + 0.52 * contourBoost) * cursorVisible +
                   pulseTrail * (0.16 + 0.92 * contourBoost));

  vec3 color = body + contourGlow + plungeAccent + crimsonAccent;

  // 4. Seamless atmospheric perspective matching BASIN_FRAG identically (zero circular plate seam!)
  float distFog = 1.0 - exp(clamp(-max(camDist - 62.0, 0.0) * 0.0068, -20.0, 0.0));
  color = mix(color, evalSkyHorizon(-V, L) * 0.45, clamp(distFog * 0.42, 0.0, 0.62));

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

// ============================================================================
// 3. CONTINUOUS 360-DEGREE GRAN SABANA TOPOGRAPHIC VALLEYS & 6 SISTER TEPUYS
// ============================================================================
export const BASIN_VERT = /* glsl */ `
attribute vec2 aBasin; // x = radialDist, y = tepuyMask
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vBasin;

void main() {
  vBasin = aBasin;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BASIN_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
uniform vec3 uPlungePos;
uniform float uPulseProgs[6];
uniform float uPulseStrs[6];

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vBasin;

${GLSL_COMMON}

float evalRipple(float r, float prog, float str) {
  float rippleR = 38.0 + prog * 130.0;
  return exp(clamp(-abs(r - rippleR) * 0.13, -20.0, 0.0)) * str;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float camDist = length(cameraPosition - vWorldPos);
  float r = vBasin.x;
  float tepuyMask = vBasin.y;

  vec2 dXZ = normalize(vec2(vWorldPos.x + 2.0, vWorldPos.z + 11.0) + vec2(0.0001));
  vec2 sXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dXZ, sXZ), 0.0), 1.85);

  // Living dawn cloud-shadows & sun-breaks gliding continuously across all 360-deg valleys & sister tepuys!
  float dawnCloudLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  float ndotl = max(dot(N, L), 0.0);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float sunFace = clamp(smoothstep(-0.15, 0.65, dot(N, L)) * smoothstep(0.6, 8.5, vWorldPos.y + ndotl * 3.5) * dawnCloudLight, 0.0, 1.0);

  // 1. Sleek obsidian-indigo valley & sister-tepuy volume (matches Auyan-tepuy identically!)
  vec3 valleyDark  = vec3(0.0088, 0.0110, 0.0185);
  vec3 ridgeSlate  = vec3(0.0165, 0.0215, 0.0350);
  vec3 ridgeWarm   = vec3(0.0440, 0.0255, 0.0185);

  vec3 body = mix(valleyDark, ridgeSlate, clamp(smoothstep(1.0, 8.0, vWorldPos.y) * 0.55 + slope * 0.45, 0.0, 1.0));
  body = mix(body, ridgeWarm, sunFace * (0.38 + 0.42 * tepuyMask + 0.25 * slope));

  // 2. REAL 3D TOPOGRAPHIC ELEVATION CONTOURS across all rolling Gran Sabana valleys & 6 sister tepuys!
  // Uses exact same elevation interval family as Auyan-tepuy (zero sterile radar bullseye!)
  float minorCoord = vWorldPos.y / 0.80;
  float minorFw = max(fwidth(minorCoord), 0.0001);
  float minorLine = 1.0 - smoothstep(0.0, 1.32, abs(fract(minorCoord - 0.5) - 0.5) / minorFw);

  float majorCoord = vWorldPos.y / 2.40;
  float majorFw = max(fwidth(majorCoord), 0.0001);
  float majorLine = 1.0 - smoothstep(0.0, 1.65, abs(fract(majorCoord - 0.5) - 0.5) / majorFw);

  // Animated trade-wind mist currents drifting lazily across the 360-degree valley contours
  float w1 = sin(dot(vWorldPos.xz, vec2(0.034, 0.020)) - uTime * 0.22);
  float w2 = sin(dot(vWorldPos.xz, vec2(-0.020, 0.032)) + uTime * 0.15);
  float w3 = sin(dot(vWorldPos.xz, vec2(0.048, -0.038)) - uTime * 0.28 + w1 * 1.15);
  float mistCurrent = smoothstep(-0.20, 0.90, w1 * 0.45 + w2 * 0.35 + w3 * 0.20);

  float minorDistFade = 1.0 - smoothstep(105.0, 196.0, camDist);
  float contourVis = smoothstep(0.18, 1.3, vWorldPos.y) * (1.0 - smoothstep(162.0, 198.0, r));
  float cliffBoost = smoothstep(0.18, 0.62, slope) * (0.45 + 0.55 * tepuyMask);

  vec3 coolMinor = vec3(0.105, 0.152, 0.245);
  vec3 coolMajor = vec3(0.235, 0.325, 0.475);
  vec3 warmMinor = vec3(0.580, 0.280, 0.105);
  vec3 warmMajor = vec3(1.060, 0.520, 0.180);

  vec3 cMinor = mix(coolMinor, warmMinor, clamp(sunFace * 0.78 + azWarm * 0.25 + mistCurrent * 0.14, 0.0, 1.0));
  vec3 cMajor = mix(coolMajor, warmMajor, clamp(sunFace * 0.78 + azWarm * 0.28 + mistCurrent * 0.12, 0.0, 1.0));

  float breath = (0.76 + 0.36 * mistCurrent) * (0.78 + 0.38 * dawnCloudLight);
  vec3 topoLines =
    (cMinor * minorLine * minorDistFade * (0.24 + 0.34 * cliffBoost) +
     cMajor * majorLine * (0.58 + 0.46 * cliffBoost)) * contourVis * breath;

  // Delicate whisper-quiet cartographic bearing ticks far out on the horizon (barely visible framing)
  float ang = atan(vWorldPos.z + 11.0, vWorldPos.x + 2.0);
  float rayCoord = ang * (6.0 / 3.14159265);
  float rayLine = 1.0 - smoothstep(0.0, 1.25, abs(fract(rayCoord - 0.5) - 0.5) / max(fwidth(rayCoord), 0.0001));
  float rayFade = smoothstep(65.0, 110.0, r) * (1.0 - smoothstep(155.0, 190.0, r)) * (1.0 - tepuyMask);
  vec3 rayCol = mix(vec3(0.10, 0.14, 0.22), vec3(0.42, 0.22, 0.12), azWarm * 0.7) * rayLine * 0.045 * rayFade;

  // 3. Winding cartographic Rio Churun outflow continuing smoothly through the carved valley
  float basinRiver = evalChurunRiverGlow(vWorldPos.xz, uPlungePos.xz, uTime) * (1.0 - tepuyMask) * smoothstep(32.0, 44.0, r);
  vec3 riverCol = vec3(1.12, 0.72, 0.38) * basinRiver * 0.36;

  // 4. Outward Lacquer Crimson (#C8102E) radial wave sweeping across ALL real valleys & sister tepuys!
  float rippleSum = 0.0;
  for (int i = 0; i < 6; i++) {
    rippleSum += evalRipple(r, uPulseProgs[i], uPulseStrs[i]);
  }
  float rippleBand = clamp(rippleSum, 0.0, 1.35) * (1.0 - smoothstep(155.0, 190.0, r));
  vec3 crimsonRipple = vec3(1.12, 0.022, 0.055) * rippleBand * (0.10 + 0.92 * max(minorLine * minorDistFade, majorLine));

  // 5. Organic low-lying dawn mist pooling naturally in the deep valley troughs (peaks & mesas pierce cleanly!)
  vec3 skyHorizonCol = evalSkyHorizon(viewDir, L);
  float troughMist = exp(clamp(-vWorldPos.y * 0.36, -20.0, 0.0)) * (0.28 + 0.72 * mistCurrent) * smoothstep(36.0, 72.0, r);
  vec3 color = body + topoLines + rayCol + riverCol + crimsonRipple;
  color = mix(color, skyHorizonCol * 0.34, clamp(troughMist * 0.42, 0.0, 0.45));

  // 6. Seamless atmospheric perspective blending distant ridges & horizon edge into exact SKY_FRAG dawn glow
  float horizonFade = smoothstep(118.0, 202.0, r);
  float distFog = 1.0 - exp(clamp(-max(camDist - 62.0, 0.0) * 0.0068, -20.0, 0.0));
  float totalFog = clamp(max(pow(horizonFade, 1.45), distFog * mix(0.55, 0.36, tepuyMask)), 0.0, 1.0);
  color = mix(color, skyHorizonCol, totalFog);

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

// ============================================================================
// 4. GPU LIDAR SCULPTURE PARTICLE CLOUD (~12,000 FINE SUB-PIXEL POINTS)
// ============================================================================
export const LIDAR_VERT = /* glsl */ `
attribute vec4 aLidar; // x = sunFactor, y = kind, z = phase, w = size
uniform float uTime;
uniform float uPixelRatio;
uniform float uDatumY;
uniform float uPulseYs[6];
uniform float uPulseStrs[6];

varying float vSunFactor;
varying float vCrimson;
varying float vAlpha;

void main() {
  float sunFactor = aLidar.x;
  float kind = aLidar.y;
  float phase = aLidar.z;
  float baseSize = aLidar.w;

  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;

  // React smoothly to both the cursor datum and up to 6 overlapping crimson recenter waves
  float cursorNear = exp(clamp(-abs(wp.y - uDatumY) * 1.75, -20.0, 0.0)) * 0.55;
  float pulseNearSum = 0.0;
  for (int i = 0; i < 6; i++) {
    pulseNearSum += exp(clamp(-abs(wp.y - uPulseYs[i]) * 0.95, -20.0, 0.0)) * uPulseStrs[i];
  }
  float crimson = clamp(cursorNear + pulseNearSum * 1.15, 0.0, 1.0);

  float shimmer = 0.78 + 0.22 * sin(uTime * (1.2 + phase * 1.4) + phase * 62.8318);
  float kindAlpha = kind < 0.5 ? 0.92 : (kind < 1.5 ? 0.78 : (kind < 2.5 ? 0.84 : 0.48));

  vSunFactor = sunFactor;
  vCrimson = crimson;
  vAlpha = clamp(kindAlpha * shimmer + crimson * 0.35, 0.0, 1.0);

  float dist = max(-mv.z, 1.0);
  float ptSize = (baseSize + crimson * 0.45) * uPixelRatio * (58.0 / dist);
  gl_PointSize = clamp(ptSize, 1.2, 4.0);
}
`;

export const LIDAR_FRAG = /* glsl */ `
precision highp float;
varying float vSunFactor;
varying float vCrimson;
varying float vAlpha;

${GLSL_COMMON}

void main() {
  float r = length(gl_PointCoord - vec2(0.5));
  float disc = smoothstep(0.5, 0.06, r);

  vec3 coolLidar = vec3(0.30, 0.42, 0.62);
  vec3 goldLidar = vec3(1.38, 0.78, 0.30);
  vec3 crimsonLidar = vec3(1.65, 0.030, 0.072);

  vec3 col = mix(coolLidar, goldLidar, vSunFactor);
  col = mix(col, crimsonLidar, vCrimson);

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, disc * vAlpha * 0.84);
}
`;

// ============================================================================
// 5. CONTINUOUS CONNECTED SUMMIT RIVER + SILKY SALTO ANGEL VEIL (1 DRAW CALL)
// ============================================================================
export const WATERFALL_RIBBON_VERT = /* glsl */ `
attribute float aLayer; // 0 = continuous summit river + primary silk plunge, 1 = outer gossamer veil
varying vec2 vUv;       // x = cross-stream (0..1), y = path coord s (-1 summit -> 0 lip -> +1 base)
varying vec3 vWorldPos;
varying float vLayer;

void main() {
  vUv = uv;
  vLayer = aLayer;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATERFALL_RIBBON_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uDatumY;
uniform float uPulseYs[6];
uniform float uPulseStrs[6];

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vLayer;

${GLSL_COMMON}

void main() {
  float s = vUv.y; // -1..0 on summit plateau, 0 at physical rock lip, 0..+1 free-fall down to plunge pool
  float fallT = clamp(s, 0.0, 1.0);
  float streamMask = 1.0 - smoothstep(-0.08, 0.04, s);

  // Subtle organic wind ripple swaying the lower half of the waterfall veil
  float sway = sin(fallT * 5.2 - uTime * 1.45 + vLayer * 2.1) * 0.065 * fallT * fallT;
  float uShift = clamp(vUv.x + sway, 0.0, 1.0);
  float edge = 1.0 - abs(uShift * 2.0 - 1.0);
  float crossMask = smoothstep(0.04, 0.78, edge);

  // Flowing silky braided filaments (analytic harmonics + 2 lightweight noise taps — ultra fast & silky!)
  float flowCoord = s * 7.5 - uTime * (1.85 - vLayer * 0.35);
  float n1 = vnoise1(vec2(uShift * 9.5 + vLayer * 3.7, flowCoord));
  float n2 = vnoise1(vec2(uShift * 21.0 - vLayer * 2.3, flowCoord * 1.75 - uTime * 0.6));
  float braid = 0.5 + 0.5 * sin(uShift * 26.0 + n1 * 4.2 + vLayer * 1.9);
  float fineFilaments = smoothstep(0.18, 0.86, n1 * 0.50 + n2 * 0.32 + braid * 0.18);

  // Summit river flows smoothly and fades softly at its far upstream source (s -> -1)
  float sourceFade = smoothstep(-1.0, -0.32, s);
  float streamPattern = (0.45 + 0.55 * smoothstep(0.22, 0.80, n1 * 0.65 + n2 * 0.35)) * sourceFade;

  // Bright luminous crest right as water pours tangentially over the physical rock brink (s ~ 0)
  float brinkCrest = exp(clamp(-s * s * 95.0, -20.0, 0.0)) * smoothstep(0.14, 0.86, edge) * (1.0 - vLayer * 0.65);

  // Silk plunge thins gracefully into gossamer mist toward bottom (s -> 1)
  float fallDensity = mix(0.95, 0.52, smoothstep(0.32, 0.96, fallT));
  float botFade = 1.0 - smoothstep(0.84, 1.0, fallT);
  float fallPattern = (fineFilaments * fallDensity + brinkCrest * 0.65) * botFade;

  float pattern = mix(fallPattern, streamPattern * 0.72, streamMask);
  float layerWeight = mix(0.88, 0.40, vLayer);
  float alpha = crossMask * pattern * layerWeight;

  // Palette native to Topographic Monument: luminous chalk-ivory crest -> warm dawn gold silk -> amber mist
  vec3 riverGold = vec3(1.15, 0.72, 0.36);
  vec3 lipIvory  = vec3(2.15, 1.88, 1.48);
  vec3 fallSilk  = vec3(1.58, 1.18, 0.74);
  vec3 mistAmber = vec3(1.18, 0.66, 0.32);

  vec3 col = mix(lipIvory, fallSilk, smoothstep(0.0, 0.52, fallT));
  col = mix(col, mistAmber, smoothstep(0.50, 1.0, fallT) * 0.68 + vLayer * 0.22);
  col = mix(col, riverGold, streamMask * 0.72);
  col += lipIvory * brinkCrest * 0.45;

  // Subtle architectural Lacquer Crimson (#C8102E) glint where the elevation datum or waves sweep across the waterfall!
  float dCursor = abs(vWorldPos.y - uDatumY);
  float pulseWaveHit = 0.0;
  for (int i = 0; i < 6; i++) {
    pulseWaveHit += exp(clamp(-abs(vWorldPos.y - uPulseYs[i]) * 1.4, -20.0, 0.0)) * uPulseStrs[i];
  }
  float crimsonHit = clamp(
    exp(clamp(-dCursor * 2.4, -20.0, 0.0)) * 0.28 + pulseWaveHit * 0.85,
    0.0,
    1.0
  );
  col = mix(col, vec3(1.55, 0.06, 0.14), crimsonHit * (1.0 - streamMask * 0.5));

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(alpha, 0.0, 0.94));
}
`;

// ============================================================================
// 6. SUBTLE SALTO ANGEL MIST WISPS & GOLDEN PLUNGE SPARKS (~1,200 POINTS)
// ============================================================================
export const FALLS_VERT = /* glsl */ `
attribute vec4 aFall;      // x = phase, y = speed, z = lateral (-1..1), w = role (0=wind mist, 1=plunge bloom)
attribute vec2 aFallExtra; // x = radialSeed (0..1), y = sizeScale

uniform float uTime;
uniform vec3 uLipPos;
uniform vec3 uOutDir;
uniform vec3 uSideDir;
uniform vec3 uPlungePos;
uniform float uDropHeight;
uniform float uPixelRatio;

varying float vAlpha;
varying float vWarmth;
varying float vIsPlunge;

void main() {
  float phase = aFall.x;
  float speed = aFall.y;
  float lateral = aFall.z;
  float role = aFall.w;
  float radialSeed = aFallExtra.x;
  float sizeScale = aFallExtra.y;

  float t = fract(phase + uTime * speed);
  float h1 = fract(sin(phase * 197.3 + lateral * 53.1) * 43758.5453);
  float h2 = fract(sin(phase * 313.7 + radialSeed * 89.7) * 43758.5453);

  vec3 pos = uLipPos;
  float alpha = 0.0;
  float warmth = 0.0;
  float isPlunge = step(0.5, role);
  float ptMul = 1.0;

  if (isPlunge < 0.5) {
    // Delicate gossamer spray wisps drifting softly off the lower 72% of the silk veil
    float fallT = 0.22 + t * 0.78;
    float tSafe = max(fallT, 0.0001);
    float throwForward = (0.38 * fallT + 0.62 * pow(tSafe, 0.66)) * 5.4 + (radialSeed - 0.5) * (0.55 + fallT * 1.4);
    float sideDrift = pow(tSafe, 1.55) * 0.85 + lateral * (0.45 + fallT * 1.65);
    float drop = uDropHeight + 0.35;

    pos = uLipPos + uOutDir * throwForward + uSideDir * sideDrift;
    pos.y = uLipPos.y - pow(tSafe, 1.92) * drop;

    alpha = smoothstep(0.0, 0.24, t) * (1.0 - smoothstep(0.55, 1.0, t)) * 0.14;
    warmth = clamp(0.45 + fallT * 0.55, 0.0, 1.0);
    ptMul = 2.4 + fallT * 2.0;
  } else {
    // Soft translucent golden mist veil rising gently out of the plunge pool (normal-blended, zero white blowout!)
    float ang = (lateral * 0.5 + 0.5) * 6.28318 + uTime * 0.05 * (h1 - 0.5);
    float rad = sqrt(max(radialSeed, 0.0001)) * (0.85 + t * 5.6);
    float driftOut = t * 1.4;

    pos = uPlungePos + uOutDir * (sin(ang) * rad * 0.85 + driftOut) + uSideDir * (cos(ang) * rad);
    pos.y = uPlungePos.y + 0.25 + pow(max(t, 0.0001), 0.78) * (2.8 + h2 * 3.0);

    alpha = smoothstep(0.0, 0.24, t) * (1.0 - smoothstep(0.38, 1.0, t)) * 0.13;
    warmth = clamp(0.55 + t * 0.45, 0.0, 1.0);
    ptMul = 4.5 + t * 3.8;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  vAlpha = alpha;
  vWarmth = warmth;
  vIsPlunge = isPlunge;

  float dist = max(-mv.z, 1.0);
  float ptSize = sizeScale * ptMul * uPixelRatio * (96.0 / dist);
  gl_PointSize = clamp(ptSize, 2.5, 48.0);
}
`;

export const FALLS_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying float vWarmth;
varying float vIsPlunge;

${GLSL_COMMON}

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r = length(centered);
  // Velvety soft Gaussian mist puff (normal-blended so base mist glows softly without ever clipping white!)
  float puff = exp(clamp(-r * r * 12.0, -20.0, 0.0)) * smoothstep(0.5, 0.06, r);

  vec3 warmIvory = vec3(1.18, 0.94, 0.68);
  vec3 mistAmber = vec3(0.82, 0.52, 0.30);
  vec3 col = mix(warmIvory, mistAmber, clamp(vWarmth * 0.72 + vIsPlunge * 0.28, 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(puff * vAlpha, 0.0, 0.22));
}
`;

// ============================================================================
// 7. THERMAL UPDRAFT MOTES & GOLDEN DAWN AIR DRIFT (~420 FINE PARTICLES)
// ============================================================================
export const MOTES_VERT = /* glsl */ `
attribute vec4 aMote; // x = phase, y = speed, z = size, w = warmthSeed
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uSunDir;

varying float vAlpha;
varying float vWarmth;

void main() {
  float phase = aMote.x;
  float speed = aMote.y;
  float baseSize = aMote.z;
  float warmthSeed = aMote.w;

  float t = fract(phase + uTime * speed);
  vec3 pos = position;
  // Gentle upward thermal rise + soft sinusoidal canyon breeze eddies
  float swayX = sin(uTime * 0.32 + phase * 31.4) * 2.8 + t * 5.2;
  float swayZ = cos(uTime * 0.26 + warmthSeed * 25.1) * 2.4 - t * 2.8;
  pos.x += swayX;
  pos.y += (t - 0.5) * 11.0;
  pos.z += swayZ;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;

  float lifeFade = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.76, 1.0, t));
  float twinkle = 0.62 + 0.38 * sin(uTime * (1.6 + warmthSeed * 1.8) + phase * 62.83);
  float dist = max(-mv.z, 1.0);
  float distFade = smoothstep(6.0, 18.0, dist) * (1.0 - smoothstep(82.0, 125.0, dist));

  // Sunlit eastern air motes glow warm dawn gold; shaded canyon motes read cool steel-silver
  vec2 dXZ = normalize(wp.xz - vec2(-2.0, -11.0) + vec2(0.0001));
  vec2 sXZ = normalize(uSunDir.xz + vec2(0.0001));
  float sunSide = smoothstep(-0.35, 0.75, dot(dXZ, sXZ));
  vWarmth = clamp(sunSide * 0.72 + warmthSeed * 0.28, 0.0, 1.0);
  vAlpha = lifeFade * twinkle * distFade * 0.58;

  gl_PointSize = clamp(baseSize * uPixelRatio * (76.0 / dist), 1.4, 4.4);
}
`;

export const MOTES_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying float vWarmth;

${GLSL_COMMON}

void main() {
  float r = length(gl_PointCoord - vec2(0.5));
  float glow = exp(clamp(-r * r * 14.0, -20.0, 0.0)) * smoothstep(0.5, 0.05, r);
  vec3 coolMote = vec3(0.42, 0.58, 0.85);
  vec3 goldMote = vec3(1.52, 0.96, 0.44);
  vec3 col = mix(coolMote, goldMote, vWarmth);
  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(glow * vAlpha, 0.0, 0.72));
}
`;

// ============================================================================
// 8. 3D OROGRAPHIC CANYON MIST VEILS (NEBLINA DRIFTING AROUND TEPUY & VALLEYS)
// ============================================================================
export const MIST_VEIL_VERT = /* glsl */ `
attribute vec4 aMist; // x = phase, y = driftSpeed, z = warmthBias, w = opacityScale
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vMist;

void main() {
  vUv = uv;
  vMist = aMist;
  vec3 p = position;
  // Subtle organic vertical thermal breathing as mist glides across the canyon
  p.y += sin(uv.x * 6.28318 - uTime * (0.35 + aMist.y * 4.0) + aMist.x * 12.56) * 0.48;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const MIST_VEIL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uSunDir;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vMist;

${GLSL_COMMON}

void main() {
  float phase = vMist.x;
  float speed = vMist.y;
  float warmthBias = vMist.z;
  float opacityScale = vMist.w;

  // C-infinity cosine-bell veil envelope (exact zero slope at all 4 edges -> ZERO visible sheet outline!)
  float maskU = pow(max(sin(vUv.x * 3.14159265), 0.0), 2.1);
  float maskV = pow(max(sin(vUv.y * 3.14159265), 0.0), 2.6);
  float env = maskU * maskV;

  // Flowing multi-scale wispy cloud texture scrolling endlessly along the 3D canyon arc
  float flowU = vUv.x * 4.2 - uTime * (speed * 5.2) + phase * 11.3;
  float warp = vnoise1(vec2(flowU * 0.55, vUv.y * 1.9 + phase * 7.1));
  float n1 = vnoise1(vec2(flowU + warp * 1.25, vUv.y * 2.6 - warp * 0.60));
  float n2 = vnoise1(vec2(flowU * 2.3 - warp * 0.80, vUv.y * 4.8 + uTime * 0.05));
  float wisp = smoothstep(0.36, 0.84, n1 * 0.62 + n2 * 0.38);

  // Soft grazing fade so edge-on angles dissolve naturally instead of reading as thin planes
  vec3 V = normalize(cameraPosition - vWorldPos);
  float camDist = length(cameraPosition - vWorldPos);
  float ndotv = abs(dot(normalize(vNormal), V));
  float viewSoft = smoothstep(0.10, 0.42, ndotv);
  float distFade = smoothstep(14.0, 28.0, camDist) * (1.0 - smoothstep(120.0, 178.0, camDist));

  // Coherent dawn sun-break illumination + warm sunrise glow on eastern canyon flanks
  vec3 L = normalize(uSunDir);
  float dawnLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  vec2 dXZ = normalize(vWorldPos.xz - vec2(-2.0, -11.0) + vec2(0.0001));
  vec2 sXZ = normalize(L.xz + vec2(0.0001));
  float sunSide = clamp(smoothstep(-0.35, 0.85, dot(dXZ, sXZ)) * 0.65 + warmthBias * 0.35, 0.0, 1.0);

  vec3 mistShadow = vec3(0.115, 0.105, 0.165);
  vec3 mistRose   = vec3(0.560, 0.275, 0.250);
  vec3 mistGold   = vec3(1.380, 0.820, 0.440);
  vec3 col = mix(mistShadow, mistRose, smoothstep(0.05, 0.58, sunSide));
  col = mix(col, mistGold, smoothstep(0.45, 1.0, sunSide) * clamp(dawnLight * 0.85, 0.4, 1.1));

  float alpha = env * wisp * viewSoft * distFade * opacityScale * 0.34;
  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(alpha, 0.0, 0.36));
}
`;

// ============================================================================
// 9. AERODYNAMIC THERMAL WIND STREAMLINES ("LIVING INSTRUMENT" EDITION)
// ============================================================================
export const WIND_STREAM_VERT = /* glsl */ `
attribute vec4 aStream; // x = phase, y = speed, z = warmthBias, w = tierWeight
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vStream;

void main() {
  vUv = uv;
  vStream = aStream;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WIND_STREAM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uDatumY;
uniform float uPulseYs[6];
uniform float uPulseStrs[6];

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vStream;

${GLSL_COMMON}

void main() {
  float phase = vStream.x;
  float speed = vStream.y;
  float warmthBias = vStream.z;
  float tierWeight = vStream.w;

  // Taper smoothly at both streamline endpoints & across ribbon width for etched-glass hairline feel
  float endFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));
  float crossProfile = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float crossLine = smoothstep(0.0, 0.72, crossProfile);

  // Two staggered gliding comet-like air-current pulses flowing cleanly along each aerodynamic curve
  float p1 = fract(vUv.x * 1.10 - uTime * speed + phase);
  float head1 = smoothstep(0.0, 0.045, p1) * exp(clamp(-p1 * 5.6, -20.0, 0.0));
  float p2 = fract(vUv.x * 1.10 - uTime * (speed * 0.92) + phase + 0.52);
  float head2 = smoothstep(0.0, 0.045, p2) * exp(clamp(-p2 * 6.4, -20.0, 0.0)) * 0.76;
  float pulse = clamp(head1 + head2, 0.0, 1.0);

  // Whisper-quiet ghost rail underneath so the aerodynamic curvature reads like a cartographic instrument
  float ghostRail = 0.052;

  float camDist = length(cameraPosition - vWorldPos);
  float distFade = smoothstep(10.0, 22.0, camDist) * (1.0 - smoothstep(115.0, 168.0, camDist));
  float dawnLight = evalDawnCloudLight(vWorldPos.xz, uTime);

  vec3 coolAir = vec3(0.36, 0.54, 0.82);
  vec3 warmAir = vec3(1.42, 0.86, 0.40);
  vec3 col = mix(coolAir, warmAir, clamp(warmthBias * dawnLight * 0.85, 0.0, 1.0));

  // Delicate Lacquer Crimson (#C8102E) glint where the interactive elevation datum or Space pulses sweep through!
  float pulseWaveHit = 0.0;
  for (int i = 0; i < 6; i++) {
    pulseWaveHit += exp(clamp(-abs(vWorldPos.y - uPulseYs[i]) * 1.25, -20.0, 0.0)) * uPulseStrs[i];
  }
  float cursorHit = exp(clamp(-abs(vWorldPos.y - uDatumY) * 2.0, -20.0, 0.0)) * 0.24;
  float crimsonHit = clamp(cursorHit + pulseWaveHit * 0.95, 0.0, 1.0);
  col = mix(col, vec3(1.55, 0.04, 0.10), crimsonHit);

  float alpha = endFade * crossLine * distFade * tierWeight * (ghostRail + pulse * 0.68 + crimsonHit * 0.26);
  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(alpha, 0.0, 0.78));
}
`;
