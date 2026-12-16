import * as THREE from 'three';
import { groundHeightAt, pondSignedDistance, WATER_LEVEL } from './environment';
import { SPECIES_CATALOG, SPECIES_MAP } from './species';
import { FlowerInstanceData, FlowerSpeciesId, RippleWave } from './types';

export interface SpeciesSlotPool {
  speciesId: FlowerSpeciesId;
  capacity: number;
  activeCount: number;
  bendData: Float32Array; // vec4: stemBendX, stemBendZ, energy, flutter
  lagData: Float32Array;  // vec4: petalLagX, petalLagZ, memory, idleMicro
  seedData: Float32Array; // vec4: phase, scale, hueShift, windSens
}

interface LandSpot {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotationY: number;
  phase: number;
  hueShift: number;
}

export class GardenPhysicsEngine {
  public readonly maxLandCount: number;
  public readonly maxWaterCount: number;
  public readonly flowers: FlowerInstanceData[] = [];
  public readonly pools: Record<FlowerSpeciesId, SpeciesSlotPool>;

  private readonly landSpots: LandSpot[] = [];
  private readonly waterSpots: LandSpot[] = [];

  // Per-flower flat dynamics arrays (indexed by global flower index 0..flowers.length-1)
  private readonly stemVelX: Float32Array;
  private readonly stemVelZ: Float32Array;
  private readonly petalLagX: Float32Array;
  private readonly petalLagZ: Float32Array;
  private readonly petalVelX: Float32Array;
  private readonly petalVelZ: Float32Array;
  private readonly memory: Float32Array;

  private readonly ripples: RippleWave[] = [];

  // Global procedural wind simulation state
  private windAngle = 0.55;
  private windBaseStrength = 0.24;
  private nextSpontaneousGustTime = 9.0;
  private simTime = 0;

  private globalGustX = 0;
  private globalGustZ = 0;
  private globalGustEnergy = 0;
  public windTiltX = 0;
  public windTiltY = 0;
  public currentWindDirX = 0.85;
  public currentWindDirZ = 0.52;
  public currentWindStrength = 0.24;

  constructor(maxLandCount: number, maxWaterCount = 72) {
    this.maxLandCount = maxLandCount;
    this.maxWaterCount = maxWaterCount;

    const maxTotal = maxLandCount + maxWaterCount;
    this.stemVelX = new Float32Array(maxTotal);
    this.stemVelZ = new Float32Array(maxTotal);
    this.petalLagX = new Float32Array(maxTotal);
    this.petalLagZ = new Float32Array(maxTotal);
    this.petalVelX = new Float32Array(maxTotal);
    this.petalVelZ = new Float32Array(maxTotal);
    this.memory = new Float32Array(maxTotal);

    this.generateTerrainSpots();

    // Allocate per-species slot pools
    const poolEntries = SPECIES_CATALOG.map((sp) => {
      const cap = sp.habitat === 'water' ? maxWaterCount : maxLandCount;
      return [
        sp.id,
        {
          speciesId: sp.id,
          capacity: cap,
          activeCount: 0,
          bendData: new Float32Array(cap * 4),
          lagData: new Float32Array(cap * 4),
          seedData: new Float32Array(cap * 4),
        } satisfies SpeciesSlotPool,
      ];
    });
    this.pools = Object.fromEntries(poolEntries) as Record<
      FlowerSpeciesId,
      SpeciesSlotPool
    >;

    this.setActiveSpecies(['higanbana', 'sakura', 'wisteria', 'iris', 'lotus']);
  }

  private generateTerrainSpots(): void {
    let seed = 4207;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. Land spots across mossy banks & gentle meadows
    let attempts = 0;
    while (
      this.landSpots.length < this.maxLandCount &&
      attempts < this.maxLandCount * 22
    ) {
      attempts++;
      const isForegroundHero =
        this.landSpots.length < Math.floor(this.maxLandCount * 0.45);
      const radius = isForegroundHero
        ? Math.pow(rand(), 0.72) * 8.8
        : 3.4 + Math.pow(rand(), 0.85) * 16.0;
      const angle = rand() * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      if (pondSignedDistance(x, z) < 0.34) continue;
      if (Math.hypot(x - -4.2, z - 1.25) < 1.08) continue;

      const driftNoise =
        Math.sin(x * 0.48 + 0.7) * Math.cos(z * 0.42 - 0.3) +
        Math.sin((x + z) * 0.28) * 0.55;
      if (!isForegroundHero && driftNoise < -0.42 && rand() > 0.28) continue;

      if (x > -3.5 && x < -0.7 && z > -2.5 && z < 1.6 && rand() > 0.18) {
        continue;
      }

      this.landSpots.push({
        x,
        y: groundHeightAt(x, z),
        z,
        scale: 0.78 + rand() * 0.42,
        rotationY: rand() * Math.PI * 2,
        phase: rand(),
        hueShift: rand(),
      });
    }

    // 2. Water spots inside the reflective pond for Lotus
    attempts = 0;
    while (
      this.waterSpots.length < this.maxWaterCount &&
      attempts < this.maxWaterCount * 35
    ) {
      attempts++;
      const x = (rand() - 0.5) * 26.0;
      const z = (rand() - 0.5) * 11.0 - 1.5;
      const dPond = pondSignedDistance(x, z);
      if (dPond > -0.52) continue;

      // Avoid stepping stone path (-3.2 to -1.0, z -4.6 to 1.3)
      if (x > -3.8 && x < -0.5 && z > -4.9 && z < 1.6) continue;
      // Avoid Torii gate pillars (6.8, pondCenterZ - 1.2)
      if (Math.hypot(x - 6.8, z - -1.9) < 1.8) continue;

      // Cluster lotus naturally in serene drifts
      let tooClose = false;
      for (let i = 0; i < this.waterSpots.length; i++) {
        const w = this.waterSpots[i];
        if (Math.hypot(w.x - x, w.z - z) < 0.72) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      this.waterSpots.push({
        x,
        y: WATER_LEVEL + 0.008,
        z,
        scale: 0.85 + rand() * 0.35,
        rotationY: rand() * Math.PI * 2,
        phase: rand(),
        hueShift: rand(),
      });
    }
  }

  /**
   * Re-mixes active flower species across all terrain & pond spots cleanly.
   */
  public setActiveSpecies(selectedIds: FlowerSpeciesId[]): void {
    const validIds = selectedIds.length > 0 ? selectedIds : (['higanbana'] as FlowerSpeciesId[]);

    // Reset counts and physics velocities
    this.flowers.length = 0;
    SPECIES_CATALOG.forEach((sp) => {
      this.pools[sp.id].activeCount = 0;
    });
    this.stemVelX.fill(0);
    this.stemVelZ.fill(0);
    this.petalLagX.fill(0);
    this.petalLagZ.fill(0);
    this.petalVelX.fill(0);
    this.petalVelZ.fill(0);
    this.memory.fill(0);

    const landSpecies = validIds.filter((id) => SPECIES_MAP[id].habitat === 'land');
    const hasLotus = validIds.includes('lotus');

    // Distribute land spots across selected land species in natural botanical drifts
    if (landSpecies.length > 0) {
      for (let i = 0; i < this.landSpots.length; i++) {
        const spot = this.landSpots[i];
        // Spatial clustering bias so species form organic patches rather than salt-and-pepper noise
        const patchVal =
          Math.sin(spot.x * 0.34 + 1.1) +
          Math.cos(spot.z * 0.36 - 0.8) +
          spot.phase * 1.4;
        const normalized = (((patchVal * 0.25 + 0.5) % 1) + 1) % 1;
        const speciesIdx = Math.min(
          landSpecies.length - 1,
          Math.floor(normalized * landSpecies.length),
        );
        const spId = landSpecies[speciesIdx];
        const pool = this.pools[spId];
        if (pool.activeCount >= pool.capacity) continue;

        const localSlot = pool.activeCount;
        const globalId = this.flowers.length;
        const spDef = SPECIES_MAP[spId];

        this.flowers.push({
          id: globalId,
          speciesId: spId,
          localSlot,
          x: spot.x,
          y: spot.y,
          z: spot.z,
          scale: spot.scale,
          rotationY: spot.rotationY,
          phase: spot.phase,
          hueShift: spot.hueShift,
        });

        const idx4 = localSlot * 4;
        pool.bendData[idx4] = 0;
        pool.bendData[idx4 + 1] = 0;
        pool.bendData[idx4 + 2] = 0;
        pool.bendData[idx4 + 3] = 0;

        pool.lagData[idx4] = 0;
        pool.lagData[idx4 + 1] = 0;
        pool.lagData[idx4 + 2] = 0;
        pool.lagData[idx4 + 3] = 0;

        pool.seedData[idx4] = spot.phase;
        pool.seedData[idx4 + 1] = spot.scale;
        pool.seedData[idx4 + 2] = spot.hueShift;
        pool.seedData[idx4 + 3] =
          spDef.windSensitivity * (0.78 + spot.phase * 0.44);

        pool.activeCount++;
      }
    }

    // Populate floating Lotus on pond surface if selected
    if (hasLotus) {
      const pool = this.pools.lotus;
      const spDef = SPECIES_MAP.lotus;
      for (let i = 0; i < this.waterSpots.length; i++) {
        const spot = this.waterSpots[i];
        const localSlot = pool.activeCount;
        const globalId = this.flowers.length;

        this.flowers.push({
          id: globalId,
          speciesId: 'lotus',
          localSlot,
          x: spot.x,
          y: spot.y,
          z: spot.z,
          scale: spot.scale,
          rotationY: spot.rotationY,
          phase: spot.phase,
          hueShift: spot.hueShift,
        });

        const idx4 = localSlot * 4;
        pool.bendData.fill(0, idx4, idx4 + 4);
        pool.lagData.fill(0, idx4, idx4 + 4);
        pool.seedData[idx4] = spot.phase;
        pool.seedData[idx4 + 1] = spot.scale;
        pool.seedData[idx4 + 2] = spot.hueShift;
        pool.seedData[idx4 + 3] =
          spDef.windSensitivity * (0.8 + spot.phase * 0.4);
        pool.activeCount++;
      }
    }
  }

  /**
   * Direct tap/click: flower bends away naturally, flutters, ripples neighbors, and remembers touch.
   */
  public applyTouchImpulse(
    worldX: number,
    worldZ: number,
    strength = 1.0,
    spawnRipple = true,
    exactFlowerId?: number,
  ): void {
    const pushRadius = 2.75;
    const pushRadiusSq = pushRadius * pushRadius;

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const dx = f.x - worldX;
      const dz = f.z - worldZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < pushRadiusSq || i === exactFlowerId) {
        const dist = Math.sqrt(distSq);
        const falloff =
          i === exactFlowerId ? 1.0 : Math.pow(1.0 - dist / pushRadius, 1.5);

        const nx = dist > 0.02 ? dx / dist : Math.cos(f.rotationY);
        const nz = dist > 0.02 ? dz / dist : Math.sin(f.rotationY);

        const impulse = (2.7 + strength * 2.3) * falloff;
        this.stemVelX[i] += nx * impulse;
        this.stemVelZ[i] += nz * impulse;

        // Delayed counter-whip on petals for authentic botanical inertia
        this.petalVelX[i] -= nx * impulse * 0.25;
        this.petalVelZ[i] -= nz * impulse * 0.25;

        const pool = this.pools[f.speciesId];
        const idx4 = f.localSlot * 4;
        pool.bendData[idx4 + 2] = Math.min(
          1.45,
          pool.bendData[idx4 + 2] + falloff * 0.95 * strength,
        );
        pool.bendData[idx4 + 3] = Math.min(
          1.7,
          pool.bendData[idx4 + 3] + falloff * 1.15 * strength,
        );
        this.memory[i] = Math.min(1.0, this.memory[i] + falloff * 0.85);
      }
    }

    if (spawnRipple) {
      this.ripples.push({
        x: worldX,
        z: worldZ,
        radius: 0.25,
        maxRadius: 9.8,
        speed: 4.7,
        strength: Math.min(1.4, 0.72 + strength * 0.45),
        age: 0,
      });
      if (this.ripples.length > 8) this.ripples.shift();
    }
  }

  /**
   * Intimate Touch-and-Hold: flowers gently lean *toward* the held finger/cursor,
   * stir softly, and retain lingering kinetic memory after release.
   */
  public applyHoldAttraction(
    worldX: number,
    worldZ: number,
    dt: number,
    exactFlowerId?: number,
  ): void {
    const radius = 2.15;
    const radiusSq = radius * radius;
    const safeDt = Math.min(dt, 0.05);

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const dx = worldX - f.x;
      const dz = worldZ - f.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radiusSq && i !== exactFlowerId) continue;

      const dist = Math.sqrt(distSq);
      const falloff =
        i === exactFlowerId ? 1.0 : Math.pow(1.0 - dist / radius, 1.35);

      // Lean gently TOWARD the touch point
      const nx = dist > 0.04 ? dx / dist : Math.cos(f.rotationY) * 0.3;
      const nz = dist > 0.04 ? dz / dist : Math.sin(f.rotationY) * 0.3;

      this.stemVelX[i] += nx * 5.2 * falloff * safeDt;
      this.stemVelZ[i] += nz * 5.2 * falloff * safeDt;

      const pool = this.pools[f.speciesId];
      const idx4 = f.localSlot * 4;
      pool.bendData[idx4 + 2] = Math.min(
        1.1,
        pool.bendData[idx4 + 2] + falloff * 1.4 * safeDt,
      );
      pool.bendData[idx4 + 3] = Math.min(
        1.25,
        pool.bendData[idx4 + 3] + falloff * 1.6 * safeDt,
      );
      this.memory[i] = Math.min(1.0, this.memory[i] + falloff * 1.8 * safeDt);
    }
  }

  /**
   * Swipe/drag wave trail along gesture path.
   */
  public applyDragWave(
    worldX: number,
    worldZ: number,
    dirX: number,
    dirZ: number,
    speedFactor: number,
  ): void {
    const radius = 2.5;
    const radiusSq = radius * radius;
    const clampedSpeed = THREE.MathUtils.clamp(speedFactor, 0.25, 2.2);

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const dx = f.x - worldX;
      const dz = f.z - worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.pow(1.0 - dist / radius, 1.35);

      const nx = dist > 0.05 ? dx / dist : 0;
      const nz = dist > 0.05 ? dz / dist : 0;
      const impulse = falloff * clampedSpeed * 2.4;

      this.stemVelX[i] += (dirX * 0.82 + nx * 0.32) * impulse;
      this.stemVelZ[i] += (dirZ * 0.82 + nz * 0.32) * impulse;

      const pool = this.pools[f.speciesId];
      const idx4 = f.localSlot * 4;
      pool.bendData[idx4 + 2] = Math.min(
        1.25,
        pool.bendData[idx4 + 2] + falloff * 0.5,
      );
      pool.bendData[idx4 + 3] = Math.min(
        1.45,
        pool.bendData[idx4 + 3] + falloff * 0.8,
      );
      this.memory[i] = Math.min(1.0, this.memory[i] + falloff * 0.65);
    }
  }

  /**
   * Global wind gust (from shake, Spacebar, or spontaneous natural breeze).
   */
  public applyWindGust(dirX: number, dirZ: number, intensity = 1.0): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    this.globalGustX += nx * intensity * 1.45;
    this.globalGustZ += nz * intensity * 1.45;
    this.globalGustEnergy = Math.min(1.6, this.globalGustEnergy + intensity);

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const sp = SPECIES_MAP[f.speciesId];
      const turb = Math.sin(f.phase * 31.4 + f.x * 0.7);
      const perpX = -nz * turb * 0.45;
      const perpZ = nx * turb * 0.45;
      const impulse =
        (3.1 + Math.abs(turb) * 1.7) * intensity * sp.windSensitivity;

      this.stemVelX[i] += (nx + perpX) * impulse;
      this.stemVelZ[i] += (nz + perpZ) * impulse;

      const pool = this.pools[f.speciesId];
      const idx4 = f.localSlot * 4;
      pool.bendData[idx4 + 2] = Math.min(
        1.3,
        pool.bendData[idx4 + 2] + 0.55 * intensity,
      );
      pool.bendData[idx4 + 3] = Math.min(
        1.75,
        pool.bendData[idx4 + 3] + 1.15 * intensity * sp.flutterIntensity,
      );
    }
  }

  /**
   * Step procedural global wind, rolling wave fronts, per-species springs,
   * delayed stem-to-petal lag, and lingering touch memory.
   */
  public step(dt: number): { gustEnergy: number; spontaneousGust: boolean } {
    const safeDt = Math.min(dt, 0.045);
    this.simTime += safeDt;

    // 1. Evolve global wind direction & intensity smoothly over time
    this.windAngle +=
      (Math.sin(this.simTime * 0.09) * 0.14 +
        Math.cos(this.simTime * 0.043) * 0.08) *
      safeDt;
    const targetBaseStrength =
      0.18 +
      0.16 * (0.5 + 0.5 * Math.sin(this.simTime * 0.17)) +
      0.08 * Math.sin(this.simTime * 0.41);
    this.windBaseStrength = THREE.MathUtils.damp(
      this.windBaseStrength,
      targetBaseStrength,
      1.2,
      safeDt,
    );

    const wDirX = Math.cos(this.windAngle) + this.windTiltX * 0.65;
    const wDirZ = Math.sin(this.windAngle) + this.windTiltY * 0.65;
    const wLen = Math.hypot(wDirX, wDirZ) || 1;
    this.currentWindDirX = wDirX / wLen;
    this.currentWindDirZ = wDirZ / wLen;
    this.currentWindStrength =
      this.windBaseStrength +
      Math.hypot(this.windTiltX, this.windTiltY) * 0.35 +
      this.globalGustEnergy * 0.75;

    // Occasional spontaneous organic breeze gusts
    let spontaneousGust = false;
    if (this.simTime > this.nextSpontaneousGustTime) {
      this.nextSpontaneousGustTime = this.simTime + 11 + Math.random() * 14;
      this.applyWindGust(
        this.currentWindDirX + (Math.random() - 0.5) * 0.4,
        this.currentWindDirZ + (Math.random() - 0.5) * 0.4,
        0.55 + Math.random() * 0.35,
      );
      spontaneousGust = true;
    }

    // 2. Advance expanding touch ripples
    for (let r = this.ripples.length - 1; r >= 0; r--) {
      const wave = this.ripples[r];
      const prevRadius = wave.radius;
      wave.radius += wave.speed * safeDt;
      wave.age += safeDt;

      const waveDecay = Math.max(0, 1.0 - wave.radius / wave.maxRadius);
      if (waveDecay > 0.02) {
        for (let i = 0; i < this.flowers.length; i++) {
          const f = this.flowers[i];
          const dx = f.x - wave.x;
          const dz = f.z - wave.z;
          const dist = Math.hypot(dx, dz);
          if (dist >= prevRadius && dist < wave.radius) {
            const nx = dist > 0.01 ? dx / dist : 1;
            const nz = dist > 0.01 ? dz / dist : 0;
            const sp = SPECIES_MAP[f.speciesId];
            const push = wave.strength * waveDecay * 2.1 * sp.windSensitivity;
            this.stemVelX[i] += nx * push;
            this.stemVelZ[i] += nz * push;

            const pool = this.pools[f.speciesId];
            const idx4 = f.localSlot * 4;
            pool.bendData[idx4 + 2] = Math.min(
              1.1,
              pool.bendData[idx4 + 2] + waveDecay * 0.5,
            );
            pool.bendData[idx4 + 3] = Math.min(
              1.25,
              pool.bendData[idx4 + 3] + waveDecay * 0.7 * sp.flutterIntensity,
            );
            this.memory[i] = Math.min(1.0, this.memory[i] + waveDecay * 0.35);
          }
        }
      }
      if (wave.radius >= wave.maxRadius) this.ripples.splice(r, 1);
    }

    // Decay global gust
    this.globalGustX *= Math.exp(-2.0 * safeDt);
    this.globalGustZ *= Math.exp(-2.0 * safeDt);
    this.globalGustEnergy *= Math.exp(-1.4 * safeDt);

    // 3. Per-flower spring physics + rolling wind waves + delayed petal coupling + lingering memory
    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const sp = SPECIES_MAP[f.speciesId];
      const pool = this.pools[f.speciesId];
      const idx4 = f.localSlot * 4;

      // Traveling coherent spatial wind waves across the meadow (non-synchronized!)
      const proj = f.x * this.currentWindDirX + f.z * this.currentWindDirZ;
      const perp = -f.x * this.currentWindDirZ + f.z * this.currentWindDirX;
      const wave1 = Math.sin(proj * 0.42 - this.simTime * 1.45 + perp * 0.14);
      const wave2 = Math.cos(proj * 0.78 - this.simTime * 2.15 + f.phase * 4.2);

      // Subtle autonomous plant breathing even in calm air
      const idleBreathX =
        Math.sin(this.simTime * (0.85 + f.phase * 0.4) + f.phase * 12.0) * 0.032;
      const idleBreathZ =
        Math.cos(this.simTime * (0.72 + f.phase * 0.35) + f.phase * 9.0) * 0.032;

      // Occasional subtle spontaneous micro-twitch per individual plant
      const microBurst =
        Math.pow(
          Math.max(0, Math.sin(this.simTime * 0.37 + f.phase * 47.0)),
          14.0,
        ) * 0.08;

      const localWind =
        (this.windBaseStrength * (0.65 + 0.45 * wave1 + 0.25 * wave2) +
          microBurst) *
        sp.windSensitivity;

      const targetX =
        this.currentWindDirX * localWind +
        this.windTiltX * 0.24 +
        this.globalGustX * 0.16 +
        idleBreathX;
      const targetZ =
        this.currentWindDirZ * localWind +
        this.windTiltY * 0.24 +
        this.globalGustZ * 0.16 +
        idleBreathZ;

      let bx = pool.bendData[idx4];
      let bz = pool.bendData[idx4 + 1];
      let vx = this.stemVelX[i];
      let vz = this.stemVelZ[i];

      // Lingering memory adds gentle residual breathing oscillation for several seconds
      const mem = this.memory[i];
      const memOscX =
        mem * Math.sin(this.simTime * 2.7 + f.phase * 10.0) * 0.085;
      const memOscZ =
        mem * Math.cos(this.simTime * 2.4 + f.phase * 8.0) * 0.085;

      const ax = (targetX + memOscX - bx) * sp.stiffness - vx * sp.damping;
      const az = (targetZ + memOscZ - bz) * sp.stiffness - vz * sp.damping;

      vx += ax * safeDt;
      vz += az * safeDt;
      bx += vx * safeDt;
      bz += vz * safeDt;

      const mag = Math.hypot(bx, bz);
      if (mag > 0.88) {
        const s = 0.88 / mag;
        bx *= s;
        bz *= s;
      }

      pool.bendData[idx4] = bx;
      pool.bendData[idx4 + 1] = bz;
      this.stemVelX[i] = vx;
      this.stemVelZ[i] = vz;

      // Delayed petal-head / raceme spring chasing the stem bend!
      let lx = this.petalLagX[i];
      let lz = this.petalLagZ[i];
      let lvx = this.petalVelX[i];
      let lvz = this.petalVelZ[i];

      const lagStiff = sp.stiffness * (1.25 - sp.stemLagFactor * 0.55);
      const lagDamp = sp.damping * 0.82;
      const lax = (bx - lx) * lagStiff - lvx * lagDamp;
      const laz = (bz - lz) * lagStiff - lvz * lagDamp;

      lvx += lax * safeDt;
      lvz += laz * safeDt;
      lx += lvx * safeDt;
      lz += lvz * safeDt;

      this.petalLagX[i] = lx;
      this.petalLagZ[i] = lz;
      this.petalVelX[i] = lvx;
      this.petalVelZ[i] = lvz;

      // Decay glow energy, flutter boost, and slow lingering memory (~6-8s tail)
      pool.bendData[idx4 + 2] *= Math.exp(-1.35 * safeDt);
      pool.bendData[idx4 + 3] *= Math.exp(-1.75 * safeDt);
      this.memory[i] *= Math.exp(-0.24 * safeDt);

      pool.lagData[idx4] = lx;
      pool.lagData[idx4 + 1] = lz;
      pool.lagData[idx4 + 2] = this.memory[i];
      pool.lagData[idx4 + 3] = microBurst + wave2 * 0.15;
    }

    return { gustEnergy: this.globalGustEnergy, spontaneousGust };
  }
}
