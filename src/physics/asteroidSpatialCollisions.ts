/**
 * O(n) zero-GC spatial-hash broad-phase solver for mutual asteroid-asteroid collisions,
 * rotational tumble impulse transfer, and planet/moon hard-surface impact resolution.
 */

import type { AsteroidPhysicsState, AsteroidImpactEvent } from '../three/asteroidPhysics';

export interface SpatialHashBuffers {
  tableSize: number;
  cellSize: number;
  cellHeads: Int32Array;
  nextIdx: Int32Array;
}

export interface SolidBodyObstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  restitution: number;
}

export function createSpatialHashBuffers(
  maxBodies: number,
  cellSize = 2.0,
  tableSize = 4096
): SpatialHashBuffers {
  return {
    tableSize,
    cellSize: Math.max(1e-3, cellSize),
    cellHeads: new Int32Array(tableSize),
    nextIdx: new Int32Array(maxBodies),
  };
}

function hashCell(cx: number, cy: number, cz: number, mask: number): number {
  const h = (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791);
  return h & mask;
}

/**
 * Steps mutual asteroid-asteroid collisions, tumble excitation, and optional
 * solid-body planet/moon collisions using a zero-allocation spatial hash grid.
 *
 * Returns the number of pairwise asteroid-asteroid collisions resolved this step.
 */
export function stepAsteroidMutualCollisions(params: {
  state: AsteroidPhysicsState;
  hash: SpatialHashBuffers;
  dt: number;
  restitution?: number;
  onlyActivePairs?: boolean;
  obstacles?: ReadonlyArray<SolidBodyObstacle>;
  onImpact?: (ev: AsteroidImpactEvent) => void;
  outDirtyBuckets?: Uint8Array;
}): number {
  const {
    state,
    hash,
    dt,
    restitution = 0.65,
    onlyActivePairs = false,
    obstacles = [],
    onImpact,
    outDirtyBuckets,
  } = params;

  const n = state.count;
  if (n <= 1 || dt <= 0) return 0;

  const { cellHeads, nextIdx, tableSize, cellSize } = hash;
  const mask = tableSize - 1;
  const invCell = 1 / cellSize;

  // 1. Reset heads in O(tableSize) without allocating
  cellHeads.fill(-1);

  // 2. Insert asteroids into spatial hash
  for (let i = 0; i < n; i++) {
    if (onlyActivePairs && state.active[i] === 0) {
      nextIdx[i] = -1;
      continue;
    }
    const i3 = i * 3;
    const cx = Math.floor(state.pos[i3] * invCell);
    const cy = Math.floor(state.pos[i3 + 1] * invCell);
    const cz = Math.floor(state.pos[i3 + 2] * invCell);
    const bucket = hashCell(cx, cy, cz, mask);
    nextIdx[i] = cellHeads[bucket];
    cellHeads[bucket] = i;
  }

  let collisions = 0;

  // 3. Query 27 neighboring cells for each candidate asteroid
  for (let i = 0; i < n; i++) {
    if (onlyActivePairs && state.active[i] === 0) continue;
    const i3 = i * 3;
    let xi = state.pos[i3];
    let yi = state.pos[i3 + 1];
    let zi = state.pos[i3 + 2];
    const ri = state.radius[i];
    const mi = Math.max(1e-6, state.mass[i]);

    const cx = Math.floor(xi * invCell);
    const cy = Math.floor(yi * invCell);
    const cz = Math.floor(zi * invCell);

    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          let j = cellHeads[hashCell(cx + dx, cy + dy, cz + dz, mask)];
          while (j !== -1) {
            if (j > i) {
              const j3 = j * 3;
              const rx = state.pos[j3] - xi;
              const ry = state.pos[j3 + 1] - yi;
              const rz = state.pos[j3 + 2] - zi;
              const minDist = ri + state.radius[j];
              const distSq = rx * rx + ry * ry + rz * rz;

              if (distSq < minDist * minDist) {
                const dist = Math.sqrt(Math.max(distSq, 1e-10));
                const nx = dist > 1e-6 ? rx / dist : 1;
                const ny = dist > 1e-6 ? ry / dist : 0;
                const nz = dist > 1e-6 ? rz / dist : 0;

                const mj = Math.max(1e-6, state.mass[j]);
                const invMi = 1 / mi;
                const invMj = 1 / mj;
                const invMassSum = invMi + invMj;

                // Positional separation proportional to inverse mass
                const overlap = minDist - dist;
                const sepScale = overlap / invMassSum;
                xi -= nx * sepScale * invMi;
                yi -= ny * sepScale * invMi;
                zi -= nz * sepScale * invMi;
                state.pos[i3] = xi;
                state.pos[i3 + 1] = yi;
                state.pos[i3 + 2] = zi;
                state.pos[j3] += nx * sepScale * invMj;
                state.pos[j3 + 1] += ny * sepScale * invMj;
                state.pos[j3 + 2] += nz * sepScale * invMj;

                // Normal impulse conserving linear momentum exactly
                const rvx = state.vel[j3] - state.vel[i3];
                const rvy = state.vel[j3 + 1] - state.vel[i3 + 1];
                const rvz = state.vel[j3 + 2] - state.vel[i3 + 2];
                const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

                if (velAlongNormal < 0) {
                  const jImpulse = (-(1 + restitution) * velAlongNormal) / invMassSum;
                  const impX = jImpulse * nx;
                  const impY = jImpulse * ny;
                  const impZ = jImpulse * nz;

                  state.vel[i3] -= impX * invMi;
                  state.vel[i3 + 1] -= impY * invMi;
                  state.vel[i3 + 2] -= impZ * invMi;
                  state.vel[j3] += impX * invMj;
                  state.vel[j3 + 1] += impY * invMj;
                  state.vel[j3 + 2] += impZ * invMj;

                  // Grazing spin/tumble excitation from tangential velocity
                  const tx = rvx - velAlongNormal * nx;
                  const ty = rvy - velAlongNormal * ny;
                  const tz = rvz - velAlongNormal * nz;
                  const spinScale = 0.35 / Math.max(0.1, minDist);
                  state.angVel[i3] += (ny * tz - nz * ty) * spinScale;
                  state.angVel[i3 + 1] += (nz * tx - nx * tz) * spinScale;
                  state.angVel[i3 + 2] += (nx * ty - ny * tx) * spinScale;
                  state.angVel[j3] -= (ny * tz - nz * ty) * spinScale;
                  state.angVel[j3 + 1] -= (nz * tx - nx * tz) * spinScale;
                  state.angVel[j3 + 2] -= (nx * ty - ny * tx) * spinScale;

                  const impactSpeed = -velAlongNormal;
                  if (impactSpeed > 0.05) {
                    state.active[i] = 1;
                    state.active[j] = 1;
                    state.hitFlash[i] = Math.min(1, state.hitFlash[i] + 0.85);
                    state.hitFlash[j] = Math.min(1, state.hitFlash[j] + 0.85);
                    if (outDirtyBuckets) {
                      const bi = state.bucketIdx[i];
                      const bj = state.bucketIdx[j];
                      if (bi >= 0 && bi < outDirtyBuckets.length) outDirtyBuckets[bi] = 1;
                      if (bj >= 0 && bj < outDirtyBuckets.length) outDirtyBuckets[bj] = 1;
                    }
                    if (onImpact) {
                      onImpact({
                        x: xi + nx * ri,
                        y: yi + ny * ri,
                        z: zi + nz * ri,
                        nx,
                        ny,
                        nz,
                        speed: impactSpeed,
                      });
                    }
                  }
                  collisions++;
                }
              }
            }
            j = nextIdx[j];
          }
        }
      }
    }
  }

  // 4. Resolve asteroid vs solid planetary/lunar obstacle impacts
  for (let o = 0; o < obstacles.length; o++) {
    const obs = obstacles[o];
    for (let i = 0; i < n; i++) {
      if (onlyActivePairs && state.active[i] === 0) continue;
      const i3 = i * 3;
      const dx = state.pos[i3] - obs.x;
      const dy = state.pos[i3 + 1] - obs.y;
      const dz = state.pos[i3 + 2] - obs.z;
      const minDist = obs.radius + state.radius[i];
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(Math.max(distSq, 1e-10));
      const nx = dist > 1e-6 ? dx / dist : 0;
      const ny = dist > 1e-6 ? dy / dist : 1;
      const nz = dist > 1e-6 ? dz / dist : 0;
      state.pos[i3] = obs.x + nx * minDist;
      state.pos[i3 + 1] = obs.y + ny * minDist;
      state.pos[i3 + 2] = obs.z + nz * minDist;

      const vn = state.vel[i3] * nx + state.vel[i3 + 1] * ny + state.vel[i3 + 2] * nz;
      if (vn < 0) {
        const bounce = 1 + obs.restitution;
        state.vel[i3] -= nx * vn * bounce;
        state.vel[i3 + 1] -= ny * vn * bounce;
        state.vel[i3 + 2] -= nz * vn * bounce;
        state.active[i] = 1;
        state.hitFlash[i] = 1;
        if (outDirtyBuckets) {
          const bi = state.bucketIdx[i];
          if (bi >= 0 && bi < outDirtyBuckets.length) outDirtyBuckets[bi] = 1;
        }
        if (onImpact) {
          onImpact({
            x: obs.x + nx * obs.radius,
            y: obs.y + ny * obs.radius,
            z: obs.z + nz * obs.radius,
            nx,
            ny,
            nz,
            speed: -vn,
          });
        }
        collisions++;
      }
    }
  }

  return collisions;
}
