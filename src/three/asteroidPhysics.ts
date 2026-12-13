/**
 * Lightweight typed-array asteroid belt collision physics & impact spark pool.
 * Pure kinematic/impulse solver (`stepAsteroidCollisionPhysics`) has zero DOM/Three.js
 * dependencies so it can be unit-tested directly under Node.
 */

export interface AsteroidPhysicsState {
  count: number;
  /** Original orbital rest position in belt-local space (x,y,z interleaved). */
  basePos: Float32Array;
  /** Current position in belt-local space (x,y,z interleaved). */
  pos: Float32Array;
  /** Linear velocity in belt-local space (x,y,z interleaved). */
  vel: Float32Array;
  /** Euler angles (rx,ry,rz interleaved) for tumble rotation. */
  rot: Float32Array;
  /** Angular velocity (wx,wy,wz interleaved). */
  angVel: Float32Array;
  /** Non-uniform instance scale (sx,sy,sz interleaved). */
  scale: Float32Array;
  /** Collision sphere radius per asteroid (in belt-local units). */
  radius: Float32Array;
  /** Relative mass per asteroid (proportional to r^3). */
  mass: Float32Array;
  /** Per-asteroid active flag: 1 when displaced/moving/tumbling, 0 when resting. */
  active: Uint8Array;
  /** Per-asteroid hit flash timer (seconds remaining, 0..1). */
  hitFlash: Float32Array;
  /** Bucket/mesh index mapping for instanced upgrades. */
  bucketIdx: Int16Array;
  /** Instance index within its assigned bucket/mesh. */
  localIdx: Int16Array;
  /** Minimum orbital belt radius (broad-phase culling). */
  minRadius: number;
  /** Maximum orbital belt radius (broad-phase culling). */
  maxRadius: number;
  /** Maximum vertical extent from ecliptic (broad-phase culling). */
  maxAbsY: number;
}

export interface AsteroidImpactEvent {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  speed: number;
}

export interface StepAsteroidPhysicsParams {
  state: AsteroidPhysicsState;
  dt: number;
  /** Whether the player vehicle collider is active in solar coordinates. */
  shipActive: boolean;
  /** Ship position in belt-local space (already rotated by -belt.rotation.y). */
  shipLocalX: number;
  shipLocalY: number;
  shipLocalZ: number;
  /** Ship velocity in belt-local space. */
  shipLocalVx: number;
  shipLocalVy: number;
  shipLocalVz: number;
  /** Ship bounding sphere radius in belt-local units. */
  shipRadius?: number;
  /** Effective relative mass of the player craft. */
  shipMass?: number;
  /** Coefficient of restitution (0 = inelastic, 1 = elastic). */
  restitution?: number;
  /** Optional output scratch buffer for recoil impulse added to shipLocalV. */
  outShipRecoil?: { dvx: number; dvy: number; dvz: number };
  /** Optional callback invoked for each impact (for sparks / audio feedback). */
  onImpact?: (
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    speed: number
  ) => void;
  /** Optional output array receiving dirty asteroid indices (reused across frames). */
  outDirtyIndices?: number[];
  /** Optional output Set/flags of dirty buckets (length >= max buckets). */
  outDirtyBuckets?: Uint8Array;
}

export function createAsteroidPhysicsState(count: number): AsteroidPhysicsState {
  return {
    count,
    basePos: new Float32Array(count * 3),
    pos: new Float32Array(count * 3),
    vel: new Float32Array(count * 3),
    rot: new Float32Array(count * 3),
    angVel: new Float32Array(count * 3),
    scale: new Float32Array(count * 3),
    radius: new Float32Array(count),
    mass: new Float32Array(count),
    active: new Uint8Array(count),
    hitFlash: new Float32Array(count),
    bucketIdx: new Int16Array(count),
    localIdx: new Int16Array(count),
    minRadius: Infinity,
    maxRadius: 0,
    maxAbsY: 0,
  };
}

/**
 * Registers an asteroid's initial transform and computes its physical radius/mass bounds.
 */
export function registerAsteroidBody(
  state: AsteroidPhysicsState,
  index: number,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  baseGeometryRadius = 0.088
): void {
  const i3 = index * 3;
  state.basePos[i3] = px;
  state.basePos[i3 + 1] = py;
  state.basePos[i3 + 2] = pz;
  state.pos[i3] = px;
  state.pos[i3 + 1] = py;
  state.pos[i3 + 2] = pz;
  state.vel[i3] = 0;
  state.vel[i3 + 1] = 0;
  state.vel[i3 + 2] = 0;
  state.rot[i3] = rx;
  state.rot[i3 + 1] = ry;
  state.rot[i3 + 2] = rz;
  state.angVel[i3] = 0;
  state.angVel[i3 + 1] = 0;
  state.angVel[i3 + 2] = 0;
  state.scale[i3] = sx;
  state.scale[i3 + 1] = sy;
  state.scale[i3 + 2] = sz;

  const avgScale = (sx + sy + sz) / 3;
  const r = Math.max(0.05, baseGeometryRadius * avgScale);
  state.radius[index] = r;
  state.mass[index] = Math.max(0.25, Math.pow(r / 0.1, 3));
  state.active[index] = 0;
  state.hitFlash[index] = 0;
  state.bucketIdx[index] = 0;
  state.localIdx[index] = index;

  const radial = Math.hypot(px, pz);
  if (radial < state.minRadius) state.minRadius = radial;
  if (radial > state.maxRadius) state.maxRadius = radial;
  const absY = Math.abs(py);
  if (absY > state.maxAbsY) state.maxAbsY = absY;
}

/**
 * Advances asteroid-vehicle collision impulses, angular tumble, and gentle space drag.
 * Zero heap allocations per frame.
 *
 * @returns number of impacts detected during this step.
 */
export function stepAsteroidCollisionPhysics(params: StepAsteroidPhysicsParams): number {
  const {
    state,
    dt,
    shipActive,
    shipLocalX,
    shipLocalY,
    shipLocalZ,
    shipLocalVx,
    shipLocalVy,
    shipLocalVz,
    shipRadius = 1.05,
    shipMass = 3.2,
    restitution = 0.72,
    outShipRecoil,
    onImpact,
    outDirtyIndices,
    outDirtyBuckets,
  } = params;

  const safeDt = Math.max(0.001, Math.min(dt, 0.05));
  if (outShipRecoil) {
    outShipRecoil.dvx = 0;
    outShipRecoil.dvy = 0;
    outShipRecoil.dvz = 0;
  }
  if (outDirtyIndices) outDirtyIndices.length = 0;
  if (outDirtyBuckets) outDirtyBuckets.fill(0);

  const shipRadial = Math.hypot(shipLocalX, shipLocalZ);
  const checkShip =
    shipActive &&
    Math.abs(shipLocalY) <= state.maxAbsY + shipRadius + 3.5 &&
    shipRadial >= state.minRadius - shipRadius - 3.5 &&
    shipRadial <= state.maxRadius + shipRadius + 3.5;

  const linearDrag = Math.exp(-0.32 * safeDt);
  const angularDrag = Math.exp(-0.22 * safeDt);
  const springK = 0.0; // Free ballistic drift with gentle space drag
  const shipInvMass = 1 / Math.max(0.05, shipMass);

  let impactCount = 0;
  const n = state.count;

  for (let i = 0; i < n; i++) {
    const i3 = i * 3;
    let isActive = state.active[i] === 1;
    let dirty = false;

    if (checkShip) {
      const dx = state.pos[i3] - shipLocalX;
      const dy = state.pos[i3 + 1] - shipLocalY;
      const dz = state.pos[i3 + 2] - shipLocalZ;
      const minDist = state.radius[i] + shipRadius;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = distSq > 1e-8 ? Math.sqrt(distSq) : 0;
        let nx: number;
        let ny: number;
        let nz: number;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
        } else {
          // Degenerate exact overlap: push outward along ship velocity or +X
          const vLen = Math.hypot(shipLocalVx, shipLocalVy, shipLocalVz);
          if (vLen > 1e-4) {
            nx = shipLocalVx / vLen;
            ny = shipLocalVy / vLen;
            nz = shipLocalVz / vLen;
          } else {
            nx = 1;
            ny = 0;
            nz = 0;
          }
        }

        const overlap = minDist - dist;
        const astInvMass = 1 / Math.max(0.05, state.mass[i]);
        const invMassSum = shipInvMass + astInvMass;
        const astSepRatio = astInvMass / invMassSum;

        // Positional separation prevents tunneling
        state.pos[i3] += nx * overlap * (0.65 + 0.35 * astSepRatio);
        state.pos[i3 + 1] += ny * overlap * (0.65 + 0.35 * astSepRatio);
        state.pos[i3 + 2] += nz * overlap * (0.65 + 0.35 * astSepRatio);

        // Relative velocity of asteroid w.r.t. ship along normal
        const rvx = state.vel[i3] - shipLocalVx;
        const rvy = state.vel[i3 + 1] - shipLocalVy;
        const rvz = state.vel[i3 + 2] - shipLocalVz;
        const relAlongNormal = rvx * nx + rvy * ny + rvz * nz;

        // Even a slow brush applies a crisp outward deflection so collisions always feel physical
        const minKickSpeed = 2.6;
        let impulseMag: number;
        if (relAlongNormal < 0) {
          impulseMag = (-(1 + restitution) * relAlongNormal) / invMassSum;
        } else {
          impulseMag = minKickSpeed * state.mass[i] * 0.45;
        }
        const effectiveImpactSpeed = Math.max(Math.abs(relAlongNormal), minKickSpeed);
        if (impulseMag < minKickSpeed * 0.35 / invMassSum) {
          impulseMag = (minKickSpeed * 0.35) / invMassSum;
        }

        // Apply asteroid linear impulse (capped to prevent NaN/teleportation at extreme warp speeds)
        const maxAstSpeed = 42;
        state.vel[i3] += nx * impulseMag * astInvMass;
        state.vel[i3 + 1] += ny * impulseMag * astInvMass;
        state.vel[i3 + 2] += nz * impulseMag * astInvMass;
        const astSpeed = Math.hypot(state.vel[i3], state.vel[i3 + 1], state.vel[i3 + 2]);
        if (astSpeed > maxAstSpeed) {
          const clampRatio = maxAstSpeed / astSpeed;
          state.vel[i3] *= clampRatio;
          state.vel[i3 + 1] *= clampRatio;
          state.vel[i3 + 2] *= clampRatio;
        }

        // Apply gentle tactile recoil back onto the player ship
        if (outShipRecoil) {
          const recoilScale = shipInvMass * 0.55;
          outShipRecoil.dvx -= nx * impulseMag * recoilScale;
          outShipRecoil.dvy -= ny * impulseMag * recoilScale;
          outShipRecoil.dvz -= nz * impulseMag * recoilScale;
        }

        // Angular tumble impulse proportional to tangential velocity (n × r_vel)
        const tx = ny * rvz - nz * rvy;
        const ty = nz * rvx - nx * rvz;
        const tz = nx * rvy - ny * rvx;
        const spinBoost = 1.6 + Math.min(6.5, effectiveImpactSpeed * 0.35);
        state.angVel[i3] += (tx * 0.35 + (ny - nz) * 0.9) * spinBoost;
        state.angVel[i3 + 1] += (ty * 0.35 + (nz - nx) * 0.9) * spinBoost;
        state.angVel[i3 + 2] += (tz * 0.35 + (nx - ny) * 0.9) * spinBoost;

        // Clamp angular velocity
        const wSq =
          state.angVel[i3] * state.angVel[i3] +
          state.angVel[i3 + 1] * state.angVel[i3 + 1] +
          state.angVel[i3 + 2] * state.angVel[i3 + 2];
        const maxW = 11;
        if (wSq > maxW * maxW) {
          const ws = maxW / Math.sqrt(wSq);
          state.angVel[i3] *= ws;
          state.angVel[i3 + 1] *= ws;
          state.angVel[i3 + 2] *= ws;
        }

        state.hitFlash[i] = 1.0;
        state.active[i] = 1;
        isActive = true;
        dirty = true;
        impactCount++;

        if (onImpact) {
          onImpact(
            state.pos[i3] - nx * state.radius[i],
            state.pos[i3 + 1] - ny * state.radius[i],
            state.pos[i3 + 2] - nz * state.radius[i],
            nx,
            ny,
            nz,
            effectiveImpactSpeed
          );
        }
      }
    }

    if (isActive) {
      if (springK > 0) {
        state.vel[i3] += (state.basePos[i3] - state.pos[i3]) * springK * safeDt;
        state.vel[i3 + 1] += (state.basePos[i3 + 1] - state.pos[i3 + 1]) * springK * safeDt;
        state.vel[i3 + 2] += (state.basePos[i3 + 2] - state.pos[i3 + 2]) * springK * safeDt;
      }

      state.pos[i3] += state.vel[i3] * safeDt;
      state.pos[i3 + 1] += state.vel[i3 + 1] * safeDt;
      state.pos[i3 + 2] += state.vel[i3 + 2] * safeDt;

      state.rot[i3] += state.angVel[i3] * safeDt;
      state.rot[i3 + 1] += state.angVel[i3 + 1] * safeDt;
      state.rot[i3 + 2] += state.angVel[i3 + 2] * safeDt;

      state.vel[i3] *= linearDrag;
      state.vel[i3 + 1] *= linearDrag;
      state.vel[i3 + 2] *= linearDrag;
      state.angVel[i3] *= angularDrag;
      state.angVel[i3 + 1] *= angularDrag;
      state.angVel[i3 + 2] *= angularDrag;

      if (state.hitFlash[i] > 0) {
        state.hitFlash[i] = Math.max(0, state.hitFlash[i] - safeDt * 2.2);
      }

      const vSq =
        state.vel[i3] * state.vel[i3] +
        state.vel[i3 + 1] * state.vel[i3 + 1] +
        state.vel[i3 + 2] * state.vel[i3 + 2];
      const wSq =
        state.angVel[i3] * state.angVel[i3] +
        state.angVel[i3 + 1] * state.angVel[i3 + 1] +
        state.angVel[i3 + 2] * state.angVel[i3 + 2];

      dirty = true;
      if (vSq < 1e-4 && wSq < 1e-4 && state.hitFlash[i] <= 0.001) {
        state.vel[i3] = 0;
        state.vel[i3 + 1] = 0;
        state.vel[i3 + 2] = 0;
        state.angVel[i3] = 0;
        state.angVel[i3 + 1] = 0;
        state.angVel[i3 + 2] = 0;
        state.active[i] = 0;
      }
    }

    if (dirty) {
      if (outDirtyIndices) outDirtyIndices.push(i);
      if (outDirtyBuckets) {
        const b = state.bucketIdx[i];
        if (b >= 0 && b < outDirtyBuckets.length) {
          outDirtyBuckets[b] = 1;
        }
      }
    }
  }

  return impactCount;
}
