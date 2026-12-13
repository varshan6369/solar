import type * as THREE from 'three';

export type GpuQualityTier = 'high' | 'low-power' | 'fallback';

export const FALLBACK_COOLDOWN_MS = 10_000;
export const FRAME_EMA_TARGET_MS = 17.5;
export const FRAME_P95_TARGET_MS = 20.0;
export const STEP_UP_MAX_P95_MS = 18.0;
export const STEP_UP_MAX_FRAME_MS = 25.0;
export const STEP_DOWN_HIGH_EMA_MS = 23.5;
export const STEP_DOWN_LOW_EMA_MS = 31.0;

export interface FrameBudgetSnapshot {
  // CPU EMA timers do not measure GPU execution (JS regression detection only)
  cpu: {
    atmosphere: number;
    relief: number;
    ibl: number;
    missions: number;
    sync: number;
  };
  frameMs: number;
  frameMsP95: number;
  drawCalls: number;
  triangles: number;
  programs: number;
  gpuFrameMs: number | null;
  tier: GpuQualityTier;
  probeMs: number;
  rendererHint: string;
  cooldownRemainingMs: number;
}

export const frameBudget: FrameBudgetSnapshot = {
  // CPU EMA timers do not measure GPU execution (JS regression detection only)
  cpu: {
    atmosphere: 0,
    relief: 0,
    ibl: 0,
    missions: 0,
    sync: 0,
  },
  frameMs: 16.7,
  frameMsP95: 16.7,
  drawCalls: 0,
  triangles: 0,
  programs: 0,
  gpuFrameMs: null,
  tier: 'high',
  probeMs: 0,
  rendererHint: '',
  cooldownRemainingMs: 0,
};

export interface FrameBudgetMachineState {
  samples: number[];
  maxSamples: number;
  emaMs: number;
  p95Ms: number;
  maxFrameMs: number;
  tier: GpuQualityTier;
  cooldownUntilMs: number;
  slowAccumMs: number;
  fastAccumMs: number;
  stepDownEvents: number;
}

export function isSoftwareRendererHint(rendererHint: string): boolean {
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererHint);
}

export function classifyGpuTierFromProbe(params: {
  probeMs: number;
  rendererHint?: string;
  isMobile?: boolean;
}): GpuQualityTier {
  const hint = params.rendererHint ?? '';
  if (isSoftwareRendererHint(hint)) {
    return 'fallback';
  }
  const probeMs = Number.isFinite(params.probeMs) ? Math.max(0, params.probeMs) : 0;
  // Primary signal: actual micro-render GPU probe duration; hint & mobile act as tie-breakers
  if (probeMs >= 16) {
    return 'fallback';
  }
  if (probeMs >= 5.5 || params.isMobile) {
    return 'low-power';
  }
  return 'high';
}

export function createFrameBudgetMachine(
  initialTier: GpuQualityTier = 'high'
): FrameBudgetMachineState {
  return {
    samples: [],
    maxSamples: 120,
    emaMs: 16.7,
    p95Ms: 16.7,
    maxFrameMs: 16.7,
    tier: initialTier,
    cooldownUntilMs: 0,
    slowAccumMs: 0,
    fastAccumMs: 0,
    stepDownEvents: 0,
  };
}

export function computePercentile95(samples: ReadonlyArray<number>): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[idx];
}

export function recordWallClockSample(
  state: FrameBudgetMachineState,
  deltaMs: number,
  nowMs: number,
  lockedSoftware = false,
  gpuFrameMs?: number | null
): { changed: boolean; prevTier: GpuQualityTier; nextTier: GpuQualityTier; cooldownRemainingMs: number } {
  const clamped = Number.isFinite(deltaMs) ? Math.min(250, Math.max(1, deltaMs)) : 16.7;
  if (state.samples.length >= state.maxSamples) {
    state.samples.shift();
  }
  state.samples.push(clamped);
  const alpha = state.samples.length < 10 ? 0.2 : 0.08;
  state.emaMs = state.samples.length === 1 ? clamped : state.emaMs * (1 - alpha) + clamped * alpha;
  state.p95Ms = computePercentile95(state.samples);
  let maxMs = 0;
  for (let i = 0; i < state.samples.length; i++) {
    if (state.samples[i] > maxMs) maxMs = state.samples[i];
  }
  state.maxFrameMs = maxMs;

  const prevTier = state.tier;
  if (lockedSoftware) {
    state.tier = 'fallback';
    const rem = Math.max(0, state.cooldownUntilMs - nowMs);
    return { changed: prevTier !== state.tier, prevTier, nextTier: state.tier, cooldownRemainingMs: rem };
  }

  // Evaluate step-down vs step-up with 10s hysteresis cooldown lock
  if (state.tier === 'high' && (state.emaMs > STEP_DOWN_HIGH_EMA_MS || state.p95Ms > 28)) {
    state.slowAccumMs += clamped;
    state.fastAccumMs = 0;
    if (state.slowAccumMs >= 650 && state.samples.length >= 16) {
      state.tier = 'low-power';
      state.slowAccumMs = 0;
      state.fastAccumMs = 0;
      state.cooldownUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
      state.stepDownEvents++;
    }
  } else if (state.tier === 'low-power' && (state.emaMs > STEP_DOWN_LOW_EMA_MS || state.p95Ms > 38)) {
    state.slowAccumMs += clamped;
    state.fastAccumMs = 0;
    if (state.slowAccumMs >= 750 && state.samples.length >= 18) {
      state.tier = 'fallback';
      state.slowAccumMs = 0;
      state.fastAccumMs = 0;
      state.cooldownUntilMs = nowMs + FALLBACK_COOLDOWN_MS;
      state.stepDownEvents++;
    }
  } else if (state.tier !== 'high' && nowMs >= state.cooldownUntilMs) {
    state.slowAccumMs = 0;
    const gpuOk = gpuFrameMs == null || !Number.isFinite(gpuFrameMs) || gpuFrameMs < STEP_UP_MAX_P95_MS;
    if (state.p95Ms < STEP_UP_MAX_P95_MS && state.maxFrameMs < STEP_UP_MAX_FRAME_MS && gpuOk) {
      state.fastAccumMs += clamped;
      // Require full 10s of sustained 60 Hz headroom (p95 < 18ms, max < 25ms) after cooldown before stepping up
      if (state.fastAccumMs >= FALLBACK_COOLDOWN_MS) {
        state.tier = state.tier === 'fallback' ? 'low-power' : 'high';
        state.fastAccumMs = 0;
      }
    } else {
      state.fastAccumMs = 0;
    }
  } else {
    state.slowAccumMs = Math.max(0, state.slowAccumMs - clamped * 0.5);
  }

  const cooldownRemainingMs = Math.max(0, state.cooldownUntilMs - nowMs);
  return {
    changed: prevTier !== state.tier,
    prevTier,
    nextTier: state.tier,
    cooldownRemainingMs,
  };
}

export function recordCpuEma(
  key: keyof FrameBudgetSnapshot['cpu'],
  elapsedMs: number
): void {
  const prev = frameBudget.cpu[key];
  frameBudget.cpu[key] = prev === 0 ? elapsedMs : prev * 0.85 + elapsedMs * 0.15;
}

export interface StartupGpuProbeResult {
  probeMs: number;
  rendererHint: string;
  isSoftware: boolean;
  tier: GpuQualityTier;
}

export function runStartupGpuProbe(isMobile = false): StartupGpuProbeResult {
  if (typeof document === 'undefined') {
    return {
      probeMs: 0,
      rendererHint: '',
      isSoftware: false,
      tier: isMobile ? 'low-power' : 'high',
    };
  }
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 64;
    probeCanvas.height = 64;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) {
      return { probeMs: 99, rendererHint: 'none', isSoftware: true, tier: 'fallback' };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererHint = String(gl.getParameter(param) ?? '');
    const isSoftware = isSoftwareRendererHint(rendererHint);

    // Micro-render timing probe (tiny shader-free scissor clear + pixel read sync)
    const t0 = performance.now();
    gl.viewport(0, 0, 64, 64);
    for (let i = 0; i < 4; i++) {
      gl.clearColor(0.02 * i, 0.04, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const probeMs = Math.max(0, performance.now() - t0);
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const tier = classifyGpuTierFromProbe({ probeMs, rendererHint, isMobile });
    frameBudget.probeMs = probeMs;
    frameBudget.rendererHint = rendererHint;
    frameBudget.tier = tier;
    return { probeMs, rendererHint, isSoftware, tier };
  } catch {
    return { probeMs: 99, rendererHint: 'error', isSoftware: true, tier: 'fallback' };
  }
}

export interface GpuTimerProbe {
  readonly supported: boolean;
  beginFrame(): void;
  endFrame(): void;
  pollMs(): number | null;
  dispose(): void;
}

export function createGpuTimerProbe(gl: WebGLRenderingContext | WebGL2RenderingContext | null): GpuTimerProbe {
  if (!gl || typeof (gl as WebGL2RenderingContext).createQuery !== 'function') {
    return {
      supported: false,
      beginFrame() {},
      endFrame() {},
      pollMs: () => null,
      dispose() {},
    };
  }
  const gl2 = gl as WebGL2RenderingContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ext = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as any;
  if (!ext || typeof ext.TIME_ELAPSED_EXT !== 'number') {
    return {
      supported: false,
      beginFrame() {},
      endFrame() {},
      pollMs: () => null,
      dispose() {},
    };
  }

  let activeQuery: WebGLQuery | null = null;
  const pendingQueries: WebGLQuery[] = [];
  let latestMs: number | null = null;

  return {
    supported: true,
    beginFrame() {
      if (activeQuery || pendingQueries.length > 4) return;
      const q = gl2.createQuery();
      if (!q) return;
      activeQuery = q;
      gl2.beginQuery(ext.TIME_ELAPSED_EXT, q);
    },
    endFrame() {
      if (!activeQuery) return;
      gl2.endQuery(ext.TIME_ELAPSED_EXT);
      pendingQueries.push(activeQuery);
      activeQuery = null;
    },
    pollMs() {
      const disjoint = gl2.getParameter(ext.GPU_DISJOINT_EXT);
      if (disjoint) {
        while (pendingQueries.length > 0) {
          const q = pendingQueries.shift();
          if (q) gl2.deleteQuery(q);
        }
        return latestMs;
      }
      while (pendingQueries.length > 0) {
        const q = pendingQueries[0];
        const available = gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE);
        if (!available) break;
        const ns = gl2.getQueryParameter(q, gl2.QUERY_RESULT) as number;
        gl2.deleteQuery(q);
        pendingQueries.shift();
        if (typeof ns === 'number' && Number.isFinite(ns)) {
          latestMs = ns / 1_000_000;
        }
      }
      return latestMs;
    },
    dispose() {
      if (activeQuery) {
        try {
          gl2.endQuery(ext.TIME_ELAPSED_EXT);
        } catch {
          // ignore
        }
        gl2.deleteQuery(activeQuery);
        activeQuery = null;
      }
      while (pendingQueries.length > 0) {
        const q = pendingQueries.shift();
        if (q) gl2.deleteQuery(q);
      }
    },
  };
}

export function syncFrameBudgetSnapshot(
  machine: FrameBudgetMachineState,
  renderer: THREE.WebGLRenderer,
  gpuFrameMs: number | null,
  cooldownRemainingMs: number
): void {
  frameBudget.frameMs = Number(machine.emaMs.toFixed(2));
  frameBudget.frameMsP95 = Number(machine.p95Ms.toFixed(2));
  frameBudget.drawCalls = renderer.info.render.calls;
  frameBudget.triangles = renderer.info.render.triangles;
  frameBudget.programs = renderer.info.programs?.length ?? 0;
  frameBudget.gpuFrameMs = gpuFrameMs !== null ? Number(gpuFrameMs.toFixed(2)) : null;
  frameBudget.tier = machine.tier;
  frameBudget.cooldownRemainingMs = Math.round(cooldownRemainingMs);
  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__HELIOS_FRAME_BUDGET__ = frameBudget;
  }
}
