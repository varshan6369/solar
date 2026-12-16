import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatShipPhysicalSpeed, UNIVERSE_TIERS, getTierMeta } from './playerSpaceship';
import { AU_METERS } from '../astronomy/floatingOrigin';
import { TRUE_AU_SCENE_UNITS } from '../astronomy/ephemeris';

const C_KM_S = 299792.458;

test('solar tier uses the authoritative AU/scene-unit conversion', () => {
  const expectedC = (AU_METERS / 1000 / TRUE_AU_SCENE_UNITS) / C_KM_S; // 27.7225
  const label = formatShipPhysicalSpeed('solar', 1);
  assert.ok(label.endsWith('c'), `expected relativistic label, got ${label}`);
  assert.ok(Math.abs(parseFloat(label) - expectedC) < 0.05,
    `${label} should be ≈${expectedC.toFixed(1)} c`);
});

test('regression guard: legacy 14000 factor never returns', () => {
  assert.ok(!formatShipPhysicalSpeed('solar', 1).includes('14,000'));
});

test('zero and negative speeds clamp', () => {
  assert.equal(formatShipPhysicalSpeed('solar', 0), '0 km/s');
  assert.equal(formatShipPhysicalSpeed('solar', -5), '0 km/s');
});

test('neighborhood tier: 1 scene unit = 1 light-year', () => {
  assert.equal(formatShipPhysicalSpeed('neighborhood', 1), '1.00 ly/s');
});

test('tier table integrity', () => {
  assert.equal(UNIVERSE_TIERS.length, 8);
  assert.deepEqual(UNIVERSE_TIERS.map(t => t.index), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(new Set(UNIVERSE_TIERS.map(t => t.id)).size, 8);
});

test('exotic stages resolve to index 0 with named labels', () => {
  for (const id of ['pulsar', 'neutron-star', 'stephenson-218', 'ton618'] as const) {
    assert.equal(getTierMeta(id).index, 0);
    assert.ok(getTierMeta(id).name.length > 0);
  }
});
