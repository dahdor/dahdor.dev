import { GLSL_COMMON, MONUMENT_CENTER_GLSL } from './common';

export const LIDAR_VERT = /* glsl */ `
attribute vec4 aLidar;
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

  float cursorNear = exp(clamp(-abs(wp.y - uDatumY) * 1.75, -20.0, 0.0)) * 0.55;
  float pulseNearSum = 0.0;
  for (int i = 0; i < 6; i++) {
    if (uPulseStrs[i] > 0.001) {
      pulseNearSum += exp(clamp(-abs(wp.y - uPulseYs[i]) * 0.95, -20.0, 0.0)) * uPulseStrs[i];
    }
  }
  float crimson = clamp(cursorNear + pulseNearSum * 1.15, 0.0, 1.0);

  float shimmer = 0.78 + 0.22 * sin(uTime * (1.2 + phase * 1.4) + phase * 62.8318);
  float kindAlpha = kind < 0.5 ? 0.92 : (kind < 1.5 ? 0.78 : 0.48);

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

export const WATERFALL_RIBBON_VERT = /* glsl */ `
attribute float aLayer;
varying vec2 vUv;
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
  float s = vUv.y;
  float fallT = clamp(s, 0.0, 1.0);
  float streamMask = 1.0 - smoothstep(-0.08, 0.04, s);

  float sway = sin(fallT * 5.2 - uTime * 1.45 + vLayer * 2.1) * 0.065 * fallT * fallT;
  float uShift = clamp(vUv.x + sway, 0.0, 1.0);
  float edge = 1.0 - abs(uShift * 2.0 - 1.0);
  float crossMask = smoothstep(0.04, 0.78, edge);

  float flowCoord = s * 7.5 - uTime * (1.85 - vLayer * 0.35);
  float n1 = vnoise1(vec2(uShift * 9.5 + vLayer * 3.7, flowCoord));
  float n2 = vnoise1(vec2(uShift * 21.0 - vLayer * 2.3, flowCoord * 1.75 - uTime * 0.6));
  float braid = 0.5 + 0.5 * sin(uShift * 26.0 + n1 * 4.2 + vLayer * 1.9);
  float fineFilaments = smoothstep(0.18, 0.86, n1 * 0.50 + n2 * 0.32 + braid * 0.18);

  float sourceFade = smoothstep(-1.0, -0.32, s);
  float streamPattern = (0.45 + 0.55 * smoothstep(0.22, 0.80, n1 * 0.65 + n2 * 0.35)) * sourceFade;

  float brinkCrest = exp(clamp(-s * s * 95.0, -20.0, 0.0)) * smoothstep(0.14, 0.86, edge) * (1.0 - vLayer * 0.65);

  float fallDensity = mix(0.95, 0.52, smoothstep(0.32, 0.96, fallT));
  float botFade = 1.0 - smoothstep(0.84, 1.0, fallT);
  float fallPattern = (fineFilaments * fallDensity + brinkCrest * 0.65) * botFade;

  float pattern = mix(fallPattern, streamPattern * 0.72, streamMask);
  float layerWeight = mix(0.88, 0.40, vLayer);
  float alpha = crossMask * pattern * layerWeight;

  vec3 riverGold = vec3(1.15, 0.72, 0.36);
  vec3 lipIvory  = vec3(2.15, 1.88, 1.48);
  vec3 fallSilk  = vec3(1.58, 1.18, 0.74);
  vec3 mistAmber = vec3(1.18, 0.66, 0.32);

  vec3 col = mix(lipIvory, fallSilk, smoothstep(0.0, 0.52, fallT));
  col = mix(col, mistAmber, smoothstep(0.50, 1.0, fallT) * 0.68 + vLayer * 0.22);
  col = mix(col, riverGold, streamMask * 0.72);
  col += lipIvory * brinkCrest * 0.45;

  float dCursor = abs(vWorldPos.y - uDatumY);
  float pulseWaveHit = 0.0;
  for (int i = 0; i < 6; i++) {
    if (uPulseStrs[i] > 0.001) {
      pulseWaveHit += exp(clamp(-abs(vWorldPos.y - uPulseYs[i]) * 1.25, -20.0, 0.0)) * uPulseStrs[i];
    }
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

export const FALLS_VERT = /* glsl */ `
attribute vec4 aFall;
attribute vec2 aFallExtra;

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
  float puff = exp(clamp(-r * r * 12.0, -20.0, 0.0)) * smoothstep(0.5, 0.06, r);

  vec3 warmIvory = vec3(1.18, 0.94, 0.68);
  vec3 mistAmber = vec3(0.82, 0.52, 0.30);
  vec3 col = mix(warmIvory, mistAmber, clamp(vWarmth * 0.72 + vIsPlunge * 0.28, 0.0, 1.0));

  vec3 srgb = linearToSrgb(acesFilm(col));
  gl_FragColor = vec4(srgb, clamp(puff * vAlpha, 0.0, 0.22));
}
`;

export const MOTES_VERT = /* glsl */ `
attribute vec4 aMote;
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uSunDir;

varying float vAlpha;
varying float vWarmth;

${MONUMENT_CENTER_GLSL}

void main() {
  float phase = aMote.x;
  float speed = aMote.y;
  float baseSize = aMote.z;
  float warmthSeed = aMote.w;

  float t = fract(phase + uTime * speed);
  vec3 pos = position;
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

  vec2 dXZ = normalize(wp.xz - MONUMENT_CENTER_XZ + vec2(0.0001));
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
