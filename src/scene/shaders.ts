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

  // Pinpoint zenith stars (crisp, gallery-grade, zero FBM overhead)
  float starMask = smoothstep(0.14, 0.40, elev) * (1.0 - azWarm * horizBand * 0.85);
  float s1 = evalStarField(dir, 52.0, 0.988, uTime);
  float s2 = evalStarField(dir, 88.0, 0.993, uTime * 0.7 + 4.1) * 0.65;
  vec3 starCol = mix(vec3(0.62, 0.76, 0.98), vec3(1.02, 0.86, 0.68), hash21(floor(dir.xz * 70.0)));
  sky += starCol * (s1 + s2) * starMask * 0.92;

  // Subtle architectural horizon datum rings & azimuth meridian ticks etched delicately in the sky
  float elevDeg = elev / 0.16;
  float elevRingDist = abs(fract(elevDeg + 0.5) - 0.5) / max(fwidth(elevDeg), 0.0001);
  float elevRing = (1.0 - smoothstep(0.0, 1.30, elevRingDist))
    * smoothstep(0.02, 0.06, elev)
    * (1.0 - smoothstep(0.36, 0.54, elev));

  float zeroDist = abs(elev) / max(fwidth(elev), 0.0001);
  float zeroRing = 1.0 - smoothstep(0.0, 1.45, zeroDist);

  float azCoord = atan(dir.z, dir.x) * (6.0 / 3.14159265);
  float azDist = abs(fract(azCoord + 0.5) - 0.5) / max(fwidth(azCoord), 0.0001);
  float azTicks = (1.0 - smoothstep(0.0, 1.25, azDist))
    * smoothstep(0.002, 0.018, elev)
    * (1.0 - smoothstep(0.045, 0.12, elev));

  vec3 datumCol = mix(vec3(0.24, 0.30, 0.44), vec3(0.95, 0.58, 0.28), azWarm * 0.72);
  sky += datumCol * (elevRing * 0.055 + zeroRing * 0.10 + azTicks * 0.065);

  // Seamless lower hemisphere transition matching evalSkyHorizon identically
  vec3 exactHorizon = evalSkyHorizon(dir, L);
  sky = mix(sky, mix(exactHorizon, inkZenith, smoothstep(0.0, -0.24, elev)), smoothstep(0.005, -0.05, elev));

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
uniform float uPulseY;
uniform float uPulseStrength;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec3 vMeta;

${GLSL_COMMON}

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

  float elevSun = smoothstep(2.0, 13.5, vWorldPos.y + ndotl * 4.5);
  float sunFace = clamp(smoothstep(-0.18, 0.68, dot(N, L)) * elevSun, 0.0, 1.0);

  vec3 body = mix(obsidianCore, obsidianShadow, clamp(N.y * 0.35 + ridge * 0.28, 0.0, 1.0));
  body = mix(body, obsidianWarm, sunFace * (0.42 + 0.36 * cliffMask));

  // Restrained architectural Fresnel silhouette edge (never washes out the dark obsidian!)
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

  // Clean distance attenuation on minor rings prevents distant moire while major rings stay razor crisp
  float minorFade = 1.0 - smoothstep(46.0, 96.0, camDist);
  float baseQuiet = smoothstep(0.15, 1.6, vWorldPos.y);
  float minorAmt = minorLine * minorFade * (0.26 + 0.34 * cliffMask + 0.14 * corniceMask) * baseQuiet;
  float majorAmt = majorLine * (0.64 + 0.44 * cliffMask + 0.24 * corniceMask) * smoothstep(0.08, 0.9, vWorldPos.y);

  // Calibrated contour palette: true warm sunrise gold (#F2B46E) sunlit, cool steel-blue (#5D6B82) shadow
  vec3 coolSteelMinor = vec3(0.115, 0.162, 0.258);
  vec3 coolSteelMajor = vec3(0.250, 0.338, 0.495);
  vec3 warmGoldMinor  = vec3(0.660, 0.315, 0.105);
  vec3 warmGoldMajor  = vec3(1.180, 0.575, 0.185);

  vec3 minorCol = mix(coolSteelMinor, warmGoldMinor, sunFace);
  vec3 majorCol = mix(coolSteelMajor, warmGoldMajor, sunFace);

  // Subtle warm reflected waterfall glow on recessed cliff contours directly behind Salto Angel
  vec3 fallsTint = vec3(1.05, 0.62, 0.26) * fallsProx * 0.34;
  vec3 contourGlow = minorCol * minorAmt + majorCol * majorAmt + fallsTint * (minorAmt * 0.45 + majorAmt * 0.85 + 0.05);

  // 3. Signature dahdor Lacquer Crimson (#C8102E) interactive elevation datum sweep + recenter pulse
  vec3 crimsonCore = vec3(1.28, 0.020, 0.055);
  vec3 crimsonHalo = vec3(0.72, 0.014, 0.038);

  float dCursor = abs(vWorldPos.y - uDatumY);
  float cursorBand = exp(clamp(-dCursor * 2.1, -20.0, 0.0));
  float cursorFw = max(fwidth(vWorldPos.y), 0.002);
  float cursorHairline = 1.0 - smoothstep(0.0, 1.85, dCursor / max(cursorFw, 0.030));
  float cursorVisible = smoothstep(0.8, 2.5, vWorldPos.y);

  float dPulse = vWorldPos.y - uPulseY;
  float pulseTrail = exp(clamp(-abs(dPulse) * (dPulse < 0.0 ? 0.72 : 2.9), -20.0, 0.0)) * uPulseStrength;
  float pulseHairline = (1.0 - smoothstep(0.0, 2.3, abs(dPulse) / max(cursorFw, 0.042))) * uPulseStrength;

  float contourBoost = clamp(minorLine * 0.75 + majorLine * 1.15, 0.0, 1.25);
  vec3 crimsonAccent =
    crimsonCore * (cursorHairline * 0.38 * cursorVisible + pulseHairline * 1.02) +
    crimsonHalo * (cursorBand * (0.12 + 0.52 * contourBoost) * cursorVisible +
                   pulseTrail * (0.16 + 0.92 * contourBoost));

  vec3 color = body + contourGlow + crimsonAccent;

  // 4. Seamless transition into the 360-degree obsidian-indigo horizon basin
  float radial = length(vWorldPos.xz - vec2(-2.5, -10.5));
  float outerBlend = smoothstep(43.0, 56.0, radial);
  vec3 basinCol = vec3(0.0088, 0.0108, 0.0182);
  color = mix(color, basinCol, outerBlend * 0.85);

  float distFog = 1.0 - exp(clamp(-max(camDist - 54.0, 0.0) * 0.0075, -20.0, 0.0));
  color = mix(color, evalSkyHorizon(-V, L) * 0.38, clamp(distFog * 0.45, 0.0, 0.65));

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

// ============================================================================
// 3. 360-DEGREE HORIZON BASIN & GHOSTLY DISTANT GRAN SABANA TEPUYS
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
uniform float uPulseProgress;
uniform float uPulseStrength;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vBasin;

${GLSL_COMMON}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float r = vBasin.x;
  float tepuyMask = vBasin.y;

  vec2 dXZ = normalize(vec2(vWorldPos.x + 2.5, vWorldPos.z + 10.5) + vec2(0.0001));
  vec2 sXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dXZ, sXZ), 0.0), 1.85);

  // Dark obsidian-indigo basin floor matching the monolith outer skirt
  vec3 basinBase = vec3(0.0088, 0.0108, 0.0182);
  vec3 skyHorizonCol = evalSkyHorizon(viewDir, L);

  // 1. Subtle receding concentric topographic contour rings across all 360 degrees
  float minorR = r / 5.5;
  float minorRing = 1.0 - smoothstep(0.0, 1.25, abs(fract(minorR - 0.5) - 0.5) / max(fwidth(minorR), 0.0001));

  float majorR = r / 22.0;
  float majorRing = 1.0 - smoothstep(0.0, 1.50, abs(fract(majorR - 0.5) - 0.5) / max(fwidth(majorR), 0.0001));

  // Delicate radial cartographic bearing hairlines every 30 degrees
  float ang = atan(vWorldPos.z + 10.5, vWorldPos.x + 2.5);
  float rayCoord = ang * (6.0 / 3.14159265);
  float rayLine = 1.0 - smoothstep(0.0, 1.20, abs(fract(rayCoord - 0.5) - 0.5) / max(fwidth(rayCoord), 0.0001));

  // Quietly receding distance falloff so rings read as architectural drafting, never stark stripes
  float floorFade = smoothstep(34.0, 52.0, r) * (1.0 - smoothstep(92.0, 152.0, r)) * (1.0 - tepuyMask * 0.90);
  vec3 ringCol = mix(vec3(0.11, 0.15, 0.24), vec3(0.56, 0.28, 0.12), azWarm * 0.68);
  vec3 floorLines = ringCol * (minorRing * 0.11 + majorRing * 0.28 + rayLine * 0.055) * floorFade;

  // Outward Lacquer Crimson (#C8102E) radial ripple across concentric basin rings on recenter
  float rippleR = 38.0 + uPulseProgress * 115.0;
  float rippleBand = exp(clamp(-abs(r - rippleR) * 0.14, -20.0, 0.0)) * uPulseStrength * floorFade;
  vec3 crimsonRipple = vec3(1.08, 0.020, 0.050) * rippleBand * (0.12 + 0.85 * max(minorRing, majorRing));

  // 2. Ghostly distant Gran Sabana tepuy outlines around the 360-degree horizon
  float ndotl = max(dot(N, L), 0.0);
  float distContourCoord = vWorldPos.y / 2.6;
  float distContour = 1.0 - smoothstep(0.0, 1.55, abs(fract(distContourCoord - 0.5) - 0.5) / max(fwidth(distContourCoord), 0.0001));
  float cliffSlope = 1.0 - clamp(N.y, 0.0, 1.0);
  float silhouetteEdge = smoothstep(0.28, 0.82, cliffSlope) * smoothstep(2.0, 13.0, vWorldPos.y);

  vec3 ghostBody = mix(vec3(0.014, 0.018, 0.032), vec3(0.11, 0.054, 0.052), ndotl * 0.45 + azWarm * 0.35);
  vec3 ghostEdge = mix(vec3(0.16, 0.22, 0.34), vec3(0.76, 0.36, 0.16), azWarm * 0.80);
  vec3 ghostCol = ghostBody + ghostEdge * (distContour * 0.22 + silhouetteEdge * 0.24) * smoothstep(1.5, 6.5, vWorldPos.y);

  vec3 color = mix(basinBase + floorLines + crimsonRipple, ghostCol, tepuyMask * 0.90);

  // Seamless atmospheric fade into exact SKY_FRAG horizon color at r -> 194 (ZERO horizon seam in 360 deg!)
  float horizonFade = smoothstep(88.0, 192.0, r);
  float ghostVeil = mix(pow(horizonFade, 1.25), clamp(0.38 + horizonFade * 0.48, 0.0, 0.84), tepuyMask);
  color = mix(color, skyHorizonCol, ghostVeil);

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
uniform float uPulseY;
uniform float uPulseStrength;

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

  // React smoothly to both the cursor datum and the ascending Lacquer Crimson recenter sweep
  float cursorNear = exp(clamp(-abs(wp.y - uDatumY) * 1.75, -20.0, 0.0)) * 0.55;
  float pulseNear = exp(clamp(-abs(wp.y - uPulseY) * 0.95, -20.0, 0.0)) * uPulseStrength * 1.15;
  float crimson = clamp(cursorNear + pulseNear, 0.0, 1.0);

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
// 5. LUMINOUS PARTICLE SALTO ANGEL (~3,200 FREE-FALL & BASE MIST SPARKS)
// ============================================================================
export const FALLS_VERT = /* glsl */ `
attribute vec4 aFall;      // x = phase, y = speed, z = lateral (-1..1), w = role (0,1,2,3)
attribute vec2 aFallExtra; // x = radialSeed (0..1), y = sizeScale

uniform float uTime;
uniform vec3 uLipPos;
uniform float uDropHeight;
uniform float uPixelRatio;

varying float vAlpha;
varying float vWarmth;
varying float vIsSpark;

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
  float isSpark = 0.0;
  float ptMul = 1.0;

  if (role < 2.5) {
    // True parabolic free-fall trajectory pouring cleanly over the sculpted cliff lip
    float isTrickle = step(1.5, role);
    float isVeil = step(0.5, role) * (1.0 - isTrickle);

    vec3 lip = uLipPos + vec3(2.35, 0.10, 1.10) * isTrickle;
    float drop = uDropHeight * mix(1.0, 0.84, isTrickle);

    float tSafe = max(t, 0.0001);
    float throwZ = mix(2.75, 2.15, isTrickle) + isVeil * 0.35;
    float driftX = mix(1.05, 0.75, isTrickle) + isVeil * 0.55;

    // Tight luminous chalk-gold core at the lip, gracefully feathering out as it plunges 979m
    float spreadBase = mix(0.32, 0.16, isTrickle) + isVeil * 0.48;
    float spread = spreadBase * (0.34 + pow(tSafe, 0.90) * (1.75 + isVeil * 1.25));
    float windSway = sin(t * 6.5 - uTime * 1.35 + h1 * 6.28318) * 0.22 * t * (1.0 + isVeil * 0.85);

    pos.x = lip.x + pow(tSafe, 1.65) * driftX + lateral * spread + windSway;
    pos.y = lip.y - (0.14 * t + 0.86 * t * t) * drop;
    pos.z = lip.z + pow(tSafe, 0.58) * throwZ + (radialSeed - 0.5) * spread * 0.65;

    float lipFade = smoothstep(0.0, 0.035, t);
    float botFade = 1.0 - smoothstep(0.84, 1.0, t);
    float shimmer = 0.84 + 0.16 * sin(uTime * 3.8 + h2 * 40.0);
    float baseOp = mix(0.95, 0.48, isTrickle);
    baseOp = mix(baseOp, 0.62, isVeil);

    alpha = lipFade * botFade * baseOp * shimmer;
    warmth = clamp(0.14 + t * 0.68 + isVeil * 0.18, 0.0, 1.0);
    isSpark = 0.0;
    ptMul = mix(1.25, 1.45, isVeil) * (0.95 + t * 0.65);
  } else {
    // Shimmering golden mist sparks gently dispersing out of the plunge basin (filled disk, zero ring!)
    float ang = (lateral * 0.5 + 0.5) * 6.28318 + uTime * 0.08 * (h1 - 0.5);
    float rad = sqrt(max(radialSeed, 0.0001)) * (0.85 + t * 6.2);
    float swirl = sin(uTime * 0.9 + h2 * 18.0) * 0.35;

    pos.x = uLipPos.x + 1.05 + cos(ang) * rad + t * 1.15 + swirl;
    pos.y = uLipPos.y - uDropHeight + 0.15 + pow(max(t, 0.0001), 0.78) * (3.6 + h1 * 3.8);
    pos.z = uLipPos.z + 2.75 + sin(ang) * rad * 0.82;

    float sparkle = 0.65 + 0.35 * sin(uTime * (2.4 + h1 * 3.0) + h2 * 62.8318);
    alpha = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.45, 1.0, t)) * 0.78 * sparkle;
    warmth = clamp(0.52 + t * 0.48, 0.0, 1.0);
    isSpark = 1.0;
    ptMul = 1.35 + (1.0 - t) * 0.45;
  }

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  vAlpha = alpha;
  vWarmth = warmth;
  vIsSpark = isSpark;

  float dist = max(-mv.z, 1.0);
  float ptSize = sizeScale * ptMul * uPixelRatio * (118.0 / dist);
  gl_PointSize = clamp(ptSize, 1.8, 9.2);
}
`;

export const FALLS_FRAG = /* glsl */ `
precision highp float;
varying float vAlpha;
varying float vWarmth;
varying float vIsSpark;

${GLSL_COMMON}

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  // Falling particles stretch gracefully into luminous vertical silk filaments; base sparks stay circular
  vec2 shaped = mix(centered * vec2(2.15, 0.92), centered * vec2(1.0, 1.0), vIsSpark);
  float r = length(shaped);
  float glow = exp(clamp(-r * r * 11.0, -20.0, 0.0)) * smoothstep(0.5, 0.04, r);

  // Luminous chalk-gold surge at lip -> warm sunrise gold cascade -> golden amber base mist sparks
  vec3 chalkGold = vec3(2.25, 1.88, 1.32);
  vec3 dawnGold  = vec3(1.82, 1.18, 0.56);
  vec3 mistAmber = vec3(1.48, 0.78, 0.32);

  vec3 col = mix(chalkGold, dawnGold, smoothstep(0.0, 0.66, vWarmth));
  col = mix(col, mistAmber, vIsSpark * 0.42 + smoothstep(0.66, 1.0, vWarmth) * 0.34);

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(glow * vAlpha, 0.0, 0.96));
}
`;
