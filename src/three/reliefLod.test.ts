import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFrequencySplit,
  decodePackedRg8Height,
  encodePackedRg8Height,
  estimateBodyReliefVram,
  evaluateReliefLodHysteresis,
  isWithinNewReliefVramCap,
  MAX_NEW_RELIEF_VRAM_BYTES,
  PLANETARY_DEM_SPECS,
  selectSafeHeightUploadFormat,
} from './reliefLod';

test('PR4: 11R/13R world-space LOD hysteresis prevents oscillation', () => {
  const R = 1.6;
  // Far away -> false
  assert.equal(evaluateReliefLodHysteresis(25, R, false), false);
  // Inside [11R, 13R) = [17.6, 20.8) while inactive -> stay false
  assert.equal(evaluateReliefLodHysteresis(19.0, R, false), false);
  // Below 11R -> activate
  assert.equal(evaluateReliefLodHysteresis(17.5, R, false), true);
  // Back inside [11R, 13R) while active -> stay true
  assert.equal(evaluateReliefLodHysteresis(19.5, R, true), true);
  // At/above 13R -> deactivate
  assert.equal(evaluateReliefLodHysteresis(20.8, R, true), false);
  // Disabled under coarse fallback -> always false
  assert.equal(evaluateReliefLodHysteresis(2.0, R, true, false), false);
});

test('PR4: RG8 packed 16-bit encode/decode round-trip and Safari-safe format selection', () => {
  assert.equal(selectSafeHeightUploadFormat(false), 'RG8_PACKED');
  assert.equal(selectSafeHeightUploadFormat(true, true), 'RG8_PACKED');
  assert.equal(selectSafeHeightUploadFormat(true, false), 'R16F');

  for (const val of [0, 0.1234, 0.5, 0.8765, 1]) {
    const [hi, lo] = encodePackedRg8Height(val);
    const decoded = decodePackedRg8Height(hi, lo);
    assert.ok(Math.abs(decoded - val) < 1 / 65535 + 1e-6);
  }
});

test('PR4: 18-texel frequency split, VRAM accounting <= 40MB cap, and Mars ~0.9% / Moon ~1.1% ratios', () => {
  const split = computeFrequencySplit(2048);
  assert.equal(split.splitTexels, 18);
  assert.equal(split.meshSegsW, 224);
  assert.equal(split.meshSegsH, 112);

  const vram = estimateBodyReliefVram(2048, 1024, 'RGBA8');
  assert.ok(vram.heightBytes === 2048 * 1024 * 2);
  assert.ok(vram.newReliefBytes > vram.heightBytes + 1024 * 1024, 'Must count Sobel + height');
  assert.ok(vram.totalWithAlbedoBytes > vram.newReliefBytes + 10 * 1024 * 1024, 'Must count albedo too');
  assert.equal(isWithinNewReliefVramCap(2, 'RGBA8'), true);
  assert.ok(2 * vram.newReliefBytes <= MAX_NEW_RELIEF_VRAM_BYTES);

  // Mars ~0.9%, Moon ~1.1%
  assert.ok(Math.abs(PLANETARY_DEM_SPECS.mars.reliefRatio - 0.00867) < 0.001);
  assert.ok(Math.abs(PLANETARY_DEM_SPECS.moon.reliefRatio - 0.01145) < 0.001);
});
