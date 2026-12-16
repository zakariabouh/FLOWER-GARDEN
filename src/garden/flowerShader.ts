import * as THREE from 'three';
import { SPECIES_CATALOG } from './species';
import { GardenTextures } from './textures';
import { FlowerSpeciesId, SpeciesDefinition } from './types';

export interface FlowerShaderUniforms {
  uTime: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWindStrength: { value: number };
  uAmbientPulse: { value: number };
  uDayFactor: { value: number }; // 0 = Night, 1 = Morning
  uSunDir: { value: THREE.Vector3 };
}

export interface SpeciesMaterialSet {
  stemMat: THREE.MeshStandardMaterial;
  leafMat: THREE.MeshPhysicalMaterial;
  petalMat: THREE.MeshPhysicalMaterial;
  stamenMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface AllFlowerMaterials {
  sharedUniforms: FlowerShaderUniforms;
  bySpecies: Record<FlowerSpeciesId, SpeciesMaterialSet>;
  dispose: () => void;
}

function swayModeToInt(mode: SpeciesDefinition['swayMode']): number {
  switch (mode) {
    case 'stem':
      return 0;
    case 'bough':
      return 1;
    case 'cascade':
      return 2;
    case 'water':
      return 3;
  }
}

function injectOrganicVertexShader(
  vertexShader: string,
  kind: 'stem' | 'leaf' | 'petal' | 'stamen',
  sp: SpeciesDefinition,
): string {
  const swayModeInt = swayModeToInt(sp.swayMode);
  const header = /* glsl */ `
    attribute vec4 aBend;
    attribute vec4 aLag;
    attribute vec4 aSeed;
    attribute vec3 aPartInfo;

    uniform float uTime;
    uniform vec2 uWindDir;
    uniform float uWindStrength;
    uniform float uDayFactor;

    varying float vEnergy;
    varying float vMemory;
    varying float vPartProgress;
    varying float vExtraFlag;
    varying float vHueShift;
    varying vec3 vWorldPos;
  `;

  const bendBlock = /* glsl */ `
    #include <begin_vertex>

    vEnergy = aBend.z;
    vMemory = aLag.z;
    vPartProgress = aPartInfo.y;
    vExtraFlag = aPartInfo.z;
    vHueShift = aSeed.z;

    float phase = aSeed.x * 6.2831853;
    float flutterBoost = aBend.w + aLag.z * 0.45;
    float stemH = ${sp.stemHeight.toFixed(2)};
    float pivotY = ${sp.headPivotY.toFixed(2)};
    int swayMode = ${swayModeInt};

    // Stem bend (driven by physics spring) vs delayed petal head bend (aLag.xy)
    vec2 stemBend = aBend.xy;
    vec2 headBend = mix(stemBend, aLag.xy, ${sp.stemLagFactor.toFixed(2)});

    ${
      kind === 'stem'
        ? /* glsl */ `
      if (swayMode == 3) {
        // Lotus stem gently bobs on water
        float bob = sin(uTime * 1.4 + phase) * 0.014;
        transformed.y += bob;
        transformed.x += stemBend.x * 0.14 * clamp(transformed.y / stemH, 0.0, 1.0);
        transformed.z += stemBend.y * 0.14 * clamp(transformed.y / stemH, 0.0, 1.0);
      } else {
        float h = clamp(transformed.y / stemH, 0.0, 1.0);
        float flex = pow(h, swayMode == 1 ? 1.55 : 1.85);
        float reach = swayMode == 1 ? 0.36 : 0.56;
        transformed.x += stemBend.x * flex * reach;
        transformed.z += stemBend.y * flex * reach;
        transformed.y -= min(0.28, dot(stemBend, stemBend) * 0.14) * flex;
      }
    `
        : kind === 'leaf'
          ? /* glsl */ `
      if (swayMode == 3) {
        // Floating Lotus lily pad bobs gently with pond waves
        float waveY = sin(uTime * 1.35 + phase + transformed.x * 3.0) * 0.012;
        transformed.y += waveY;
        transformed.x += stemBend.x * 0.06;
        transformed.z += stemBend.y * 0.06;
      } else {
        float lProg = aPartInfo.y;
        float hNorm = clamp(transformed.y / stemH, 0.0, 1.0);
        float reach = swayMode == 1 ? 0.36 : 0.56;
        float lFlutter = sin(uTime * 2.4 + phase + aPartInfo.x * 1.7) * (0.009 + flutterBoost * 0.032) * lProg;
        transformed.x += stemBend.x * pow(hNorm, 1.6) * reach + headBend.x * lProg * 0.09 + lFlutter;
        transformed.z += stemBend.y * pow(hNorm, 1.6) * reach + headBend.y * lProg * 0.09;
        transformed.y += lFlutter * 0.42;
      }
    `
          : /* glsl */ `
      if (swayMode == 3) {
        // Floating Lotus blossom tilts softly with pond ripples
        float bob = sin(uTime * 1.4 + phase) * 0.015;
        vec3 pivot = vec3(0.0, pivotY, 0.0);
        vec3 rel = transformed - pivot;
        float fWave = sin(uTime * 2.5 + phase + aPartInfo.x * 1.8) * (0.005 + flutterBoost * 0.035) * aPartInfo.y;
        rel.y += fWave;
        float tiltZ = -clamp(headBend.x * 0.28, -0.35, 0.35);
        float tiltX = clamp(headBend.y * 0.28, -0.35, 0.35);
        float cz = cos(tiltZ); float sz = sin(tiltZ);
        rel.xy = vec2(rel.x * cz - rel.y * sz, rel.x * sz + rel.y * cz);
        float cx = cos(tiltX); float sx = sin(tiltX);
        rel.yz = vec2(rel.y * cx - rel.z * sx, rel.y * sx + rel.z * cx);
        transformed = pivot + rel + vec3(stemBend.x * 0.14, bob, stemBend.y * 0.14);
      } else if (swayMode == 2) {
        // Wisteria cascading racemes: top follows vine tip, hanging blossoms swing like pendulums!
        vec3 pivot = vec3(0.0, pivotY, 0.0);
        vec3 rel = transformed - pivot;
        float dropNorm = clamp(-rel.y / 0.65, 0.0, 1.0);
        float pendWave = sin(uTime * 2.3 + phase + aPartInfo.x * 1.4) * (0.016 + flutterBoost * 0.08) * (0.25 + dropNorm);
        rel.x += headBend.x * (0.28 + dropNorm * 0.45) + pendWave;
        rel.z += headBend.y * (0.28 + dropNorm * 0.45) + cos(uTime * 1.9 + phase + aPartInfo.x) * 0.012 * dropNorm;
        rel.y += abs(pendWave) * 0.15;
        vec3 tipOffset = vec3(stemBend.x * 0.46, -min(0.24, dot(stemBend, stemBend) * 0.12), stemBend.y * 0.46);
        transformed = pivot + rel + tipOffset;
      } else {
        // Stem & Bough blossoms: weld to flexed stem tip + delayed lag tilt + independent petal flutter
        vec3 pivot = vec3(0.0, pivotY, 0.0);
        vec3 rel = transformed - pivot;

        float flutterFreq = ${kind === 'petal' ? '4.1' : '4.9'};
        float speciesFlutter = ${sp.flutterIntensity.toFixed(2)};
        float flutterAmp = (${kind === 'petal' ? '0.010' : '0.014'} + flutterBoost * ${kind === 'petal' ? '0.075' : '0.095'}) * speciesFlutter * aPartInfo.y;
        float fWave = sin(uTime * flutterFreq + phase + aPartInfo.x * 2.13);
        float fWave2 = cos(uTime * (flutterFreq * 0.67) + phase * 0.8 + aPartInfo.x * 1.41);

        rel.y += fWave * flutterAmp;
        rel.x += fWave2 * flutterAmp * 0.62;
        rel.z -= fWave * flutterAmp * 0.42;

        float reach = swayMode == 1 ? 0.36 : 0.56;
        float flexAtPivot = pow(clamp(pivotY / stemH, 0.0, 1.0), swayMode == 1 ? 1.55 : 1.85);
        float tiltScale = swayMode == 1 ? 0.45 : 0.68;

        float tiltZ = -clamp(headBend.x * tiltScale, -0.82, 0.82);
        float tiltX = clamp(headBend.y * tiltScale, -0.82, 0.82);

        float cz = cos(tiltZ); float sz = sin(tiltZ);
        rel.xy = vec2(rel.x * cz - rel.y * sz, rel.x * sz + rel.y * cz);

        float cx = cos(tiltX); float sx = sin(tiltX);
        rel.yz = vec2(rel.y * cx - rel.z * sx, rel.y * sx + rel.z * cx);

        vec3 tipOffset = vec3(
          stemBend.x * reach * flexAtPivot,
          -min(0.28, dot(stemBend, stemBend) * 0.14) * flexAtPivot,
          stemBend.y * reach * flexAtPivot
        );
        transformed = pivot + rel + tipOffset;
      }
    `
    }

    vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vWorldPos = wp.xyz;
  `;

  return header + vertexShader.replace('#include <begin_vertex>', bendBlock);
}

function createSpeciesMaterialSet(
  sp: SpeciesDefinition,
  textures: GardenTextures,
  sharedUniforms: FlowerShaderUniforms,
): SpeciesMaterialSet {
  const baseCol = new THREE.Color(sp.petalBaseColor);
  const tipCol = new THREE.Color(sp.petalTipColor);
  const glowCol = new THREE.Color(sp.petalGlowColor);

  const stemMat = new THREE.MeshStandardMaterial({
    map: textures.stemMap,
    color: new THREE.Color(sp.stemColor),
    roughness: 0.78,
    metalness: 0.03,
  });
  stemMat.customProgramCacheKey = () => `higan-stem-${sp.id}`;
  stemMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.vertexShader = injectOrganicVertexShader(
      shader.vertexShader,
      'stem',
      sp,
    );
  };

  // Leaves with Morning Dew Micro-Sparkle & Glossy Sheen
  const leafMat = new THREE.MeshPhysicalMaterial({
    map: textures.stemMap,
    color: new THREE.Color(sp.leafColor),
    roughness: sp.leafRoughness,
    metalness: 0.03,
    clearcoat: sp.leafClearcoat,
    clearcoatRoughness: 0.25,
    side: THREE.DoubleSide,
  });
  leafMat.customProgramCacheKey = () => `higan-leaf-${sp.id}`;
  leafMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.vertexShader = injectOrganicVertexShader(
      shader.vertexShader,
      'leaf',
      sp,
    );
    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uDayFactor;
      varying float vEnergy;
      varying float vMemory;
      varying float vPartProgress;
      varying float vExtraFlag;
      varying float vHueShift;
      varying vec3 vWorldPos;
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        // Glistening morning dew droplets on leaves in Morning Mode
        float dewCell = fract(sin(dot(floor(vWorldPos.xz * 48.0), vec2(12.9898, 78.233))) * 43758.5453);
        float dewSparkle = step(0.965, dewCell) * (0.5 + 0.5 * sin(uTime * 2.2 + dewCell * 50.0));
        totalEmissiveRadiance += vec3(0.9, 0.96, 1.0) * dewSparkle * uDayFactor * 0.45;
      `,
      );
  };

  // Petals: Translucent Subsurface Scattering + Luminous Night Veins + Morning Dew Drops
  const petalMat = new THREE.MeshPhysicalMaterial({
    map: sp.id === 'higanbana' ? textures.petalMap : undefined,
    emissiveMap: sp.id === 'higanbana' ? textures.petalEmissiveMap : undefined,
    emissive: glowCol,
    emissiveIntensity: 0.3,
    color: 0xffffff,
    roughness: sp.petalRoughness,
    metalness: 0.02,
    sheen: 0.9,
    sheenRoughness: 0.42,
    sheenColor: tipCol,
    clearcoat: sp.petalClearcoat,
    clearcoatRoughness: 0.3,
    side: THREE.DoubleSide,
  });
  petalMat.customProgramCacheKey = () => `higan-petal-${sp.id}`;
  petalMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.uniforms.uBaseCol = { value: baseCol };
    shader.uniforms.uTipCol = { value: tipCol };
    shader.uniforms.uGlowCol = { value: glowCol };

    shader.vertexShader = injectOrganicVertexShader(
      shader.vertexShader,
      'petal',
      sp,
    );

    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uAmbientPulse;
      uniform float uDayFactor;
      uniform vec3 uSunDir;
      uniform vec3 uBaseCol;
      uniform vec3 uTipCol;
      uniform vec3 uGlowCol;

      varying float vEnergy;
      varying float vMemory;
      varying float vPartProgress;
      varying float vExtraFlag;
      varying float vHueShift;
      varying vec3 vWorldPos;
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          // Smooth botanical gradient from base to tip + gentle per-flower hue variation
          vec3 spGrad = mix(uBaseCol, uTipCol, smoothstep(0.0, 1.0, vPartProgress));
          vec3 hueMod = mix(vec3(0.92, 0.96, 1.04), vec3(1.06, 0.98, 0.92), vHueShift);
          ${
            sp.id === 'higanbana'
              ? 'diffuseColor.rgb *= mix(vec3(1.0), spGrad * hueMod * 1.28, 0.42);'
              : 'diffuseColor.rgb = spGrad * hueMod;'
          }
        `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>

          // 1. Traveling night energy wave + touch/memory luminescence (stronger at night)
          float nightWeight = mix(1.0, 0.22, uDayFactor);
          float gardenWave = 0.5 + 0.5 * sin(length(vWorldPos.xz) * 0.45 - uTime * 1.25);
          float touchGlow = vEnergy * 2.1 + vMemory * 0.75;
          float veinPulse = (0.18 + gardenWave * 0.28 + uAmbientPulse * 0.45) * nightWeight + touchGlow;
          ${
            sp.id === 'higanbana'
              ? 'totalEmissiveRadiance *= veinPulse;'
              : 'totalEmissiveRadiance = uGlowCol * (0.06 * nightWeight + touchGlow * 0.32 + gardenWave * 0.05 * nightWeight);'
          }

          // 2. Convincing Subsurface Scattering (warm backlit glow in Morning sunlight, silver-crimson at Night)
          vec3 viewDirFrag = normalize(vViewPosition);
          float rim = pow(1.0 - abs(dot(normalize(normal), viewDirFrag)), 2.1);
          float backLight = pow(max(0.0, dot(-viewDirFrag, normalize(uSunDir))), 2.5);
          vec3 sssDay = mix(uTipCol, vec3(1.0, 0.92, 0.72), 0.35) * (0.22 + backLight * 0.48 + rim * 0.24);
          vec3 sssNight = uGlowCol * rim * (0.24 + vEnergy * 0.65 + vMemory * 0.3);
          totalEmissiveRadiance += mix(sssNight, sssDay, uDayFactor);

          // 3. Morning Dew Droplet Micro-Sparkles on petals
          float dewCell = fract(sin(dot(floor(vWorldPos.xz * 64.0 + vPartProgress * 12.0), vec2(12.9898, 78.233))) * 43758.5453);
          float dewSparkle = step(0.972, dewCell) * (0.4 + 0.6 * sin(uTime * 2.6 + dewCell * 40.0));
          totalEmissiveRadiance += vec3(1.0, 0.98, 0.92) * dewSparkle * uDayFactor * 0.55;
        `,
        );
  };

  const stamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(sp.stamenColor),
    emissive: new THREE.Color(sp.antherColor),
    emissiveIntensity: 0.3,
    roughness: 0.42,
    metalness: 0.08,
  });
  stamenMat.customProgramCacheKey = () => `higan-stamen-${sp.id}`;
  stamenMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms);
    shader.uniforms.uAntherCol = { value: new THREE.Color(sp.antherColor) };
    shader.uniforms.uFilamentCol = { value: glowCol };
    shader.vertexShader = injectOrganicVertexShader(
      shader.vertexShader,
      'stamen',
      sp,
    );
    shader.fragmentShader =
      /* glsl */ `
      uniform float uDayFactor;
      uniform vec3 uAntherCol;
      uniform vec3 uFilamentCol;
      varying float vEnergy;
      varying float vMemory;
      varying float vPartProgress;
      varying float vExtraFlag;
      varying float vHueShift;
      varying vec3 vWorldPos;
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        float isAnther = step(0.5, vExtraFlag);
        float nightBoost = mix(1.0, 0.45, uDayFactor);
        vec3 antherGlow = uAntherCol * (0.75 * nightBoost + vEnergy * 1.6 + vMemory * 0.5);
        vec3 filGlow = uFilamentCol * (0.16 * nightBoost + vPartProgress * 0.3 + vEnergy * 0.9);
        totalEmissiveRadiance = mix(filGlow, antherGlow, isAnther);
      `,
      );
  };

  return {
    stemMat,
    leafMat,
    petalMat,
    stamenMat,
    dispose() {
      stemMat.dispose();
      leafMat.dispose();
      petalMat.dispose();
      stamenMat.dispose();
    },
  };
}

export function createAllFlowerMaterials(
  textures: GardenTextures,
): AllFlowerMaterials {
  const sharedUniforms: FlowerShaderUniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.85, 0.52) },
    uWindStrength: { value: 0.25 },
    uAmbientPulse: { value: 0 },
    uDayFactor: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.4, -0.7).normalize() },
  };

  const entries = SPECIES_CATALOG.map((sp) => [
    sp.id,
    createSpeciesMaterialSet(sp, textures, sharedUniforms),
  ]);
  const bySpecies = Object.fromEntries(entries) as Record<
    FlowerSpeciesId,
    SpeciesMaterialSet
  >;

  return {
    sharedUniforms,
    bySpecies,
    dispose() {
      Object.values(bySpecies).forEach((m) => m.dispose());
    },
  };
}
