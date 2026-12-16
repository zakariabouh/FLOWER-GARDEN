import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GardenTextures } from './textures';

export const WATER_LEVEL = -0.08;

export function pondCenterZ(x: number): number {
  return Math.sin(x * 0.16 + 0.4) * 2.4 - 1.6;
}

export function pondSignedDistance(x: number, z: number): number {
  const cz = pondCenterZ(x);
  const width = 2.65 + Math.sin(x * 0.27 - 0.5) * 0.55;
  const endFade = Math.max(0, (Math.abs(x) - 14.5) * 0.35);
  return Math.abs(z - cz) - width + endFade;
}

export function groundHeightAt(x: number, z: number): number {
  const dPond = pondSignedDistance(x, z);
  const distFromOrigin = Math.hypot(x, z);

  const pondMask = 1 - THREE.MathUtils.smoothstep(dPond, -1.1, 1.4);
  const pondDepth = -0.44 * pondMask;

  const hills =
    Math.sin(x * 0.19) * Math.cos(z * 0.21) * 0.32 +
    Math.sin(x * 0.41 + z * 0.29) * 0.11 +
    Math.cos(x * 0.08 - z * 0.11) * 0.42;

  const outerRim = THREE.MathUtils.smoothstep(distFromOrigin, 15, 34) * 2.3;
  const bankHeight = (hills + 0.22) * (1 - pondMask * 0.85);
  return bankHeight + pondDepth + outerRim;
}

export interface WaterRippleUniforms {
  uTime: { value: number };
  uRippleOrigin: { value: THREE.Vector2 };
  uRippleTime: { value: number };
  uWindTilt: { value: THREE.Vector2 };
  uDayFactor: { value: number };
}

export interface GardenEnvironmentHandles {
  group: THREE.Group;
  waterRippleUniforms: WaterRippleUniforms;
  lanternLight: THREE.PointLight;
  toriiPosition: THREE.Vector3;
  lanternPosition: THREE.Vector3;
  update: (
    elapsed: number,
    tiltX: number,
    tiltY: number,
    pulseIntensity: number,
    dayFactor: number,
  ) => void;
  triggerWaterRipple: (x: number, z: number) => void;
  dispose: () => void;
}

function createSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(90, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uDayFactor: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.34, 0.36, -0.87).normalize() },
      uSunDir: { value: new THREE.Vector3(0.55, 0.34, -0.76).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldDir;
      uniform float uTime;
      uniform float uDayFactor;
      uniform vec3 uMoonDir;
      uniform vec3 uSunDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Night sky palette
        vec3 nightZenith = vec3(0.012, 0.016, 0.038);
        vec3 nightMid = vec3(0.036, 0.042, 0.095);
        vec3 nightHorizon = vec3(0.088, 0.062, 0.125);
        vec3 nightCol = mix(nightHorizon, nightMid, smoothstep(0.0, 0.28, h));
        nightCol = mix(nightCol, nightZenith, smoothstep(0.24, 0.85, h));
        nightCol += vec3(0.45, 0.05, 0.08) * exp(-h * 11.0) * 0.045;

        // Morning sky palette (pale blue sky + warm golden mist horizon)
        vec3 dayZenith = vec3(0.32, 0.58, 0.86);
        vec3 dayMid = vec3(0.62, 0.80, 0.94);
        vec3 dayHorizon = vec3(0.92, 0.89, 0.84);
        vec3 dayCol = mix(dayHorizon, dayMid, smoothstep(0.0, 0.26, h));
        dayCol = mix(dayCol, dayZenith, smoothstep(0.22, 0.88, h));

        // Dawn transition blush around uDayFactor ≈ 0.5
        float dawnBell = sin(uDayFactor * 3.14159265);
        vec3 dawnBlush = vec3(0.95, 0.54, 0.42) * exp(-h * 5.0) * dawnBell * 0.55;

        vec3 col = mix(nightCol, dayCol, uDayFactor) + dawnBlush;

        // Moon (fades out as morning arrives)
        float moonVis = 1.0 - smoothstep(0.1, 0.65, uDayFactor);
        if (moonVis > 0.01) {
          float moonDot = max(0.0, dot(dir, uMoonDir));
          float moonDisc = smoothstep(0.9986, 0.9992, moonDot);
          float moonHaloInner = pow(moonDot, 42.0) * 0.42;
          float moonHaloOuter = pow(moonDot, 7.0) * 0.12;
          col += vec3(0.75, 0.82, 0.98) * moonHaloInner * moonVis;
          col += vec3(0.32, 0.30, 0.48) * moonHaloOuter * moonVis;
          col += vec3(0.95, 0.96, 1.0) * moonDisc * 1.4 * moonVis;

          if (h > 0.08) {
            vec3 starCell = floor(dir * 260.0);
            float s = hash(starCell);
            if (s > 0.9965) {
              float twinkle = 0.65 + 0.35 * sin(uTime * 1.6 + s * 100.0);
              float starMask = smoothstep(0.08, 0.35, h) * (1.0 - moonDisc);
              col += vec3(0.75, 0.80, 0.95) * twinkle * starMask * 0.7 * moonVis;
            }
          }
        }

        // Golden Morning Sun & Delicate Clouds
        float sunVis = smoothstep(0.25, 0.92, uDayFactor);
        if (sunVis > 0.01) {
          float sunDot = max(0.0, dot(dir, uSunDir));
          float sunDisc = smoothstep(0.9975, 0.999, sunDot);
          float sunGlow = pow(sunDot, 16.0) * 0.55 + pow(sunDot, 4.0) * 0.18;
          col += vec3(1.0, 0.88, 0.64) * sunGlow * sunVis;
          col += vec3(1.0, 0.97, 0.88) * sunDisc * 1.3 * sunVis;

          if (h > 0.04) {
            vec2 cloudUv = dir.xz / (h + 0.18) * 1.4 + vec2(uTime * 0.012, uTime * 0.006);
            float c = fbm(cloudUv);
            float cloudAlpha = smoothstep(0.48, 0.82, c) * smoothstep(0.04, 0.25, h) * sunVis * 0.55;
            vec3 cloudCol = mix(vec3(0.96, 0.98, 1.0), vec3(1.0, 0.92, 0.82), pow(sunDot, 3.0));
            col = mix(col, cloudCol, cloudAlpha);
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.renderOrder = -10;
  return mesh;
}

function createStoneLantern(
  textures: GardenTextures,
): { group: THREE.Group; light: THREE.PointLight; coreMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    color: 0x3b4048,
    roughness: 0.9,
    metalness: 0.04,
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    color: 0x262930,
    roughness: 0.94,
    metalness: 0.03,
  });

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.5, 0.16, 6),
    darkStoneMat,
  );
  plinth.position.y = 0.08;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.18, 0.72, 10),
    stoneMat,
  );
  column.position.y = 0.52;
  column.castShadow = true;
  column.receiveShadow = true;
  group.add(column);

  const chudai = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.2, 0.16, 6),
    darkStoneMat,
  );
  chudai.position.y = 0.96;
  chudai.castShadow = true;
  chudai.receiveShadow = true;
  group.add(chudai);

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffb36b,
    emissive: 0xff7b29,
    emissiveIntensity: 2.2,
    roughness: 0.5,
  });
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.3, 6),
    coreMat,
  );
  core.position.y = 1.19;
  group.add(core);

  const postGeo = new THREE.BoxGeometry(0.055, 0.32, 0.055);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const post = new THREE.Mesh(postGeo, stoneMat);
    post.position.set(Math.cos(angle) * 0.22, 1.19, Math.sin(angle) * 0.22);
    post.rotation.y = -angle;
    post.castShadow = true;
    group.add(post);
  }

  const roofPoints = [
    new THREE.Vector2(0.0, 0.26),
    new THREE.Vector2(0.18, 0.2),
    new THREE.Vector2(0.38, 0.07),
    new THREE.Vector2(0.56, 0.04),
    new THREE.Vector2(0.52, 0.0),
    new THREE.Vector2(0.0, 0.0),
  ];
  const roof = new THREE.Mesh(
    new THREE.LatheGeometry(roofPoints, 6),
    darkStoneMat,
  );
  roof.position.y = 1.34;
  roof.castShadow = true;
  group.add(roof);

  const hojuPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.1, 0.02),
    new THREE.Vector2(0.08, 0.08),
    new THREE.Vector2(0.09, 0.14),
    new THREE.Vector2(0.04, 0.21),
    new THREE.Vector2(0.0, 0.25),
  ];
  const hoju = new THREE.Mesh(
    new THREE.LatheGeometry(hojuPoints, 12),
    stoneMat,
  );
  hoju.position.y = 1.59;
  group.add(hoju);

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 1.4),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  group.add(contactShadow);

  const light = new THREE.PointLight(0xff8e42, 4.2, 11, 1.8);
  light.position.set(0, 1.2, 0);
  group.add(light);

  return { group, light, coreMat };
}

function createToriiGate(textures: GardenTextures): THREE.Group {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5c0c14,
    roughness: 0.68,
    metalness: 0.08,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x14151e,
    roughness: 0.55,
    metalness: 0.22,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    color: 0x22252e,
    roughness: 0.92,
  });

  const pillarSpan = 2.6;
  const pillarHeight = 3.8;

  for (const side of [-1, 1]) {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.31, 0.45, 12),
      baseMat,
    );
    base.position.set(side * (pillarSpan / 2), 0.2, 0);
    group.add(base);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.175, pillarHeight, 16),
      woodMat,
    );
    pillar.position.set(side * (pillarSpan / 2 - 0.06), pillarHeight / 2 + 0.15, 0);
    pillar.rotation.z = side * 0.035;
    pillar.castShadow = true;
    group.add(pillar);
  }

  const nuki = new THREE.Mesh(
    new THREE.BoxGeometry(pillarSpan + 1.35, 0.17, 0.13),
    woodMat,
  );
  nuki.position.y = 3.15;
  group.add(nuki);

  const strut = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.62, 0.16),
    capMat,
  );
  strut.position.y = 3.45;
  group.add(strut);

  const kasagiCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.35, 4.12, 0),
    new THREE.Vector3(-1.2, 3.88, 0),
    new THREE.Vector3(0, 3.84, 0),
    new THREE.Vector3(1.2, 3.88, 0),
    new THREE.Vector3(2.35, 4.12, 0),
  ]);
  const kasagiGeo = new THREE.TubeGeometry(kasagiCurve, 28, 0.14, 8, false);
  kasagiGeo.scale(1, 0.85, 1.35);
  group.add(new THREE.Mesh(kasagiGeo, capMat));

  const shimakiCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.15, 3.92, 0),
    new THREE.Vector3(-1.1, 3.74, 0),
    new THREE.Vector3(0, 3.71, 0),
    new THREE.Vector3(1.1, 3.74, 0),
    new THREE.Vector3(2.15, 3.92, 0),
  ]);
  const shimakiGeo = new THREE.TubeGeometry(shimakiCurve, 24, 0.11, 8, false);
  group.add(new THREE.Mesh(shimakiGeo, woodMat));

  return group;
}

function createDistantPavilion(): {
  group: THREE.Group;
  windowMat: THREE.MeshBasicMaterial;
  silhouetteMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const silhouetteMat = new THREE.MeshStandardMaterial({
    color: 0x0e1018,
    roughness: 0.9,
    metalness: 0.05,
  });

  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.6, 3.6),
    silhouetteMat,
  );
  platform.position.y = 0.3;
  group.add(platform);

  for (let tier = 0; tier < 2; tier++) {
    const scale = 1 - tier * 0.24;
    const baseY = 0.6 + tier * 2.1;

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(2.8 * scale, 1.45, 2.4 * scale),
      silhouetteMat,
    );
    wall.position.y = baseY + 0.72;
    group.add(wall);

    const roofPts = [
      new THREE.Vector2(0.0, 0.95 * scale),
      new THREE.Vector2(0.9 * scale, 0.65 * scale),
      new THREE.Vector2(2.2 * scale, 0.2 * scale),
      new THREE.Vector2(2.9 * scale, 0.28 * scale),
      new THREE.Vector2(2.75 * scale, 0.05 * scale),
      new THREE.Vector2(0.0, 0.0),
    ];
    const roof = new THREE.Mesh(
      new THREE.LatheGeometry(roofPts, 4),
      silhouetteMat,
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = baseY + 1.38;
    group.add(roof);
  }

  const spire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.09, 1.3, 8),
    silhouetteMat,
  );
  spire.position.y = 5.1;
  group.add(spire);

  const windowMat = new THREE.MeshBasicMaterial({
    color: 0xffa45b,
    transparent: true,
    opacity: 0.32,
  });
  const windowGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.75), windowMat);
  windowGlow.position.set(0, 1.32, 1.22);
  group.add(windowGlow);

  return { group, windowMat, silhouetteMat };
}

function createStonesAndPerimeter(
  sceneGroup: THREE.Group,
  textures: GardenTextures,
): { disposables: THREE.BufferGeometry[]; foliageMat: THREE.MeshStandardMaterial } {
  const disposables: THREE.BufferGeometry[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    color: 0x2c313a,
    roughness: 0.88,
    metalness: 0.05,
  });

  const steppingCount = 7;
  const steppingGeo = new THREE.CylinderGeometry(0.38, 0.44, 0.16, 9);
  disposables.push(steppingGeo);
  const steppingMesh = new THREE.InstancedMesh(
    steppingGeo,
    stoneMat,
    steppingCount,
  );
  steppingMesh.receiveShadow = true;
  steppingMesh.castShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < steppingCount; i++) {
    const t = i / (steppingCount - 1);
    const sx = THREE.MathUtils.lerp(-3.2, -1.0, t) + Math.sin(i * 1.4) * 0.28;
    const sz = THREE.MathUtils.lerp(-4.6, 1.3, t);
    const sy = Math.max(WATER_LEVEL - 0.02, groundHeightAt(sx, sz) + 0.05);
    dummy.position.set(sx, sy, sz);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(1 + (i % 2) * 0.18, 1, 0.85 + (i % 3) * 0.1);
    dummy.updateMatrix();
    steppingMesh.setMatrixAt(i, dummy.matrix);
  }
  steppingMesh.instanceMatrix.needsUpdate = true;
  steppingMesh.computeBoundingSphere();
  sceneGroup.add(steppingMesh);

  const boulderGeo = new THREE.DodecahedronGeometry(0.55, 1);
  const posAttr = boulderGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const n = 1 + 0.18 * Math.sin(vx * 5 + vy * 3) * Math.cos(vz * 4);
    posAttr.setXYZ(i, vx * n, vy * 0.72 * n, vz * n);
  }
  boulderGeo.computeVertexNormals();
  disposables.push(boulderGeo);

  const boulderSpots: Array<[number, number, number]> = [
    [-5.8, -2.5, 1.3],
    [-4.9, 1.9, 0.9],
    [3.8, -3.7, 1.4],
    [6.4, 2.3, 1.15],
    [1.6, -5.2, 1.2],
    [-8.5, 3.2, 1.6],
    [9.2, -2.1, 1.7],
    [-1.4, 5.1, 0.85],
    [5.2, 5.6, 1.25],
    [-6.6, -6.1, 1.5],
    [11.4, 3.8, 1.8],
    [-10.8, -1.2, 1.4],
  ];
  const boulders = new THREE.InstancedMesh(
    boulderGeo,
    stoneMat,
    boulderSpots.length,
  );
  boulders.castShadow = true;
  boulders.receiveShadow = true;
  boulderSpots.forEach(([bx, bz, s], idx) => {
    const by = groundHeightAt(bx, bz) + 0.12 * s;
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(idx * 0.4, idx * 1.1, idx * 0.2);
    dummy.scale.set(s * 1.2, s * 0.8, s);
    dummy.updateMatrix();
    boulders.setMatrixAt(idx, dummy.matrix);
  });
  boulders.instanceMatrix.needsUpdate = true;
  boulders.computeBoundingSphere();
  sceneGroup.add(boulders);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0x0b1711,
    roughness: 0.84,
  });
  const bambooStalk = new THREE.CylinderGeometry(0.055, 0.085, 8.5, 6);
  bambooStalk.translate(0, 4.25, 0);
  const bambooCount = 95;
  disposables.push(bambooStalk);
  const bambooInst = new THREE.InstancedMesh(bambooStalk, foliageMat, bambooCount);
  let seed = 901;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < bambooCount; i++) {
    const angle = (i / bambooCount) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const radius = 19.5 + rand() * 14;
    const bx = Math.cos(angle) * radius;
    const bz = Math.sin(angle) * radius;
    const by = groundHeightAt(bx, bz) - 0.15;
    dummy.position.set(bx, by, bz);
    dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    const sc = 0.75 + rand() * 0.7;
    dummy.scale.set(sc, 0.8 + rand() * 0.65, sc);
    dummy.updateMatrix();
    bambooInst.setMatrixAt(i, dummy.matrix);
  }
  bambooInst.instanceMatrix.needsUpdate = true;
  bambooInst.computeBoundingSphere();
  sceneGroup.add(bambooInst);

  const pineTrunk = new THREE.CylinderGeometry(0.14, 0.26, 3.6, 7);
  pineTrunk.translate(0, 1.8, 0);
  const pad1 = new THREE.SphereGeometry(1.4, 10, 7);
  pad1.scale(1.3, 0.34, 1.1);
  pad1.translate(0.5, 3.3, 0.1);
  const pad2 = new THREE.SphereGeometry(1.15, 10, 7);
  pad2.scale(1.25, 0.32, 1.15);
  pad2.translate(-0.7, 2.75, -0.2);
  const pad3 = new THREE.SphereGeometry(1.0, 10, 7);
  pad3.scale(1.2, 0.3, 1.0);
  pad3.translate(0.05, 3.95, -0.15);

  const pineGeo = mergeGeometries([pineTrunk, pad1, pad2, pad3]);
  pineTrunk.dispose();
  pad1.dispose();
  pad2.dispose();
  pad3.dispose();
  disposables.push(pineGeo);

  const pineCount = 26;
  const pineInst = new THREE.InstancedMesh(pineGeo, foliageMat, pineCount);
  pineInst.castShadow = true;
  for (let i = 0; i < pineCount; i++) {
    const angle = (i / pineCount) * Math.PI * 2 + 0.25;
    const radius = 21 + (i % 3) * 4.2;
    const px = Math.cos(angle) * radius;
    const pz = Math.sin(angle) * radius;
    const py = groundHeightAt(px, pz) - 0.2;
    dummy.position.set(px, py, pz);
    dummy.rotation.set(0, angle + i, 0);
    const sc = 0.95 + (i % 4) * 0.22;
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    pineInst.setMatrixAt(i, dummy.matrix);
  }
  pineInst.instanceMatrix.needsUpdate = true;
  pineInst.computeBoundingSphere();
  sceneGroup.add(pineInst);

  return { disposables, foliageMat };
}

export function createGardenEnvironment(
  textures: GardenTextures,
  isSoftwareGl: boolean,
): GardenEnvironmentHandles {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const sky = createSkyDome();
  group.add(sky);
  disposables.push(sky.geometry, sky.material as THREE.Material);

  const terrainGeo = new THREE.PlaneGeometry(86, 86, 128, 128);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    tPos.setY(i, groundHeightAt(x, z));
  }
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const nightGroundCol = new THREE.Color(0x212924);
  const dayGroundCol = new THREE.Color(0x475e42);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.groundMap,
    color: nightGroundCol.clone(),
    roughness: 0.94,
    metalness: 0.04,
  });
  disposables.push(terrainMat);

  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  const waterRippleUniforms: WaterRippleUniforms = {
    uTime: { value: 0 },
    uRippleOrigin: { value: new THREE.Vector2(0, -1.6) },
    uRippleTime: { value: 100 },
    uWindTilt: { value: new THREE.Vector2(0, 0) },
    uDayFactor: { value: 0 },
  };

  if (!isSoftwareGl) {
    const reflectorGeo = new THREE.PlaneGeometry(42, 16);
    const reflector = new Reflector(reflectorGeo, {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x3f495a,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, WATER_LEVEL, -1.6);
    group.add(reflector);
    disposables.push(reflectorGeo);
  }

  const waterOverlayGeo = new THREE.PlaneGeometry(42, 16, 48, 24);
  waterOverlayGeo.rotateX(-Math.PI / 2);
  disposables.push(waterOverlayGeo);

  const nightWaterCol = new THREE.Color(0x050811);
  const dayWaterCol = new THREE.Color(0x254452);
  const waterOverlayMat = new THREE.MeshPhysicalMaterial({
    color: nightWaterCol.clone(),
    roughness: 0.08,
    metalness: 0.25,
    normalMap: textures.waterNormalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    transparent: true,
    opacity: isSoftwareGl ? 0.9 : 0.56,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  waterOverlayMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterRippleUniforms.uTime;
    shader.uniforms.uRippleOrigin = waterRippleUniforms.uRippleOrigin;
    shader.uniforms.uRippleTime = waterRippleUniforms.uRippleTime;
    shader.uniforms.uWindTilt = waterRippleUniforms.uWindTilt;
    shader.uniforms.uDayFactor = waterRippleUniforms.uDayFactor;

    shader.vertexShader =
      `
      uniform float uTime;
      uniform vec2 uRippleOrigin;
      uniform float uRippleTime;
      varying vec3 vWaterWorldPos;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        float dR = length(wp.xz - uRippleOrigin);
        float ring = sin(dR * 7.5 - uRippleTime * 8.5) * exp(-dR * 0.42) * exp(-uRippleTime * 1.1);
        float ambientWave = sin(wp.x * 1.6 + uTime * 0.9) * cos(wp.z * 1.9 - uTime * 0.7) * 0.008;
        transformed.y += ring * 0.028 + ambientWave;
        vWaterWorldPos = wp.xyz;
      `,
      );

    shader.fragmentShader =
      `
      uniform float uTime;
      uniform vec2 uRippleOrigin;
      uniform float uRippleTime;
      uniform float uDayFactor;
      varying vec3 vWaterWorldPos;
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float dR = length(vWaterWorldPos.xz - uRippleOrigin);
        float waveFront = smoothstep(0.55, 0.0, abs(dR - uRippleTime * 2.8)) * exp(-uRippleTime * 0.85);
        float ringGlow = max(0.0, sin(dR * 8.0 - uRippleTime * 9.0)) * waveFront;
        vec3 rippleCol = mix(vec3(0.55, 0.14, 0.18), vec3(0.95, 0.96, 0.92), uDayFactor);
        totalEmissiveRadiance += rippleCol * ringGlow * 0.45;
      `,
      );
  };
  disposables.push(waterOverlayMat);

  const waterOverlay = new THREE.Mesh(waterOverlayGeo, waterOverlayMat);
  waterOverlay.position.set(0, WATER_LEVEL + 0.004, -1.6);
  waterOverlay.receiveShadow = true;
  group.add(waterOverlay);

  const lanternPos = new THREE.Vector3(-4.2, groundHeightAt(-4.2, 1.25), 1.25);
  const { group: lanternGroup, light: lanternLight, coreMat: lanternCoreMat } =
    createStoneLantern(textures);
  lanternGroup.position.copy(lanternPos);
  lanternGroup.rotation.y = 0.42;
  group.add(lanternGroup);

  const toriiPos = new THREE.Vector3(6.8, WATER_LEVEL - 0.18, pondCenterZ(6.8) - 1.2);
  const torii = createToriiGate(textures);
  torii.position.copy(toriiPos);
  torii.rotation.y = -0.35;
  group.add(torii);

  const {
    group: pavilion,
    windowMat: pavilionWinMat,
    silhouetteMat: pavilionMat,
  } = createDistantPavilion();
  const pavX = -15.5;
  const pavZ = -19.0;
  pavilion.position.set(pavX, groundHeightAt(pavX, pavZ) - 0.1, pavZ);
  pavilion.rotation.y = 0.58;
  group.add(pavilion);

  const { disposables: envGeos, foliageMat } = createStonesAndPerimeter(
    group,
    textures,
  );
  envGeos.forEach((g) => disposables.push(g));

  // Subtle Golden Morning Sunbeam Mist Shafts (fade in smoothly in Morning Mode)
  const sunbeamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b8,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const sunbeamGeo = new THREE.PlaneGeometry(5.5, 13.0);
  disposables.push(sunbeamGeo, sunbeamMat);
  const sunbeamGroup = new THREE.Group();
  [
    [-4.5, 4.5, -6.5, -0.35],
    [1.8, 4.8, -8.5, -0.38],
    [7.2, 4.4, -5.0, -0.32],
  ].forEach(([bx, by, bz, rotZ]) => {
    const beam = new THREE.Mesh(sunbeamGeo, sunbeamMat);
    beam.position.set(bx, by, bz);
    beam.rotation.z = rotZ;
    beam.rotation.y = 0.35;
    sunbeamGroup.add(beam);
  });
  group.add(sunbeamGroup);

  const skyMat = sky.material as THREE.ShaderMaterial;
  const nightFoliageCol = new THREE.Color(0x0b1711);
  const dayFoliageCol = new THREE.Color(0x1f3a27);
  const nightPavCol = new THREE.Color(0x0e1018);
  const dayPavCol = new THREE.Color(0x282b33);

  return {
    group,
    waterRippleUniforms,
    lanternLight,
    toriiPosition: toriiPos,
    lanternPosition: lanternPos,
    triggerWaterRipple(x: number, z: number) {
      waterRippleUniforms.uRippleOrigin.value.set(x, z);
      waterRippleUniforms.uRippleTime.value = 0;
    },
    update(
      elapsed: number,
      tiltX: number,
      tiltY: number,
      pulseIntensity: number,
      dayFactor: number,
    ) {
      skyMat.uniforms.uTime.value = elapsed;
      skyMat.uniforms.uDayFactor.value = dayFactor;
      waterRippleUniforms.uTime.value = elapsed;
      waterRippleUniforms.uRippleTime.value += 0.016;
      waterRippleUniforms.uWindTilt.value.set(tiltX, tiltY);
      waterRippleUniforms.uDayFactor.value = dayFactor;

      terrainMat.color.copy(nightGroundCol).lerp(dayGroundCol, dayFactor);
      waterOverlayMat.color.copy(nightWaterCol).lerp(dayWaterCol, dayFactor);
      waterOverlayMat.opacity = THREE.MathUtils.lerp(
        isSoftwareGl ? 0.9 : 0.56,
        isSoftwareGl ? 0.8 : 0.42,
        dayFactor,
      );
      foliageMat.color.copy(nightFoliageCol).lerp(dayFoliageCol, dayFactor);
      pavilionMat.color.copy(nightPavCol).lerp(dayPavCol, dayFactor);
      pavilionWinMat.opacity = THREE.MathUtils.lerp(0.32, 0.04, dayFactor);

      // Lantern dims gently in morning daylight
      const nightStrength = 1.0 - THREE.MathUtils.smoothstep(dayFactor, 0.15, 0.85);
      const flicker =
        1.0 +
        Math.sin(elapsed * 3.1) * 0.08 +
        Math.sin(elapsed * 7.3) * 0.04 +
        pulseIntensity * 0.35;
      lanternLight.intensity = 4.2 * flicker * nightStrength;
      lanternCoreMat.emissiveIntensity = 0.15 + 2.0 * flicker * nightStrength;

      // Golden morning sunbeams filtering through trees
      sunbeamMat.opacity =
        THREE.MathUtils.smoothstep(dayFactor, 0.35, 1.0) *
        (0.032 + 0.01 * Math.sin(elapsed * 0.4));

      textures.waterNormalMap.offset.x = elapsed * 0.012 + tiltX * 0.04;
      textures.waterNormalMap.offset.y = elapsed * 0.009 + tiltY * 0.04;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
