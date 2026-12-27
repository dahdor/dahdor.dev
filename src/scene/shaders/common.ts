import { MONUMENT_CENTER_X, MONUMENT_CENTER_Z } from '../terrain';

const MC_X = MONUMENT_CENTER_X.toFixed(1);
const MC_Z = MONUMENT_CENTER_Z.toFixed(1);

export const MONUMENT_CENTER_GLSL = `const vec2 MONUMENT_CENTER_XZ = vec2(${MC_X}, ${MC_Z});`;

// Shared WebGL2 / ANGLE D3D11 safe helpers:
// single-return functions, no isnan/isinf, no pow(negative, p), clamped exp(), zero multi-octave fragment FBM.
export const GLSL_COMMON = /* glsl */ `
${MONUMENT_CENTER_GLSL}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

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

float evalChurunRiverGlow(vec2 worldXZ, vec2 plungeXZ, float time) {
  float dz = worldXZ.y - plungeXZ.y;
  float forwardMask = smoothstep(0.6, 4.5, dz) * (1.0 - smoothstep(38.0, 88.0, dz));
  float centerX = plungeXZ.x - dz * 0.42 + sin(dz * 0.145) * 3.8 + sin(dz * 0.065 + 0.9) * 2.4;
  float halfW = 0.55 + smoothstep(0.0, 42.0, dz) * 1.15;
  float dist = abs(worldXZ.x - centerX);
  float fw = max(fwidth(dist), 0.02);
  float bankLine = 1.0 - smoothstep(0.0, 1.55, abs(dist - halfW) / max(fw, 0.045));
  float centerThread = 1.0 - smoothstep(0.0, 1.75, dist / max(fw * 1.3, 0.06));
  float currentPulse = 0.55 + 0.45 * sin(dz * 0.72 - time * 1.35 + sin(worldXZ.x * 0.9) * 1.2);
  float softFill = exp(clamp(-(dist * dist) / max(halfW * halfW * 0.75, 0.08), -20.0, 0.0)) * 0.24 * currentPulse;
  return (bankLine * 0.52 + centerThread * 0.28 * currentPulse + softFill) * forwardMask;
}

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
