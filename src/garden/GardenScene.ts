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
  createSpeciesGeometry,
  SpeciesGeometryBundle,
} from './flowerGeometry';
import {
  AllFlowerMaterials,
  createAllFlowerMaterials,
} from './flowerShader';
import { createGardenParticles } from './particles';
import { GardenPhysicsEngine } from './physics';
import { SPECIES_CATALOG, SPECIES_MAP } from './species';
import { createGardenTextures } from './textures';
import {
  CameraPreset,
  FlowerSpeciesId,
  GardenStatusCallbacks,
  MotionPermissionState,
  TimeOfDayMode,
} from './types';

export type InteractionMode = 'touch' | 'orbit';

interface SpeciesMeshGroup {
  speciesId: FlowerSpeciesId;
  stemInst: THREE.InstancedMesh;
  leafInst: THREE.InstancedMesh;
  petalInst: THREE.InstancedMesh;
  stamenInst: THREE.InstancedMesh;
  proxyInst: THREE.InstancedMesh;
  bendAttr: THREE.InstancedBufferAttribute;
  lagAttr: THREE.InstancedBufferAttribute;
  seedAttr: THREE.InstancedBufferAttribute;
  geoBundle: SpeciesGeometryBundle;
}

// Pre-allocated math helpers (zero GC in render loop)
const _v2 = new THREE.Vector2();
const _v3a = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _v3c = new THREE.Vector3();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

const NIGHT_BG = new THREE.Color(0x06060d);
const DAY_BG = new THREE.Color(0xcbdce8);
const NIGHT_FOG = new THREE.Color(0x090814);
const DAY_FOG = new THREE.Color(0xcddae4);

const NIGHT_HEMI_SKY = new THREE.Color(0x4b5c96);
const DAY_HEMI_SKY = new THREE.Color(0xbce0ff);
const NIGHT_HEMI_GROUND = new THREE.Color(0x1e0910);
const DAY_HEMI_GROUND = new THREE.Color(0x455739);

const NIGHT_KEY_COL = new THREE.Color(0xb7ccff);
const DAY_KEY_COL = new THREE.Color(0xffe1b0);
const NIGHT_RIM_COL = new THREE.Color(0xa31b2c);
const DAY_RIM_COL = new THREE.Color(0xffca8a);

const MOON_POS = new THREE.Vector3(-10, 14, -18);
const SUN_POS = new THREE.Vector3(16, 10, -22);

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

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fogExp: THREE.FogExp2;

  private readonly physics: GardenPhysicsEngine;
  private readonly audio: GardenAudioEngine;
  private readonly callbacks: GardenStatusCallbacks;

  private readonly envHandles: ReturnType<typeof createGardenEnvironment>;
  private readonly particleHandles: ReturnType<typeof createGardenParticles>;
  private readonly flowerMaterials: AllFlowerMaterials;

  private readonly speciesMeshes: Record<FlowerSpeciesId, SpeciesMeshGroup>;
  private readonly proxyToSpecies = new Map<THREE.Object3D, FlowerSpeciesId>();
  private activeProxyList: THREE.Object3D[] = [];

  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();

  private interactionMode: InteractionMode = 'touch';
  private frameId = 0;
  private disposed = false;

  // Time-of-day atmospheric transition state (0 = Night, 1 = Morning)
  private targetDayFactor = 0;
  private currentDayFactor = 0;

  // Camera smooth transition / macro focus state
  private cameraTweenActive = false;
  private desiredCamPos = new THREE.Vector3(0.4, 2.3, 8.2);
  private desiredTarget = new THREE.Vector3(0, 0.95, -0.4);
  private focusedFlowerId: number | null = null;
  private dofTargetFocus = 8.0;
  private dofTargetMaxBlur = 0.0;

  // Pointer, hold attraction & drag wave tracking
  private isPointerDown = false;
  private pointerDownPos = new THREE.Vector2();
  private pointerCurrentPos = new THREE.Vector2();
  private pointerDownTime = 0;
  private pointerHasDragged = false;
  private heldFlowerId: number | null = null;
  private heldWorldPoint = new THREE.Vector3();
  private hasHeldWorldPoint = false;
  private lastHoldParticleTime = 0;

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
    initialSpecies: FlowerSpeciesId[] = [
      'higanbana',
      'sakura',
      'wisteria',
      'iris',
      'lotus',
    ],
  ) {
    this.container = container;
    this.audio = audio;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const maxLand = this.isSoftwareGl ? 360 : isMobile ? 540 : 820;
    const maxWater = this.isSoftwareGl ? 36 : isMobile ? 52 : 76;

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

    // 2. Scene, Fog & Studio Environment Reflection
    this.scene = new THREE.Scene();
    this.scene.background = NIGHT_BG.clone();
    this.fogExp = new THREE.FogExp2(NIGHT_FOG.getHex(), 0.035);
    this.scene.fog = this.fogExp;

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

    this.applyControlMouseButtons();

    this.controls.addEventListener('start', () => {
      this.cameraTweenActive = false;
      if (this.focusedFlowerId !== null) {
        this.focusedFlowerId = null;
        this.dofTargetMaxBlur = 0.0;
        this.callbacks.onFlowerFocusChange?.(false);
      }
    });

    // 4. Lighting Rig (transitions dynamically between Moonlight and Morning Sun)
    this.hemiLight = new THREE.HemisphereLight(
      NIGHT_HEMI_SKY.getHex(),
      NIGHT_HEMI_GROUND.getHex(),
      1.05,
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(NIGHT_KEY_COL.getHex(), 1.85);
    this.keyLight.position.copy(MOON_POS);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      const d = 16;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.camera.near = 2;
      this.keyLight.shadow.camera.far = 52;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(NIGHT_RIM_COL.getHex(), 0.75);
    this.rimLight.position.set(12, 5, 14);
    this.scene.add(this.rimLight);

    // 5. Procedural Textures & Environment
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const textures = createGardenTextures(maxAniso);
    Object.values(textures).forEach((t) => this.disposables.push(t));

    this.envHandles = createGardenEnvironment(textures, this.isSoftwareGl);
    this.scene.add(this.envHandles.group);

    // 6. Physics & Multi-Species Instanced Botanical Pools
    this.physics = new GardenPhysicsEngine(maxLand, maxWater);
    this.flowerMaterials = createAllFlowerMaterials(textures);

    const speciesGroups: Partial<Record<FlowerSpeciesId, SpeciesMeshGroup>> = {};

    SPECIES_CATALOG.forEach((sp) => {
      const pool = this.physics.pools[sp.id];
      const geoBundle = createSpeciesGeometry(sp.id);
      const mats = this.flowerMaterials.bySpecies[sp.id];

      const bendAttr = new THREE.InstancedBufferAttribute(pool.bendData, 4);
      bendAttr.setUsage(THREE.DynamicDrawUsage);
      const lagAttr = new THREE.InstancedBufferAttribute(pool.lagData, 4);
      lagAttr.setUsage(THREE.DynamicDrawUsage);
      const seedAttr = new THREE.InstancedBufferAttribute(pool.seedData, 4);

      const attachAttrs = (g: THREE.BufferGeometry) => {
        g.setAttribute('aBend', bendAttr);
        g.setAttribute('aLag', lagAttr);
        g.setAttribute('aSeed', seedAttr);
      };
      attachAttrs(geoBundle.stemGeo);
      attachAttrs(geoBundle.leafGeo);
      attachAttrs(geoBundle.petalGeo);
      attachAttrs(geoBundle.stamenGeo);

      const stemInst = new THREE.InstancedMesh(
        geoBundle.stemGeo,
        mats.stemMat,
        pool.capacity,
      );
      const leafInst = new THREE.InstancedMesh(
        geoBundle.leafGeo,
        mats.leafMat,
        pool.capacity,
      );
      const petalInst = new THREE.InstancedMesh(
        geoBundle.petalGeo,
        mats.petalMat,
        pool.capacity,
      );
      const stamenInst = new THREE.InstancedMesh(
        geoBundle.stamenGeo,
        mats.stamenMat,
        pool.capacity,
      );

      const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
      this.disposables.push(proxyMat);
      const proxyInst = new THREE.InstancedMesh(
        geoBundle.proxyGeo,
        proxyMat,
        pool.capacity,
      );
      proxyInst.layers.set(1);
      this.proxyToSpecies.set(proxyInst, sp.id);

      [stemInst, leafInst, petalInst, stamenInst, proxyInst].forEach((inst) => {
        inst.frustumCulled = false;
        inst.count = 0;
        if (inst !== proxyInst && !this.isSoftwareGl) {
          inst.castShadow = true;
          inst.receiveShadow = true;
        }
        this.scene.add(inst);
      });

      speciesGroups[sp.id] = {
        speciesId: sp.id,
        stemInst,
        leafInst,
        petalInst,
        stamenInst,
        proxyInst,
        bendAttr,
        lagAttr,
        seedAttr,
        geoBundle,
      };
    });

    this.speciesMeshes = speciesGroups as Record<
      FlowerSpeciesId,
      SpeciesMeshGroup
    >;

    // Apply initial selected species mix
    this.setActiveSpecies(initialSpecies);

    // 7. Particles (Fireflies / Sunlit Pollen / Embers / Glyphs)
    this.particleHandles = createGardenParticles(
      textures,
      this.isSoftwareGl ? 150 : 280,
    );
    this.scene.add(this.particleHandles.group);

    // 8. Post-Processing
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.36,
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

  public setActiveSpecies(selectedIds: FlowerSpeciesId[]): void {
    this.focusedFlowerId = null;
    this.callbacks.onFlowerFocusChange?.(false);

    this.physics.setActiveSpecies(selectedIds);
    const dummy = new THREE.Object3D();
    this.activeProxyList = [];

    // Zero all active counts first
    SPECIES_CATALOG.forEach((sp) => {
      const grp = this.speciesMeshes[sp.id];
      const count = this.physics.pools[sp.id].activeCount;
      grp.stemInst.count = count;
      grp.leafInst.count = count;
      grp.petalInst.count = count;
      grp.stamenInst.count = count;
      grp.proxyInst.count = count;
      grp.stemInst.visible = count > 0;
      grp.leafInst.visible = count > 0;
      grp.petalInst.visible = count > 0;
      grp.stamenInst.visible = count > 0;
      grp.proxyInst.visible = count > 0;

      if (count > 0) {
        this.activeProxyList.push(grp.proxyInst);
      }
    });

    // Populate instance matrices for each active flower
    for (let i = 0; i < this.physics.flowers.length; i++) {
      const f = this.physics.flowers[i];
      const grp = this.speciesMeshes[f.speciesId];
      dummy.position.set(
        f.x,
        f.speciesId === 'lotus' ? f.y : f.y - 0.02,
        f.z,
      );
      dummy.rotation.set(0, f.rotationY, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();

      grp.stemInst.setMatrixAt(f.localSlot, dummy.matrix);
      grp.leafInst.setMatrixAt(f.localSlot, dummy.matrix);
      grp.petalInst.setMatrixAt(f.localSlot, dummy.matrix);
      grp.stamenInst.setMatrixAt(f.localSlot, dummy.matrix);
      grp.proxyInst.setMatrixAt(f.localSlot, dummy.matrix);
    }

    SPECIES_CATALOG.forEach((sp) => {
      const grp = this.speciesMeshes[sp.id];
      if (grp.stemInst.count > 0) {
        grp.stemInst.instanceMatrix.needsUpdate = true;
        grp.leafInst.instanceMatrix.needsUpdate = true;
        grp.petalInst.instanceMatrix.needsUpdate = true;
        grp.stamenInst.instanceMatrix.needsUpdate = true;
        grp.proxyInst.instanceMatrix.needsUpdate = true;
        grp.seedAttr.needsUpdate = true;
        grp.bendAttr.needsUpdate = true;
        grp.lagAttr.needsUpdate = true;
        grp.proxyInst.computeBoundingSphere();
      }
    });
  }

  public setTimeOfDay(mode: TimeOfDayMode): void {
    this.targetDayFactor = mode === 'morning' ? 1.0 : 0.0;
  }

  private applyControlMouseButtons(): void {
    if (this.interactionMode === 'touch') {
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
        this.desiredTarget.set(4.5, 0.9, -2.1);
        this.dofTargetMaxBlur = 0.0025;
        this.dofTargetFocus = 7.5;
        break;
      case 'lantern':
        this.desiredCamPos.set(-1.3, 1.55, 3.6);
        this.desiredTarget
          .copy(this.envHandles.lanternPosition)
          .add(new THREE.Vector3(0, 1.05, 0));
        this.dofTargetMaxBlur = 0.003;
        this.dofTargetFocus = 3.8;
        break;
      case 'macro': {
        let bestId = 0;
        let bestScore = Infinity;
        for (let i = 0; i < this.physics.flowers.length; i++) {
          const f = this.physics.flowers[i];
          const d = Math.hypot(f.x - 0.5, f.z - 2.8);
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

    const sp = SPECIES_MAP[flower.speciesId];
    this.focusedFlowerId = flowerId;
    this.callbacks.onFlowerFocusChange?.(true, sp.name);

    const headY = flower.y + sp.headPivotY * flower.scale * 0.95;
    _v3a.set(flower.x, headY, flower.z);

    _v3b.copy(this.camera.position).sub(_v3a);
    _v3b.y = 0;
    if (_v3b.lengthSq() < 0.01) {
      _v3b.set(0.4, 0, 1);
    }
    _v3b.normalize();

    const camDist = flower.speciesId === 'lotus' ? 1.15 : 1.45;
    this.desiredTarget.copy(_v3a);
    this.desiredCamPos.set(
      flower.x + _v3b.x * camDist,
      headY + (flower.speciesId === 'lotus' ? 0.52 : 0.36),
      flower.z + _v3b.z * camDist,
    );
    this.cameraTweenActive = true;
    this.dofTargetFocus = camDist + 0.1;
    this.dofTargetMaxBlur = 0.0052;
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
        const sp = SPECIES_MAP[f.speciesId];
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + sp.headPivotY * f.scale,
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

  private findGlobalFlowerId(
    speciesId: FlowerSpeciesId,
    localSlot: number,
  ): number | null {
    for (let i = 0; i < this.physics.flowers.length; i++) {
      const f = this.physics.flowers[i];
      if (f.speciesId === speciesId && f.localSlot === localSlot) return i;
    }
    return null;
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

    const hits = this.raycaster.intersectObjects(this.activeProxyList, false);
    if (hits.length > 0 && hits[0].instanceId !== undefined) {
      const spId = this.proxyToSpecies.get(hits[0].object);
      if (spId) {
        const globalId = this.findGlobalFlowerId(spId, hits[0].instanceId);
        if (globalId !== null) {
          const f = this.physics.flowers[globalId];
          const sp = SPECIES_MAP[f.speciesId];
          return {
            flowerId: globalId,
            worldPoint: new THREE.Vector3(
              f.x,
              f.y + sp.headPivotY * f.scale,
              f.z,
            ),
          };
        }
      }
    }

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
    this.pointerHasDragged = false;
    this.pointerDownTime = performance.now();
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.pointerCurrentPos.set(e.clientX, e.clientY);
    this.hasLastDragWorld = false;

    const { flowerId, worldPoint } = this.raycastFlowerOrGround(
      e.clientX,
      e.clientY,
    );
    this.heldFlowerId = flowerId;
    if (worldPoint) {
      this.lastDragWorld.copy(worldPoint);
      this.hasLastDragWorld = true;
      this.heldWorldPoint.copy(worldPoint);
      this.hasHeldWorldPoint = true;
    } else {
      this.hasHeldWorldPoint = false;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.pointerCurrentPos.set(e.clientX, e.clientY);

    if (e.pointerType === 'mouse' && this.motionState === 'unsupported') {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.tiltX = nx * 0.22;
      this.tiltY = ny * 0.16;
    }

    if (this.isPointerDown) {
      const travel = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y,
      );
      if (travel > 9) {
        this.pointerHasDragged = true;
      }
    }

    const canSwipe =
      this.isPointerDown &&
      (this.interactionMode === 'touch' || e.shiftKey) &&
      this.pointerHasDragged;

    if (canSwipe) {
      const { flowerId, worldPoint } = this.raycastFlowerOrGround(
        e.clientX,
        e.clientY,
      );
      if (worldPoint) {
        this.heldWorldPoint.copy(worldPoint);
        this.hasHeldWorldPoint = true;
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
            const pan = (e.clientX / window.innerWidth - 0.5) * 1.6;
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
          const sp = SPECIES_MAP[f.speciesId];
          this.particleHandles.emitFlowerBurst(
            f.x,
            f.y + sp.headPivotY * f.scale,
            f.z,
            9,
            1.0,
            false,
          );
        }
      }
      return;
    }

    // Gentle hover rustle
    const now = performance.now();
    if (now - this.lastHoverRaycastTime < 55) return;
    this.lastHoverRaycastTime = now;

    const { flowerId } = this.raycastFlowerOrGround(e.clientX, e.clientY);
    if (flowerId !== null) {
      this.renderer.domElement.style.cursor = 'pointer';
      if (flowerId !== this.lastHoveredFlowerId) {
        this.lastHoveredFlowerId = flowerId;
        const f = this.physics.flowers[flowerId];
        const sp = SPECIES_MAP[f.speciesId];
        this.physics.applyTouchImpulse(f.x, f.z, 0.35, false, flowerId);
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + sp.headPivotY * f.scale,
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

    const holdDuration = (performance.now() - this.pointerDownTime) / 1000;
    const moveDist = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y,
    );

    // Quick tap / click (< 9px travel and < 0.35s) -> bend away + ripple + focus close-up
    if (moveDist < 9 && holdDuration < 0.38) {
      const { flowerId, worldPoint } = this.raycastFlowerOrGround(
        e.clientX,
        e.clientY,
      );
      const pan = (e.clientX / window.innerWidth - 0.5) * 1.6;

      if (flowerId !== null) {
        const f = this.physics.flowers[flowerId];
        const sp = SPECIES_MAP[f.speciesId];
        this.physics.applyTouchImpulse(f.x, f.z, 1.15, true, flowerId);
        this.particleHandles.emitFlowerBurst(
          f.x,
          f.y + sp.headPivotY * f.scale,
          f.z,
          22,
          1.2,
          true,
        );
        this.audio.playFlowerTouch(0.95, pan, false);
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

    this.heldFlowerId = null;
    this.hasHeldWorldPoint = false;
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

    if (this.composer) this.composer.setSize(width, height);
    if (this.bloomPass) this.bloomPass.resolution.set(width, height);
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

  private applyAtmosphereTransition(day: number): void {
    (this.scene.background as THREE.Color)
      .copy(NIGHT_BG)
      .lerp(DAY_BG, day);
    this.fogExp.color.copy(NIGHT_FOG).lerp(DAY_FOG, day);
    this.fogExp.density = THREE.MathUtils.lerp(0.035, 0.022, day);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.45, 0.95, day);

    this.hemiLight.color.copy(NIGHT_HEMI_SKY).lerp(DAY_HEMI_SKY, day);
    this.hemiLight.groundColor
      .copy(NIGHT_HEMI_GROUND)
      .lerp(DAY_HEMI_GROUND, day);
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.05, 1.75, day);

    this.keyLight.color.copy(NIGHT_KEY_COL).lerp(DAY_KEY_COL, day);
    this.keyLight.intensity = THREE.MathUtils.lerp(1.85, 3.15, day);
    this.keyLight.position.copy(MOON_POS).lerp(SUN_POS, day);

    this.rimLight.color.copy(NIGHT_RIM_COL).lerp(DAY_RIM_COL, day);
    this.rimLight.intensity = THREE.MathUtils.lerp(0.75, 0.95, day);

    if (this.bloomPass) {
      this.bloomPass.strength = THREE.MathUtils.lerp(0.36, 0.16, day);
      this.bloomPass.threshold = THREE.MathUtils.lerp(0.72, 0.85, day);
    }

    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.15, 1.05, day);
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

      // Smooth Morning <-> Night time-of-day transition
      this.currentDayFactor = THREE.MathUtils.damp(
        this.currentDayFactor,
        this.targetDayFactor,
        1.45,
        dt,
      );
      this.applyAtmosphereTransition(this.currentDayFactor);
      this.audio.setDayFactor(this.currentDayFactor);

      // Smooth tilt wind & parallax
      this.smoothTiltX = THREE.MathUtils.damp(
        this.smoothTiltX,
        this.tiltX,
        4.5,
        dt,
      );
      this.smoothTiltY = THREE.MathUtils.damp(
        this.smoothTiltY,
        this.tiltY,
        4.5,
        dt,
      );
      this.physics.windTiltX = this.smoothTiltX;
      this.physics.windTiltY = this.smoothTiltY;

      // Intimate Touch-and-Hold attraction when user holds still on a flower
      if (
        this.isPointerDown &&
        !this.pointerHasDragged &&
        this.hasHeldWorldPoint
      ) {
        const holdSec = (performance.now() - this.pointerDownTime) / 1000;
        if (holdSec > 0.22) {
          this.physics.applyHoldAttraction(
            this.heldWorldPoint.x,
            this.heldWorldPoint.z,
            dt,
            this.heldFlowerId ?? undefined,
          );
          const nowMs = performance.now();
          if (nowMs - this.lastHoldParticleTime > 120) {
            this.lastHoldParticleTime = nowMs;
            this.particleHandles.emitFlowerBurst(
              this.heldWorldPoint.x,
              Math.max(0.35, this.heldWorldPoint.y),
              this.heldWorldPoint.z,
              4,
              0.65,
              holdSec > 0.8 && Math.random() < 0.2,
            );
            const pan = (this.pointerCurrentPos.x / window.innerWidth - 0.5) * 1.4;
            this.audio.playFlowerTouch(0.35, pan, true);
          }
        }
      }

      // Step physics & upload dynamic bend/lag buffers for active species
      const { gustEnergy, spontaneousGust } = this.physics.step(dt);
      SPECIES_CATALOG.forEach((sp) => {
        const grp = this.speciesMeshes[sp.id];
        if (grp.stemInst.count > 0) {
          grp.bendAttr.needsUpdate = true;
          grp.lagAttr.needsUpdate = true;
        }
      });

      if (spontaneousGust) {
        const f =
          this.physics.flowers[
            Math.floor(Math.random() * this.physics.flowers.length)
          ];
        if (f) {
          const sp = SPECIES_MAP[f.speciesId];
          this.particleHandles.emitFlowerBurst(
            f.x,
            f.y + sp.headPivotY * f.scale,
            f.z,
            8,
            0.9,
            false,
          );
        }
      }

      // Update shared flower uniforms
      const u = this.flowerMaterials.sharedUniforms;
      u.uTime.value = elapsed;
      u.uWindStrength.value = this.physics.currentWindStrength;
      u.uWindDir.value.set(
        this.physics.currentWindDirX,
        this.physics.currentWindDirZ,
      );
      u.uAmbientPulse.value =
        0.18 + 0.14 * Math.sin(elapsed * 0.8) + gustEnergy * 0.45;
      u.uDayFactor.value = this.currentDayFactor;
      u.uSunDir.value.copy(this.keyLight.position).normalize();

      this.audio.setWindIntensity(u.uWindStrength.value);

      this.envHandles.update(
        elapsed,
        this.smoothTiltX,
        this.smoothTiltY,
        gustEnergy,
        this.currentDayFactor,
      );
      this.particleHandles.update(
        dt,
        elapsed,
        u.uWindDir.value.x * u.uWindStrength.value,
        u.uWindDir.value.y * u.uWindStrength.value,
        gustEnergy,
        this.currentDayFactor,
      );

      this.applyKeyboardNavigation(dt);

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

    SPECIES_CATALOG.forEach((sp) => {
      this.speciesMeshes[sp.id].geoBundle.dispose();
    });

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
