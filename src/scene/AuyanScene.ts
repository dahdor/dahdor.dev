import * as THREE from 'three';

import {
  HERO_ORBIT,
  ORBIT_BOUNDS,
  type OrbitTarget,
  resolveSafeCameraPosition,
  shortestArcAzimuth,
} from './camera';
import { allocateCrimsonPulseSlot, evaluatePulseUniforms, MAX_CONCURRENT_PULSES } from './pulse';
import {
  BASIN_FRAG,
  BASIN_VERT,
  MIST_VEIL_FRAG,
  MIST_VEIL_VERT,
  SKY_FRAG,
  SKY_VERT,
  TEPUY_FRAG,
  TEPUY_VERT,
} from './shaders/environment';
import {
  FALLS_FRAG,
  FALLS_VERT,
  LIDAR_FRAG,
  LIDAR_VERT,
  MOTES_FRAG,
  MOTES_VERT,
  WATERFALL_RIBBON_FRAG,
  WATERFALL_RIBBON_VERT,
} from './shaders/particles';
import {
  buildConnectedWaterfallRibbon,
  buildHorizonBasin,
  buildLidarCloud,
  buildOrographicMistVeils,
  buildTepuyGeometry,
  buildThermalMotes,
  buildWaterfallParticles,
  WATERFALL_ANCHOR,
} from './terrain';

// Single-pass draw-call budget:
// 1. Sky dome  2. Auyan-tepuy monolith  3. 360-deg Gran Sabana basin  4. LiDAR cloud
// 5. Connected Salto Angel ribbon  6. Plunge mist wisps  7. Thermal air motes  8. 3D canyon mist veils
export const DRAW_CALL_COUNT = 8;

export interface AuyanSceneOptions {
  onFirstInteract?: () => void;
  onContextLost?: () => void;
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
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly safeCameraPos = new THREE.Vector3();
  private readonly onFirstInteract?: () => void;
  private readonly onContextLost?: () => void;

  private rafId = 0;
  private startTime = performance.now();
  private lastFrameMs = this.startTime;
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
    this.onContextLost = options?.onContextLost;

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

    this.sunDir = new THREE.Vector3(0.86, 0.22, 0.46).normalize();
    this.lookTarget = new THREE.Vector3(w < 640 ? 2.4 : 0.6, 10.6, -7.8);

    this.buildSky();
    this.buildMonolithTepuy();
    this.buildHorizonBasinMesh();
    this.buildLidarPointCloud();
    this.buildConnectedSaltoAngelRibbon();
    this.buildSaltoAngelMist();
    this.buildThermalMotesLayer();
    this.buildOrographicMistLayer();

    this.bindEvents();
    this.updateCamera(0, 1 / 60);
    this.tick();
  }

  public recenter(): void {
    this.current.azimuth = shortestArcAzimuth(this.current.azimuth, HERO_ORBIT.azimuth);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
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
    this.disposables.push(geo, mat);
    this.scene.add(mist);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerEnd);
    window.addEventListener('pointercancel', this.handlePointerEnd);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('lostpointercapture', this.handleLostPointerCapture);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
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

  private resetDragState(): void {
    if (this.activePointerId !== null) {
      try {
        if (this.canvas.hasPointerCapture(this.activePointerId)) {
          this.canvas.releasePointerCapture(this.activePointerId);
        }
      } catch {
        // Ignore if capture was already released by the browser.
      }
    }
    this.isDragging = false;
    this.activePointerId = null;
    this.canvas.classList.remove('dragging');
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.isDragging) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.dragTravelPx = 0;
    this.canvas.classList.add('dragging');
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore environments where pointer capture is unavailable.
    }
    this.markInteracted();
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      this.pointerX = (e.clientX / w - 0.5) * 2.0;
      this.pointerY = (e.clientY / h - 0.5) * 2.0;
    }

    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    const dx = e.clientX - this.lastClientX;
    const dy = e.clientY - this.lastClientY;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.dragTravelPx += Math.hypot(dx, dy);

    // Direct manipulation (phone-scroll polarity) across unclamped 360-degree azimuth.
    this.desired.azimuth -= dx * 0.0042;
    this.desired.elevation = THREE.MathUtils.clamp(
      this.desired.elevation + dy * 0.0032,
      ORBIT_BOUNDS.minElevation,
      ORBIT_BOUNDS.maxElevation,
    );
  };

  private readonly handlePointerEnd = (e: PointerEvent): void => {
    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    const wasClick = e.type === 'pointerup' && this.dragTravelPx < 6;
    this.resetDragState();
    if (wasClick) {
      this.triggerCrimsonPulse();
    }
  };

  private readonly handleLostPointerCapture = (e: PointerEvent): void => {
    if (this.isDragging && e.pointerId === this.activePointerId) {
      this.resetDragState();
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const scale =
      e.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? 100
          : 1;
    this.desired.distance = THREE.MathUtils.clamp(
      this.desired.distance + e.deltaY * scale * 0.022,
      ORBIT_BOUNDS.minDistance,
      ORBIT_BOUNDS.maxDistance,
    );
    this.markInteracted();
  };

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.dispose();
    this.onContextLost?.();
  };

  private updateDatumUniforms(elapsedSec: number): void {
    const cursorElev = THREE.MathUtils.clamp(12.8 - this.dampedPointerY * 8.6, 2.8, 22.8);
    const breath = Math.sin(elapsedSec * 0.34) * 1.15;
    this.datumYUniform.value = THREE.MathUtils.clamp(cursorElev + breath, 2.2, 23.2);

    evaluatePulseUniforms(this.pulseStartsSec, elapsedSec, {
      ys: this.pulseYsUniform.value,
      progs: this.pulseProgsUniform.value,
      strs: this.pulseStrsUniform.value,
    });
  }

  private updateCamera(elapsedSec: number, dtSec: number): void {
    // Frame-rate-independent exponential damping (matches 0.075 / 0.045 per-frame feel at 60Hz).
    const orbitAlpha = 1.0 - Math.exp(-4.7 * dtSec);
    const pointerAlpha = 1.0 - Math.exp(-2.8 * dtSec);
    this.current.azimuth += (this.desired.azimuth - this.current.azimuth) * orbitAlpha;
    this.current.elevation += (this.desired.elevation - this.current.elevation) * orbitAlpha;
    this.current.distance += (this.desired.distance - this.current.distance) * orbitAlpha;

    this.dampedPointerX += (this.pointerX - this.dampedPointerX) * pointerAlpha;
    this.dampedPointerY += (this.pointerY - this.dampedPointerY) * pointerAlpha;

    const breatheAz = Math.sin(elapsedSec * 0.14) * 0.016;
    const breatheEl = Math.cos(elapsedSec * 0.11) * 0.005;

    const az = this.current.azimuth + breatheAz + this.dampedPointerX * 0.04;
    const el = THREE.MathUtils.clamp(
      this.current.elevation + breatheEl - this.dampedPointerY * 0.02,
      ORBIT_BOUNDS.minElevation,
      ORBIT_BOUNDS.maxRenderElevation,
    );
    resolveSafeCameraPosition(this.lookTarget, az, el, this.current.distance, this.safeCameraPos);
    this.camera.position.copy(this.safeCameraPos);
    this.camera.lookAt(this.lookTarget);
  }

  private readonly tick = (): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const nowMs = performance.now();
    const dtSec = Math.min(Math.max((nowMs - this.lastFrameMs) * 0.001, 0.001), 0.1);
    this.lastFrameMs = nowMs;

    const elapsed = (nowMs - this.startTime) * 0.001;
    for (const u of this.uniformsToTick) {
      u.uTime.value = elapsed;
    }

    this.updateCamera(elapsed, dtSec);
    this.updateDatumUniforms(elapsed);
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    this.resetDragState();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerEnd);
    window.removeEventListener('pointercancel', this.handlePointerEnd);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('lostpointercapture', this.handleLostPointerCapture);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);

    for (const resource of this.disposables) {
      resource.dispose();
    }
    this.renderer.dispose();
  }
}
