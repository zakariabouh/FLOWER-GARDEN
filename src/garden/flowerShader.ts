import * as THREE from 'three';
import { STEM_HEIGHT } from './flowerGeometry';
import { GardenTextures } from './textures';

export interface FlowerShaderUniforms {
  uTime: { value: number };
  uWindDir: { value: THREE.Vector2 };
  uWindStrength: { value: number };
  uAmbientPulse: { value: number };
}

export interface FlowerMaterials {
  stemMat: THREE.MeshStandardMaterial;
  leafMat: THREE.MeshStandardMaterial;
  petalMat: THREE.MeshPhysicalMaterial;
  stamenMat: THREE.MeshStandardMaterial;
  uniforms: FlowerShaderUniforms;
  dispose: () => void;
}

function injectBendVertexLogic(
  vertexShader: string,
  kind: 'stem' | 'leaf' | 'petal' | 'stamen',
): string {
  const header = /* glsl */ `
    attribute vec4 aBend;
    attribute vec4 aSeed;
    attribute vec3 aPartInfo;

    uniform float uTime;
    uniform vec2 uWindDir;
    uniform float uWindStrength;
    uniform float uAmbientPulse;

    varying float vEnergy;
    varying float vPartProgress;
    varying float vExtraFlag;
    varying float vHueShift;
    varying vec3 vWorldPos;
  `;

  const bendBlock = /* glsl */ `
    #include <begin_vertex>

    vEnergy = aBend.z;
    vPartProgress = aPartInfo.y;
    vExtraFlag = aPartInfo.z;
    vHueShift = aSeed.z;

    float phase = aSeed.x * 6.2831853;
    float windSens = aSeed.w;
    float flutterBoost = aBend.w;

    // Gentle non-synchronized organic breeze + gusts
    float breeze1 = sin(uTime * 1.15 + phase + position.y * 0.4) * 0.045;
    float breeze2 = cos(uTime * 0.72 + phase * 1.37) * 0.032;
    vec2 ambientWind = uWindDir * (0.04 + uWindStrength * 0.24) * windSens
                     + vec2(breeze1, breeze2) * (0.75 + uWindStrength * 0.85);

    vec2 totalBend = aBend.xy + ambientWind;
    float bendMagSq = dot(totalBend, totalBend);

    ${
      kind === 'stem'
        ? /* glsl */ `
      float h = clamp(transformed.y / ${STEM_HEIGHT.toFixed(2)}, 0.0, 1.0);
      float flex = pow(h, 1.85);
      transformed.x += totalBend.x * flex * 0.56;
      transformed.z += totalBend.y * flex * 0.56;
      transformed.y -= min(0.28, bendMagSq * 0.14) * flex;
    `
        : kind === 'leaf'
          ? /* glsl */ `
      float lProg = aPartInfo.y;
      float lFlutter = sin(uTime * 2.2 + phase + aPartInfo.x * 1.7) * (0.008 + flutterBoost * 0.03);
      transformed.x += totalBend.x * lProg * 0.12 + lFlutter;
      transformed.z += totalBend.y * lProg * 0.12;
      transformed.y += lFlutter * 0.4;
    `
          : /* glsl */ `
      // Umbel head (petals & stamens): pivot around stem apex so everything stays locked
      vec3 pivot = vec3(0.0, ${STEM_HEIGHT.toFixed(2)}, 0.0);
      vec3 rel = transformed - pivot;

      // Independent per-petal / per-stamen organic flutter
      float flutterFreq = ${kind === 'petal' ? '4.4' : '5.2'};
      float flutterAmp = (${kind === 'petal' ? '0.011' : '0.015'} + flutterBoost * ${kind === 'petal' ? '0.085' : '0.11'}) * aPartInfo.y;
      float fWave = sin(uTime * flutterFreq + phase + aPartInfo.x * 2.13);
      float fWave2 = cos(uTime * (flutterFreq * 0.68) + phase * 0.7 + aPartInfo.x * 1.41);

      rel.y += fWave * flutterAmp;
      rel.x += fWave2 * flutterAmp * 0.65;
      rel.z -= fWave * flutterAmp * 0.45;

      // Tilt head with the exact tangent of the flexed stem tip
      float tiltZ = -clamp(totalBend.x * 0.64, -0.78, 0.78);
      float tiltX = clamp(totalBend.y * 0.64, -0.78, 0.78);

      float cz = cos(tiltZ); float sz = sin(tiltZ);
      rel.xy = vec2(rel.x * cz - rel.y * sz, rel.x * sz + rel.y * cz);

      float cx = cos(tiltX); float sx = sin(tiltX);
      rel.yz = vec2(rel.y * cx - rel.z * sx, rel.y * sx + rel.z * cx);

      vec3 tipOffset = vec3(
        totalBend.x * 0.56,
        -min(0.28, bendMagSq * 0.14),
        totalBend.y * 0.56
      );
      transformed = pivot + rel + tipOffset;
    `
    }

    vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vWorldPos = wp.xyz;
  `;

  return header + vertexShader.replace('#include <begin_vertex>', bendBlock);
}

export function createFlowerMaterials(textures: GardenTextures): FlowerMaterials {
  const uniforms: FlowerShaderUniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.85, 0.52) },
    uWindStrength: { value: 0.25 },
    uAmbientPulse: { value: 0 },
  };

  // 1. Stem Material
  const stemMat = new THREE.MeshStandardMaterial({
    map: textures.stemMap,
    color: 0x1d4029,
    roughness: 0.78,
    metalness: 0.02,
  });
  stemMat.customProgramCacheKey = () => 'higan-stem-v1';
  stemMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = injectBendVertexLogic(shader.vertexShader, 'stem');
  };

  // 2. Basal Leaf Material
  const leafMat = new THREE.MeshStandardMaterial({
    map: textures.stemMap,
    color: 0x224a31,
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  leafMat.customProgramCacheKey = () => 'higan-leaf-v1';
  leafMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = injectBendVertexLogic(shader.vertexShader, 'leaf');
  };

  // 3. Higanbana Petal Material (translucent sheen, crimson-vermilion gradients, glowing veins on touch)
  const petalMat = new THREE.MeshPhysicalMaterial({
    map: textures.petalMap,
    emissiveMap: textures.petalEmissiveMap,
    emissive: new THREE.Color(0xff3826),
    emissiveIntensity: 0.28,
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.04,
    sheen: 0.85,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0xff6b52),
    clearcoat: 0.18,
    clearcoatRoughness: 0.4,
    side: THREE.DoubleSide,
  });

  petalMat.customProgramCacheKey = () => 'higan-petal-v1';
  petalMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = injectBendVertexLogic(shader.vertexShader, 'petal');

    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      uniform float uAmbientPulse;
      varying float vEnergy;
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
          // Subtle per-flower crimson <-> vermilion variation
          vec3 deepBlood = vec3(0.68, 0.03, 0.09);
          vec3 vermilion = vec3(1.0, 0.24, 0.16);
          vec3 tint = mix(deepBlood, vermilion, clamp(vHueShift * 0.8 + vPartProgress * 0.45, 0.0, 1.0));
          diffuseColor.rgb *= mix(vec3(1.0), tint * 1.35, 0.45);
        `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          #include <emissivemap_fragment>
          // Traveling futuristic light wave + touch excitation inside petal veins
          float gardenWave = 0.5 + 0.5 * sin(length(vWorldPos.xz) * 0.45 - uTime * 1.35);
          float veinPulse = 0.22 + gardenWave * 0.35 + vEnergy * 2.2 + uAmbientPulse * 0.65;
          totalEmissiveRadiance *= veinPulse;

          // Moonlight translucent rim scattering on curled petal edges
          vec3 viewDirFrag = normalize(vViewPosition);
          float rim = pow(1.0 - abs(dot(normalize(normal), viewDirFrag)), 2.2);
          totalEmissiveRadiance += vec3(0.95, 0.16, 0.18) * rim * (0.28 + vEnergy * 0.75);
        `,
        );
  };

  // 4. Stamen & Pollen Anther Material
  const stamenMat = new THREE.MeshStandardMaterial({
    color: 0xd91f2a,
    emissive: new THREE.Color(0xff4229),
    emissiveIntensity: 0.32,
    roughness: 0.42,
    metalness: 0.08,
  });

  stamenMat.customProgramCacheKey = () => 'higan-stamen-v1';
  stamenMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = injectBendVertexLogic(shader.vertexShader, 'stamen');

    shader.fragmentShader =
      /* glsl */ `
      uniform float uTime;
      varying float vEnergy;
      varying float vPartProgress;
      varying float vExtraFlag;
      varying float vHueShift;
      varying vec3 vWorldPos;
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        // Pollen anthers (vExtraFlag > 0.5) glow softly warm gold-vermilion
        float isAnther = step(0.5, vExtraFlag);
        vec3 antherColor = vec3(1.0, 0.56, 0.28) * (0.95 + vEnergy * 1.8);
        vec3 filamentGlow = vec3(0.95, 0.12, 0.16) * (0.22 + vPartProgress * 0.45 + vEnergy * 1.1);
        totalEmissiveRadiance = mix(filamentGlow, antherColor, isAnther);
      `,
      );
  };

  return {
    stemMat,
    leafMat,
    petalMat,
    stamenMat,
    uniforms,
    dispose() {
      stemMat.dispose();
      leafMat.dispose();
      petalMat.dispose();
      stamenMat.dispose();
    },
  };
}
