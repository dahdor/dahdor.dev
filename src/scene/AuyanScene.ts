import * as THREE from 'three';
import {
  CLOUD_FRAG,
  CLOUD_VERT,
  RAY_FRAG,
  RAY_VERT,
  SKY_FRAG,
  SKY_VERT,
  TERRAIN_FRAG,
  TERRAIN_VERT,
  WATERFALL_FRAG,
  WATERFALL_VERT,
} from './shaders';

// Exact baked Copernicus DEM GLO-30 metadata for Auyan-tepuy & Salto Angel
export const TERRAIN_SIZE = 44.0;
export const TERRAIN_HEIGHT = 6.2;
export const DEM_SIZE = 512.0;

// Real GPS coordinates of Salto Angel mapped into our baked 512x512 DEM crop
export const SALTO_ANGEL = {
  lipUV: [0.4951, 0.3581] as const,
  lipH: 0.613,
  baseUV: [0.5264, 0.3307] as const,
  baseH: 0.1165,
};

export interface OrbitTarget {
  azimuth: number;
  elevation: number;
  distance: number;
}

// Monumental Tonada por Ella aerial vista: full Auyan-tepuy massif rising out of dawn clouds
// with Canon del Diablo & Salto Angel framed squarely in sunlit relief.
export const HERO_ORBIT: OrbitTarget = {
  azimuth: 0.42,
  elevation: 0.33,
  distance: 35.5,
};

export function demUvToWorld(u: number, rowFrac: number, hNorm: number): THREE.Vector3 {
  return new THREE.Vector3(
    (u - 0.5) * TERRAIN_SIZE,
    hNorm * TERRAIN_HEIGHT,
    (rowFrac - 0.5) * TERRAIN_SIZE,
  );
}

export class AuyanScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunDir: THREE.Vector3;
  private readonly lookTarget: THREE.Vector3;

  private readonly uniformsToTick: Array<{ uTime: { value: number } }> = [];
  private readonly onFirstInteract?: () => void;

  private rafId = 0;
  private startTime = performance.now();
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    const initFov = window.innerWidth < 640 ? 46 : 36;
    this.camera = new THREE.PerspectiveCamera(
      initFov,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.5,
      400,
    );

    // Low golden dawn sun grazing from east-northeast across the sheer sandstone cliffs
    this.sunDir = new THREE.Vector3(0.88, 0.21, -0.42).normalize();
    this.lookTarget = new THREE.Vector3(0.0, 2.5, -1.8);

    this.buildSky();
    this.buildHorizonSea();
    this.buildClouds();
    this.buildSaltoAngel();
    this.buildDawnRays();
    this.loadRealAuyanTerrain();
    this.bindEvents();
    this.updateCamera(0);
    this.tick();
  }

  public recenter(): void {
    this.desired = { ...HERO_ORBIT };
  }

  private markInteracted(): void {
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.onFirstInteract?.();
    }
  }

  private buildSky(): void {
    const geo = new THREE.SphereGeometry(200, 48, 32);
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
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  private loadRealAuyanTerrain(): void {
    const loader = new THREE.TextureLoader();
    loader.load('/auyan-dem.png', (tex) => {
      if (this.disposed) {
        tex.dispose();
        return;
      }
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;

      const segments = window.innerWidth < 768 ? 220 : 340;
      const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segments, segments);
      geo.rotateX(-Math.PI / 2);

      const uniforms = {
        uDemTex: { value: tex },
        uDemSize: { value: DEM_SIZE },
        uTerrainSize: { value: TERRAIN_SIZE },
        uTerrainHeight: { value: TERRAIN_HEIGHT },
        uSunDir: { value: this.sunDir },
        uTime: { value: 0 },
      };

      const mat = new THREE.ShaderMaterial({
        vertexShader: TERRAIN_VERT,
        fragmentShader: TERRAIN_FRAG,
        uniforms,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.uniformsToTick.push(uniforms);
      this.scene.add(mesh);
    });
  }

  private buildHorizonSea(): void {
    // Seamless misty savanna cloud floor extending to the sky dome so the DEM edge is invisible
    const geo = new THREE.PlaneGeometry(360, 360, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uSunDir;
        varying vec3 vWorldPos;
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
        void main() {
          vec3 V = normalize(vWorldPos - cameraPosition);
          vec3 L = normalize(uSunDir);
          float azWarm = pow(max(dot(normalize(V.xz + vec2(0.0001)), normalize(L.xz + vec2(0.0001))), 0.0), 2.0);
          vec3 horizonSea = mix(vec3(0.155, 0.145, 0.175), vec3(0.54, 0.29, 0.17), 0.25 + 0.75 * azWarm);
          gl_FragColor = vec4(linearToSrgb(acesFilm(horizonSea)), 1.0);
        }
      `,
      uniforms: { uSunDir: { value: this.sunDir } },
      depthWrite: false,
    });
    const sea = new THREE.Mesh(geo, mat);
    sea.position.y = -0.08;
    sea.renderOrder = 0;
    this.scene.add(sea);
  }

  private buildClouds(): void {
    // Sculptural billowing dawn cloud sea pooling around the massif & spilling over the rim
    const layers = [
      { x: 0.0, y: 1.05, z: -1.5, size: 78, opacity: 0.78, seed: 1.3, scale: 3.0 },
      { x: 2.0, y: 2.15, z: -3.2, size: 60, opacity: 0.52, seed: 4.9, scale: 3.8 },
      { x: -1.5, y: 3.45, z: -2.0, size: 46, opacity: 0.32, seed: 7.4, scale: 4.5 },
      { x: 3.2, y: 4.55, z: -4.4, size: 32, opacity: 0.30, seed: 11.2, scale: 5.2 },
    ];

    for (const layer of layers) {
      const geo = new THREE.PlaneGeometry(layer.size, layer.size, 1, 1);
      geo.rotateX(-Math.PI / 2);
      const uniforms = {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
        uOpacity: { value: layer.opacity },
        uSeed: { value: layer.seed },
        uScale: { value: layer.scale },
      };
      const mat = new THREE.ShaderMaterial({
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(layer.x, layer.y, layer.z);
      mesh.renderOrder = 2;
      this.uniformsToTick.push(uniforms);
      this.scene.add(mesh);
    }
  }

  private buildSaltoAngel(): void {
    const lip = demUvToWorld(SALTO_ANGEL.lipUV[0], SALTO_ANGEL.lipUV[1], SALTO_ANGEL.lipH);
    const base = demUvToWorld(SALTO_ANGEL.baseUV[0], SALTO_ANGEL.baseUV[1], SALTO_ANGEL.baseH);

    // Offset cleanly proud of the sheer cliff wall into Canon del Diablo open air
    // Lock top strictly at lip.y - 0.12 so it originates right off the sandstone rim (never pokes above!)
    const dirXZ = new THREE.Vector3(base.x - lip.x, 0, base.z - lip.z).normalize();
    const fallX = lip.x + dirXZ.x * 0.78;
    const fallZ = lip.z + dirXZ.z * 0.78;
    const topY = lip.y - 0.12;
    const fallHeight = Math.max(topY - base.y, 2.5);
    const midY = topY - fallHeight * 0.5;

    const geo = new THREE.PlaneGeometry(1.42, fallHeight, 4, 24);
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATERFALL_VERT,
      fragmentShader: WATERFALL_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const angle = Math.atan2(dirXZ.x, dirXZ.z);
    for (const rotOffset of [0, Math.PI * 0.5]) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(fallX, midY, fallZ);
      mesh.rotation.y = angle + rotOffset;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
    }
    this.uniformsToTick.push(uniforms);

    // Soft rising spray mist cloud pooling right at the base of Salto Angel inside Canon del Diablo
    const mistGeo = new THREE.PlaneGeometry(6.5, 6.5, 1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    const mistUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
      uOpacity: { value: 0.62 },
      uSeed: { value: 15.6 },
      uScale: { value: 3.4 },
    };
    const mistMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      uniforms: mistUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mistMesh = new THREE.Mesh(mistGeo, mistMat);
    mistMesh.position.set(fallX + dirXZ.x * 0.5, base.y + 0.95, fallZ + dirXZ.z * 0.5);
    mistMesh.renderOrder = 3;
    this.uniformsToTick.push(mistUniforms);
    this.scene.add(mistMesh);
  }

  private buildDawnRays(): void {
    const geo = new THREE.PlaneGeometry(34, 18, 1, 1);
    const uniforms = { uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      vertexShader: RAY_VERT,
      fragmentShader: RAY_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const rays = new THREE.Mesh(geo, mat);
    rays.position.set(9.0, 7.2, -7.0);
    rays.rotation.set(0.06, -0.62, -0.32);
    rays.renderOrder = 4;
    this.uniformsToTick.push(uniforms);
    this.scene.add(rays);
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
    this.camera.aspect = w / h;
    this.camera.fov = w < 640 ? 46 : 36;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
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

    this.desired.azimuth -= dx * 0.0052;
    this.desired.elevation = THREE.MathUtils.clamp(
      this.desired.elevation + dy * 0.0036,
      0.18,
      0.78,
    );
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    this.isDragging = false;
    this.activePointerId = null;
    this.canvas.classList.remove('dragging');
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.desired.distance = THREE.MathUtils.clamp(
      this.desired.distance + e.deltaY * 0.015,
      22.0,
      46.0,
    );
    this.markInteracted();
  };

  private updateCamera(elapsedSec: number): void {
    const damp = 0.065;
    this.current.azimuth += (this.desired.azimuth - this.current.azimuth) * damp;
    this.current.elevation += (this.desired.elevation - this.current.elevation) * damp;
    this.current.distance += (this.desired.distance - this.current.distance) * damp;

    this.dampedPointerX += (this.pointerX - this.dampedPointerX) * 0.04;
    this.dampedPointerY += (this.pointerY - this.dampedPointerY) * 0.04;

    const breatheAz = Math.sin(elapsedSec * 0.13) * 0.022;
    const breatheEl = Math.cos(elapsedSec * 0.10) * 0.007;

    const az = this.current.azimuth + breatheAz - this.dampedPointerX * 0.055;
    const el = THREE.MathUtils.clamp(
      this.current.elevation + breatheEl - this.dampedPointerY * 0.028,
      0.16,
      0.82,
    );
    const dist = this.current.distance;

    const horiz = Math.cos(el) * dist;
    this.camera.position.set(
      this.lookTarget.x + Math.sin(az) * horiz,
      this.lookTarget.y + Math.sin(el) * dist,
      this.lookTarget.z - Math.cos(az) * horiz,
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
    this.renderer.dispose();
  }
}
