import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeBloomBufferSize,
  computeShadowMapSpec,
  computeTargetPixelRatio,
  DESKTOP_720P_MAX_PIXELS,
  DESKTOP_1080P_MAX_PIXELS,
  DESKTOP_1440P_MAX_PIXELS,
  DESKTOP_4K_MAX_PIXELS,
  DESKTOP_MAX_DPR,
  detectIsMobileDevice,
  evaluateFourKSupport,
  MOBILE_MAX_DPR,
} from './displayResolution';

test('detectIsMobileDevice excludes desktop PCs and catches phones, tablets, and iPadOS desktop mode', () => {
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0), false);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64', 0), false);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 'MacIntel', 0), false);

  assert.equal(detectIsMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 'iPhone', 5), true);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5), true);
  assert.equal(detectIsMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true);
});

test('software WebGL always stays at 1.0 and mobile devices stay capped at 1.5x', () => {
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 2,
      isMobileDevice: false,
      isSoftwareGl: true,
      gpuTier: 'high',
      maxRenderDim: 8192,
    }),
    1
  );

  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 390,
      cssHeight: 844,
      devicePixelRatio: 3,
      isMobileDevice: true,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 4096,
    }),
    MOBILE_MAX_DPR
  );
});

test('desktop PCs with high-tier GPUs scale up to 2.0 DPR and stay within 4K pixel budget', () => {
  assert.equal(DESKTOP_MAX_DPR, 2.0);
  const cases = [
    { w: 1920, h: 1080, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 2560, h: 1440, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 3840, h: 2160, dpr: 1, expectedW: 3840, expectedH: 2160 },
    { w: 2560, h: 1440, dpr: 1.5, expectedW: 3840, expectedH: 2160 },
    { w: 1920, h: 1080, dpr: 2, expectedW: 3840, expectedH: 2160 },
    { w: 1536, h: 864, dpr: 2.5, expectedW: 3072, expectedH: 1728 },
  ];

  for (const c of cases) {
    const pr = computeTargetPixelRatio({
      cssWidth: c.w,
      cssHeight: c.h,
      devicePixelRatio: c.dpr,
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
    });
    assert.ok(pr <= 2.0, `${c.w}x${c.h}@${c.dpr}: DPR ${pr} exceeded 2.0 cap`);
    assert.ok(Math.abs(c.w * pr - c.expectedW) <= 2, `${c.w}x${c.h}@${c.dpr}: got width ${c.w * pr}`);
    assert.ok(Math.abs(c.h * pr - c.expectedH) <= 2, `${c.w}x${c.h}@${c.dpr}: got height ${c.h * pr}`);
  }

  // 5K Retina Mac/PC monitor stays clamped within 4K physical pixel budget
  const pr5k = computeTargetPixelRatio({
    cssWidth: 2560,
    cssHeight: 1440,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 16384,
  });
  assert.ok(2560 * pr5k * (1440 * pr5k) <= DESKTOP_4K_MAX_PIXELS + 100);

  // Respects lower hardware MAX_RENDERBUFFER_SIZE limit
  const prLimited = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 2048,
  });
  assert.ok(1920 * prLimited <= 2048 + 0.01);
});

test('low-power desktop PCs do not force supersampling above native DPR', () => {
  assert.equal(
    computeTargetPixelRatio({
      cssWidth: 1920,
      cssHeight: 1080,
      devicePixelRatio: 1,
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'low-power',
      maxRenderDim: 8192,
    }),
    1
  );
});

test('bloom buffer scales up to 1080p on 4K desktop PCs while staying lightweight on mobile and fallback tiers', () => {
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 2, false, 0), { width: 1920, height: 1080 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 2, true, 0), { width: 1280, height: 720 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 1, false, 1), { width: 720, height: 405 });
  assert.deepEqual(computeBloomBufferSize(1920, 1080, 0.85, false, 2), { width: 576, height: 324 });
});

test('shadow map precision upgrades to 2048px on high-end desktop PCs and scales down cleanly on mobile and fallback', () => {
  const desktopHigh = computeShadowMapSpec(false, false, 'high');
  assert.equal(desktopHigh.enabled, true);
  assert.equal(desktopHigh.mapSize, 2048);
  assert.ok(Math.abs(desktopHigh.bias) < 0.0005);
  assert.ok(desktopHigh.normalBias < 0.025);

  const mobileHigh = computeShadowMapSpec(true, false, 'high');
  assert.equal(mobileHigh.enabled, true);
  assert.equal(mobileHigh.mapSize, 1024);

  const lowPower = computeShadowMapSpec(false, false, 'low-power');
  assert.equal(lowPower.enabled, false);

  const swGl = computeShadowMapSpec(false, true, 'high');
  assert.equal(swGl.enabled, false);
  assert.equal(swGl.mapSize, 0);

  const preset720p = computeShadowMapSpec(false, false, 'high', '720p');
  assert.equal(preset720p.enabled, true);
  assert.equal(preset720p.mapSize, 1024);

  const preset4k = computeShadowMapSpec(false, false, 'high', '4k');
  assert.equal(preset4k.enabled, true);
  assert.equal(preset4k.mapSize, 2048);
});

test('evaluateFourKSupport strictly restricts 4K to capable desktop PCs', () => {
  const eligible = evaluateFourKSupport({
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
    saveData: false,
  });
  assert.equal(eligible.supported, true);

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 2,
    }).supported,
    false
  );

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 2,
      deviceMemoryGb: 16,
    }).supported,
    false
  );

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
      saveData: true,
    }).supported,
    false
  );

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 2048,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    }).supported,
    false
  );

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: true,
      isSoftwareGl: false,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    }).supported,
    false
  );

  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: true,
      gpuTier: 'high',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    }).supported,
    false
  );

  // Real desktop hardware GPU with noisy cold-start 'low-power' probe still unlocks 4K button
  assert.equal(
    evaluateFourKSupport({
      isMobileDevice: false,
      isSoftwareGl: false,
      gpuTier: 'low-power',
      maxRenderDim: 8192,
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
    }).supported,
    true
  );
});

test('resolutionPreset scales accurately on eligible PCs and clamps 4K on low-spec PCs', () => {
  const highSpecs = { hardwareConcurrency: 12, deviceMemoryGb: 16, saveData: false };
  const lowSpecs = { hardwareConcurrency: 2, deviceMemoryGb: 2, saveData: false };

  const pr720 = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '720p',
    systemSpecs: highSpecs,
  });
  assert.ok(1920 * pr720 * (1080 * pr720) <= DESKTOP_720P_MAX_PIXELS + 100);

  const pr1080 = computeTargetPixelRatio({
    cssWidth: 2560,
    cssHeight: 1440,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '1080p',
    systemSpecs: highSpecs,
  });
  assert.ok(Math.abs(2560 * pr1080 * (1440 * pr1080) - DESKTOP_1080P_MAX_PIXELS) < 5000);

  const pr1440 = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '1440p',
    systemSpecs: highSpecs,
  });
  assert.ok(Math.abs(1920 * pr1440 * (1080 * pr1440) - DESKTOP_1440P_MAX_PIXELS) < 5000);

  const pr4k = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.equal(pr4k, 2.0);
  assert.ok(1920 * pr4k * (1080 * pr4k) <= DESKTOP_4K_MAX_PIXELS + 100);

  // Forced '4k' on low-spec PC clamps down to 1440p ceiling
  const pr4kLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 2,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: lowSpecs,
  });
  assert.ok(1920 * pr4kLow * (1080 * pr4kLow) <= DESKTOP_1440P_MAX_PIXELS + 100);
  assert.ok(pr4kLow < 2.0);

  // 'auto' on low-spec PC does not supersample above native DPR
  const prAutoLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'high',
    maxRenderDim: 8192,
    resolutionPreset: 'auto',
    systemSpecs: lowSpecs,
  });
  assert.equal(prAutoLow, 1);

  // Explicit '4k' on desktop PC with noisy 'low-power' probe still reaches 4K at 2.0 DPR
  const pr4kProbeLow = computeTargetPixelRatio({
    cssWidth: 1920,
    cssHeight: 1080,
    devicePixelRatio: 1,
    isMobileDevice: false,
    isSoftwareGl: false,
    gpuTier: 'low-power',
    maxRenderDim: 8192,
    resolutionPreset: '4k',
    systemSpecs: highSpecs,
  });
  assert.equal(pr4kProbeLow, 2.0);
  const shadow4kProbeLow = computeShadowMapSpec(false, false, 'low-power', '4k');
  assert.equal(shadow4kProbeLow.enabled, true);
  assert.equal(shadow4kProbeLow.mapSize, 2048);
});
