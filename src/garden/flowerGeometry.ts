import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const STEM_HEIGHT = 1.18;

/**
 * Adds a custom vec3 attribute `aPartInfo` to a geometry so shaders can
 * animate individual petals/stamens and glow anthers independently.
 */
function tagPartInfo(
  geo: THREE.BufferGeometry,
  partIndex: number,
  progressArray: Float32Array,
  extraFlag: number,
): void {
  const count = geo.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = partIndex;
    data[i * 3 + 1] = progressArray[i];
    data[i * 3 + 2] = extraFlag;
  }
  geo.setAttribute('aPartInfo', new THREE.BufferAttribute(data, 3));
}

/**
 * 1. Slender tapered stem with organic curve + bract collar at umbel apex.
 */
export function createStemGeometry(): THREE.BufferGeometry {
  const segsY = 10;
  const segsR = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const t = iy / segsY;
    const y = t * STEM_HEIGHT;
    const radius = THREE.MathUtils.lerp(0.0175, 0.0095, t);
    // Subtle natural organic bend along stalk
    const ox = Math.sin(t * Math.PI) * 0.018;
    const oz = Math.cos(t * Math.PI * 0.8) * 0.012 - 0.008;

    for (let ir = 0; ir <= segsR; ir++) {
      const u = ir / segsR;
      const a = u * Math.PI * 2;
      positions.push(ox + Math.cos(a) * radius, y, oz + Math.sin(a) * radius);
      uvs.push(u, t);
    }
  }

  for (let iy = 0; iy < segsY; iy++) {
    for (let ir = 0; ir < segsR; ir++) {
      const a = iy * (segsR + 1) + ir;
      const b = a + segsR + 1;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, b, c, c, b, d);
    }
  }

  const stemGeo = new THREE.BufferGeometry();
  stemGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  stemGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  stemGeo.setIndex(indices);
  stemGeo.computeVertexNormals();

  // Small bract sheath collar at top of stem
  const collar = new THREE.ConeGeometry(0.032, 0.065, 6, 1, true);
  collar.rotateX(Math.PI);
  collar.translate(0.0, STEM_HEIGHT - 0.015, 0.0);

  const merged = mergeGeometries([stemGeo, collar], false);
  stemGeo.dispose();
  collar.dispose();

  const count = merged.attributes.position.count;
  const pInfo = new Float32Array(count * 3);
  const posAttr = merged.attributes.position;
  for (let i = 0; i < count; i++) {
    pInfo[i * 3] = 0;
    pInfo[i * 3 + 1] = THREE.MathUtils.clamp(posAttr.getY(i) / STEM_HEIGHT, 0, 1);
    pInfo[i * 3 + 2] = 0;
  }
  merged.setAttribute('aPartInfo', new THREE.BufferAttribute(pInfo, 3));
  return merged;
}

/**
 * 2. Arching dark-green basal leaves around the base of the stem.
 */
export function createLeavesGeometry(): THREE.BufferGeometry {
  const leafCount = 4;
  const segsL = 6;
  const parts: THREE.BufferGeometry[] = [];

  for (let l = 0; l < leafCount; l++) {
    const yaw = (l / leafCount) * Math.PI * 2 + (l % 2) * 0.35;
    const length = 0.32 + (l % 3) * 0.055;
    const maxWidth = 0.022;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const progress: number[] = [];

    for (let i = 0; i <= segsL; i++) {
      const t = i / segsL;
      const archDist = t * length;
      const archY = Math.sin(t * Math.PI * 0.72) * 0.16 + t * 0.04;
      const width = Math.sin(Math.pow(t, 0.65) * Math.PI) * maxWidth + 0.002;
      const crease = width * 0.25;

      // 3 vertices across width (left, midrib, right)
      const localPts = [
        [-width, archY + crease, archDist],
        [0, archY, archDist],
        [width, archY + crease, archDist],
      ];

      for (let col = 0; col < 3; col++) {
        const [lx, ly, lz] = localPts[col];
        const rx = lx * Math.cos(yaw) + lz * Math.sin(yaw);
        const rz = -lx * Math.sin(yaw) + lz * Math.cos(yaw);
        positions.push(rx, ly, rz);
        uvs.push(col * 0.5, t);
        progress.push(t);
      }
    }

    for (let i = 0; i < segsL; i++) {
      const row = i * 3;
      const next = (i + 1) * 3;
      indices.push(row, next, row + 1, row + 1, next, next + 1);
      indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
    }

    const leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    leafGeo.setIndex(indices);
    leafGeo.computeVertexNormals();
    tagPartInfo(leafGeo, l, new Float32Array(progress), 0);
    parts.push(leafGeo);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * 3. Iconic Higanbana umbel of 15 individually sculpted, recurved & ruffled 3D petals.
 */
export function createPetalsGeometry(): THREE.BufferGeometry {
  const petalCount = 15;
  const segsL = 9;
  const parts: THREE.BufferGeometry[] = [];

  for (let p = 0; p < petalCount; p++) {
    const ring = p % 3; // 0: outer lower, 1: mid, 2: upper crown
    const angle =
      (p / petalCount) * Math.PI * 2 + (ring === 1 ? 0.14 : ring === 2 ? -0.1 : 0);
    const length = 0.25 + (ring === 0 ? 0.04 : ring === 1 ? 0.02 : -0.01);
    const maxW = 0.019;
    const baseTilt = ring === 2 ? 0.34 : ring === 1 ? 0.12 : -0.08;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const progress: number[] = [];

    for (let i = 0; i <= segsL; i++) {
      const t = i / segsL;

      // Recurved Higanbana spline: shoots out & up, then curls gracefully back & down
      const r =
        0.022 +
        Math.sin(t * Math.PI * 0.88) * length * 0.86 +
        t * length * 0.16;
      const y =
        STEM_HEIGHT +
        0.015 +
        Math.sin(t * Math.PI * 0.92) * (0.09 + baseTilt * 0.14) -
        Math.pow(t, 2.3) * (0.14 - baseTilt * 0.08);

      const width =
        Math.sin(Math.pow(t, 0.55) * Math.PI) * maxW +
        (1 - t) * 0.004;

      // Ruffled wavy petal margin characteristic of Lycoris radiata
      const ruffle = Math.sin(t * Math.PI * 5.5 + p * 1.1) * 0.0065 * t;
      const midRibDrop = -0.004 * (1 - t * 0.5);

      const pts = [
        [-width, y + ruffle, r],
        [0, y + midRibDrop, r],
        [width, y - ruffle, r],
      ];

      for (let col = 0; col < 3; col++) {
        const [lx, ly, lz] = pts[col];
        const rx = lx * Math.cos(angle) + lz * Math.sin(angle);
        const rz = -lx * Math.sin(angle) + lz * Math.cos(angle);
        positions.push(rx, ly, rz);
        uvs.push(col * 0.5, t);
        progress.push(t);
      }
    }

    for (let i = 0; i < segsL; i++) {
      const row = i * 3;
      const next = (i + 1) * 3;
      indices.push(row, next, row + 1, row + 1, next, next + 1);
      indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
    }

    const petalGeo = new THREE.BufferGeometry();
    petalGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    petalGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    petalGeo.setIndex(indices);
    petalGeo.computeVertexNormals();
    tagPartInfo(petalGeo, p, new Float32Array(progress), 1.0);
    parts.push(petalGeo);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * 4. Long, delicate sweeping stamens & glowing pollen anthers extending far beyond petals.
 */
export function createStamensGeometry(): THREE.BufferGeometry {
  const stamenCount = 15;
  const segs = 8;
  const radialSegs = 3;
  const parts: THREE.BufferGeometry[] = [];

  for (let s = 0; s < stamenCount; s++) {
    const angle = (s / stamenCount) * Math.PI * 2 + 0.18;
    const reach = 0.41 + (s % 3) * 0.055;
    const lift = 0.22 + ((s + 1) % 3) * 0.05;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.sin(angle) * 0.018, STEM_HEIGHT + 0.01, Math.cos(angle) * 0.018),
      new THREE.Vector3(Math.sin(angle) * (reach * 0.38), STEM_HEIGHT - 0.025, Math.cos(angle) * (reach * 0.38)),
      new THREE.Vector3(Math.sin(angle) * (reach * 0.78), STEM_HEIGHT + lift * 0.45, Math.cos(angle) * (reach * 0.78)),
      new THREE.Vector3(Math.sin(angle) * reach, STEM_HEIGHT + lift, Math.cos(angle) * reach),
    ]);

    const tube = new THREE.TubeGeometry(curve, segs, 0.0024, radialSegs, false);
    const tubeCount = tube.attributes.position.count;
    const tubeProgress = new Float32Array(tubeCount);
    const tubePos = tube.attributes.position;
    for (let i = 0; i < tubeCount; i++) {
      const dx = tubePos.getX(i);
      const dz = tubePos.getZ(i);
      tubeProgress[i] = THREE.MathUtils.clamp(Math.hypot(dx, dz) / reach, 0, 1);
    }
    tagPartInfo(tube, s, tubeProgress, 0.0);
    parts.push(tube);

    // Delicate curved pollen anther at tip of each filament
    const tip = curve.getPoint(1);
    const anther = new THREE.SphereGeometry(0.0095, 5, 4);
    anther.scale(0.65, 1.4, 0.65);
    anther.rotateZ(0.45);
    anther.rotateY(angle);
    anther.translate(tip.x, tip.y, tip.z);

    const aProgress = new Float32Array(anther.attributes.position.count).fill(1.0);
    tagPartInfo(anther, s, aProgress, 1.0);
    parts.push(anther);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * 5. Lightweight invisible raycast proxy cylinder for crisp instant flower picking.
 */
export function createFlowerProxyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.24, 0.16, STEM_HEIGHT + 0.34, 6, 1);
  geo.translate(0, (STEM_HEIGHT + 0.34) * 0.5, 0);
  return geo;
}
