import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CELESTIAL_RIGID_BODIES,
  computeAtmosphereDensityKgM3,
  computeGravityAccelFromBody,
  resolveSolidRigidBodyContact,
} from './celestialRigidBodies';
import {
  createSpatialHashBuffers,
  stepAsteroidMutualCollisions,
} from './asteroidSpatialCollisions';
import { createAsteroidPhysicsState, registerAsteroidBody } from '../three/asteroidPhysics';

test('celestial rigid body gravity matches Earth 9.81 m/s^2 and strict 1/r^2 scaling', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  assert.ok(Math.abs(earth.surfaceGravityMs2 - 9.82) < 0.05);
  assert.ok(earth.hillRadiusM > 1.4e9 && earth.hillRadiusM < 1.6e9); // ~1.5M km
  assert.ok(earth.rocheLimitM > earth.radiusM);

  const a1 = { ax: 0, ay: 0, az: 0 };
  const a2 = { ax: 0, ay: 0, az: 0 };
  const g1 = computeGravityAccelFromBody(earth.radiusM, 0, 0, 0, 0, 0, earth, a1);
  const g2 = computeGravityAccelFromBody(earth.radiusM * 2, 0, 0, 0, 0, 0, earth, a2);
  assert.ok(Math.abs(g1 / g2 - 4.0) < 1e-9);
});

test('atmospheric density decays monotonically and drops strictly to zero above top', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  const r0 = computeAtmosphereDensityKgM3(earth, 0);
  const r10 = computeAtmosphereDensityKgM3(earth, 10_000);
  const r80 = computeAtmosphereDensityKgM3(earth, 80_000);
  const rSpace = computeAtmosphereDensityKgM3(earth, earth.atmosphereTopM + 100);
  assert.ok(r0 > r10 && r10 > r80 && r80 > 0);
  assert.equal(rSpace, 0);
});

test('hard-surface contact prevents tunneling, applies drag, and bounces cleanly', () => {
  const earth = CELESTIAL_RIGID_BODIES.earth;
  const pos = { x: earth.radiusM - 500, y: 0, z: 0 };
  const vel = { x: -200, y: 50, z: 0 };
  const tel = resolveSolidRigidBodyContact({
    pos,
    vel,
    bodyPos: { x: 0, y: 0, z: 0 },
    bodyVel: { x: 0, y: 0, z: 0 },
    body: earth,
    colliderRadiusM: 10,
    dt: 0.016,
  });
  assert.ok(pos.x >= earth.radiusM + 10 - 1e-6);
  assert.ok(vel.x > 0, `Expected outward bounce velocity, got ${vel.x}`);
  assert.equal(tel.contactState, 'impact');
  assert.ok(tel.dragAccelMs2 > 0);
});

test('mutual asteroid-asteroid elastic collision conserves total linear momentum', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.5, 0, 0, 0, 0, 0, 1.2, 1.2, 1.2, 1.2);
  // Set velocities heading directly toward one another
  state.vel[0] = 3.0;
  state.vel[3] = -1.5;
  state.active[0] = 1;
  state.active[1] = 1;

  const pBefore = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const hash = createSpatialHashBuffers(2, 4.0, 256);
  const hits = stepAsteroidMutualCollisions({ state, hash, dt: 0.016, restitution: 1.0 });
  assert.equal(hits, 1);
  const pAfter = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  assert.ok(Math.abs(pBefore - pAfter) < 1e-4, `Momentum drift: ${pBefore} vs ${pAfter}`);
  // Separated beyond sum of radii
  assert.ok(state.pos[3] - state.pos[0] >= state.radius[0] + state.radius[1] - 1e-4);
});
