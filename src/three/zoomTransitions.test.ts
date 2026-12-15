import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  SOLAR_BRIDGE_BOWSHOCK_R,
  SOLAR_BRIDGE_FADE_END,
  SOLAR_BRIDGE_FADE_START,
  SOLAR_BRIDGE_HELIOPAUSE_R,
  SOLAR_BRIDGE_TERMINATION_R,
  SOLAR_TO_NB_SCALE,
  SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD,
} from './solarSkyBridge';
import { computeLogDistanceVelocityScale } from './cameraZoomEasing';
import { computeDynamicCameraFrustum } from './cameraFrustum';
import {
  auToSceneRadius,
  TRUE_AU_SCENE_UNITS,
  sampleOrbitPath,
  sampleCometOrbitPath,
  dateToJulianDate,
} from '../astronomy/ephemeris';
import { COMET_ORDER, PLANET_ORDER } from '../astronomy/planetsData';

test('solar bridge boundaries are strictly ordered and clear the Kuiper Belt outer edge', () => {
  const kuiperOuterTrueUnits = 44.0 * TRUE_AU_SCENE_UNITS;
  assert.ok(
    SOLAR_BRIDGE_TERMINATION_R < SOLAR_BRIDGE_HELIOPAUSE_R,
    'termination shock must sit inside heliopause'
  );
  assert.ok(
    SOLAR_BRIDGE_HELIOPAUSE_R < SOLAR_BRIDGE_BOWSHOCK_R,
    'heliopause must sit inside bow shock'
  );
  assert.ok(
    SOLAR_BRIDGE_FADE_START < SOLAR_BRIDGE_FADE_END,
    'bridge fade start must precede fade end'
  );
  assert.ok(
    kuiperOuterTrueUnits < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    `Kuiper outer edge (${kuiperOuterTrueUnits}) must sit inside handoff (${SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD})`
  );
  assert.ok(
    SOLAR_BRIDGE_FADE_END < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    'bridge fade must finish before handoff'
  );
});

test('bidirectional Solar <-> Neighborhood handoff has clean positive hysteresis', () => {
  const returnUnits = NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD * SOLAR_TO_NB_SCALE;
  assert.ok(
    returnUnits < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
    `return (${returnUnits}) must be strictly below exit (${SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD})`
  );
  const deadband = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD - returnUnits;
  assert.ok(deadband >= 40, `hysteresis deadband (${deadband}) should be >= 40 units`);
});

test('zoom velocity scaling is continuous across all cosmic tier seams and strictly positive', () => {
  const nbEntryLy = SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD / SOLAR_TO_NB_SCALE;

  const vSolarExit = computeLogDistanceVelocityScale(SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD, 'solar');
  const vNbEntry = computeLogDistanceVelocityScale(nbEntryLy, 'neighborhood');
  assert.ok(
    Math.abs(vSolarExit - vNbEntry) < 1e-4,
    `solar exit (${vSolarExit}) != neighborhood entry (${vNbEntry})`
  );

  const vNbExit = computeLogDistanceVelocityScale(2200, 'neighborhood');
  const vMwEntry = computeLogDistanceVelocityScale(44, 'milkyway');
  assert.ok(
    Math.abs(vNbExit - vMwEntry) < 1e-4,
    `neighborhood exit (${vNbExit}) != milkyway entry (${vMwEntry})`
  );

  const vMwExit = computeLogDistanceVelocityScale(540, 'milkyway');
  const vLgEntry = computeLogDistanceVelocityScale(18, 'localgroup');
  assert.ok(
    Math.abs(vMwExit - vLgEntry) < 1e-2,
    `milkyway exit (${vMwExit}) != localgroup entry (${vLgEntry})`
  );

  // Sample across wide distance sweep
  for (const mode of ['solar', 'neighborhood', 'milkyway', 'localgroup', 'virgo', 'cosmicweb'] as const) {
    for (const d of [0.05, 0.5, 1.5, 10, 100, 500, 920, 2200]) {
      const v = computeLogDistanceVelocityScale(d, mode);
      assert.ok(Number.isFinite(v) && v > 0, `invalid velocity scale ${v} for ${mode} @ ${d}`);
    }
  }
});

test('dynamic camera frustum stays finite, positive, and spans outer Solar preview', () => {
  for (const dist of [285, 520, 760, 850, SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD, 1020]) {
    const f = computeDynamicCameraFrustum({
      viewMode: 'solar',
      isWarping: false,
      showNbInSolar: true,
      camDistOrigin: dist,
      solarCamDistSun: dist,
      focusDist: dist,
      nearestSolidDist: Math.max(40, dist - 20),
      hasCloseSelection: false,
    });
    assert.ok(Number.isFinite(f.near) && f.near > 0, `invalid near ${f.near} at ${dist}`);
    assert.ok(Number.isFinite(f.far) && f.far > f.near, `invalid far ${f.far} at ${dist}`);
    if (dist >= 520) {
      assert.ok(f.far >= 40_000, `outer Solar preview far (${f.far}) should reach >= 40,000`);
    }
  }

  // Close-up planet check
  const close = computeDynamicCameraFrustum({
    viewMode: 'solar',
    isWarping: false,
    showNbInSolar: false,
    camDistOrigin: 18,
    solarCamDistSun: 18,
    focusDist: 2.5,
    nearestSolidDist: 1.5,
    hasCloseSelection: true,
  });
  assert.ok(close.near > 0 && close.near < 1 && close.far > 3600);
});

test('orbital radii preserve strict monotonic ordering in both scale modes', () => {
  const milestonesAU = [
    0.387, // Mercury
    0.723, // Venus
    1.0, // Earth
    1.524, // Mars
    2.15, // Main Belt inner
    3.3, // Main Belt outer
    5.204, // Jupiter
    9.582, // Saturn
    19.201, // Uranus
    30.047, // Neptune
    32.5, // Kuiper inner
    44.0, // Kuiper outer
  ];

  // comparison mode
  let prevComp = 0;
  for (const au of milestonesAU) {
    const r = auToSceneRadius(au);
    assert.ok(Number.isFinite(r) && r > prevComp, `comparison radius not increasing at ${au} AU (${r} <= ${prevComp})`);
    prevComp = r;
  }
  assert.ok(prevComp < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);

  // true-1to1 mode
  let prevTrue = 0;
  for (const au of milestonesAU) {
    const r = au * TRUE_AU_SCENE_UNITS;
    assert.ok(Number.isFinite(r) && r > prevTrue, `true-1to1 radius not increasing at ${au} AU (${r} <= ${prevTrue})`);
    prevTrue = r;
  }
  assert.ok(prevTrue < SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);
});

test('orbit path samplers produce finite buffers with exact vertex counts in both scale modes', () => {
  const jd = dateToJulianDate(new Date('2026-06-21T12:00:00Z'));
  const planetSegs = 240;
  const cometSegs = 256;

  for (const scaleMode of ['comparison', 'true-1to1'] as const) {
    for (const pid of PLANET_ORDER) {
      const buf = sampleOrbitPath(pid, jd, planetSegs, scaleMode);
      assert.equal(buf.length, planetSegs * 3, `${pid} (${scaleMode}) vertex count mismatch`);
      for (let i = 0; i < buf.length; i++) {
        assert.ok(Number.isFinite(buf[i]), `non-finite coord in ${pid} (${scaleMode}) at ${i}`);
      }
    }
    for (const cid of COMET_ORDER) {
      const buf = sampleCometOrbitPath(cid, jd, cometSegs, scaleMode);
      assert.equal(buf.length, cometSegs * 3, `${cid} (${scaleMode}) vertex count mismatch`);
      for (let i = 0; i < buf.length; i++) {
        assert.ok(Number.isFinite(buf[i]), `non-finite coord in ${cid} (${scaleMode}) at ${i}`);
      }
    }
  }
});

test('simulationTick never traps Solar zoom below SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD', () => {
  const srcPath = path.resolve(process.cwd(), 'src/three/simulationTick.ts');
  const src = fs.readFileSync(srcPath, 'utf8');

  // Guard against any future literal cap below the handoff threshold
  assert.ok(
    !/controls\.maxDistance\s*=\s*810\b/.test(src),
    'simulationTick.ts must not hardcode controls.maxDistance = 810'
  );
  assert.ok(
    !/curViewMode\s*===\s*'solar'\s*\?\s*810\b/.test(src),
    'simulationTick.ts must not hardcode solar maxZoomDist = 810'
  );
  assert.ok(
    src.includes('SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD * 1.18'),
    'solar zoom ceiling should derive from SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD'
  );
});
