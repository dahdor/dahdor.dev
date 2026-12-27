import * as THREE from 'three';
import {
  CANOPY_FRAG,
  CANOPY_VERT,
  DISTANT_TEPUY_FRAG,
  DISTANT_TEPUY_VERT,
  SKY_FRAG,
  SKY_VERT,
  SOFT_CLOUD_FRAG,
  SOFT_CLOUD_VERT,
  SPRAY_FRAG,
  SPRAY_VERT,
  TEPUY_FRAG,
  TEPUY_VERT,
  WATERFALL_FRAG,
  WATERFALL_VERT,
} from './shaders';
import {
  buildCanopyTransforms,
  buildDistantHorizonTepuy,
  buildTepuyGeometry,
  buildWaterfallRibbon,
  FALLS_BASE_Y,
  FALLS_LIP,
} from './terrainGen';

export interface OrbitTarget {
  azimuth: number;
  elevation: number;
  distance: number;
}

// Heroic 3/4 oblique Mirador Laime / Tonada por Ella composition:
// Sweeping sunlit Auyan-tepuy prow dropping dramatically on the right into golden sunrise sky
// & distant Gran Sabana tepuy silhouette, with Salto Angel plunging into silky canyon mist & rainforest!
export const HERO_ORBIT: OrbitTarget = {
  azimuth: -0.52,
  elevation: 0.035,
  distance: 44.5,
};

export class AuyanScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly opaqueScene: THREE.Scene;
  private readonly overlayScene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunDir: THREE.Vector3;
  private readonly lookTarget: THREE.Vector3;

  private skyMesh: THREE.Mesh | null = null;
  private canopyMesh: THREE.InstancedMesh | null = null;
  private distantMesh: THREE.Mesh | null = null;

  private depthRT: THREE.WebGLRenderTarget;
  private readonly cloudResolution: THREE.Vector2;
  private readonly sprayPixelRatio: { value: number };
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
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;

    this.opaqueScene = new THREE.Scene();
    this.overlayScene = new THREE.Scene();

    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const initFov = w < 640 ? 48 : 37;
    this.camera = new THREE.PerspectiveCamera(initFov, w / h, 0.5, 420);

    // Warm golden dawn sunlight breaking diagonally from the east-northeast across the sheer cliff face
    this.sunDir = new THREE.Vector3(0.86, 0.22, 0.46).normalize();
    // 3/4 cinematic focal target: shows monumental cliff corner + glowing eastern sky on desktop, centered Salto Angel on mobile
    this.lookTarget = new THREE.Vector3(w < 640 ? 1.0 : 3.2, 14.6, -4.5);

    // Lightweight DepthTexture prepass RT so volumetric clouds soften seamlessly against rock walls
    this.depthRT = this.createDepthTarget(w, h);
    this.cloudResolution = new THREE.Vector2(w * dpr, h * dpr);
    this.sprayPixelRatio = { value: dpr };

    this.buildSky();
    this.buildSculptedTepuy();
    this.buildDistantHorizon();
    this.buildRainforestCanopy();
    this.buildSaltoAngel();
    this.buildDepthSoftClouds();

    this.bindEvents();
    this.updateCamera(0);
    this.tick();
  }

  private createDepthTarget(w: number, h: number): THREE.WebGLRenderTarget {
    const rw = Math.max(256, Math.floor(w * 0.5));
    const rh = Math.max(256, Math.floor(h * 0.5));
    const depthTex = new THREE.DepthTexture(rw, rh);
    depthTex.type = THREE.UnsignedIntType;
    depthTex.format = THREE.DepthFormat;
    return new THREE.WebGLRenderTarget(rw, rh, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: depthTex,
      depthBuffer: true,
      stencilBuffer: false,
    });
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
    const geo = new THREE.SphereGeometry(220, 48, 32);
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
    this.skyMesh = new THREE.Mesh(geo, mat);
    this.opaqueScene.add(this.skyMesh);
  }

  private buildSculptedTepuy(): void {
    const isMobile = window.innerWidth < 768;
    const geo = buildTepuyGeometry(isMobile ? 200 : 280, isMobile ? 170 : 240);
    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: TEPUY_VERT,
      fragmentShader: TEPUY_FRAG,
      uniforms,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.opaqueScene.add(mesh);
  }

  private buildDistantHorizon(): void {
    const geo = buildDistantHorizonTepuy();
    const mat = new THREE.ShaderMaterial({
      vertexShader: DISTANT_TEPUY_VERT,
      fragmentShader: DISTANT_TEPUY_FRAG,
      uniforms: {
        uSunDir: { value: this.sunDir },
      },
    });
    this.distantMesh = new THREE.Mesh(geo, mat);
    this.distantMesh.frustumCulled = false;
    this.opaqueScene.add(this.distantMesh);
  }

  private buildRainforestCanopy(): void {
    const isMobile = window.innerWidth < 768;
    const { matrices, colors, count } = buildCanopyTransforms(isMobile ? 2600 : 5600);
    if (count === 0) return;

    // Indexed smooth-shaded tropical umbrella crown (zero low-poly flat facets, silky canopy blanket!)
    const crownGeo = new THREE.SphereGeometry(0.82, 10, 7);
    const posAttr = crownGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const phi = Math.atan2(vz, vx);
      const lobe = 0.93 + 0.08 * Math.sin(phi * 3.0 + vy * 2.2) + 0.05 * Math.cos(phi * 5.0 - vy * 2.8);
      posAttr.setXYZ(i, vx * lobe, vy * (vy < 0 ? 0.30 : 0.88) * lobe, vz * lobe);
    }
    crownGeo.computeVertexNormals();
    crownGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));

    const uniforms = {
      uSunDir: { value: this.sunDir },
      uTime: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: CANOPY_VERT,
      fragmentShader: CANOPY_FRAG,
      uniforms,
    });

    const inst = new THREE.InstancedMesh(crownGeo, mat, count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      m.fromArray(matrices, i * 16);
      inst.setMatrixAt(i, m);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.frustumCulled = false;
    this.uniformsToTick.push(uniforms);
    this.canopyMesh = inst;
    this.opaqueScene.add(inst);
  }

  private buildSaltoAngel(): void {
    const dropHeight = FALLS_LIP.y - FALLS_BASE_Y;

    // 3 layered parabolic veils for the iconic Salto Angel cascade + 1 delicate eastern bridal-veil trickle
    const ribbons = [
      { lip: FALLS_LIP.clone(), drop: dropHeight, wTop: 1.02, wBot: 3.9, throwZ: 2.65, driftX: 0.95, op: 0.95, seed: 1.1 },
      { lip: FALLS_LIP.clone().add(new THREE.Vector3(0.14, -0.15, 0.28)), drop: dropHeight * 0.96, wTop: 1.48, wBot: 5.2, throwZ: 2.98, driftX: 1.35, op: 0.56, seed: 3.7 },
      { lip: FALLS_LIP.clone().add(new THREE.Vector3(-0.12, -0.22, 0.16)), drop: dropHeight * 0.92, wTop: 0.74, wBot: 2.7, throwZ: 2.42, driftX: 0.72, op: 0.68, seed: 6.4 },
      // Delicate secondary rainwater trickle cleanly proud of the eastern alcove wall
      { lip: new THREE.Vector3(FALLS_LIP.x + 2.35, FALLS_LIP.y + 0.15, FALLS_LIP.z + 1.15), drop: dropHeight * 0.82, wTop: 0.30, wBot: 1.25, throwZ: 2.05, driftX: 0.82, op: 0.26, seed: 12.8 },
    ];

    for (const r of ribbons) {
      const geo = buildWaterfallRibbon(r.lip, r.drop, r.wTop, r.wBot, r.throwZ, r.driftX);
      const uniforms = {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
        uOpacity: { value: r.op },
        uSeed: { value: r.seed },
      };
      const mat = new THREE.ShaderMaterial({
        vertexShader: WATERFALL_VERT,
        fragmentShader: WATERFALL_FRAG,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 10;
      this.uniformsToTick.push(uniforms);
      this.overlayScene.add(mesh);
    }

    // Soft FBM-textured mist wisps & volumetric plunge-pool spray (zero polka dots, zero base ring!)
    const totalParticles = window.innerWidth < 768 ? 260 : 420;
    const dummyPos = new Float32Array(totalParticles * 3);
    const seeds = new Float32Array(totalParticles * 4);
    let s = 9001;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < totalParticles; i++) {
      const isRising = i > totalParticles * 0.42 ? 1.0 : 0.0;
      seeds[i * 4 + 0] = rand();
      seeds[i * 4 + 1] = isRising > 0.5 ? 0.028 + rand() * 0.032 : 0.075 + rand() * 0.085;
      seeds[i * 4 + 2] = isRising > 0.5 ? 4.8 + rand() * 5.8 : 2.6 + rand() * 3.4;
      seeds[i * 4 + 3] = isRising;
    }

    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    ptGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

    const ptUniforms = {
      uTime: { value: 0 },
      uLipPos: { value: FALLS_LIP },
      uDropHeight: { value: dropHeight },
      uPixelRatio: this.sprayPixelRatio,
      uSunDir: { value: this.sunDir },
    };
    const ptMat = new THREE.ShaderMaterial({
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      uniforms: ptUniforms,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(ptGeo, ptMat);
    points.frustumCulled = false;
    points.renderOrder = 11;
    this.uniformsToTick.push(ptUniforms);
    this.overlayScene.add(points);
  }

  private buildDepthSoftClouds(): void {
    // 62 depth-softened volumetric cloud & mist billboards:
    // plunge-pool golden mist, valley mist banks, rim-spilling dawn clouds & eastern prow glow — ZERO hard cuts!
    const cloudDefs: Array<[number, number, number, number, number, number, number]> = [];
    let s = 424242;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    // 0. Luminous golden mist plumes cradling the Salto Angel plunge basin (organic cloud base, zero ring!)
    for (let i = 0; i < 6; i++) {
      const x = FALLS_LIP.x + (rand() - 0.35) * 7.5;
      const z = FALLS_LIP.z + 2.2 + rand() * 4.5;
      const y = FALLS_BASE_Y + 0.8 + rand() * 4.2;
      const sx = 9.5 + rand() * 8.0;
      const sy = 5.5 + rand() * 4.2;
      cloudDefs.push([x, y, z, sx, sy, rand() * 20, 0.42 + rand() * 0.22]);
    }
    // 1. Valley mist banks pooling across Canon del Diablo floor & foreground foothills
    for (let i = 0; i < 24; i++) {
      const x = (rand() - 0.42) * 68;
      const z = 2 + rand() * 28;
      const y = 3.0 + rand() * 4.5;
      const sx = 16 + rand() * 16;
      const sy = 6.5 + rand() * 5.0;
      cloudDefs.push([x, y, z, sx, sy, rand() * 20, 0.42 + rand() * 0.22]);
    }
    // 2. Rim-spilling golden clouds curling over the eastern prow & left summit shoulder (leaving Salto Angel crystal clear!)
    for (let i = 0; i < 18; i++) {
      const side = i % 3 === 0 ? -1 : 1;
      const x = side > 0 ? 14.0 + rand() * 24 : -(10.5 + rand() * 20);
      const z = -7.0 + rand() * 12;
      const y = 21.8 + rand() * 4.8;
      const sx = 15 + rand() * 15;
      const sy = 6.2 + rand() * 4.6;
      cloudDefs.push([x, y, z, sx, sy, rand() * 20, 0.44 + rand() * 0.22]);
    }
    // 3. Soft high sunlit clouds framing the upper eastern dawn horizon & distant tepuy
    for (let i = 0; i < 14; i++) {
      const x = 6 + rand() * 58;
      const z = -18 - rand() * 22;
      const y = 18.0 + rand() * 14.0;
      const sx = 22 + rand() * 18;
      const sy = 7.5 + rand() * 5.5;
      cloudDefs.push([x, y, z, sx, sy, rand() * 20, 0.34 + rand() * 0.18]);
    }

    const basePlane = new THREE.PlaneGeometry(1, 1, 1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = basePlane.index;
    instGeo.attributes.position = basePlane.attributes.position;
    instGeo.attributes.uv = basePlane.attributes.uv;

    const count = cloudDefs.length;
    const posArr = new Float32Array(count * 3);
    const dataArr = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const [x, y, z, sx, sy, seed, op] = cloudDefs[i];
      posArr[i * 3 + 0] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      dataArr[i * 4 + 0] = sx;
      dataArr[i * 4 + 1] = sy;
      dataArr[i * 4 + 2] = seed;
      dataArr[i * 4 + 3] = op;
    }

    instGeo.setAttribute('aCloudPos', new THREE.InstancedBufferAttribute(posArr, 3));
    instGeo.setAttribute('aCloudData', new THREE.InstancedBufferAttribute(dataArr, 4));
    instGeo.instanceCount = count;

    const uniforms = {
      uDepthTex: { value: this.depthRT.depthTexture },
      uResolution: { value: this.cloudResolution },
      uNear: { value: this.camera.near },
      uFar: { value: this.camera.far },
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SOFT_CLOUD_VERT,
      fragmentShader: SOFT_CLOUD_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false, // Depth comparison handled smoothly via uDepthTex for zero hard cuts!
    });

    const clouds = new THREE.Mesh(instGeo, mat);
    clouds.frustumCulled = false;
    clouds.renderOrder = 12;
    this.uniformsToTick.push(uniforms);
    this.overlayScene.add(clouds);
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
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = w / h;
    this.camera.fov = w < 640 ? 48 : 37;
    this.camera.updateProjectionMatrix();
    this.lookTarget.x = w < 640 ? 1.0 : 3.2;

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.cloudResolution.set(w * dpr, h * dpr);
    this.sprayPixelRatio.value = dpr;

    this.depthRT.dispose();
    this.depthRT = this.createDepthTarget(w, h);
    this.overlayScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial) {
        if ('uDepthTex' in obj.material.uniforms) {
          obj.material.uniforms.uDepthTex.value = this.depthRT.depthTexture;
        }
      }
    });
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

    // Intuitive grab-and-spin on BOTH axes (dragging right spins the cliff right, dragging down tilts up)
    this.desired.azimuth = THREE.MathUtils.clamp(
      this.desired.azimuth + dx * 0.0042,
      -0.72,
      0.68,
    );
    this.desired.elevation = THREE.MathUtils.clamp(
      this.desired.elevation + dy * 0.0032,
      -0.04,
      0.42,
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
      this.desired.distance + e.deltaY * 0.018,
      26.0,
      58.0,
    );
    this.markInteracted();
  };

  private updateCamera(elapsedSec: number): void {
    const damp = 0.07;
    this.current.azimuth += (this.desired.azimuth - this.current.azimuth) * damp;
    this.current.elevation += (this.desired.elevation - this.current.elevation) * damp;
    this.current.distance += (this.desired.distance - this.current.distance) * damp;

    this.dampedPointerX += (this.pointerX - this.dampedPointerX) * 0.04;
    this.dampedPointerY += (this.pointerY - this.dampedPointerY) * 0.04;

    const breatheAz = Math.sin(elapsedSec * 0.14) * 0.018;
    const breatheEl = Math.cos(elapsedSec * 0.11) * 0.006;

    const az = this.current.azimuth + breatheAz + this.dampedPointerX * 0.045;
    const el = THREE.MathUtils.clamp(
      this.current.elevation + breatheEl - this.dampedPointerY * 0.022,
      -0.06,
      0.46,
    );
    const dist = this.current.distance;

    const horiz = Math.cos(el) * dist;
    // Viewer stands south (+Z) looking north (-Z) up at the colossal Salto Angel amphitheater!
    this.camera.position.set(
      this.lookTarget.x + Math.sin(az) * horiz,
      Math.max(4.8, this.lookTarget.y + Math.sin(el) * dist),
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

    // Pass 1: Fast rock-only depth prepass into depthRT (skip sky & 5,600 canopy crowns for 150+ FPS!)
    if (this.skyMesh) this.skyMesh.visible = false;
    if (this.canopyMesh) this.canopyMesh.visible = false;
    if (this.distantMesh) this.distantMesh.visible = false;
    this.renderer.setRenderTarget(this.depthRT);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.opaqueScene, this.camera);
    if (this.skyMesh) this.skyMesh.visible = true;
    if (this.canopyMesh) this.canopyMesh.visible = true;
    if (this.distantMesh) this.distantMesh.visible = true;

    // Pass 2: Full-resolution MSAA render to screen (opaque tepuy + canopy, then Salto Angel + soft clouds)
    this.renderer.setRenderTarget(null);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.opaqueScene, this.camera);
    this.renderer.render(this.overlayScene, this.camera);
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
    this.depthRT.dispose();
    this.renderer.dispose();
  }
}
