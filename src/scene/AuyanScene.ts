import {
  AdditiveBlending,
  BackSide,
  type BufferGeometry,
  DoubleSide,
  LessEqualDepth,
  MathUtils,
  Mesh,
  NormalBlending,
  NoToneMapping,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';

import {
  HERO_ORBIT,
  ORBIT_BOUNDS,
  type OrbitTarget,
  resolveSafeCameraPosition,
  shortestArcAzimuth,
} from './camera';
import { allocateCrimsonPulseSlot, evaluatePulseUniforms, MAX_CONCURRENT_PULSES } from './pulse';
import { AdaptiveDprController, type QualityProfile, selectQualityProfile } from './quality';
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

// Single-pass draw-call budget (opaque terrain first for Early-Z sky rejection):
// 0. Auyan-tepuy monolith  1. 360-deg Gran Sabana basin  2. Sky dome (far plane, LEQUAL)
// 3. LiDAR cloud  4. Connected Salto Angel ribbon  5. Plunge mist wisps
// 6. Thermal air motes  7. 3D canyon mist veils
export const DRAW_CALL_COUNT = 8;

export interface AuyanSceneOptions {
  onFirstInteract?: () => void;
  onReady?: () => void;
  onContextLost?: () => void;
}

function probeRendererName(gl: WebGL2RenderingContext): string {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (dbg) {
    const unmasked: unknown = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
    if (typeof unmasked === 'string') return unmasked;
  }
  const fallback: unknown = gl.getParameter(gl.RENDERER);
  return typeof fallback === 'string' ? fallback : '';
}

export class AuyanScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly sunDir: Vector3;
  private readonly lookTarget: Vector3;
  private readonly quality: QualityProfile;
  private readonly dprController: AdaptiveDprController;

  private readonly pixelRatioUniform = { value: 1 };
  private readonly datumYUniform = { value: 14.0 };
  private readonly pulseYsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES).fill(-20) };
  private readonly pulseProgsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES) };
  private readonly pulseStrsUniform = { value: new Float32Array(MAX_CONCURRENT_PULSES) };
  private readonly uniformsToTick: Array<{ uTime: { value: number } }> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly safeCameraPos = new Vector3();
  private readonly onFirstInteract?: () => void;
  private readonly onReady?: () => void;
  private readonly onContextLost?: () => void;

  private rafId = 0;
  private elapsedSec = 0;
  private lastFrameMs = performance.now();
  private readonly pulseStartsSec: number[] = [0.25, -100, -100, -100, -100, -100];
  private lastPulseFiredSec = 0.25;
  private disposed = false;
  private hasInteracted = false;
  private hasPaintedFirstFrame = false;
  private lastRenderW = 0;
  private lastRenderH = 0;
  private lastAppliedDpr = 0;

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
    this.onReady = options?.onReady;
    this.onContextLost = options?.onContextLost;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 context unavailable');
    }

    const nav = navigator as Navigator & { deviceMemory?: number };
    this.quality = selectQualityProfile({
      rendererName: probeRendererName(gl),
      viewportWidth: window.innerWidth,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: nav.deviceMemory,
    });
    const baseDpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr);
    const floorDpr = Math.min(baseDpr, this.quality.minDpr);
    this.dprController = new AdaptiveDprController(floorDpr / Math.max(baseDpr, 0.01));

    this.renderer = new WebGLRenderer({
      canvas,
      context: gl,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.applyRendererDpr();
    this.renderer.setClearColor(0x0a0d16, 1);
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.autoClear = true;

    this.scene = new Scene();

    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const initFov = w < 640 ? 48 : 37;
    this.camera = new PerspectiveCamera(initFov, w / h, 0.5, 420);

    this.sunDir = new Vector3(0.86, 0.22, 0.46).normalize();
    this.lookTarget = new Vector3(w < 640 ? 2.4 : 0.6, 10.6, -7.8);

    // Opaque terrain renders first so GPU Early-Z discards occluded sky pixels.
    const tepuyGeo = this.buildMonolithTepuy();
    this.buildHorizonBasinMesh();
    this.buildSky();
    this.buildLidarPointCloud(tepuyGeo);
    this.buildConnectedSaltoAngelRibbon();
    this.buildSaltoAngelMist();
    this.buildThermalMotesLayer();
    this.buildOrographicMistLayer();

    this.bindEvents();
    this.updateCamera(0, 1 / 60);
    this.updateDatumUniforms(0);
    this.lastFrameMs = performance.now();
    this.tick();
  }

  public recenter(): void {
    this.current.azimuth = shortestArcAzimuth(this.current.azimuth, HERO_ORBIT.azimuth);
    this.desired = { ...HERO_ORBIT };
    this.triggerCrimsonPulse();
  }

  private applyRendererDpr(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const baseDpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr);
    const floorDpr = Math.min(baseDpr, this.quality.minDpr);
    this.dprController.setMinScale(floorDpr / Math.max(baseDpr, 0.01));

    const effectiveDpr = Math.max(
      floorDpr,
      Number((baseDpr * this.dprController.getScale()).toFixed(3)),
    );
    if (w === this.lastRenderW && h === this.lastRenderH && effectiveDpr === this.lastAppliedDpr) {
      return;
    }
    this.lastRenderW = w;
    this.lastRenderH = h;
    this.lastAppliedDpr = effectiveDpr;
    this.pixelRatioUniform.value = effectiveDpr;
    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.setSize(w, h, false);
  }

  private triggerCrimsonPulse(): void {
    const res = allocateCrimsonPulseSlot(
      this.pulseStartsSec,
      this.elapsedSec,
      this.lastPulseFiredSec,
    );
    this.lastPulseFiredSec = res.lastFiredSec;
  }

  private markInteracted(): void {
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.onFirstInteract?.();
    }
  }

  private buildMonolithTepuy(): BufferGeometry {
    const geo = buildTepuyGeometry(this.quality.tepuySegX, this.quality.tepuySegZ);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
    };
    const mat = new ShaderMaterial({
      vertexShader: TEPUY_VERT,
      fragmentShader: TEPUY_FRAG,
      uniforms,
    });
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 0;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    this.scene.add(mesh);
    return geo;
  }

  private buildHorizonBasinMesh(): void {
    const geo = buildHorizonBasin(this.quality.basinRadial, this.quality.basinAngular);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
      uPulseProgs: this.pulseProgsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new ShaderMaterial({
      vertexShader: BASIN_VERT,
      fragmentShader: BASIN_FRAG,
      uniforms,
    });
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    this.scene.add(mesh);
  }

  private buildSky(): void {
    const geo = new SphereGeometry(1, 32, 20);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
    };
    const mat = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms,
      side: BackSide,
      depthTest: true,
      depthFunc: LessEqualDepth,
      depthWrite: false,
    });
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildLidarPointCloud(tepuyGeo: BufferGeometry): void {
    const geo = buildLidarCloud(this.quality.lidarPoints, this.sunDir, tepuyGeo);
    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: this.pixelRatioUniform,
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new ShaderMaterial({
      vertexShader: LIDAR_VERT,
      fragmentShader: LIDAR_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const points = new Points(geo, mat);
    points.renderOrder = 3;
    points.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    this.scene.add(points);
  }

  private buildConnectedSaltoAngelRibbon(): void {
    const geo = buildConnectedWaterfallRibbon(24, 44);
    const uniforms = {
      uTime: { value: 0 },
      uDatumY: this.datumYUniform,
      uPulseYs: this.pulseYsUniform,
      uPulseStrs: this.pulseStrsUniform,
    };
    const mat = new ShaderMaterial({
      vertexShader: WATERFALL_RIBBON_VERT,
      fragmentShader: WATERFALL_RIBBON_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: DoubleSide,
    });
    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    this.scene.add(mesh);
  }

  private buildSaltoAngelMist(): void {
    const geo = buildWaterfallParticles(this.quality.fallsPoints);
    const uniforms = {
      uTime: { value: 0 },
      uLipPos: { value: WATERFALL_ANCHOR.lip },
      uOutDir: { value: WATERFALL_ANCHOR.outDir },
      uSideDir: { value: WATERFALL_ANCHOR.sideDir },
      uPlungePos: { value: WATERFALL_ANCHOR.basePos },
      uDropHeight: { value: WATERFALL_ANCHOR.dropHeight },
      uPixelRatio: this.pixelRatioUniform,
    };
    const mat = new ShaderMaterial({
      vertexShader: FALLS_VERT,
      fragmentShader: FALLS_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    const points = new Points(geo, mat);
    points.renderOrder = 5;
    points.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.disposables.push(geo, mat);
    this.scene.add(points);
  }

  private buildThermalMotesLayer(): void {
    const geo = buildThermalMotes(this.quality.motePoints);
    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: this.pixelRatioUniform,
      uSunDir: { value: this.sunDir },
    };
    const mat = new ShaderMaterial({
      vertexShader: MOTES_VERT,
      fragmentShader: MOTES_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const points = new Points(geo, mat);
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
    const mat = new ShaderMaterial({
      vertexShader: MIST_VEIL_VERT,
      fragmentShader: MIST_VEIL_FRAG,
      uniforms,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
    });
    const mist = new Mesh(geo, mat);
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
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('lostpointercapture', this.handleLostPointerCapture);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);

    this.camera.aspect = w / h;
    this.camera.fov = w < 640 ? 48 : 37;
    this.camera.updateProjectionMatrix();
    this.lookTarget.x = w < 640 ? 2.4 : 0.6;
    this.applyRendererDpr();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (this.rafId === 0) {
      this.lastFrameMs = performance.now();
      this.tick();
    }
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
    this.desired.elevation = MathUtils.clamp(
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
    this.desired.distance = MathUtils.clamp(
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
    const cursorElev = MathUtils.clamp(12.8 - this.dampedPointerY * 8.6, 2.8, 22.8);
    const breath = Math.sin(elapsedSec * 0.34) * 1.15;
    this.datumYUniform.value = MathUtils.clamp(cursorElev + breath, 2.2, 23.2);

    evaluatePulseUniforms(this.pulseStartsSec, elapsedSec, {
      ys: this.pulseYsUniform.value,
      progs: this.pulseProgsUniform.value,
      strs: this.pulseStrsUniform.value,
    });
  }

  private updateCamera(elapsedSec: number, dtSec: number): void {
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
    const el = MathUtils.clamp(
      this.current.elevation + breatheEl - this.dampedPointerY * 0.02,
      ORBIT_BOUNDS.minElevation,
      ORBIT_BOUNDS.maxRenderElevation,
    );
    resolveSafeCameraPosition(this.lookTarget, az, el, this.current.distance, this.safeCameraPos);
    this.camera.position.copy(this.safeCameraPos);
    this.camera.lookAt(this.lookTarget);
  }

  private readonly tick = (): void => {
    if (this.disposed || document.hidden) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const nowMs = performance.now();
    const rawDtMs = Math.max(nowMs - this.lastFrameMs, 0.5);
    this.lastFrameMs = nowMs;
    const dtSec = Math.min(rawDtMs * 0.001, 0.1);
    this.elapsedSec += dtSec;

    if (this.hasPaintedFirstFrame && this.dprController.recordFrame(rawDtMs, this.elapsedSec)) {
      this.applyRendererDpr();
    }

    for (const u of this.uniformsToTick) {
      u.uTime.value = this.elapsedSec;
    }

    this.updateCamera(this.elapsedSec, dtSec);
    this.updateDatumUniforms(this.elapsedSec);
    this.renderer.render(this.scene, this.camera);

    if (!this.hasPaintedFirstFrame) {
      this.hasPaintedFirstFrame = true;
      this.onReady?.();
    }
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.resetDragState();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerEnd);
    window.removeEventListener('pointercancel', this.handlePointerEnd);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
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
