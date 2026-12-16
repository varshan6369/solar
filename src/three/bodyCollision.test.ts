import assert from 'node:assert/strict';
import test from 'node:test';
import { createCollisionSpherePool, resolveBodyCollisions } from './bodyCollision';

test('resolveBodyCollisions pushes ship outside planet radius and preserves tangential glide velocity', () => {
  const pool = createCollisionSpherePool(4);
  pool.push(10, 0, 0, 2.5);

  const pos = { x: 11.2, y: 0, z: 0 };
  const vel = { x: -12, y: 5, z: -3 };

  const hits = resolveBodyCollisions(pos, vel, pool.items, pool.count, 0.5);
  assert.equal(hits, 1);
  assert.ok(Math.abs(pos.x - 13.0) < 1e-6, `expected pushed outside to x=13, got ${pos.x}`);
  assert.ok(vel.x >= 0, `expected inward -X velocity removed, got ${vel.x}`);
  assert.equal(vel.y, 5, 'expected tangential Y velocity preserved');
  assert.equal(vel.z, -3, 'expected tangential Z velocity preserved');
});

test('resolveBodyCollisions ignores clear approaches and handles degenerate center overlap safely', () => {
  const pool = createCollisionSpherePool(2);
  pool.push(0, 0, 0, 4.0);

  const clearPos = { x: 10, y: 0, z: 0 };
  assert.equal(resolveBodyCollisions(clearPos, null, pool.items, pool.count), 0);
  assert.equal(clearPos.x, 10);

  const centerPos = { x: 0, y: 0, z: 0 };
  assert.equal(resolveBodyCollisions(centerPos, null, pool.items, pool.count), 1);
  assert.ok(Math.abs(Math.hypot(centerPos.x, centerPos.y, centerPos.z) - 4.0) < 1e-6);
});

test('normal response injects no energy and preserves tangential velocity', () => {
  // sphere centre (1, 0, 0), radius 2. Ship at origin. Outward normal is -x.
  // Inward velocity is +x.
  const pos = { x: 0, y: 0, z: 0 };
  const vel = { x: 100, y: 7, z: -3 };
  resolveBodyCollisions(pos, vel, [{ x: 1, y: 0, z: 0, radius: 2 }], 1);
  assert.ok(Math.abs(vel.x) <= 1e-9, `expected 0 normal velocity, got ${vel.x}`);
  assert.equal(vel.y, 7, 'expected tangential Y velocity preserved');
  assert.equal(vel.z, -3, 'expected tangential Z velocity preserved');
});
