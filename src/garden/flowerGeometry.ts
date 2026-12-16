import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SPECIES_MAP } from './species';
import { FlowerSpeciesId } from './types';

export const STEM_HEIGHT = 1.18;

export interface SpeciesGeometryBundle {
  stemGeo: THREE.BufferGeometry;
  leafGeo: THREE.BufferGeometry;
  petalGeo: THREE.BufferGeometry;
  stamenGeo: THREE.BufferGeometry;
  proxyGeo: THREE.BufferGeometry;
  dispose: () => void;
}

function tagPartInfo(
  geo: THREE.BufferGeometry,
  partIndex: number,
  progressArray: Float32Array | number,
  extraFlag: number,
): void {
  const count = geo.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = partIndex;
    data[i * 3 + 1] =
      typeof progressArray === 'number' ? progressArray : progressArray[i];
    data[i * 3 + 2] = extraFlag;
  }
  geo.setAttribute('aPartInfo', new THREE.BufferAttribute(data, 3));
}

function makeTubeFromPoints(
  pts: THREE.Vector3[],
  segs: number,
  radius: number,
  radialSegs = 5,
  partIndex = 0,
  extraFlag = 0,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.TubeGeometry(curve, segs, radius, radialSegs, false);
  const count = tube.attributes.position.count;
  const progress = new Float32Array(count);
  const ringVerts = radialSegs + 1;
  for (let i = 0; i < count; i++) {
    const ring = Math.floor(i / ringVerts);
    progress[i] = Math.min(1, ring / segs);
  }
  tagPartInfo(tube, partIndex, progress, extraFlag);
  return tube;
}

function makeCurvedRibbon(
  segsL: number,
  sampleFn: (t: number) => {
    pos: THREE.Vector3;
    halfWidth: number;
    crease: number;
  },
  yaw: number,
  origin: THREE.Vector3,
  partIndex: number,
  extraFlag: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const progress: number[] = [];

  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  for (let i = 0; i <= segsL; i++) {
    const t = i / segsL;
    const { pos, halfWidth, crease } = sampleFn(t);
    const cols = [
      [-halfWidth, pos.y + crease, pos.z],
      [0, pos.y, pos.z],
      [halfWidth, pos.y + crease, pos.z],
    ];
    for (let c = 0; c < 3; c++) {
      const lx = cols[c][0] + pos.x;
      const ly = cols[c][1];
      const lz = cols[c][2];
      const rx = lx * cy + lz * sy + origin.x;
      const rz = -lx * sy + lz * cy + origin.z;
      positions.push(rx, ly + origin.y, rz);
      uvs.push(c * 0.5, t);
      progress.push(t);
    }
  }

  for (let i = 0; i < segsL; i++) {
    const r = i * 3;
    const n = (i + 1) * 3;
    indices.push(r, n, r + 1, r + 1, n, n + 1);
    indices.push(r + 1, n + 1, r + 2, r + 2, n + 1, n + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  tagPartInfo(geo, partIndex, new Float32Array(progress), extraFlag);
  return geo;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Higanbana (Red Spider Lily)
// ─────────────────────────────────────────────────────────────────────────────
function buildHiganbana(): SpeciesGeometryBundle {
  const stem = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.015, 0.38, 0.008),
      new THREE.Vector3(-0.012, 0.82, -0.006),
      new THREE.Vector3(0, STEM_HEIGHT, 0),
    ],
    10,
    0.013,
    6,
  );
  const collar = new THREE.ConeGeometry(0.032, 0.065, 6, 1, true);
  collar.rotateX(Math.PI);
  collar.translate(0, STEM_HEIGHT - 0.015, 0);
  tagPartInfo(collar, 0, 1.0, 0);
  const stemGeo = mergeGeometries([stem, collar], false);
  stem.dispose();
  collar.dispose();

  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 4; l++) {
    const yaw = (l / 4) * Math.PI * 2 + (l % 2) * 0.35;
    const len = 0.32 + (l % 3) * 0.055;
    leafParts.push(
      makeCurvedRibbon(
        6,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            Math.sin(t * Math.PI * 0.72) * 0.16 + t * 0.04,
            t * len,
          ),
          halfWidth: Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.022 + 0.002,
          crease: 0.005,
        }),
        yaw,
        new THREE.Vector3(0, 0, 0),
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  const petalParts: THREE.BufferGeometry[] = [];
  for (let p = 0; p < 15; p++) {
    const ring = p % 3;
    const angle =
      (p / 15) * Math.PI * 2 + (ring === 1 ? 0.14 : ring === 2 ? -0.1 : 0);
    const len = 0.25 + (ring === 0 ? 0.04 : ring === 1 ? 0.02 : -0.01);
    const baseTilt = ring === 2 ? 0.34 : ring === 1 ? 0.12 : -0.08;
    petalParts.push(
      makeCurvedRibbon(
        9,
        (t) => {
          const r = 0.022 + Math.sin(t * Math.PI * 0.88) * len * 0.86 + t * len * 0.16;
          const y =
            0.015 +
            Math.sin(t * Math.PI * 0.92) * (0.09 + baseTilt * 0.14) -
            Math.pow(t, 2.3) * (0.14 - baseTilt * 0.08);
          const ruffle = Math.sin(t * Math.PI * 5.5 + p * 1.1) * 0.005 * t;
          return {
            pos: new THREE.Vector3(0, y + ruffle, r),
            halfWidth: Math.sin(Math.pow(t, 0.55) * Math.PI) * 0.019 + (1 - t) * 0.004,
            crease: 0.004,
          };
        },
        angle,
        new THREE.Vector3(0, STEM_HEIGHT, 0),
        p,
        1,
      ),
    );
  }
  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());

  const stamenParts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 15; s++) {
    const angle = (s / 15) * Math.PI * 2 + 0.18;
    const reach = 0.41 + (s % 3) * 0.055;
    const lift = 0.22 + ((s + 1) % 3) * 0.05;
    const pts = [
      new THREE.Vector3(Math.sin(angle) * 0.018, STEM_HEIGHT + 0.01, Math.cos(angle) * 0.018),
      new THREE.Vector3(Math.sin(angle) * reach * 0.38, STEM_HEIGHT - 0.025, Math.cos(angle) * reach * 0.38),
      new THREE.Vector3(Math.sin(angle) * reach * 0.78, STEM_HEIGHT + lift * 0.45, Math.cos(angle) * reach * 0.78),
      new THREE.Vector3(Math.sin(angle) * reach, STEM_HEIGHT + lift, Math.cos(angle) * reach),
    ];
    stamenParts.push(makeTubeFromPoints(pts, 7, 0.0024, 3, s, 0));

    const anther = new THREE.SphereGeometry(0.0095, 5, 4);
    anther.scale(0.65, 1.4, 0.65);
    anther.rotateZ(0.45);
    anther.rotateY(angle);
    anther.translate(pts[3].x, pts[3].y, pts[3].z);
    tagPartInfo(anther, s, 1.0, 1.0);
    stamenParts.push(anther);
  }
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.24, 0.16, STEM_HEIGHT + 0.35, 6, 1);
  proxyGeo.translate(0, (STEM_HEIGHT + 0.35) * 0.5, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2 & 3. Sakura / White Sakura (Branching Blossom Boughs)
// ─────────────────────────────────────────────────────────────────────────────
function buildSakura(isWhite: boolean): SpeciesGeometryBundle {
  const boughMain = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.45, 0.02),
      new THREE.Vector3(-0.02, 0.92, -0.02),
      new THREE.Vector3(0.08, 1.32, 0.04),
    ],
    10,
    0.018,
    6,
  );
  const twigOffsets = [
    new THREE.Vector3(-0.18, 1.08, 0.14),
    new THREE.Vector3(0.21, 1.18, -0.11),
    new THREE.Vector3(-0.05, 1.36, -0.17),
    new THREE.Vector3(0.08, 1.32, 0.04),
  ];
  const twig1 = makeTubeFromPoints(
    [new THREE.Vector3(-0.01, 0.84, -0.01), twigOffsets[0]],
    5,
    0.009,
    5,
  );
  const twig2 = makeTubeFromPoints(
    [new THREE.Vector3(0.02, 0.96, 0.01), twigOffsets[1]],
    5,
    0.009,
    5,
  );
  const twig3 = makeTubeFromPoints(
    [new THREE.Vector3(0.02, 1.14, -0.02), twigOffsets[2]],
    5,
    0.008,
    5,
  );
  const stemGeo = mergeGeometries([boughMain, twig1, twig2, twig3], false);
  boughMain.dispose();
  twig1.dispose();
  twig2.dispose();
  twig3.dispose();

  // Small emerging young sakura leaves on bough
  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 5; l++) {
    const yaw = (l / 5) * Math.PI * 2 + 0.4;
    const base = twigOffsets[l % 4];
    leafParts.push(
      makeCurvedRibbon(
        4,
        (t) => ({
          pos: new THREE.Vector3(0, t * 0.05 - t * t * 0.03, t * 0.13),
          halfWidth: Math.sin(t * Math.PI) * 0.026 + 0.002,
          crease: -0.004,
        }),
        yaw,
        base,
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  // 4 lush 5-petal notched cherry blossoms perched at twig ends
  const petalParts: THREE.BufferGeometry[] = [];
  const stamenParts: THREE.BufferGeometry[] = [];
  const scaleFactor = isWhite ? 1.04 : 1.0;

  twigOffsets.forEach((center, bIdx) => {
    const tiltYaw = bIdx * 1.4;
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2 + tiltYaw;
      const len = 0.115 * scaleFactor;
      petalParts.push(
        makeCurvedRibbon(
          5,
          (t) => {
            const notch = t > 0.85 ? 0.65 : 1.0;
            return {
              pos: new THREE.Vector3(
                0,
                Math.sin(t * Math.PI * 0.55) * 0.035 + (bIdx === 3 ? 0.02 : 0),
                0.01 + t * len,
              ),
              halfWidth:
                (Math.sin(Math.pow(t, 0.72) * Math.PI * 0.92) * 0.044 + 0.004) *
                notch,
              crease: 0.006,
            };
          },
          a,
          center,
          bIdx * 5 + p,
          1,
        ),
      );
    }

    // Radiating golden stamen crown in blossom center
    for (let s = 0; s < 7; s++) {
      const sa = (s / 7) * Math.PI * 2;
      const tip = new THREE.Vector3(
        center.x + Math.cos(sa) * 0.026,
        center.y + 0.035,
        center.z + Math.sin(sa) * 0.026,
      );
      stamenParts.push(
        makeTubeFromPoints(
          [new THREE.Vector3(center.x, center.y + 0.008, center.z), tip],
          3,
          0.0018,
          3,
          bIdx * 7 + s,
          0,
        ),
      );
      const anther = new THREE.SphereGeometry(0.0055, 4, 4);
      anther.translate(tip.x, tip.y, tip.z);
      tagPartInfo(anther, bIdx * 7 + s, 1.0, 1.0);
      stamenParts.push(anther);
    }
  });

  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.28, 0.16, 1.5, 6, 1);
  proxyGeo.translate(0, 0.75, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Wisteria (Fuji — Arched Vine + Cascading Purple Flower Racemes)
// ─────────────────────────────────────────────────────────────────────────────
function buildWisteria(): SpeciesGeometryBundle {
  const vine = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.04, 0.55, 0.03),
      new THREE.Vector3(0.02, 1.18, -0.02),
      new THREE.Vector3(0.14, 1.52, 0.05),
      new THREE.Vector3(0.28, 1.44, 0.08),
    ],
    12,
    0.018,
    6,
  );
  const sideArm = makeTubeFromPoints(
    [
      new THREE.Vector3(0.06, 1.42, 0.01),
      new THREE.Vector3(-0.18, 1.38, -0.09),
    ],
    5,
    0.01,
    5,
  );
  const stemGeo = mergeGeometries([vine, sideArm], false);
  vine.dispose();
  sideArm.dispose();

  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 6; l++) {
    const yaw = (l / 6) * Math.PI * 2;
    leafParts.push(
      makeCurvedRibbon(
        4,
        (t) => ({
          pos: new THREE.Vector3(0, 0.02 - t * 0.06, t * 0.19),
          halfWidth: Math.sin(t * Math.PI) * 0.024 + 0.002,
          crease: -0.005,
        }),
        yaw,
        new THREE.Vector3(0.12, 1.46, 0.02),
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  // 3 cascading hanging racemes
  const racemeAnchors = [
    new THREE.Vector3(0.26, 1.43, 0.08),
    new THREE.Vector3(-0.16, 1.37, -0.08),
    new THREE.Vector3(0.05, 1.48, -0.02),
  ];
  const petalParts: THREE.BufferGeometry[] = [];
  const stamenParts: THREE.BufferGeometry[] = [];

  racemeAnchors.forEach((anchor, rIdx) => {
    const tiers = 9;
    const racemeLen = 0.58 - rIdx * 0.07;

    // Fine central raceme stem
    stamenParts.push(
      makeTubeFromPoints(
        [
          anchor,
          new THREE.Vector3(anchor.x, anchor.y - racemeLen, anchor.z),
        ],
        6,
        0.003,
        3,
        rIdx,
        0,
      ),
    );

    for (let tier = 0; tier < tiers; tier++) {
      const f = tier / (tiers - 1); // 0 top -> 1 bottom tip
      const y = anchor.y - f * racemeLen;
      const sizeScale = 1.0 - f * 0.55;
      for (let k = 0; k < 2; k++) {
        const yaw = tier * 1.9 + k * Math.PI + rIdx;
        petalParts.push(
          makeCurvedRibbon(
            4,
            (t) => ({
              pos: new THREE.Vector3(
                0,
                -t * 0.07 * sizeScale,
                0.012 + Math.sin(t * Math.PI * 0.8) * 0.048 * sizeScale,
              ),
              halfWidth:
                (Math.sin(Math.pow(t, 0.5) * Math.PI) * 0.034 + 0.005) *
                sizeScale,
              crease: -0.006,
            }),
            yaw,
            new THREE.Vector3(anchor.x, y, anchor.z),
            tier * 2 + k,
            f,
          ),
        );
      }
    }
  });

  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.32, 0.18, 1.56, 6, 1);
  proxyGeo.translate(0, 0.78, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Japanese Iris (Hanashobu)
// ─────────────────────────────────────────────────────────────────────────────
function buildIris(): SpeciesGeometryBundle {
  const h = SPECIES_MAP.iris.stemHeight;
  const stemGeo = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.01, h * 0.45, -0.01),
      new THREE.Vector3(0, h, 0),
    ],
    8,
    0.014,
    6,
  );

  // Tall upright sword-like iris blades
  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 5; l++) {
    const yaw = (l / 5) * Math.PI * 2 + 0.2;
    const bladeH = 0.56 + (l % 3) * 0.1;
    leafParts.push(
      makeCurvedRibbon(
        6,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            t * bladeH,
            Math.pow(t, 1.8) * (0.14 + (l % 2) * 0.05),
          ),
          halfWidth: (1 - t * 0.85) * 0.028,
          crease: 0.008,
        }),
        yaw,
        new THREE.Vector3(0, 0, 0),
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  const petalParts: THREE.BufferGeometry[] = [];
  const origin = new THREE.Vector3(0, h, 0);

  // 3 broad drooping outer falls
  for (let i = 0; i < 3; i++) {
    const yaw = (i / 3) * Math.PI * 2;
    petalParts.push(
      makeCurvedRibbon(
        7,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            Math.sin(t * Math.PI * 0.65) * 0.045 - Math.pow(t, 2.0) * 0.13,
            0.015 + t * 0.22,
          ),
          halfWidth: Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.088 + 0.008,
          crease: -0.01,
        }),
        yaw,
        origin,
        i,
        1,
      ),
    );
  }

  // 3 upright inner standards
  for (let i = 0; i < 3; i++) {
    const yaw = (i / 3) * Math.PI * 2 + Math.PI / 3;
    petalParts.push(
      makeCurvedRibbon(
        6,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            Math.pow(t, 0.85) * 0.15,
            0.015 + Math.sin(t * Math.PI * 0.75) * 0.065,
          ),
          halfWidth: Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.042 + 0.006,
          crease: 0.008,
        }),
        yaw,
        origin,
        i + 3,
        1,
      ),
    );
  }
  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());

  // 3 golden nectar signal ridges
  const stamenParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const yaw = (i / 3) * Math.PI * 2;
    const ridge = makeTubeFromPoints(
      [
        new THREE.Vector3(Math.sin(yaw) * 0.02, h + 0.015, Math.cos(yaw) * 0.02),
        new THREE.Vector3(Math.sin(yaw) * 0.1, h + 0.032, Math.cos(yaw) * 0.1),
      ],
      4,
      0.006,
      4,
      i,
      1.0,
    );
    stamenParts.push(ridge);
  }
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.24, 0.16, h + 0.22, 6, 1);
  proxyGeo.translate(0, (h + 0.22) * 0.5, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Camellia (Tsubaki — Glossy Evergreen Leaves & Layered Rosette)
// ─────────────────────────────────────────────────────────────────────────────
function buildCamellia(): SpeciesGeometryBundle {
  const h = SPECIES_MAP.camellia.stemHeight;
  const stemGeo = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.015, h * 0.5, 0.01),
      new THREE.Vector3(0, h, 0),
    ],
    8,
    0.017,
    6,
  );

  // Broad glossy evergreen leaves
  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 6; l++) {
    const yaw = (l / 6) * Math.PI * 2 + 0.5;
    const yBase = 0.25 + (l / 6) * 0.55;
    leafParts.push(
      makeCurvedRibbon(
        5,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            Math.sin(t * Math.PI * 0.6) * 0.04 - t * 0.05,
            0.015 + t * 0.22,
          ),
          halfWidth: Math.sin(Math.pow(t, 0.6) * Math.PI) * 0.068 + 0.004,
          crease: 0.007,
        }),
        yaw,
        new THREE.Vector3(0, yBase, 0),
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  // Multi-layered rosette of rounded petals (3 concentric rings)
  const petalParts: THREE.BufferGeometry[] = [];
  const rings = [
    { count: 8, radius: 0.145, lift: 0.05, tilt: 0.02 },
    { count: 7, radius: 0.11, lift: 0.075, tilt: 0.05 },
    { count: 5, radius: 0.072, lift: 0.09, tilt: 0.08 },
  ];
  let idx = 0;
  rings.forEach((ring, rIdx) => {
    for (let p = 0; p < ring.count; p++) {
      const yaw = (p / ring.count) * Math.PI * 2 + rIdx * 0.42;
      petalParts.push(
        makeCurvedRibbon(
          5,
          (t) => ({
            pos: new THREE.Vector3(
              0,
              Math.pow(t, 1.1) * ring.lift + Math.sin(t * Math.PI) * ring.tilt,
              0.01 + t * ring.radius,
            ),
            halfWidth: Math.sin(Math.pow(t, 0.72) * Math.PI * 0.95) * 0.062 + 0.006,
            crease: 0.01,
          }),
          yaw,
          new THREE.Vector3(0, h - 0.02, 0),
          idx++,
          1,
        ),
      );
    }
  });
  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());

  // Central tight golden stamen core
  const stamenParts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2;
    const tip = new THREE.Vector3(Math.cos(a) * 0.024, h + 0.072, Math.sin(a) * 0.024);
    stamenParts.push(
      makeTubeFromPoints([new THREE.Vector3(0, h + 0.01, 0), tip], 3, 0.0022, 3, s, 0),
    );
    const anther = new THREE.SphereGeometry(0.007, 4, 4);
    anther.translate(tip.x, tip.y, tip.z);
    tagPartInfo(anther, s, 1.0, 1.0);
    stamenParts.push(anther);
  }
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.24, 0.16, h + 0.2, 6, 1);
  proxyGeo.translate(0, (h + 0.2) * 0.5, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Chrysanthemum (Kiku — Intricate Multi-Tier Imperial Dome)
// ─────────────────────────────────────────────────────────────────────────────
function buildChrysanthemum(): SpeciesGeometryBundle {
  const h = SPECIES_MAP.chrysanthemum.stemHeight;
  const stemGeo = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.012, h * 0.45, 0.01),
      new THREE.Vector3(0, h, 0),
    ],
    8,
    0.016,
    6,
  );

  const leafParts: THREE.BufferGeometry[] = [];
  for (let l = 0; l < 5; l++) {
    const yaw = (l / 5) * Math.PI * 2;
    leafParts.push(
      makeCurvedRibbon(
        5,
        (t) => ({
          pos: new THREE.Vector3(0, t * 0.03 - t * t * 0.04, 0.01 + t * 0.18),
          halfWidth: Math.sin(t * Math.PI) * 0.052 + 0.004,
          crease: -0.005,
        }),
        yaw,
        new THREE.Vector3(0, 0.22 + l * 0.11, 0),
        l,
        0,
      ),
    );
  }
  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());

  // 34 intricate incurved fluted petals in 4 tiers
  const petalParts: THREE.BufferGeometry[] = [];
  const tiers = [
    { count: 12, len: 0.175, height: 0.04, droop: -0.02 },
    { count: 10, len: 0.145, height: 0.085, droop: 0.02 },
    { count: 7, len: 0.11, height: 0.12, droop: 0.06 },
    { count: 5, len: 0.072, height: 0.135, droop: 0.09 },
  ];
  let idx = 0;
  tiers.forEach((tier, tIdx) => {
    for (let p = 0; p < tier.count; p++) {
      const yaw = (p / tier.count) * Math.PI * 2 + tIdx * 0.31;
      petalParts.push(
        makeCurvedRibbon(
          6,
          (t) => ({
            pos: new THREE.Vector3(
              0,
              Math.sin(t * Math.PI * 0.72) * tier.height + t * tier.droop,
              0.01 + Math.sin(t * Math.PI * 0.6) * tier.len,
            ),
            halfWidth: Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.022 + 0.004,
            crease: -0.006, // concave fluted petal trough
          }),
          yaw,
          new THREE.Vector3(0, h - 0.02, 0),
          idx++,
          1,
        ),
      );
    }
  });
  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());

  const centerDome = new THREE.SphereGeometry(0.032, 8, 6);
  centerDome.scale(1, 0.6, 1);
  centerDome.translate(0, h + 0.055, 0);
  tagPartInfo(centerDome, 0, 1.0, 1.0);

  const proxyGeo = new THREE.CylinderGeometry(0.24, 0.16, h + 0.22, 6, 1);
  proxyGeo.translate(0, (h + 0.22) * 0.5, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo: centerDome,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      centerDome.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Lotus (Hasu — Floating Pad & Sculpted Cup on Reflective Pond)
// ─────────────────────────────────────────────────────────────────────────────
function buildLotus(): SpeciesGeometryBundle {
  const h = SPECIES_MAP.lotus.stemHeight;
  const stemGeo = makeTubeFromPoints(
    [new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0.02, h, 0.01)],
    5,
    0.014,
    6,
  );

  // Floating lily pad with iconic radial notch
  const pad = new THREE.CircleGeometry(0.35, 22, 0.18, Math.PI * 2 - 0.36);
  pad.rotateX(-Math.PI / 2);
  pad.translate(0, 0.012, 0);
  tagPartInfo(pad, 0, 0.5, 0);

  // Secondary smaller floating pad slightly offset
  const pad2 = new THREE.CircleGeometry(0.21, 18, 0.22, Math.PI * 2 - 0.44);
  pad2.rotateX(-Math.PI / 2);
  pad2.rotateY(2.2);
  pad2.translate(-0.28, 0.008, 0.19);
  tagPartInfo(pad2, 1, 0.5, 0);

  const leafGeo = mergeGeometries([pad, pad2], false);
  pad.dispose();
  pad2.dispose();

  // 16 sculpted cupped lotus petals in 2 tiers
  const petalParts: THREE.BufferGeometry[] = [];
  const origin = new THREE.Vector3(0.02, h - 0.02, 0.01);
  for (let i = 0; i < 16; i++) {
    const inner = i >= 8;
    const yaw = ((i % 8) / 8) * Math.PI * 2 + (inner ? 0.39 : 0);
    const reach = inner ? 0.14 : 0.19;
    const lift = inner ? 0.17 : 0.13;
    petalParts.push(
      makeCurvedRibbon(
        6,
        (t) => ({
          pos: new THREE.Vector3(
            0,
            Math.pow(t, 1.35) * lift,
            0.015 + Math.sin(t * Math.PI * 0.62) * reach,
          ),
          halfWidth: Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.055 + 0.006,
          crease: -0.014, // deeply cupped spoon petal
        }),
        yaw,
        origin,
        i,
        1,
      ),
    );
  }
  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());

  // Conical lotus seed receptacle + golden stamen ring
  const pod = new THREE.CylinderGeometry(0.045, 0.02, 0.065, 10);
  pod.translate(0.02, h + 0.045, 0.01);
  tagPartInfo(pod, 0, 1.0, 1.0);
  const stamenParts: THREE.BufferGeometry[] = [pod];
  for (let s = 0; s < 12; s++) {
    const a = (s / 12) * Math.PI * 2;
    const tip = new THREE.Vector3(
      0.02 + Math.cos(a) * 0.056,
      h + 0.085,
      0.01 + Math.sin(a) * 0.056,
    );
    stamenParts.push(
      makeTubeFromPoints(
        [new THREE.Vector3(0.02 + Math.cos(a) * 0.032, h + 0.015, 0.01 + Math.sin(a) * 0.032), tip],
        3,
        0.0022,
        3,
        s,
        1.0,
      ),
    );
  }
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.42, 8, 1);
  proxyGeo.translate(0, 0.21, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. Plum Blossom (Ume — Sculpted Dark Branch & Rounded Cup Blossoms)
// ─────────────────────────────────────────────────────────────────────────────
function buildPlum(): SpeciesGeometryBundle {
  const main = makeTubeFromPoints(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.04, 0.44, 0.02),
      new THREE.Vector3(0.06, 0.85, -0.04),
      new THREE.Vector3(-0.05, 1.2, 0.03),
    ],
    10,
    0.017,
    6,
  );
  const branchA = makeTubeFromPoints(
    [new THREE.Vector3(0.03, 0.72, -0.02), new THREE.Vector3(0.24, 1.0, 0.08)],
    5,
    0.009,
    5,
  );
  const branchB = makeTubeFromPoints(
    [new THREE.Vector3(0.01, 0.94, -0.01), new THREE.Vector3(-0.22, 1.12, -0.1)],
    5,
    0.008,
    5,
  );
  const stemGeo = mergeGeometries([main, branchA, branchB], false);
  main.dispose();
  branchA.dispose();
  branchB.dispose();

  // Tiny basal buds / leaves (plum blooms mostly on bare branches)
  const leafGeo = makeCurvedRibbon(
    4,
    (t) => ({
      pos: new THREE.Vector3(0, t * 0.03, t * 0.08),
      halfWidth: Math.sin(t * Math.PI) * 0.016 + 0.002,
      crease: 0.003,
    }),
    0.4,
    new THREE.Vector3(0.05, 0.82, -0.03),
    0,
    0,
  );

  const blossomCenters = [
    new THREE.Vector3(0.22, 0.98, 0.07),
    new THREE.Vector3(0.12, 0.86, 0.02),
    new THREE.Vector3(-0.2, 1.1, -0.09),
    new THREE.Vector3(-0.05, 1.2, 0.03),
    new THREE.Vector3(0.04, 1.04, -0.02),
  ];

  const petalParts: THREE.BufferGeometry[] = [];
  const stamenParts: THREE.BufferGeometry[] = [];

  blossomCenters.forEach((center, bIdx) => {
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2 + bIdx * 0.7;
      petalParts.push(
        makeCurvedRibbon(
          4,
          (t) => ({
            pos: new THREE.Vector3(
              0,
              Math.sin(t * Math.PI * 0.65) * 0.034,
              0.008 + t * 0.086,
            ),
            halfWidth: Math.sin(Math.pow(t, 0.75) * Math.PI) * 0.042 + 0.004,
            crease: -0.006, // rounded cupped plum petal
          }),
          a,
          center,
          bIdx * 5 + p,
          1,
        ),
      );
    }

    for (let s = 0; s < 9; s++) {
      const sa = (s / 9) * Math.PI * 2;
      const tip = new THREE.Vector3(
        center.x + Math.cos(sa) * 0.028,
        center.y + 0.042,
        center.z + Math.sin(sa) * 0.028,
      );
      stamenParts.push(
        makeTubeFromPoints(
          [new THREE.Vector3(center.x, center.y + 0.006, center.z), tip],
          3,
          0.0016,
          3,
          bIdx * 9 + s,
          0,
        ),
      );
      const anther = new THREE.SphereGeometry(0.005, 4, 4);
      anther.translate(tip.x, tip.y, tip.z);
      tagPartInfo(anther, bIdx * 9 + s, 1.0, 1.0);
      stamenParts.push(anther);
    }
  });

  const petalGeo = mergeGeometries(petalParts, false);
  petalParts.forEach((p) => p.dispose());
  const stamenGeo = mergeGeometries(stamenParts, false);
  stamenParts.forEach((p) => p.dispose());

  const proxyGeo = new THREE.CylinderGeometry(0.28, 0.16, 1.38, 6, 1);
  proxyGeo.translate(0, 0.69, 0);

  return {
    stemGeo,
    leafGeo,
    petalGeo,
    stamenGeo,
    proxyGeo,
    dispose: () => {
      stemGeo.dispose();
      leafGeo.dispose();
      petalGeo.dispose();
      stamenGeo.dispose();
      proxyGeo.dispose();
    },
  };
}

export function createSpeciesGeometry(
  speciesId: FlowerSpeciesId,
): SpeciesGeometryBundle {
  switch (speciesId) {
    case 'higanbana':
      return buildHiganbana();
    case 'sakura':
      return buildSakura(false);
    case 'white_sakura':
      return buildSakura(true);
    case 'wisteria':
      return buildWisteria();
    case 'iris':
      return buildIris();
    case 'camellia':
      return buildCamellia();
    case 'chrysanthemum':
      return buildChrysanthemum();
    case 'lotus':
      return buildLotus();
    case 'plum':
      return buildPlum();
  }
}
