import * as THREE from 'three';
import {
  BASIN_FRAG,
  BASIN_VERT,
  FALLS_FRAG,
  FALLS_VERT,
  LIDAR_FRAG,
  LIDAR_VERT,
  MIST_VEIL_FRAG,
  MIST_VEIL_VERT,
  MOTES_FRAG,
  MOTES_VERT,
  SKY_FRAG,
  SKY_VERT,
  TEPUY_FRAG,
  TEPUY_VERT,
  WATERFALL_RIBBON_FRAG,
  WATERFALL_RIBBON_VERT,
  WIND_STREAM_FRAG,
  WIND_STREAM_VERT,
} from './shaders';
import {
  buildConnectedWaterfallRibbon,
  buildHorizonBasin,
  buildLidarCloud,
  buildOrographicMistVeils,
  buildTepuyGeometry,
  buildThermalMotes,
  buildWaterfallParticles,
  buildWindStreamlines,
  evaluateRimDistance,
  sampleLandscapeHeight,
  WATERFALL_ANCHOR,
} from './terrainGen';

export interface OrbitTarget {
  azimuth: number;
  elevation: number;
  distance: number;
}

// Heroic 3/4 oblique composition of the asymmetric Auyan-tepuy Topographic Monument:
// Sweeping sunlit eastern corner prow dropping into burnt-amber dawn sky & distant Gran Sabana tepuy,
// with the summit stream & silky Salto Angel pouring directly over the physical stone brink.
export const HERO_ORBIT: OrbitTarget = {
  azimuth: -0.22,
  elevation: 0.175,
  distance: 64.5,
};

// Strict single-pass draw-call budget (<= 8 Pure Atmospheric, <= 9 Living Instrument):
// 1. Sky dome  2. Asymmetric contour tepuy  3. 360-deg horizon basin (living dawn light + Rio Churun)
// 4. LiDAR cloud  5. Connected summit-river & Salto Angel silk veil  6. Subtle plunge mist wisps
// 7. Thermal updraft air motes  8. 3D orographic canyon mist veils  [9. Aerodynamic wind streamlines]
export const DRAW_CALL_COUNT = 8;

export interface AuyanSceneOptions {
  onFirstInteract?: () => void;
  livingInstrument?: boolean;
}

export const PULSE_DURATION_SEC = 2.4;
export const PULSE_COOLDOWN_SEC = 0.42;
export const MAX_CONCURRENT_PULSES = 6;

/**
 * Allocates a free (finished) wave slot for a new Lacquer Crimson pulse.
 * Guarantees an in-flight wave is NEVER overwritten or vanished mid-ascent, even when mashing Space/click!
 */
export function allocateCrimsonPulseSlot(
  slots: number[],
  nowSec: number,
  lastFiredSec: number,
): { fired: boolean; lastFiredSec: number } {
  if (nowSec - lastFiredSec < PULSE_COOLDOWN_SEC) {
    return { fired: false, lastFiredSec };
  }
  for (let i = 0; i < slots.length; i++) {
    const age = nowSec - slots[i]!;
    if (age < 0 || age > PULSE_DURATION_SEC) {
      slots[i] = nowSec;
      return { fired: true, lastFiredSec: nowSec };
    }
  }
  // All slots currently gliding mid-flight: let them finish gracefully without killing any active wave
  return { fired: false, lastFiredSec };
}

/**
 * Resolves a guaranteed collision-free 3D camera position for any (azimuth, elevation, distance)
 * so zooming and orbiting from ANY 360-degree angle can NEVER clip into the cliff walls, summit
 * plateau, or talus slopes.
 */
export function resolveSafeCameraPosition(
  lookTarget: THREE.Vector3,
  az: number,
  el: number,
  dist: number,
): THREE.Vector3 {
  const sinAz = Math.sin(az);
  const cosAz = Math.cos(az);
  const cosEl = Math.cos(el);
  const sinEl = Math.sin(el);

  let effectiveDist = dist;
  let cx = lookTarget.x + sinAz * cosEl * effectiveDist;
  let cy = Math.max(4.4, lookTarget.y + sinEl * effectiveDist);
  let cz = lookTarget.z + cosAz * cosEl * effectiveDist;

  // If camera is below summit overhang height, push smoothly outside the sheer cliff perimeter (rimDist >= 6.2)
  const cliffClearance = 6.2;
  const summitClearHeight = 26.8;
  if (cy < summitClearHeight) {
    for (let step = 0; step < 28; step++) {
      if (evaluateRimDistance(cx, cz) >= cliffClearance) break;
      effectiveDist += 1.6;
      cx = lookTarget.x + sinAz * cosEl * effectiveDist;
      cy = Math.max(4.4, lookTarget.y + sinEl * effectiveDist);
      cz = lookTarget.z + cosAz * cosEl * effectiveDist;
      if (cy >= summitClearHeight) break;
    }
  }

  // Enforce vertical clearance over a 5-point footprint around (cx, cz) so near-plane never kisses stone
  const rFoot = 2.4;
  const maxTerrainY = Math.max(
    sampleLandscapeHeight(cx, cz).y,
    sampleLandscapeHeight(cx + rFoot, cz).y,
    sampleLandscapeHeight(cx - rFoot, cz).y,
    sampleLandscapeHeight(cx, cz + rFoot).y,
    sampleLandscapeHeight(cx, cz - rFoot).y,
  );
  cy = Math.max(cy, maxTerrainY + 3.8);

  return new THREE.Vector3(cx, cy, cz);
}

export class AuyanScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunDir: THREE.Vector3;
  private readonly lookTarget: THREE.Vector3;

  private readonly pixelRatioUniform = { value: 1 };
  private readonly datumYUniform = { value: 14.0 };
  private readonly pulseYsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES).fill(-20) };
  private readonly pulseProgsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES) };
  private readonly pulseStrsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES) };
  private readonly uniformsToTick: Array<{ uTime: { value: number } }> = [];
  private readonly onFirstInteract?: () => void;

  private rafId = 0;
  private startTime = performance.now();
  // Pool of 6 independent Lacquer Crimson waves — live waves are NEVER evicted mid-flight!
  private readonly pulseStartsSec: number[] = [0.25, -100, -100, -100, -100, -100];
  private lastPulseFiredSec = 0.25;
  private disposed = false;
  private hasInteracted = false;

  private desired: OrbitTarget = { ...HERO_ORBIT };
  private current: OrbitTarget = { ...HERO_ORBIT };
  private pointerX = 0;
  private pointerY = 0;
  private dampedPointerX = 0;
  private dampedPointerY = 0;

  private isDragging = false;
  private activePointerId: number | null = null;
  private lastClientX = 0;
  private lastClientY = 0;
  private dragTravelPx = 0;

  constructor(canvas: HTMLCanvasElement, options?: AuyanSceneOptions) {
    this.canvas = canvas;
    this.onFirstInteract = options?.onFirstInteract;
    const livingInstrument = options?.livingInstrument ?? false;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 context unavailable');
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: true,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.pixelRatioUniform.value = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(0x0a0d16, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = true;

    this.scene = new THREE.Scene();

    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const initFov = w < 640 ? 48 : 37;
    this.camera = new THREE.PerspectiveCamera(initFov, w / h, 0.5, 420);

    // Warm Venezuelan golden dawn light breaking diagonally from east-northeast
    this.sunDir = new THREE.Vector3(0.86, 0.22, 0.46).normalize();
    this.lookTarget = new THREE.Vector3(w < 640 ? 2.4 : 0.6, 10.6, -7.8);

    // Single-pass WebGL2 layers: 8 draw calls (Pure Atmospheric) or 9 (Living Instrument)
    this.buildSky();
    this.buildMonolithTepuy();
    this.buildHorizonBasinMesh();
    this.buildLidarPointCloud();
    this.buildConnectedSaltoAngelRibbon();
    this.buildSaltoAngelMist();
    this.buildThermalMotesLayer();
    this.buildOrographicMistLayer();
    if (livingInstrument) {
      this.buildWindStreamlinesLayer();
    }

    this.bindEvents();
    this.updateCamera(0);
    this.tick();
  }

  public recenter(): void {
    // Shortest-arc unwrap so recentering from any 360-degree angle glides cleanly home
    const twoPi = Math.PI * 2;
    const delta =
      ((((this.current.azimuth - HERO_ORBIT.azimuth + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
    this.current.azimuth = HERO_ORBIT.azimuth + delta;
    this.desired = { ...HERO_ORBIT };
    this.triggerCrimsonPulse();
  }

  private triggerCrimsonPulse(): void {
    const nowSec = (performance.now() - this.startTime) * 0.001;
    const res = allocateCrimsonPulseSlot(this.pulseStartsSec, nowSec, this.lastPulseFiredSec);
    this.lastPulseFiredSec = res.lastFiredSec;
  }

  private markInteracted(): void {
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.onFirstInteract?.();
    }
  }

  private buildSky(): void {
    const geo = new THREE.SphereGeometry(240, 48, 32);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.uniformsToTick.push(uniforms);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 0;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildMonolithTepuy(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildTepuyGeometry(isMobile ? 176 : 240, isMobile ? 148 : 200);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: TEPUY_VERT,
      fragmentShader: TEPUY_FRAG,
      uniforms,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(mesh);
  }

  private buildHorizonBasinMesh(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildHorizonBasin(isMobile ? 76 : 120, isMobile ? 224 : 320);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
      uPulseProgs: this.pulseProgsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: BASIN_VERT,
      fragmentShader: BASIN_FRAG,
      uniforms,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(mesh);
  }

  private buildLidarPointCloud(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildLidarCloud(isMobile ? 8400 : 12000, this.sunDir);
    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: this.pixelRatioUniform,
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: LIDAR_VERT,
      fragmentShader: LIDAR_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = 3;
    points.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(points);
  }

  private buildConnectedSaltoAngelRibbon(): void {
    const geo = buildConnectedWaterfallRibbon(28, 52);
    const uniforms = {
      uTime: { value: 0 },
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATERFALL_RIBBON_VERT,
      fragmentShader: WATERFALL_RIBBON_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(mesh);
  }

  private buildSaltoAngelMist(): void {
    const geo = buildWaterfallParticles(520);
    const uniforms = {
      uTime: { value: 0 },
      uLipPos: { value: WATERFALL_ANCHOR.lip },
      uOutDir: { value: WATERFALL_ANCHOR.outDir },
      uSideDir: { value: WATERFALL_ANCHOR.sideDir },
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
      uDropHeight: { value: WATERFALL_ANCHOR.dropHeight },
      uPixelRatio: this.pixelRatioUniform,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: FALLS_VERT,
      fragmentShader: FALLS_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = 5;
    points.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(points);
  }

  private buildThermalMotesLayer(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildThermalMotes(isMobile ? 260 : 420);
    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: this.pixelRatioUniform,
      uSunDir: { value: this.sunDir },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: MOTES_VERT,
      fragmentShader: MOTES_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = 6;
    points.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(points);
  }

  private buildOrographicMistLayer(): void {
    const geo = buildOrographicMistVeils();
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: MIST_VEIL_VERT,
      fragmentShader: MIST_VEIL_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const mist = new THREE.Mesh(geo, mat);
    mist.renderOrder = 7;
    mist.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(mist);
  }

  private buildWindStreamlinesLayer(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildWindStreamlines(isMobile ? 24 : 36);
    const uniforms = {
      uTime: { value: 0 },
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: WIND_STREAM_VERT,
      fragmentShader: WIND_STREAM_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const streams = new THREE.Mesh(geo, mat);
    streams.renderOrder = 8;
    streams.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.scene.add(streams);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.camera.aspect = w / h;
    this.camera.fov = w < 640 ? 48 : 37;
    this.camera.updateProjectionMatrix();
    this.lookTarget.x = w < 640 ? 2.4 : 0.6;

    this.pixelRatioUniform.value = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.dragTravelPx = 0;
    this.canvas.classList.add('dragging');
    this.canvas.setPointerCapture(e.pointerId);
    this.markInteracted();
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    this.pointerX = (e.clientX / w - 0.5) * 2.0;
    this.pointerY = (e.clientY / h - 0.5) * 2.0;

    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    const dx = e.clientX - this.lastClientX;
    const dy = e.clientY - this.lastClientY;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.dragTravelPx += Math.hypot(dx, dy);

    // Natural phone-scroll drag on BOTH axes (full 360-degree azimuth orbit):
    // drag right -> mountain moves right (camera orbits left: azimuth -= dx * 0.0042)
    // drag down  -> mountain moves down  (camera tilts up:   elevation += dy * 0.0032)
    this.desired.azimuth -= dx * 0.0042;
    this.desired.elevation = THREE.MathUtils.clamp(
      this.desired.elevation + dy * 0.0032,
      -0.04,
      0.58,
    );
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    const wasClick = this.dragTravelPx < 6;
    this.isDragging = false;
    this.activePointerId = null;
    this.canvas.classList.remove('dragging');
    if (wasClick) {
      this.triggerCrimsonPulse();
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.desired.distance = THREE.MathUtils.clamp(
      this.desired.distance + e.deltaY * 0.022,
      36.0,
      82.0,
    );
    this.markInteracted();
  };

  private updateDatumUniforms(elapsedSec: number): void {
    // Slow-breathing interactive Lacquer Crimson elevation datum responding subtly to cursor height
    const cursorElev = THREE.MathUtils.clamp(12.8 - this.dampedPointerY * 8.6, 2.8, 22.8);
    const breath = Math.sin(elapsedSec * 0.34) * 1.15;
    this.datumYUniform.value = THREE.MathUtils.clamp(cursorElev + breath, 2.2, 23.2);

    // Evaluate all 6 concurrent Lacquer Crimson wave slots independently (live waves never vanish!)
    const ys = this.pulseYsUniform.value;
    const progs = this.pulseProgsUniform.value;
    const strs = this.pulseStrsUniform.value;

    for (let i = 0; i < MAX_CONCURRENT_PULSES; i++) {
      const age = elapsedSec - this.pulseStartsSec[i]!;
      if (age >= 0 && age <= PULSE_DURATION_SEC) {
        const p = age / PULSE_DURATION_SEC;
        const eased = 1.0 - Math.pow(1.0 - p, 2.2);
        progs[i] = eased;
        ys[i] = -0.5 + eased * 26.5;
        const fadeIn = Math.min(1.0, p / 0.12);
        const fadeOut = Math.min(1.0, (1.0 - p) / 0.28);
        strs[i] = fadeIn * fadeOut;
      } else {
        ys[i] = -20;
        progs[i] = 0;
        strs[i] = 0;
      }
    }
  }

  private updateCamera(elapsedSec: number): void {
    const damp = 0.075;
    this.current.azimuth += (this.desired.azimuth - this.current.azimuth) * damp;
    this.current.elevation += (this.desired.elevation - this.current.elevation) * damp;
    this.current.distance += (this.desired.distance - this.current.distance) * damp;

    this.dampedPointerX += (this.pointerX - this.dampedPointerX) * 0.045;
    this.dampedPointerY += (this.pointerY - this.dampedPointerY) * 0.045;

    const breatheAz = Math.sin(elapsedSec * 0.14) * 0.016;
    const breatheEl = Math.cos(elapsedSec * 0.11) * 0.005;

    const az = this.current.azimuth + breatheAz + this.dampedPointerX * 0.04;
    const el = THREE.MathUtils.clamp(
      this.current.elevation + breatheEl - this.dampedPointerY * 0.02,
      -0.04,
      0.62,
    );
    const dist = this.current.distance;

    const safePos = resolveSafeCameraPosition(this.lookTarget, az, el, dist);
    this.camera.position.copy(safePos);
    this.camera.lookAt(this.lookTarget);
  }

  private readonly tick = (): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const elapsed = (performance.now() - this.startTime) * 0.001;
    for (const u of this.uniformsToTick) {
      u.uTime.value = elapsed;
    }

    this.updateCamera(elapsed);
    this.updateDatumUniforms(elapsed);

    // Single-pass WebGL2 render — zero depth prepass, 8 draw calls total
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('wheel', this.handleWheel);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else {
          obj.material.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}
