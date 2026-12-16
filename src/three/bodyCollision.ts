/**
 * Zero-allocation solid-body spherical collision solver for camera & spacecraft.
 * Prevents flying or zooming inside the Sun, planets, moons, stars, or exotic cores
 * while sliding velocity tangentially so you glide smoothly around curved surfaces.
 */

export interface CollisionSphere {
  x: number;
  y: number;
  z: number;
  /** Minimum clear center-to-camera distance (body radius + safety margin). */
  radius: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Resolves camera/ship position and velocity against an array of solid collision spheres.
 * Pushes position outward along the contact normal and cancels only the inward radial
 * velocity component (`v · n < 0`), preserving smooth tangential glide.
 *
 * @returns number of spheres resolved during this pass.
 */
export function resolveBodyCollisions(
  position: Vec3Like,
  velocity: Vec3Like | null,
  spheres: ReadonlyArray<CollisionSphere>,
  count: number,
  extraClearance = 0
): number {
  let hits = 0;
  const safeCount = Math.min(count, spheres.length);

  for (let i = 0; i < safeCount; i++) {
    const s = spheres[i];
    const minDist = s.radius + extraClearance;
    if (minDist <= 0) continue;

    const dx = position.x - s.x;
    const dy = position.y - s.y;
    const dz = position.z - s.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq >= minDist * minDist) continue;

    let nx: number;
    let ny: number;
    let nz: number;
    if (distSq > 1e-10) {
      const invDist = 1 / Math.sqrt(distSq);
      nx = dx * invDist;
      ny = dy * invDist;
      nz = dz * invDist;
    } else {
      // Degenerate exact center overlap: push upward safely
      nx = 0;
      ny = 1;
      nz = 0;
    }

    position.x = s.x + nx * minDist;
    position.y = s.y + ny * minDist;
    position.z = s.z + nz * minDist;

    if (velocity) {
      const vn = velocity.x * nx + velocity.y * ny + velocity.z * nz;
      if (vn < 0) {
        // Cancel inward radial speed completely (zero energy injection / rest contact)
        const remove = vn;
        velocity.x -= nx * remove;
        velocity.y -= ny * remove;
        velocity.z -= nz * remove;
      }
    }

    hits++;
  }

  return hits;
}

/**
 * Reusable pre-allocated pool of collision spheres (zero GC inside animation loop).
 */
export function createCollisionSpherePool(capacity: number): {
  items: CollisionSphere[];
  count: number;
  reset: () => void;
  push: (x: number, y: number, z: number, radius: number) => void;
} {
  const items: CollisionSphere[] = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
  }));
  const pool = {
    items,
    count: 0,
    reset() {
      pool.count = 0;
    },
    push(x: number, y: number, z: number, radius: number) {
      if (pool.count >= items.length || !(radius > 0)) return;
      const s = items[pool.count++];
      s.x = x;
      s.y = y;
      s.z = z;
      s.radius = radius;
    },
  };
  return pool;
}
