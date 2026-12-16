import * as THREE from 'three';
import { groundHeightAt } from './environment';
import { GardenTextures } from './textures';

export interface ParticleSystemHandles {
  group: THREE.Group;
  emitFlowerBurst: (
    x: number,
    y: number,
    z: number,
    count: number,
    speedScale?: number,
    spawnGlyph?: boolean,
  ) => void;
  update: (
    dt: number,
    elapsed: number,
    windX: number,
    windZ: number,
    gust: number,
    dayFactor: number,
  ) => void;
  dispose: () => void;
}

export function createGardenParticles(
  textures: GardenTextures,
  fireflyCount = 260,
): ParticleSystemHandles {
  const group = new THREE.Group();

  // 1. Fireflies (Night) -> Sunlit Blossom Pollen & Petal Motes (Morning)
  const ffGeo = new THREE.BufferGeometry();
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffPhase = new Float32Array(fireflyCount);
  const ffScale = new Float32Array(fireflyCount);
  const ffColor = new Float32Array(fireflyCount * 3);

  const cAmber = new THREE.Color(0xffd28a);
  const cCrimson = new THREE.Color(0xff5e4d);
  const cSilver = new THREE.Color(0xcde2ff);

  let seed = 7711;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < fireflyCount; i++) {
    const r = Math.pow(rand(), 0.7) * 18.0;
    const a = rand() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = Math.max(0.15, groundHeightAt(x, z)) + 0.35 + rand() * 2.6;

    ffPos[i * 3] = x;
    ffPos[i * 3 + 1] = y;
    ffPos[i * 3 + 2] = z;
    ffPhase[i] = rand() * Math.PI * 2;
    ffScale[i] = 0.65 + rand() * 0.9;

    const pick = rand();
    const c = pick < 0.58 ? cAmber : pick < 0.85 ? cCrimson : cSilver;
    ffColor[i * 3] = c.r;
    ffColor[i * 3 + 1] = c.g;
    ffColor[i * 3 + 2] = c.b;
  }

  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('aPhase', new THREE.BufferAttribute(ffPhase, 1));
  ffGeo.setAttribute('aScale', new THREE.BufferAttribute(ffScale, 1));
  ffGeo.setAttribute('aColor', new THREE.BufferAttribute(ffColor, 3));

  const ffMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uWind: { value: new THREE.Vector2(0, 0) },
      uDayFactor: { value: 0 },
      uMap: { value: textures.fireflyMap },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aScale;
      attribute vec3 aColor;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec2 uWind;
      uniform float uDayFactor;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        float t = uTime * 0.65 + aPhase;
        pos.x += sin(t * 1.1 + pos.z * 0.4) * 0.55 + uWind.x * 1.8;
        pos.y += sin(t * 0.85 + aPhase * 2.0) * 0.32 + uDayFactor * sin(t * 0.4) * 0.25;
        pos.z += cos(t * 0.95 + pos.x * 0.4) * 0.55 + uWind.y * 1.8;

        vec3 dayTint = mix(vec3(1.0, 0.92, 0.72), vec3(1.0, 0.84, 0.90), fract(aPhase * 3.1));
        vColor = mix(aColor, dayTint, uDayFactor);

        float nightPulse = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.9 + aPhase * 5.0));
        float dayDrift = 0.28 + 0.22 * sin(uTime * 1.1 + aPhase * 3.0);
        vAlpha = mix(nightPulse * 0.9, dayDrift * 0.65, uDayFactor);

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        float sizeScale = mix(28.0, 20.0, uDayFactor);
        gl_PointSize = (sizeScale * aScale * uPixelRatio) / max(1.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.02) discard;
        gl_FragColor = vec4(vColor * tex.rgb, tex.a * vAlpha);
      }
    `,
  });

  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  group.add(fireflies);

  // 2. Interactive Blossom Embers / Morning Pollen Bursts
  const burstMax = 1400;
  const bPos = new Float32Array(burstMax * 3);
  const bVel = new Float32Array(burstMax * 3);
  const bLife = new Float32Array(burstMax);
  const bMaxLife = new Float32Array(burstMax);
  const bColor = new Float32Array(burstMax * 3);
  const bAlpha = new Float32Array(burstMax);

  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  bGeo.setAttribute('aColor', new THREE.BufferAttribute(bColor, 3));
  bGeo.setAttribute('aAlpha', new THREE.BufferAttribute(bAlpha, 1));

  const bMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uDayFactor: { value: 0 },
      uMap: { value: textures.fireflyMap },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aAlpha;
      uniform float uPixelRatio;
      uniform float uDayFactor;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = mix(aColor, vec3(1.0, 0.94, 0.82), uDayFactor * 0.45);
        vAlpha = aAlpha * mix(1.0, 0.72, uDayFactor);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (24.0 * uPixelRatio * (0.4 + aAlpha * 0.7)) / max(1.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.01) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(vColor * tex.rgb, tex.a * vAlpha);
      }
    `,
  });

  const bursts = new THREE.Points(bGeo, bMat);
  bursts.frustumCulled = false;
  group.add(bursts);

  // 3. Floating Japanese Light Glyphs (subtle at night, faint shimmer by morning)
  const glyphMax = 44;
  const gPos = new Float32Array(glyphMax * 3);
  const gVelY = new Float32Array(glyphMax);
  const gLife = new Float32Array(glyphMax);
  const gMaxLife = new Float32Array(glyphMax);
  const gTile = new Float32Array(glyphMax);
  const gAlpha = new Float32Array(glyphMax);

  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  gGeo.setAttribute('aTile', new THREE.BufferAttribute(gTile, 1));
  gGeo.setAttribute('aAlpha', new THREE.BufferAttribute(gAlpha, 1));

  const gMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uDayFactor: { value: 0 },
      uAtlas: { value: textures.glyphAtlasMap },
    },
    vertexShader: /* glsl */ `
      attribute float aTile;
      attribute float aAlpha;
      uniform float uPixelRatio;
      uniform float uDayFactor;
      varying float vTile;
      varying float vAlpha;

      void main() {
        vTile = aTile;
        vAlpha = aAlpha * mix(1.0, 0.35, uDayFactor);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (42.0 * uPixelRatio) / max(1.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      varying float vTile;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.01) discard;
        float idx = floor(vTile + 0.5);
        float col = mod(idx, 2.0);
        float row = floor(idx / 2.0);
        vec2 uv = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 0.5 + vec2(col * 0.5, row * 0.5);
        vec4 tex = texture2D(uAtlas, uv);
        if (tex.a < 0.03) discard;
        gl_FragColor = vec4(vec3(1.0, 0.48, 0.40) * tex.rgb, tex.a * vAlpha * 0.55);
      }
    `,
  });

  const glyphs = new THREE.Points(gGeo, gMat);
  glyphs.frustumCulled = false;
  group.add(glyphs);

  let burstCursor = 0;
  let glyphCursor = 0;

  function emitFlowerBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speedScale = 1.0,
    spawnGlyph = false,
  ): void {
    for (let i = 0; i < count; i++) {
      const idx = burstCursor;
      burstCursor = (burstCursor + 1) % burstMax;

      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 1.15) * speedScale;
      const up = (0.55 + Math.random() * 1.25) * speedScale;

      bPos[idx * 3] = x + (Math.random() - 0.5) * 0.25;
      bPos[idx * 3 + 1] = y + (Math.random() - 0.2) * 0.2;
      bPos[idx * 3 + 2] = z + (Math.random() - 0.5) * 0.25;

      bVel[idx * 3] = Math.cos(angle) * spd;
      bVel[idx * 3 + 1] = up;
      bVel[idx * 3 + 2] = Math.sin(angle) * spd;

      bMaxLife[idx] = 1.4 + Math.random() * 1.6;
      bLife[idx] = bMaxLife[idx];
      bAlpha[idx] = 1.0;

      const t = Math.random();
      if (t < 0.45) {
        bColor[idx * 3] = 1.0;
        bColor[idx * 3 + 1] = 0.28;
        bColor[idx * 3 + 2] = 0.25;
      } else if (t < 0.8) {
        bColor[idx * 3] = 1.0;
        bColor[idx * 3 + 1] = 0.68;
        bColor[idx * 3 + 2] = 0.36;
      } else {
        bColor[idx * 3] = 0.92;
        bColor[idx * 3 + 1] = 0.86;
        bColor[idx * 3 + 2] = 1.0;
      }
    }

    if (spawnGlyph) {
      const gi = glyphCursor;
      glyphCursor = (glyphCursor + 1) % glyphMax;
      gPos[gi * 3] = x + (Math.random() - 0.5) * 0.35;
      gPos[gi * 3 + 1] = y + 0.35;
      gPos[gi * 3 + 2] = z + (Math.random() - 0.5) * 0.35;
      gVelY[gi] = 0.35 + Math.random() * 0.25;
      gMaxLife[gi] = 2.8 + Math.random() * 1.1;
      gLife[gi] = gMaxLife[gi];
      gTile[gi] = Math.floor(Math.random() * 4);
      gAlpha[gi] = 0.0;
    }
  }

  return {
    group,
    emitFlowerBurst,
    update(
      dt: number,
      elapsed: number,
      windX: number,
      windZ: number,
      gust: number,
      dayFactor: number,
    ) {
      const safeDt = Math.min(dt, 0.045);

      ffMat.uniforms.uTime.value = elapsed;
      ffMat.uniforms.uWind.value.set(windX, windZ);
      ffMat.uniforms.uDayFactor.value = dayFactor;
      bMat.uniforms.uDayFactor.value = dayFactor;
      gMat.uniforms.uDayFactor.value = dayFactor;

      let burstDirty = false;
      for (let i = 0; i < burstMax; i++) {
        if (bLife[i] <= 0) continue;
        burstDirty = true;
        bLife[i] -= safeDt;
        if (bLife[i] <= 0) {
          bAlpha[i] = 0;
          continue;
        }

        const lifeNorm = bLife[i] / bMaxLife[i];
        const drag = Math.exp(-1.2 * safeDt);
        bVel[i * 3] =
          bVel[i * 3] * drag +
          (windX * 1.2 + Math.sin(elapsed * 2.5 + i) * 0.25) * safeDt;
        bVel[i * 3 + 1] = bVel[i * 3 + 1] * drag + 0.12 * safeDt;
        bVel[i * 3 + 2] =
          bVel[i * 3 + 2] * drag +
          (windZ * 1.2 + Math.cos(elapsed * 2.3 + i) * 0.25) * safeDt;

        bPos[i * 3] += bVel[i * 3] * safeDt;
        bPos[i * 3 + 1] += bVel[i * 3 + 1] * safeDt;
        bPos[i * 3 + 2] += bVel[i * 3 + 2] * safeDt;

        bAlpha[i] = Math.sin(lifeNorm * Math.PI) * 0.95;
      }

      if (burstDirty) {
        (bGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (bGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
        (bGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      }

      let glyphDirty = false;
      for (let i = 0; i < glyphMax; i++) {
        if (gLife[i] <= 0) continue;
        glyphDirty = true;
        gLife[i] -= safeDt;
        if (gLife[i] <= 0) {
          gAlpha[i] = 0;
          continue;
        }
        const lifeNorm = gLife[i] / gMaxLife[i];
        gPos[i * 3] += windX * 0.45 * safeDt;
        gPos[i * 3 + 1] += gVelY[i] * safeDt;
        gPos[i * 3 + 2] += windZ * 0.45 * safeDt;
        gAlpha[i] = Math.sin(lifeNorm * Math.PI);
      }

      if (glyphDirty) {
        (gGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (gGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
        (gGeo.attributes.aTile as THREE.BufferAttribute).needsUpdate = true;
      }

      if (gust > 0.35 && Math.random() < gust * 0.6) {
        const rx = (Math.random() - 0.5) * 14;
        const rz = (Math.random() - 0.5) * 14;
        emitFlowerBurst(rx, groundHeightAt(rx, rz) + 1.0, rz, 8, 1.3, false);
      }
    },
    dispose() {
      ffGeo.dispose();
      ffMat.dispose();
      bGeo.dispose();
      bMat.dispose();
      gGeo.dispose();
      gMat.dispose();
    },
  };
}
