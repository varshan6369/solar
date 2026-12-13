import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGpuTierFromProbe,
  computePercentile95,
  createFrameBudgetMachine,
  createGpuTimerProbe,
  FALLBACK_COOLDOWN_MS,
  frameBudget,
  FRAME_EMA_TARGET_MS,
  FRAME_P95_TARGET_MS,
  isSoftwareRendererHint,
  recordWallClockSample,
} from './frameBudget';

test('PR2: software GL hints classify strictly as fallback', () => {
  assert.equal(isSoftwareRendererHint('Google SwiftShader'), true);
  assert.equal(isSoftwareRendererHint('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(isSoftwareRendererHint('Apple GPU'), false);
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 1.2, rendererHint: 'SwiftShader', isMobile: false }),
    'fallback'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 2.1, rendererHint: 'Apple GPU', isMobile: false }),
    'high'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 7.5, rendererHint: 'Apple GPU', isMobile: false }),
    'low-power'
  );
  assert.equal(
    classifyGpuTierFromProbe({ probeMs: 19.0, rendererHint: 'Unknown', isMobile: false }),
    'fallback'
  );
});

test('PR2: frameBudget targets and p95 percentile math', () => {
  assert.equal(FRAME_EMA_TARGET_MS, 17.5);
  assert.equal(FRAME_P95_TARGET_MS, 20.0);
  const samples = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(computePercentile95(samples), 95);
  assert.equal(typeof frameBudget.cpu.atmosphere, 'number');
  assert.equal(typeof frameBudget.drawCalls, 'number');
});

test('PR2: fallback step-down enforces 10s cooldown hysteresis before stepping back up', () => {
  const m = createFrameBudgetMachine('high');
  let now = 1000;
  // Feed sustained slow frames (~32ms) until step-down from high -> low-power triggers
  let steppedDown = false;
  for (let i = 0; i < 40; i++) {
    now += 32;
    const res = recordWallClockSample(m, 32, now, false);
    if (res.changed && res.nextTier === 'low-power') {
      steppedDown = true;
      break;
    }
  }
  assert.equal(steppedDown, true);
  assert.equal(m.tier, 'low-power');

  // Feed fast 10ms frames DURING the 10s cooldown lock -> must NOT step back up yet
  const cooldownEnd = m.cooldownUntilMs;
  assert.equal(cooldownEnd - now <= FALLBACK_COOLDOWN_MS && cooldownEnd > now, true);
  while (now + 10 < cooldownEnd) {
    now += 10;
    recordWallClockSample(m, 10, now, false);
    assert.equal(m.tier, 'low-power', 'Must remain locked during 10s cooldown');
  }

  // After cooldown expires + sustained 10s 60 Hz headroom (16.67ms, p95 < 18, max < 25), step-up back to high is allowed
  let steppedBackUp = false;
  for (let i = 0; i < 900; i++) {
    now += 16.67;
    const res = recordWallClockSample(m, 16.67, now, false);
    if (res.changed && res.nextTier === 'high') {
      steppedBackUp = true;
      break;
    }
  }
  assert.equal(steppedBackUp, true);
  assert.equal(m.tier, 'high');
});

test('PR2: 60 Hz step-up resets when a >=25ms spike occurs inside the recovery window', () => {
  const m = createFrameBudgetMachine('low-power');
  m.cooldownUntilMs = 0;
  let now = 5_000;
  for (let i = 0; i < 200; i++) {
    now += 16.67;
    recordWallClockSample(m, 16.67, now, false);
  }
  assert.ok(m.fastAccumMs > 0);
  now += 26;
  recordWallClockSample(m, 26, now, false);
  assert.equal(m.fastAccumMs, 0);
  assert.equal(m.tier, 'low-power');
});

test('PR2: EXT_disjoint_timer_query_webgl2 probe degrades gracefully when null/unsupported', () => {
  const probe = createGpuTimerProbe(null);
  assert.equal(probe.supported, false);
  probe.beginFrame();
  probe.endFrame();
  assert.equal(probe.pollMs(), null);
  probe.dispose();
});
