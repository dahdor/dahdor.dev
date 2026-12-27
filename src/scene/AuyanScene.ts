import * as THREE from 'three';
import {
  BASIN_FRAG,
  BASIN_VERT,
  FALLS_FRAG,
  FALLS_VERT,
  LIDAR_FRAG,
  LIDAR_VERT,
  SKY_FRAG,
  SKY_VERT,
  TEPUY_FRAG,
  TEPUY_VERT,
  WATERFALL_RIBBON_FRAG,
  WATERFALL_RIBBON_VERT,
} from './shaders';
import {
  buildConnectedWaterfallRibbon,
  buildHorizonBasin,
  buildLidarCloud,
  buildTepuyGeometry,
  buildWaterfallParticles,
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

// Strict single-pass draw-call budget (<= 6):
// 1. Sky dome  2. Asymmetric contour tepuy  3. 360-deg horizon basin
// 4. LiDAR cloud  5. Connected summit-river & Salto Angel silk veil  6. Subtle plunge mist wisps
export const DRAW_CALL_COUNT = 6;

const PULSE_DURATION_SEC = 2.4;

export class AuyanScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunDir: THREE.Vector3;
  private readonly lookTarget: THREE.Vector3;

  private readonly pixelRatioUniform = { value: 1 };
  private readonly datumYUniform = { value: 14.0 };
  private readonly pulseYUniform = { value: -10.0 };
  private readonly pulseProgressUniform = { value: 0.0 };
  private readonly pulseStrengthUniform = { value: 0.0 };
  private readonly uniformsToTick: Array<{ uTime: { value: number } }> = [];
  private readonly onFirstInteract?: () => void;

  private rafId = 0;
  private startTime = performance.now();
  private pulseStartSec = 0.25; // Gentle signature Lacquer Crimson entrance scan on arrival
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

  constructor(canvas: HTMLCanvasElement, onFirstInteract?: () => void) {
    this.canvas = canvas;
    this.onFirstInteract = onFirstInteract;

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

    // Exactly 6 single-pass draw calls total (<= 6 GPU budget)
    this.buildSky();
    this.buildMonolithTepuy();
    this.buildHorizonBasinMesh();
    this.buildLidarPointCloud();
    this.buildConnectedSaltoAngelRibbon();
    this.buildSaltoAngelMist();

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
    this.pulseStartSec = (performance.now() - this.startTime) * 0.001;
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
      uPulseY: this.pulseYUniform,
      uPulseStrength: this.pulseStrengthUniform,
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
    const geo = buildHorizonBasin(56, 216);
    const mat = new THREE.ShaderMaterial({
      vertexShader: BASIN_VERT,
      fragmentShader: BASIN_FRAG,
      uniforms: {
        uSunDir: { value: this.sunDir },
        uPulseProgress: this.pulseProgressUniform,
        uPulseStrength: this.pulseStrengthUniform,
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildLidarPointCloud(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildLidarCloud(isMobile ? 8400 : 12000, this.sunDir);
    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: this.pixelRatioUniform,
      uDatumY: this.datumYUniform,
      uPulseY: this.pulseYUniform,
      uPulseStrength: this.pulseStrengthUniform,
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
      uPulseY: this.pulseYUniform,
      uPulseStrength: this.pulseStrengthUniform,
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
      26.0,
      82.0,
    );
    this.markInteracted();
  };

  private updateDatumUniforms(elapsedSec: number): void {
    // Slow-breathing interactive Lacquer Crimson elevation datum responding subtly to cursor height
    const cursorElev = THREE.MathUtils.clamp(12.8 - this.dampedPointerY * 8.6, 2.8, 22.8);
    const breath = Math.sin(elapsedSec * 0.34) * 1.15;
    this.datumYUniform.value = THREE.MathUtils.clamp(cursorElev + breath, 2.2, 23.2);

    // Ascending Lacquer Crimson scan pulse from base to summit on click / Space / brand recenter
    const pulseAge = elapsedSec - this.pulseStartSec;
    if (pulseAge >= 0 && pulseAge <= PULSE_DURATION_SEC) {
      const p = pulseAge / PULSE_DURATION_SEC;
      const eased = 1.0 - Math.pow(1.0 - p, 2.2);
      this.pulseProgressUniform.value = eased;
      this.pulseYUniform.value = -0.5 + eased * 26.5;
      const fadeIn = Math.min(1.0, p / 0.12);
      const fadeOut = Math.min(1.0, (1.0 - p) / 0.28);
      this.pulseStrengthUniform.value = fadeIn * fadeOut;
    } else {
      this.pulseStrengthUniform.value = 0.0;
      this.pulseProgressUniform.value = 0.0;
      this.pulseYUniform.value = -20.0;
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
      -0.06,
      0.62,
    );
    const dist = this.current.distance;

    const horiz = Math.cos(el) * dist;
    this.camera.position.set(
      this.lookTarget.x + Math.sin(az) * horiz,
      Math.max(3.8, this.lookTarget.y + Math.sin(el) * dist),
      this.lookTarget.z + Math.cos(az) * horiz,
    );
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

    // Single-pass WebGL2 render — zero depth prepass, 5 draw calls total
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
