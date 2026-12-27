import { GLSL_COMMON } from './common';

export const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  // Anchor dome to camera and project onto exact far plane (z = w) so Early-Z skips occluded terrain pixels.
  vec4 wp = vec4(position + cameraPosition, 1.0);
  vec4 clip = projectionMatrix * viewMatrix * wp;
  gl_Position = clip.xyww;
}
`;

export const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vWorldDir;

${GLSL_COMMON}

float evalStarField(vec3 dir, float scale, float threshold, float time) {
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

  float horizBand = 1.0 - smoothstep(-0.01, 0.34, max(elev, -0.01));
  float lowBand = 1.0 - smoothstep(-0.01, 0.13, max(elev, -0.01));
  sky = mix(sky, mutedRose, horizBand * (0.24 + 0.56 * azWarm));
  sky += burntAmber * pow(max(horizBand, 0.0), 1.80) * (0.10 + 0.90 * azWarm) * 0.54;
  sky += dawnGold * pow(max(lowBand, 0.0), 2.0) * pow(azWarm, 1.55) * 0.44;

  float mie = pow(sunCos, 8.0) * 0.24 + pow(sunCos, 38.0) * 0.52;
  float softDisc = smoothstep(0.9975, 0.9996, sunCos) * 0.90;
  sky += vec3(1.15, 0.56, 0.22) * mie * smoothstep(-0.05, 0.06, elev);
  sky += vec3(1.55, 1.02, 0.56) * softDisc * smoothstep(-0.02, 0.04, elev);

  float bandAxis = abs(dir.x * 0.52 - dir.z * 0.46 + (elev - 0.26) * 0.72);
  float twilightBand = exp(clamp(-bandAxis * bandAxis * 12.0, -20.0, 0.0))
    * smoothstep(0.04, 0.22, elev) * (1.0 - azWarm * 0.85);
  float bandTex = 0.65 + 0.35 * vnoise1(dir.xz * 3.8 + vec2(1.4, -2.1));
  sky += vec3(0.022, 0.028, 0.052) * twilightBand * bandTex;

  vec2 windDir = vec2(0.84, 0.54);
  vec2 windPerp = vec2(-0.54, 0.84);
  float aboveH = smoothstep(-0.005, 0.028, elev);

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

  float cirrusLit = clamp(azWarm * 0.70 + pow(sunCos, 3.8) * 0.62 + (1.0 - smoothstep(0.04, 0.28, elev)) * 0.18, 0.0, 1.0);
  vec3 cirrusDark = vec3(0.072, 0.056, 0.098);
  vec3 cirrusRose = vec3(0.460, 0.195, 0.215);
  vec3 cirrusGold = vec3(1.480, 0.790, 0.370);
  vec3 cirrusCol = mix(cirrusDark, cirrusRose, smoothstep(0.06, 0.56, cirrusLit));
  cirrusCol = mix(cirrusCol, cirrusGold, smoothstep(0.46, 1.0, cirrusLit));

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

  float cloudOcc = clamp(cirrusDensity * 0.82 + bankCore * 0.92, 0.0, 1.0);
  float starMask = smoothstep(0.055, 0.24, elev) * (1.0 - azWarm * 0.86) * (1.0 - cloudOcc);
  float s0 = evalStarField(dir, 26.0, 0.990, uTime * 0.6 + 1.3) * 1.15;
  float s1 = evalStarField(dir, 52.0, 0.985, uTime);
  float s2 = evalStarField(dir, 88.0, 0.991, uTime * 0.7 + 4.1) * 0.72;
  vec3 starCol = mix(vec3(0.66, 0.80, 1.05), vec3(1.12, 0.92, 0.72), hash21(floor(dir.xz * 70.0)));
  sky += starCol * (s0 + s1 + s2) * starMask * 0.95;

  sky = mix(sky, cirrusCol, cirrusDensity * 0.52 * aboveH);
  sky = mix(sky, bankBelly, bankCore * 0.48);
  sky += bankSilver * (bankRim * (0.22 + 0.54 * azWarm) + cirrusDensity * pow(sunCos, 6.5) * 0.32);

  vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), L) + vec3(0.0001, 0.0, 0.0));
  vec3 sunUp = cross(L, sunRight);
  float rayX = dot(dir, sunRight);
  float rayY = dot(dir, sunUp);
  float rayAng = atan(rayY, abs(rayX) + abs(rayY) < 0.0001 ? 1.0 : rayX);
  float shaft1 = 0.5 + 0.5 * sin(rayAng * 6.5 + uTime * 0.14);
  float shaft2 = 0.5 + 0.5 * sin(rayAng * 12.0 - uTime * 0.095 + 1.3);
  float shafts = pow(clamp(shaft1 * 0.62 + shaft2 * 0.38, 0.0, 1.0), 1.65)
    * pow(sunCos, 2.2)
    * (1.0 - cirrusDensity * 0.45)
    * smoothstep(0.0, 0.065, elev)
    * (1.0 - smoothstep(0.22, 0.48, elev));
  sky += vec3(1.12, 0.58, 0.24) * shafts * 0.16;

  // Sample horizon silhouettes on unit circle dXZ to avoid atan wrap seams.
  float ridgeFarN = vnoise1(dXZ * 4.8 + vec2(2.3, -1.7)) * 0.60 + vnoise1(dXZ * 11.8 - vec2(4.1, 3.2)) * 0.40;
  float hCordillera = 0.005 + ridgeFarN * 0.038;
  float cordMask = 1.0 - smoothstep(hCordillera - 0.0045, hCordillera + 0.0045, elev);

  float mesaRaw = vnoise1(dXZ * 3.4 + vec2(7.8, 2.4)) * 0.66 + vnoise1(dXZ * 8.6 + vec2(-3.5, 5.1)) * 0.34;
  float mesaStep = smoothstep(0.51, 0.59, mesaRaw);
  float hDistantTepuy = 0.003 + mesaStep * (0.032 + 0.020 * vnoise1(dXZ * 5.6 + vec2(1.1, 6.2)));
  float mesaMask = 1.0 - smoothstep(hDistantTepuy - 0.003, hDistantTepuy + 0.003, elev);
  float mesaRim = smoothstep(hDistantTepuy - 0.0055, hDistantTepuy - 0.0006, elev) * mesaMask * mesaStep;

  vec3 exactHorizon = evalSkyHorizon(dir, L);
  vec3 cordCol = mix(exactHorizon * 0.56, vec3(0.042, 0.036, 0.056), 0.40 - azWarm * 0.18);
  vec3 mesaCol = mix(exactHorizon * 0.42, vec3(0.028, 0.026, 0.042), 0.52 - azWarm * 0.20);
  vec3 mesaRimGold = mix(vec3(0.32, 0.16, 0.18), vec3(1.42, 0.74, 0.30), azWarm);

  float aboveGround = smoothstep(-0.025, 0.004, elev);
  float baseMist = 1.0 - smoothstep(0.0, 0.022, elev);
  sky = mix(sky, mix(cordCol, exactHorizon * 0.78, baseMist * 0.55), cordMask * aboveGround * 0.56);
  sky = mix(sky, mix(mesaCol, exactHorizon * 0.72, baseMist * 0.45), mesaMask * aboveGround * 0.68);
  sky += mesaRimGold * mesaRim * aboveGround * (0.14 + 0.46 * azWarm);

  sky = mix(sky, mix(exactHorizon, inkZenith, smoothstep(0.0, -0.24, elev)), smoothstep(0.004, -0.045, elev));

  vec3 srgb = linearToSrgb(acesFilm(sky));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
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

  vec3 obsidianCore   = vec3(0.0095, 0.0112, 0.0178);
  vec3 obsidianShadow = vec3(0.0145, 0.0180, 0.0285);
  vec3 obsidianWarm   = vec3(0.0360, 0.0225, 0.0175);

  float dawnCloudLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  float elevSun = smoothstep(2.0, 13.5, vWorldPos.y + ndotl * 4.5);
  float sunFace = clamp(smoothstep(-0.18, 0.68, dot(N, L)) * elevSun * dawnCloudLight, 0.0, 1.0);

  vec3 body = mix(obsidianCore, obsidianShadow, clamp(N.y * 0.35 + ridge * 0.28, 0.0, 1.0));
  body = mix(body, obsidianWarm, sunFace * (0.44 + 0.38 * cliffMask));

  float fres = pow(max(1.0 - ndotv, 0.0), 4.2);
  vec3 rimTint = mix(vec3(0.045, 0.062, 0.098), vec3(0.28, 0.135, 0.058), sunFace);
  body += rimTint * fres * (0.20 + 0.30 * cliffMask);

  float minorCoord = vWorldPos.y / 0.48;
  float minorFw = max(fwidth(minorCoord), 0.0001);
  float minorDist = abs(fract(minorCoord - 0.5) - 0.5) / minorFw;
  float minorLine = 1.0 - smoothstep(0.0, 1.22, minorDist);

  float majorCoord = vWorldPos.y / 2.40;
  float majorFw = max(fwidth(majorCoord), 0.0001);
  float majorDist = abs(fract(majorCoord - 0.5) - 0.5) / majorFw;
  float majorLine = 1.0 - smoothstep(0.0, 1.65, majorDist);

  float minorFade = 1.0 - smoothstep(46.0, 96.0, camDist);
  float radialFromMonument = length(vWorldPos.xz - MONUMENT_CENTER_XZ);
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
  vec3 contourGlow = (minorCol * minorAmt + majorCol * majorAmt) * lightBreath
    + fallsTint * (minorAmt * 0.45 + majorAmt * 0.85 + 0.05);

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
    if (uPulseStrs[i] > 0.001) {
      pulseTrailSum += evalPulseTrail(vWorldPos.y, uPulseYs[i], uPulseStrs[i]);
      pulseHairSum += evalPulseHairline(vWorldPos.y, uPulseYs[i], uPulseStrs[i], cursorFw);
    }
  }
  float pulseTrail = clamp(pulseTrailSum, 0.0, 1.35);
  float pulseHairline = clamp(pulseHairSum, 0.0, 1.35);

  float contourBoost = clamp(minorLine * 0.75 + majorLine * 1.15, 0.0, 1.25);
  vec3 crimsonAccent =
    crimsonCore * (cursorHairline * 0.38 * cursorVisible + pulseHairline * 1.02) +
    crimsonHalo * (cursorBand * (0.12 + 0.52 * contourBoost) * cursorVisible +
                   pulseTrail * (0.16 + 0.92 * contourBoost));

  vec3 color = body + contourGlow + plungeAccent + crimsonAccent;

  float distFog = 1.0 - exp(clamp(-max(camDist - 62.0, 0.0) * 0.0068, -20.0, 0.0));
  color = mix(color, evalSkyHorizon(-V, L) * 0.45, clamp(distFog * 0.42, 0.0, 0.62));

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export const BASIN_VERT = /* glsl */ `
attribute vec2 aBasin;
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

  vec2 dXZ = normalize(vWorldPos.xz - MONUMENT_CENTER_XZ + vec2(0.0001));
  vec2 sXZ = normalize(L.xz + vec2(0.0001));
  float azWarm = pow(max(dot(dXZ, sXZ), 0.0), 1.85);

  float dawnCloudLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  float ndotl = max(dot(N, L), 0.0);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float sunFace = clamp(smoothstep(-0.15, 0.65, dot(N, L)) * smoothstep(0.6, 8.5, vWorldPos.y + ndotl * 3.5) * dawnCloudLight, 0.0, 1.0);

  vec3 valleyDark  = vec3(0.0088, 0.0110, 0.0185);
  vec3 ridgeSlate  = vec3(0.0165, 0.0215, 0.0350);
  vec3 ridgeWarm   = vec3(0.0440, 0.0255, 0.0185);

  vec3 body = mix(valleyDark, ridgeSlate, clamp(smoothstep(1.0, 8.0, vWorldPos.y) * 0.55 + slope * 0.45, 0.0, 1.0));
  body = mix(body, ridgeWarm, sunFace * (0.38 + 0.42 * tepuyMask + 0.25 * slope));

  float minorCoord = vWorldPos.y / 0.80;
  float minorFw = max(fwidth(minorCoord), 0.0001);
  float minorLine = 1.0 - smoothstep(0.0, 1.32, abs(fract(minorCoord - 0.5) - 0.5) / minorFw);

  float majorCoord = vWorldPos.y / 2.40;
  float majorFw = max(fwidth(majorCoord), 0.0001);
  float majorLine = 1.0 - smoothstep(0.0, 1.65, abs(fract(majorCoord - 0.5) - 0.5) / majorFw);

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

  float ang = atan(vWorldPos.z - MONUMENT_CENTER_XZ.y, vWorldPos.x - MONUMENT_CENTER_XZ.x);
  float rayCoord = ang * (6.0 / 3.14159265);
  float rayLine = 1.0 - smoothstep(0.0, 1.25, abs(fract(rayCoord - 0.5) - 0.5) / max(fwidth(rayCoord), 0.0001));
  float rayFade = smoothstep(65.0, 110.0, r) * (1.0 - smoothstep(155.0, 190.0, r)) * (1.0 - tepuyMask);
  vec3 rayCol = mix(vec3(0.10, 0.14, 0.22), vec3(0.42, 0.22, 0.12), azWarm * 0.7) * rayLine * 0.045 * rayFade;

  float basinRiver = evalChurunRiverGlow(vWorldPos.xz, uPlungePos.xz, uTime) * (1.0 - tepuyMask) * smoothstep(32.0, 44.0, r);
  vec3 riverCol = vec3(1.12, 0.72, 0.38) * basinRiver * 0.36;

  float rippleSum = 0.0;
  for (int i = 0; i < 6; i++) {
    if (uPulseStrs[i] > 0.001) {
      rippleSum += evalRipple(r, uPulseProgs[i], uPulseStrs[i]);
    }
  }
  float rippleBand = clamp(rippleSum, 0.0, 1.35) * (1.0 - smoothstep(155.0, 190.0, r));
  vec3 crimsonRipple = vec3(1.12, 0.022, 0.055) * rippleBand * (0.10 + 0.92 * max(minorLine * minorDistFade, majorLine));

  vec3 skyHorizonCol = evalSkyHorizon(viewDir, L);
  float troughMist = exp(clamp(-vWorldPos.y * 0.36, -20.0, 0.0)) * (0.28 + 0.72 * mistCurrent) * smoothstep(36.0, 72.0, r);
  vec3 color = body + topoLines + rayCol + riverCol + crimsonRipple;
  color = mix(color, skyHorizonCol * 0.34, clamp(troughMist * 0.42, 0.0, 0.45));

  float horizonFade = smoothstep(118.0, 202.0, r);
  float distFog = 1.0 - exp(clamp(-max(camDist - 62.0, 0.0) * 0.0068, -20.0, 0.0));
  float totalFog = clamp(max(pow(horizonFade, 1.45), distFog * mix(0.55, 0.36, tepuyMask)), 0.0, 1.0);
  color = mix(color, skyHorizonCol, totalFog);

  vec3 srgb = linearToSrgb(acesFilm(color));
  srgb += ignDither(gl_FragCoord.xy);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export const MIST_VEIL_VERT = /* glsl */ `
attribute vec4 aMist;
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vMist;

void main() {
  vUv = uv;
  vMist = aMist;
  vec3 p = position;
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

  // Cosine-bell envelope hits zero slope at all four edges so ribbon bounds stay invisible.
  float maskU = pow(max(sin(vUv.x * 3.14159265), 0.0), 2.1);
  float maskV = pow(max(sin(vUv.y * 3.14159265), 0.0), 2.6);
  float env = maskU * maskV;

  float flowU = vUv.x * 4.2 - uTime * (speed * 5.2) + phase * 11.3;
  float warp = vnoise1(vec2(flowU * 0.55, vUv.y * 1.9 + phase * 7.1));
  float n1 = vnoise1(vec2(flowU + warp * 1.25, vUv.y * 2.6 - warp * 0.60));
  float n2 = vnoise1(vec2(flowU * 2.3 - warp * 0.80, vUv.y * 4.8 + uTime * 0.05));
  float wisp = smoothstep(0.36, 0.84, n1 * 0.62 + n2 * 0.38);

  vec3 V = normalize(cameraPosition - vWorldPos);
  float camDist = length(cameraPosition - vWorldPos);
  float ndotv = abs(dot(normalize(vNormal), V));
  float viewSoft = smoothstep(0.10, 0.42, ndotv);
  float distFade = smoothstep(14.0, 28.0, camDist) * (1.0 - smoothstep(120.0, 178.0, camDist));

  vec3 L = normalize(uSunDir);
  float dawnLight = evalDawnCloudLight(vWorldPos.xz, uTime);
  vec2 dXZ = normalize(vWorldPos.xz - MONUMENT_CENTER_XZ + vec2(0.0001));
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
