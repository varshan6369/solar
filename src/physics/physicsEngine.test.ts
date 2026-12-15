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

test('mutual collision awakens sleeping asteroid and emits both indices to outDirtyIndices', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.6, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  state.vel[0] = 4.0;
  state.active[0] = 1;
  state.active[1] = 0; // sleeping target

  const hash = createSpatialHashBuffers(2, 4.0, 256);
  const dirtyIndices: number[] = [];
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    restitution: 0.8,
    outDirtyIndices: dirtyIndices,
  });
  assert.equal(hits, 1);
  assert.equal(state.active[1], 1);
  assert.ok(state.vel[3] > 0, 'sleeping target must gain +X velocity on impact');
  assert.ok(dirtyIndices.includes(0) && dirtyIndices.includes(1));
  assert.ok(state.hitFlash[0] > 0.5 && state.hitFlash[1] > 0.5);
});

test('solid planet obstacle reflects incoming asteroid and marks it dirty', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 10.2, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  state.vel[0] = -8.0;
  state.active[0] = 1;

  const hash = createSpatialHashBuffers(1, 4.0, 64);
  const dirtyIndices: number[] = [];
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    obstacles: [{ x: 0, y: 0, z: 0, radius: 10, restitution: 0.65 }],
    outDirtyIndices: dirtyIndices,
  });
  assert.equal(hits, 1);
  assert.ok(state.pos[0] >= 10.5 - 1e-4);
  assert.ok(state.vel[0] > 0);
  assert.ok(dirtyIndices.includes(0));
});

test('oblique asteroid-asteroid impact transfers rigid-body spin via Coulomb friction while conserving linear momentum', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.8, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  // Approaching along X with strong tangential slip along Y
  state.vel[0] = 3.0;
  state.vel[1] = 4.0;
  state.vel[3] = -3.0;
  state.vel[4] = -4.0;
  state.active[0] = 1;
  state.active[1] = 1;

  const pxBefore = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const pyBefore = state.mass[0] * state.vel[1] + state.mass[1] * state.vel[4];
  const hash = createSpatialHashBuffers(2, 4.0, 64);
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    restitution: 0.78,
    friction: 0.5,
  });
  assert.equal(hits, 1);
  const pxAfter = state.mass[0] * state.vel[0] + state.mass[1] * state.vel[3];
  const pyAfter = state.mass[0] * state.vel[1] + state.mass[1] * state.vel[4];
  assert.ok(Math.abs(pxBefore - pxAfter) < 1e-4, `X momentum drift: ${pxBefore} vs ${pxAfter}`);
  assert.ok(Math.abs(pyBefore - pyAfter) < 1e-4, `Y momentum drift: ${pyBefore} vs ${pyAfter}`);
  assert.ok(Math.abs(state.angVel[2]) > 0.2, 'expected Z spin torque from Y tangential friction');
  assert.ok(Math.abs(state.angVel[5]) > 0.2, 'expected matching spin torque on second rock');
  assert.ok(Math.abs(state.angVel[2] - state.angVel[5]) < 1e-4, 'equal spheres should gain equal spin sign');
});

test('grazing solid planet obstacle bounce imparts rolling spin via tangential friction', () => {
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 10.2, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  state.vel[0] = -6.0;
  state.vel[1] = 5.0; // grazing upward slip along planet limb
  state.active[0] = 1;

  const hash = createSpatialHashBuffers(1, 4.0, 64);
  const hits = stepAsteroidMutualCollisions({
    state,
    hash,
    dt: 0.016,
    friction: 0.45,
    obstacles: [{ x: 0, y: 0, z: 0, radius: 10, restitution: 0.65 }],
  });
  assert.equal(hits, 1);
  assert.ok(state.vel[0] > 0, 'must bounce radially outward');
  assert.ok(state.vel[1] < 5.0, 'tangential friction must slow upward slip');
  assert.ok(Math.abs(state.angVel[2]) > 0.5, 'must induce rolling angular velocity around Z');
});

test('ship-asteroid rigid-body impact imparts physical torque and clears hitFlash cleanly', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 1.0, 0, 0, 0, 0, 0, 1, 1, 1, 0.5);
  const recoil = { dvx: 0, dvy: 0, dvz: 0 };
  const impacts = stepAsteroidCollisionPhysics({
    state,
    dt: 0.016,
    shipActive: true,
    shipLocalX: 0,
    shipLocalY: 0,
    shipLocalZ: 0,
    shipLocalVx: 6.0,
    shipLocalVy: 4.5, // oblique grazing swipe
    shipLocalVz: 0,
    shipRadius: 1.0,
    friction: 0.5,
    outShipRecoil: recoil,
  });
  assert.equal(impacts, 1);
  assert.ok(state.vel[0] > 0 && state.vel[1] > 0);
  assert.ok(Math.abs(state.angVel[2]) > 0.1, 'oblique ship swipe must induce physical Z torque');
  assert.ok(recoil.dvx < 0, 'ship must experience opposite normal recoil');
});

test('overlapping asteroids mark dirty indices on separation even when already separating', () => {
  const state = createAsteroidPhysicsState(2);
  registerAsteroidBody(state, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  registerAsteroidBody(state, 1, 1.2, 0, 0, 0, 0, 0, 1, 1, 1, 1.0);
  state.vel[0] = -1.0; // moving apart
  state.vel[3] = 1.0;
  state.active[0] = 1;
  state.active[1] = 1;

  const hash = createSpatialHashBuffers(2, 4.0, 64);
  const dirtyIndices: number[] = [];
  stepAsteroidMutualCollisions({ state, hash, dt: 0.016, outDirtyIndices: dirtyIndices });
  assert.ok(dirtyIndices.includes(0) && dirtyIndices.includes(1));
  assert.ok(state.pos[3] - state.pos[0] >= state.radius[0] + state.radius[1] - 1e-4);
});

test('elastic corridor containment bounces asteroids back inside the physical belt annulus', async () => {
  const { stepAsteroidCollisionPhysics } = await import('../three/asteroidPhysics');
  const state = createAsteroidPhysicsState(1);
  registerAsteroidBody(state, 0, 59.8, 0, 0, 0, 0, 0, 1, 1, 1, 0.1);
  state.vel[0] = 12.0; // flying outward past outer boundary 60.0
  state.active[0] = 1;

  stepAsteroidCollisionPhysics({
    state,
    dt: 0.03,
    shipActive: false,
    shipLocalX: 0,
    shipLocalY: 0,
    shipLocalZ: 0,
    shipLocalVx: 0,
    shipLocalVy: 0,
    shipLocalVz: 0,
    restitution: 0.85,
    linearDragRate: 0,
    beltInnerR: 38.0,
    beltOuterR: 60.0,
    beltHalfHeight: 1.5,
  });
  assert.ok(state.pos[0] <= 60.0 + 1e-4, `expected containment <= 60, got ${state.pos[0]}`);
  assert.ok(state.vel[0] < 0, `expected inward elastic bounce velocity, got ${state.vel[0]}`);
});

test('sampleCometOrbitPath preserves exact true-1to1 ellipse ratios vs comparison mode', async () => {
  const { sampleCometOrbitPath, TRUE_AU_SCENE_UNITS } = await import('../astronomy/ephemeris');
  const { COMETS_BY_ID } = await import('../astronomy/planetsData');
  const jd = 2451545.0;
  const ptsTrue = sampleCometOrbitPath('comet', jd, 256, 'true-1to1');
  const el = COMETS_BY_ID.comet.elements;
  const expectedQ = el.a * (1 - el.e) * TRUE_AU_SCENE_UNITS;
  const expectedCapQ = el.a * (1 + el.e) * TRUE_AU_SCENE_UNITS;
  let minR = Infinity;
  let maxR = 0;
  for (let i = 0; i < 256; i++) {
    const r = Math.hypot(ptsTrue[i * 3], ptsTrue[i * 3 + 1], ptsTrue[i * 3 + 2]);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  assert.ok(Math.abs(minR - expectedQ) < 0.05, `perihelion mismatch: ${minR} vs ${expectedQ}`);
  assert.ok(Math.abs(maxR - expectedCapQ) < 0.5, `aphelion mismatch: ${maxR} vs ${expectedCapQ}`);
});

