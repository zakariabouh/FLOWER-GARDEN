import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GardenAudioEngine } from './audio';
import { createGardenEnvironment, groundHeightAt } from './environment';
import {
  createFlowerProxyGeometry,
  createLeavesGeometry,
  createPetalsGeometry,
  createStamensGeometry,
  createStemGeometry,
  STEM_HEIGHT,
} from './flowerGeometry';
import { createFlowerMaterials } from './flowerShader';
import { createGardenParticles } from './particles';
import { GardenPhysicsEngine } from './physics';
import { createGardenTextures } from './textures';
import {
  CameraPreset,
  GardenStatusCallbacks,
  MotionPermissionState,
} from './types';

export type InteractionMode = 'touch' | 'orbit';

// Pre-allocated math helpers (zero GC in render loop)
const _v2 = new THREE.Vector2();
const _v3a = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _v3c = new THREE.Vector3();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class GardenScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly isSoftwareGl: boolean;

  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly bokehPass: BokehPass | null = null;

  private readonly physics: GardenPhysicsEngine;
  private readonly audio: GardenAudioEngine;
  private readonly callbacks: GardenStatusCallbacks;

  private readonly envHandles: ReturnType<typeof createGardenEnvironment>;
  private readonly particleHandles: ReturnType<typeof createGardenParticles>;
  private readonly flowerMaterials: ReturnType<typeof createFlowerMaterials>;

  private readonly stemInst: THREE.InstancedMesh;
  private readonly leafInst: THREE.InstancedMesh;
  private readonly petalInst: THREE.InstancedMesh;
  private readonly stamenInst: THREE.InstancedMesh;
  private readonly proxyInst: THREE.InstancedMesh;

  private readonly bendAttr: THREE.InstancedBufferAttribute;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();

  private interactionMode: InteractionMode = 'touch';
  private frameId = 0;
  private disposed = false;

  // Camera smooth transition / macro focus state
  private cameraTweenActive = false;
  private desiredCamPos = new THREE.Vector3(0.4, 2.3, 8.2);
  private desiredTarget = new THREE.Vector3(0, 0.95, -0.4);
  private focusedFlowerId: number | null = null;
  private dofTargetFocus = 8.0;
  private dofTargetMaxBlur = 0.0;

  // Pointer & drag wave tracking
  private isPointerDown = false;
  private pointerDownPos = new THREE.Vector2();
  private lastDragWorld = new THREE.Vector3();
  private hasLastDragWorld = false;
  private lastHoverRaycastTime = 0;
  private lastHoveredFlowerId: number | null = null;

  // Keyboard & tilt navigation
  private readonly keys: Record<string, boolean> = {};
  private tiltX = 0;
  private tiltY = 0;
  private smoothTiltX = 0;
  private smoothTiltY = 0;
  private lastShakeTime = 0;
  private lastAccel = new THREE.Vector3();
  private hasLastAccel = false;
  private motionBound = false;
  private motionState: MotionPermissionState = 'unknown';

  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(
    container: HTMLElement,
    audio: GardenAudioEngine,
    callbacks: GardenStatusCallbacks = {},
  ) {
    this.container = container;
    this.audio = audio;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const flowerCount = this.isSoftwareGl ? 420 : isMobile ? 620 : 920;

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Fog & Studio Environment Reflection (PMREM)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06060d);
    this.scene.fog = new THREE.FogExp2(0x090814, 0.036);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();
    this.disposables.push(envTex);

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 140);
    this.camera.position.copy(this.desiredCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.desiredTarget);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.055;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minPolarAngle = 0.14;
    this.controls.minDistance = 0.85;
    this.controls.maxDistance = 22;
    this.controls.panSpeed = 0.75;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.85;

    // Default 'touch' mode lets single-finger/left-drag sweep waves across lilies,
    // while right-drag/two-finger/pinch-dolly explore the camera seamlessly.
    this.applyControlMouseButtons();

    this.controls.addEventListener('start', () => {
      this.cameraTweenActive = false;
      if (this.focusedFlowerId !== null) {
        this.focusedFlowerId = null;
        this.dofTargetMaxBlur = 0.0;
        this.callbacks.onFlowerFocusChange?.(false);
      }
    });

    // 4. Nocturnal Moonlight + Rim + Hemisphere Lighting Rig
    const hemi = new THREE.HemisphereLight(0x4b5c96, 0x1e0910, 1.05);
    this.scene.add(hemi);

    const moonLight = new THREE.DirectionalLight(0xb7ccff, 1.85);
    moonLight.position.set(-10, 14, -18);
    if (!this.isSoftwareGl) {
      moonLight.castShadow = true;
      moonLight.shadow.mapSize.set(1024, 1024);
      const d = 15;
      moonLight.shadow.camera.left = -d;
      moonLight.shadow.camera.right = d;
      moonLight.shadow.camera.top = d;
      moonLight.shadow.camera.bottom = -d;
      moonLight.shadow.camera.near = 2;
      moonLight.shadow.camera.far = 48;
      moonLight.shadow.bias = -0.0005;
      moonLight.shadow.normalBias = 0.02;
    }
    this.scene.add(moonLight);

    const crimsonRim = new THREE.DirectionalLight(0xa31b2c, 0.75);
    crimsonRim.position.set(12, 5, 14);
    this.scene.add(crimsonRim);

    // 5. Procedural Textures & Environment
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const textures = createGardenTextures(maxAniso);
    Object.values(textures).forEach((t) => this.disposables.push(t));

    this.envHandles = createGardenEnvironment(textures, this.isSoftwareGl);
    this.scene.add(this.envHandles.group);

    // 6. Physics & Instanced 3D Spider Lilies
    this.physics = new GardenPhysicsEngine(flowerCount);
    this.flowerMaterials = createFlowerMaterials(textures);

    const stemGeo = createStemGeometry();
    const leafGeo = createLeavesGeometry();
    const petalGeo = createPetalsGeometry();
    const stamenGeo = createStamensGeometry();
    const proxyGeo = createFlowerProxyGeometry();

    this.disposables.push(stemGeo, leafGeo, petalGeo, stamenGeo, proxyGeo);

    const actualCount = this.physics.flowers.length;
    this.bendAttr = new THREE.InstancedBufferAttribute(
      this.physics.bendData,
      4,
    );
    this.bendAttr.setUsage(THREE.DynamicDrawUsage);
    const seedAttr = new THREE.InstancedBufferAttribute(
      this.physics.seedData,
      4,
    );

    const attachAttributes = (geo: THREE.BufferGeometry) => {
      geo.setAttribute('aBend', this.bendAttr);
      geo.setAttribute('aSeed', seedAttr);
    };
    attachAttributes(stemGeo);
    attachAttributes(leafGeo);
    attachAttributes(petalGeo);
    attachAttributes(stamenGeo);

    this.stemInst = new THREE.InstancedMesh(
      stemGeo,
      this.flowerMaterials.stemMat,
      actualCount,
    );
    this.leafInst = new THREE.InstancedMesh(
      leafGeo,
      this.flowerMaterials.leafMat,
      actualCount,
    );
    this.petalInst = new THREE.InstancedMesh(
      petalGeo,
      this.flowerMaterials.petalMat,
      actualCount,
    );
    this.stamenInst = new THREE.InstancedMesh(
      stamenGeo,
      this.flowerMaterials.stamenMat,
      actualCount,
    );

    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.disposables.push(proxyMat);
    this.proxyInst = new THREE.InstancedMesh(proxyGeo, proxyMat, actualCount);
    this.proxyInst.layers.set(1);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < actualCount; i++) {
      const f = this.physics.flowers[i];
      dummy.position.set(f.x, f.y - 0.02, f.z);
      dummy.rotation.set(0, f.rotationY, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();

      this.stemInst.setMatrixAt(i, dummy.matrix);
      this.leafInst.setMatrixAt(i, dummy.matrix);
      this.petalInst.setMatrixAt(i, dummy.matrix);
      this.stamenInst.setMatrixAt(i, dummy.matrix);
      this.proxyInst.setMatrixAt(i, dummy.matrix);
    }

    [
      this.stemInst,
      this.leafInst,
      this.petalInst,
      this.stamenInst,
      this.proxyInst,
    ].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.frustumCulled = false;
      if (inst !== this.proxyInst && !this.isSoftwareGl) {
        inst.castShadow = true;
        inst.receiveShadow = true;
      }
      this.scene.add(inst);
    });

    // 7. Particles (Fireflies, Blossom Embers, Japanese Light Glyphs)
    this.particleHandles = createGardenParticles(
      textures,
      this.isSoftwareGl ? 150 : 280,
    );
    this.scene.add(this.particleHandles.group);

    // 8. Post-Processing (Bloom + Macro Bokeh Depth-of-Field on GPU)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.38,
        0.55,
        0.72,
      );
      this.composer.addPass(this.bloomPass);

      this.bokehPass = new BokehPass(this.scene, this.camera, {
        focus: 8.0,
        aperture: 0.00018,
        maxblur: 0.0,
      });
      this.composer.addPass(this.bokehPass);
      this.composer.addPass(new OutputPass());

      this.renderer.compile(this.scene, this.camera);
    }

    this.raycaster.layers.set(1);

    this.bindEvents();
    this.detectMotionCapability();
    this.startLoop();
  }

  private applyControlMouseButtons(): void {
    if (this.interactionMode === 'touch') {
      // Left drag reserved for flower swipe waves; right/middle drag rotates/pans; wheel/pinch zooms
      this.controls.mouseButtons = {
        LEFT: null as unknown as THREE.MOUSE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      this.controls.touches = {
        ONE: null as unknown as THREE.TOUCH,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    } else {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
  }

  public setInteractionMode(mode: InteractionMode): void {
    this.interactionMode = mode;
    this.applyControlMouseButtons();
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.focusedFlowerId = null;
    this.callbacks.onFlowerFocusChange?.(false);
    this.cameraTweenActive = true;

    switch (preset) {
      case 'sanctuary':
        this.desiredCamPos.set(0.4, 2.3, 8.2);
        this.desiredTarget.set(0, 0.95, -0.4);
        this.dofTargetMaxBlur = 0.0;
        break;
      case 'pond':
        this.desiredCamPos.set(-4.6, 1.35, 3.2);
        this.desiredTarget.set(4.5, 1.2, -2.5);
        this.dofTargetMaxBlur = 0.0025;
        this.dofTargetFocus = 7.5;
        break;
      case 'lantern':
        this.desiredCamPos.set(-1.3, 1.55, 3.6);
        this.desiredTarget.copy(this.envHandles.lanternPosition).add(new THREE.Vector3(0, 1.05, 0));
        this.dofTargetMaxBlur = 0.003;
        this.dofTargetFocus = 3.8;
        break;
      case 'macro': {
        // Focus on a lush foreground flower
        let bestId = 0;
        let bestScore = Infinity;
        for (let i = 0; i < this.physics.flowers.length; i++) {
          const f = this.physics.flowers[i];
          const d = Math.hypot(f.x - 0.5, f.z - 3.0);
          if (d < bestScore) {
            bestScore = d;
            bestId = i;
          }
        }
        this.focusOnFlower(bestId);
        break;
      }
    }
  }

  public focusOnFlower(flowerId: number): void {
    const flower = this.physics.flowers[flowerId];
    if (!flower) return;

    this.focusedFlowerId = flowerId;
    this.callbacks.onFlowerFocusChange?.(true);

    const headY = flower.y + STEM_HEIGHT * flower.scale * 0.96;
    _v3a.set(flower.x, headY, flower.z);

    // Approach from current camera azimuth so the glide feels effortless
    _v3b.copy(this.camera.position).sub(_v3a);
    _v3b.y = 0;
    if (_v3b.lengthSq() < 0.01) {
      _v3b.set(0.4, 0, 1);
    }
    _v3b.normalize();

    this.desiredTarget.copy(_v3a);
    this.desiredCamPos.set(
      flower.x + _v3b.x * 1.45,
      headY + 0.36,
      flower.z + _v3b.z * 1.45,
    );
    this.cameraTweenActive = true;
    this.dofTargetFocus = 1.5;
    this.dofTargetMaxBlur = 0.0055;
  }

  public clearFlowerFocus(): void {
    if (this.focusedFlowerId === null) return;
    this.setCameraPreset('sanctuary');
  }

  public triggerWindGust(): void {
    const angle = Math.random() * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    this.physics.applyWindGust(dx, dz, 1.25);
    this.envHandles.triggerWaterRipple(0, -1.6);
    this.audio.playWindGust();

    for (let i = 0; i < 6; i++) {
      const f =
        this.physics.flowers[
          Math.floor(Math.random() * this.physics.flowers.length)
        ];
      if (f) {
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + STEM_HEIGHT * f.scale,
          f.z,
          14,
          1.35,
          i % 2 === 0,
        );
      }
    }
  }

  private detectMotionCapability(): void {
    const hasMotion =
      typeof window !== 'undefined' &&
      ('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window);
    if (!hasMotion) {
      this.motionState = 'unsupported';
      this.callbacks.onMotionStateChange?.('unsupported');
      return;
    }

    const dm = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

    if (typeof dm?.requestPermission === 'function') {
      this.motionState = 'prompt';
      this.callbacks.onMotionStateChange?.('prompt');
    } else if (isMobile) {
      this.attachMotionListeners();
      this.motionState = 'granted';
      this.callbacks.onMotionStateChange?.('granted');
    } else {
      // Desktop browsers have DeviceOrientationEvent in window without real accelerometers
      this.motionState = 'unsupported';
      this.callbacks.onMotionStateChange?.('unsupported');
    }
  }

  public async requestMotionPermission(): Promise<MotionPermissionState> {
    try {
      const dm = DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      const doEvt = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };

      if (typeof dm?.requestPermission === 'function') {
        const res = await dm.requestPermission();
        if (res !== 'granted') {
          this.motionState = 'denied';
          this.callbacks.onMotionStateChange?.('denied');
          return 'denied';
        }
      }
      if (typeof doEvt?.requestPermission === 'function') {
        await doEvt.requestPermission().catch(() => 'denied');
      }

      this.attachMotionListeners();
      this.motionState = 'granted';
      this.callbacks.onMotionStateChange?.('granted');
      return 'granted';
    } catch {
      this.motionState = 'denied';
      this.callbacks.onMotionStateChange?.('denied');
      return 'denied';
    }
  }

  private attachMotionListeners(): void {
    if (this.motionBound) return;
    this.motionBound = true;
    window.addEventListener('devicemotion', this.onDeviceMotion);
    window.addEventListener('deviceorientation', this.onDeviceOrientation);
  }

  private readonly onDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (e.gamma == null || e.beta == null) return;
    // Clamp tilt to gentle +/- 35 degrees
    this.tiltX = THREE.MathUtils.clamp(e.gamma / 35, -1, 1);
    this.tiltY = THREE.MathUtils.clamp((e.beta - 40) / 35, -1, 1);
  };

  private readonly onDeviceMotion = (e: DeviceMotionEvent): void => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return;

    if (!this.hasLastAccel) {
      this.lastAccel.set(acc.x, acc.y, acc.z);
      this.hasLastAccel = true;
      return;
    }

    const delta =
      Math.abs(acc.x - this.lastAccel.x) +
      Math.abs(acc.y - this.lastAccel.y) +
      Math.abs(acc.z - this.lastAccel.z);

    this.lastAccel.set(acc.x, acc.y, acc.z);

    const now = performance.now();
    if (delta > 22 && now - this.lastShakeTime > 480) {
      this.lastShakeTime = now;
      this.triggerWindGust();
    }
  };

  private updateNdcFromClient(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _v2.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _v2.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastFlowerOrGround(
    clientX: number,
    clientY: number,
  ): {
    flowerId: number | null;
    worldPoint: THREE.Vector3 | null;
  } {
    this.updateNdcFromClient(clientX, clientY);
    this.raycaster.setFromCamera(_v2, this.camera);

    const hits = this.raycaster.intersectObject(this.proxyInst, false);
    if (hits.length > 0 && hits[0].instanceId !== undefined) {
      const f = this.physics.flowers[hits[0].instanceId];
      return {
        flowerId: hits[0].instanceId,
        worldPoint: new THREE.Vector3(f.x, f.y + STEM_HEIGHT * f.scale, f.z),
      };
    }

    // Fallback: intersect garden ground plane at y ≈ 0.35
    _groundPlane.constant = -0.35;
    const hitPoint = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(_groundPlane, hitPoint)) {
      return { flowerId: null, worldPoint: hitPoint };
    }
    return { flowerId: null, worldPoint: null };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.audio.initAndResume();
    this.callbacks.onFirstInteraction?.();

    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isPointerDown = true;
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.hasLastDragWorld = false;

    const { worldPoint } = this.raycastFlowerOrGround(e.clientX, e.clientY);
    if (worldPoint) {
      this.lastDragWorld.copy(worldPoint);
      this.hasLastDragWorld = true;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    // Subtle desktop parallax from pointer position
    if (e.pointerType === 'mouse' && this.motionState === 'unsupported') {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.tiltX = nx * 0.22;
      this.tiltY = ny * 0.16;
    }

    const canSwipe =
      this.isPointerDown &&
      (this.interactionMode === 'touch' || e.shiftKey);

    if (canSwipe) {
      const { flowerId, worldPoint } = this.raycastFlowerOrGround(
        e.clientX,
        e.clientY,
      );
      if (worldPoint) {
        if (this.hasLastDragWorld) {
          const dx = worldPoint.x - this.lastDragWorld.x;
          const dz = worldPoint.z - this.lastDragWorld.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.04) {
            this.physics.applyDragWave(
              worldPoint.x,
              worldPoint.z,
              dx / dist,
              dz / dist,
              dist * 5.2,
            );
            const pan = ((e.clientX / window.innerWidth) - 0.5) * 1.6;
            this.audio.playFlowerTouch(Math.min(1, dist * 1.8), pan, true);

            if (Math.random() < 0.45) {
              this.particleHandles.emitFlowerBurst(
                worldPoint.x,
                Math.max(0.4, worldPoint.y),
                worldPoint.z,
                5,
                0.85,
                false,
              );
            }
          }
        }
        this.lastDragWorld.copy(worldPoint);
        this.hasLastDragWorld = true;

        if (flowerId !== null && flowerId !== this.lastHoveredFlowerId) {
          this.lastHoveredFlowerId = flowerId;
          const f = this.physics.flowers[flowerId];
          this.particleHandles.emitFlowerBurst(
            f.x,
            f.y + STEM_HEIGHT * f.scale,
            f.z,
            9,
            1.0,
            false,
          );
        }
      }
      return;
    }

    // Gentle hover rustle (throttled for 60fps efficiency)
    const now = performance.now();
    if (now - this.lastHoverRaycastTime < 55) return;
    this.lastHoverRaycastTime = now;

    const { flowerId } = this.raycastFlowerOrGround(e.clientX, e.clientY);
    if (flowerId !== null) {
      this.renderer.domElement.style.cursor = 'pointer';
      if (flowerId !== this.lastHoveredFlowerId) {
        this.lastHoveredFlowerId = flowerId;
        const f = this.physics.flowers[flowerId];
        this.physics.applyTouchImpulse(f.x, f.z, 0.35, false, flowerId);
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + STEM_HEIGHT * f.scale,
          f.z,
          4,
          0.55,
          false,
        );
      }
    } else {
      this.renderer.domElement.style.cursor =
        this.interactionMode === 'orbit' ? 'grab' : 'default';
      this.lastHoveredFlowerId = null;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    this.hasLastDragWorld = false;

    const moveDist = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y,
    );

    // Tap / Click interaction (< 9px pointer travel)
    if (moveDist < 9) {
      const { flowerId, worldPoint } = this.raycastFlowerOrGround(
        e.clientX,
        e.clientY,
      );
      const pan = ((e.clientX / window.innerWidth) - 0.5) * 1.6;

      if (flowerId !== null) {
        const f = this.physics.flowers[flowerId];
        this.physics.applyTouchImpulse(f.x, f.z, 1.15, true, flowerId);
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + STEM_HEIGHT * f.scale,
          f.z,
          22,
          1.2,
          true,
        );
        this.audio.playFlowerTouch(0.95, pan, false);

        // Cinematic close-up on clicked flower
        this.focusOnFlower(flowerId);
      } else if (worldPoint) {
        this.physics.applyTouchImpulse(worldPoint.x, worldPoint.z, 0.9, true);
        this.envHandles.triggerWaterRipple(worldPoint.x, worldPoint.z);
        this.particleHandles.emitFlowerBurst(
          worldPoint.x,
          Math.max(0.15, groundHeightAt(worldPoint.x, worldPoint.z) + 0.3),
          worldPoint.z,
          10,
          0.9,
          false,
        );
        this.audio.playFlowerTouch(0.55, pan, false);

        if (this.focusedFlowerId !== null) {
          this.clearFlowerFocus();
        }
      }
    }
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.keys[e.code] = true;
    if (e.code === 'Space') {
      e.preventDefault();
      this.audio.initAndResume();
      this.triggerWindGust();
    } else if (e.code === 'Escape') {
      this.clearFlowerFocus();
    } else if (e.code === 'KeyR') {
      this.setCameraPreset('sanctuary');
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private readonly onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }
    if (this.bokehPass) {
      const uniforms = this.bokehPass.uniforms as Record<
        string,
        { value: number }
      >;
      uniforms['aspect'].value = width / height;
    }
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private applyKeyboardNavigation(dt: number): void {
    const fwd =
      (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
      (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const strafe =
      (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
      (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);

    if (fwd === 0 && strafe === 0) return;

    this.cameraTweenActive = false;
    this.camera.getWorldDirection(_v3a);
    _v3a.y = 0;
    _v3a.normalize();

    _v3b.crossVectors(_v3a, this.camera.up).normalize();
    _v3c
      .set(0, 0, 0)
      .addScaledVector(_v3a, fwd)
      .addScaledVector(_v3b, strafe)
      .normalize()
      .multiplyScalar(4.8 * dt);

    this.camera.position.add(_v3c);
    this.controls.target.add(_v3c);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      const dt = Math.min(this.clock.getDelta(), 0.05);
      const elapsed = this.clock.getElapsedTime();

      // Smooth tilt wind & parallax
      this.smoothTiltX = THREE.MathUtils.damp(this.smoothTiltX, this.tiltX, 4.5, dt);
      this.smoothTiltY = THREE.MathUtils.damp(this.smoothTiltY, this.tiltY, 4.5, dt);
      this.physics.windTiltX = this.smoothTiltX;
      this.physics.windTiltY = this.smoothTiltY;

      // Step spring physics & upload bend buffer
      const { gustEnergy } = this.physics.step(dt);
      this.bendAttr.needsUpdate = true;

      // Update flower shaders
      const u = this.flowerMaterials.uniforms;
      u.uTime.value = elapsed;
      u.uWindStrength.value =
        0.22 +
        Math.hypot(this.smoothTiltX, this.smoothTiltY) * 0.45 +
        gustEnergy * 0.9;
      u.uWindDir.value
        .set(0.82 + this.smoothTiltX * 0.65, 0.45 + this.smoothTiltY * 0.65)
        .normalize();
      u.uAmbientPulse.value =
        0.18 + 0.14 * Math.sin(elapsed * 0.8) + gustEnergy * 0.45;

      // Update audio wind
      this.audio.setWindIntensity(u.uWindStrength.value);

      // Update environment & particles
      this.envHandles.update(elapsed, this.smoothTiltX, this.smoothTiltY, gustEnergy);
      this.particleHandles.update(
        dt,
        elapsed,
        u.uWindDir.value.x * u.uWindStrength.value,
        u.uWindDir.value.y * u.uWindStrength.value,
        gustEnergy,
      );

      // Keyboard WASD/Arrow exploration
      this.applyKeyboardNavigation(dt);

      // Smooth damped camera preset / macro focus transitions
      if (this.cameraTweenActive) {
        this.camera.position.x = THREE.MathUtils.damp(
          this.camera.position.x,
          this.desiredCamPos.x,
          4.2,
          dt,
        );
        this.camera.position.y = THREE.MathUtils.damp(
          this.camera.position.y,
          this.desiredCamPos.y,
          4.2,
          dt,
        );
        this.camera.position.z = THREE.MathUtils.damp(
          this.camera.position.z,
          this.desiredCamPos.z,
          4.2,
          dt,
        );
        this.controls.target.x = THREE.MathUtils.damp(
          this.controls.target.x,
          this.desiredTarget.x,
          4.6,
          dt,
        );
        this.controls.target.y = THREE.MathUtils.damp(
          this.controls.target.y,
          this.desiredTarget.y,
          4.6,
          dt,
        );
        this.controls.target.z = THREE.MathUtils.damp(
          this.controls.target.z,
          this.desiredTarget.z,
          4.6,
          dt,
        );

        if (
          this.camera.position.distanceTo(this.desiredCamPos) < 0.03 &&
          this.controls.target.distanceTo(this.desiredTarget) < 0.02
        ) {
          this.cameraTweenActive = false;
        }
      }

      // Subtle DoF damping
      if (this.bokehPass) {
        const uniforms = this.bokehPass.uniforms as Record<
          string,
          { value: number }
        >;
        const camDist = this.camera.position.distanceTo(this.controls.target);
        const targetFocus =
          this.focusedFlowerId !== null ? camDist : this.dofTargetFocus;
        uniforms['focus'].value = THREE.MathUtils.damp(
          uniforms['focus'].value,
          targetFocus,
          4.5,
          dt,
        );
        uniforms['maxblur'].value = THREE.MathUtils.damp(
          uniforms['maxblur'].value,
          this.dofTargetMaxBlur,
          4.0,
          dt,
        );
        this.bokehPass.enabled = uniforms['maxblur'].value > 0.0002;
      }

      this.controls.update();

      if (this.isSoftwareGl || !this.composer) {
        this.renderer.render(this.scene, this.camera);
        this.afterDraw(tick);
      } else {
        this.composer.render();
        this.frameId = requestAnimationFrame(tick);
      }
    };

    tick();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);

    if (this.motionBound) {
      window.removeEventListener('devicemotion', this.onDeviceMotion);
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    }

    this.controls.dispose();
    this.envHandles.dispose();
    this.particleHandles.dispose();
    this.flowerMaterials.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.composer?.dispose();
    this.renderer.dispose();

    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
