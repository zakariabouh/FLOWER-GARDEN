import * as THREE from 'three';
import { groundHeightAt, pondSignedDistance } from './environment';
import { FlowerInstanceData, RippleWave } from './types';

export class GardenPhysicsEngine {
  public readonly count: number;
  public readonly flowers: FlowerInstanceData[] = [];

  // Flat typed arrays for zero-GC 60fps simulation
  public readonly bendData: Float32Array; // vec4 per instance: bendX, bendZ, energy, flutter
  public readonly seedData: Float32Array; // vec4 per instance: phase, scale, hueShift, windSens
  private readonly velX: Float32Array;
  private readonly velZ: Float32Array;
  private readonly ripples: RippleWave[] = [];

  private globalGustX = 0;
  private globalGustZ = 0;
  private globalGustEnergy = 0;
  public windTiltX = 0;
  public windTiltY = 0;

  constructor(count: number) {
    this.count = count;
    this.bendData = new Float32Array(count * 4);
    this.seedData = new Float32Array(count * 4);
    this.velX = new Float32Array(count);
    this.velZ = new Float32Array(count);

    this.generateFlowerLayout();
  }

  private generateFlowerLayout(): void {
    // Deterministic seeded PRNG for lush, natural botanical drifts
    let seed = 4207;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;

    while (placed < this.count && attempts < this.count * 18) {
      attempts++;

      // Hero clusters in foreground/midground + expansive field out to 19m
      const isForegroundHero = placed < Math.floor(this.count * 0.45);
      const radius = isForegroundHero
        ? Math.pow(rand(), 0.72) * 8.5
        : 3.5 + Math.pow(rand(), 0.85) * 15.5;
      const angle = rand() * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      // Avoid deep pond interior, lantern plinth (-4.2, 1.25), and stepping stones
      const dPond = pondSignedDistance(x, z);
      if (dPond < 0.28) continue;

      const dLantern = Math.hypot(x - -4.2, z - 1.25);
      if (dLantern < 1.05) continue;

      // Natural clustering noise so flowers grow in organic drifts with pathways
      const driftNoise =
        Math.sin(x * 0.48 + 0.7) * Math.cos(z * 0.42 - 0.3) +
        Math.sin((x + z) * 0.28) * 0.55;
      if (!isForegroundHero && driftNoise < -0.45 && rand() > 0.25) continue;

      // Keep slight breathing space right along the immediate foreground stepping path
      if (x > -3.5 && x < -0.7 && z > -2.5 && z < 1.6 && rand() > 0.2) {
        continue;
      }

      const y = groundHeightAt(x, z);
      const scale = 0.76 + rand() * 0.44;
      const rotationY = rand() * Math.PI * 2;
      const phase = rand();
      const hueShift = rand();
      const windSens = 0.72 + rand() * 0.56;

      this.flowers.push({
        id: placed,
        x,
        y,
        z,
        scale,
        rotationY,
        phase,
        hueShift,
      });

      const idx4 = placed * 4;
      this.seedData[idx4] = phase;
      this.seedData[idx4 + 1] = scale;
      this.seedData[idx4 + 2] = hueShift;
      this.seedData[idx4 + 3] = windSens;

      placed++;
    }
  }

  /**
   * Direct click/touch on a flower or ground point:
   * pushes nearby flowers outward and spawns a delayed expanding wave ripple.
   */
  public applyTouchImpulse(
    worldX: number,
    worldZ: number,
    strength = 1.0,
    spawnRipple = true,
    exactFlowerId?: number,
  ): void {
    const pushRadius = 2.6;
    const pushRadiusSq = pushRadius * pushRadius;

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const dx = f.x - worldX;
      const dz = f.z - worldZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < pushRadiusSq || i === exactFlowerId) {
        const dist = Math.sqrt(distSq);
        const falloff =
          i === exactFlowerId
            ? 1.0
            : Math.pow(1.0 - dist / pushRadius, 1.55);

        // Push away from touch; if dead-center, push along flower's natural facing
        let nx = dist > 0.02 ? dx / dist : Math.cos(f.rotationY);
        let nz = dist > 0.02 ? dz / dist : Math.sin(f.rotationY);

        const impulse = (2.8 + strength * 2.4) * falloff;
        this.velX[i] += nx * impulse;
        this.velZ[i] += nz * impulse;

        const idx4 = i * 4;
        this.bendData[idx4 + 2] = Math.min(
          1.4,
          this.bendData[idx4 + 2] + falloff * 0.95 * strength,
        );
        this.bendData[idx4 + 3] = Math.min(
          1.6,
          this.bendData[idx4 + 3] + falloff * 1.1 * strength,
        );
      }
    }

    if (spawnRipple) {
      this.ripples.push({
        x: worldX,
        z: worldZ,
        radius: 0.25,
        maxRadius: 9.5,
        speed: 4.8,
        strength: Math.min(1.4, 0.75 + strength * 0.45),
        age: 0,
      });
      if (this.ripples.length > 8) {
        this.ripples.shift();
      }
    }
  }

  /**
   * Swipe/drag across the garden: flowers bend & sway smoothly along the gesture path.
   */
  public applyDragWave(
    worldX: number,
    worldZ: number,
    dirX: number,
    dirZ: number,
    speedFactor: number,
  ): void {
    const radius = 2.4;
    const radiusSq = radius * radius;
    const clampedSpeed = THREE.MathUtils.clamp(speedFactor, 0.25, 2.2);

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const dx = f.x - worldX;
      const dz = f.z - worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.pow(1.0 - dist / radius, 1.4);

      // Blend directional drag vector with slight outward parting
      const nx = dist > 0.05 ? dx / dist : 0;
      const nz = dist > 0.05 ? dz / dist : 0;
      const impulse = falloff * clampedSpeed * 2.4;

      this.velX[i] += (dirX * 0.8 + nx * 0.35) * impulse;
      this.velZ[i] += (dirZ * 0.8 + nz * 0.35) * impulse;

      const idx4 = i * 4;
      this.bendData[idx4 + 2] = Math.min(
        1.2,
        this.bendData[idx4 + 2] + falloff * 0.45,
      );
      this.bendData[idx4 + 3] = Math.min(
        1.4,
        this.bendData[idx4 + 3] + falloff * 0.75,
      );
    }
  }

  /**
   * Dramatic wind gust across entire garden (mobile shake or desktop Spacebar/button).
   */
  public applyWindGust(dirX: number, dirZ: number, intensity = 1.0): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    this.globalGustX += nx * intensity * 1.4;
    this.globalGustZ += nz * intensity * 1.4;
    this.globalGustEnergy = Math.min(1.6, this.globalGustEnergy + intensity);

    for (let i = 0; i < this.flowers.length; i++) {
      const f = this.flowers[i];
      const turb = Math.sin(f.phase * 31.4 + f.x * 0.7);
      const perpX = -nz * turb * 0.45;
      const perpZ = nx * turb * 0.45;
      const sens = this.seedData[i * 4 + 3];
      const impulse = (3.4 + Math.abs(turb) * 1.8) * intensity * sens;

      this.velX[i] += (nx + perpX) * impulse;
      this.velZ[i] += (nz + perpZ) * impulse;

      const idx4 = i * 4;
      this.bendData[idx4 + 2] = Math.min(
        1.35,
        this.bendData[idx4 + 2] + 0.65 * intensity,
      );
      this.bendData[idx4 + 3] = Math.min(
        1.8,
        this.bendData[idx4 + 3] + 1.2 * intensity,
      );
    }
  }

  /**
   * Step spring-damper physics & expanding wave ripples (frame-rate independent).
   */
  public step(dt: number): { gustEnergy: number } {
    const safeDt = Math.min(dt, 0.045);

    // Advance expanding ripple wavefronts
    for (let r = this.ripples.length - 1; r >= 0; r--) {
      const wave = this.ripples[r];
      const prevRadius = wave.radius;
      wave.radius += wave.speed * safeDt;
      wave.age += safeDt;

      // Apply harmonic impulse to flowers as the wavefront crosses them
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
            const push = wave.strength * waveDecay * 2.15;
            this.velX[i] += nx * push;
            this.velZ[i] += nz * push;

            const idx4 = i * 4;
            this.bendData[idx4 + 2] = Math.min(
              1.1,
              this.bendData[idx4 + 2] + waveDecay * 0.55,
            );
            this.bendData[idx4 + 3] = Math.min(
              1.2,
              this.bendData[idx4 + 3] + waveDecay * 0.65,
            );
          }
        }
      }

      if (wave.radius >= wave.maxRadius) {
        this.ripples.splice(r, 1);
      }
    }

    // Decay global wind gust
    const gustDecay = Math.exp(-2.2 * safeDt);
    this.globalGustX *= gustDecay;
    this.globalGustZ *= gustDecay;
    this.globalGustEnergy *= Math.exp(-1.5 * safeDt);

    // Second-order spring solver for all flowers
    const stiffness = 19.5;
    const damping = 4.2;

    for (let i = 0; i < this.flowers.length; i++) {
      const idx4 = i * 4;
      let bx = this.bendData[idx4];
      let bz = this.bendData[idx4 + 1];
      let vx = this.velX[i];
      let vz = this.velZ[i];

      // Restoring target includes gentle tilt-based wind bias
      const targetX = this.windTiltX * 0.28 + this.globalGustX * 0.18;
      const targetZ = this.windTiltY * 0.28 + this.globalGustZ * 0.18;

      const ax = (targetX - bx) * stiffness - vx * damping;
      const az = (targetZ - bz) * stiffness - vz * damping;

      vx += ax * safeDt;
      vz += az * safeDt;
      bx += vx * safeDt;
      bz += vz * safeDt;

      // Soft physical bend clamp so stems bend dramatically without snapping
      const mag = Math.hypot(bx, bz);
      if (mag > 0.85) {
        const s = 0.85 / mag;
        bx *= s;
        bz *= s;
      }

      this.bendData[idx4] = bx;
      this.bendData[idx4 + 1] = bz;
      this.velX[i] = vx;
      this.velZ[i] = vz;

      // Smooth exponential decay of glow energy & petal flutter
      this.bendData[idx4 + 2] *= Math.exp(-1.65 * safeDt);
      this.bendData[idx4 + 3] *= Math.exp(-2.1 * safeDt);
    }

    return { gustEnergy: this.globalGustEnergy };
  }
}
