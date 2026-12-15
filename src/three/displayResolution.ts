export type ResolutionPreset = 'auto' | '720p' | '1080p' | '1440p' | '4k';

export const RESOLUTION_PRESETS: ReadonlyArray<{ id: ResolutionPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: '720p', label: '720p' },
  { id: '1080p', label: '1080p' },
  { id: '1440p', label: '1440p' },
  { id: '4k', label: '4K' },
];

export const RESOLUTION_STORAGE_KEY = 'helios.resolutionPreset.v1';

export const DESKTOP_720P_MAX_PIXELS = 1280 * 720; // 921,600 px
export const DESKTOP_1080P_MAX_PIXELS = 1920 * 1080; // 2,073,600 px
export const DESKTOP_1440P_MAX_PIXELS = 2560 * 1440; // 3,686,400 px
export const DESKTOP_4K_WIDTH = 3840;
export const DESKTOP_4K_HEIGHT = 2160;
export const DESKTOP_4K_MAX_PIXELS = DESKTOP_4K_WIDTH * DESKTOP_4K_HEIGHT; // 8,294,400 px
export const MOBILE_MAX_DPR = 1.5;
export const DESKTOP_MAX_DPR = 2.0;
export const DESKTOP_4K_SSAA_MAX_DPR = 2.0;

const MOBILE_UA_RE = /iPhone|iPad|iPod|Android|Mobile|Tablet|Silk|Kindle|PlayBook/i;

export interface SystemSpecInfo {
  isMobileDevice: boolean;
  isSoftwareGl: boolean;
  gpuTier: 'high' | 'low-power' | 'fallback';
  maxRenderDim: number;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  saveData?: boolean;
}

export interface FourKSupportResult {
  supported: boolean;
  reason: string;
}

export interface ResolutionStatus {
  width: number;
  height: number;
  pixelRatio: number;
  preset: ResolutionPreset;
}

export interface TargetPixelRatioOptions {
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
  isMobileDevice: boolean;
  isSoftwareGl: boolean;
  gpuTier?: 'high' | 'low-power' | 'fallback';
  /** Hardware WebGL max dimension (min of MAX_TEXTURE_SIZE and MAX_RENDERBUFFER_SIZE). */
  maxRenderDim?: number;
  /** Optional user-selected resolution preset (defaults to 'auto'). */
  resolutionPreset?: ResolutionPreset;
  /** Optional system spec telemetry for gating 4K to capable desktop PCs only. */
  systemSpecs?: Partial<Pick<SystemSpecInfo, 'hardwareConcurrency' | 'deviceMemoryGb' | 'saveData'>>;
}

export interface BloomSizeResult {
  width: number;
  height: number;
}

export interface ShadowMapSpec {
  enabled: boolean;
  mapSize: number;
  bias: number;
  normalBias: number;
  radius: number;
}

/**
 * Strictly identifies phones and tablets (including iPadOS desktop-mode Safari)
 * so 4K rendering targets capable desktop PCs exclusively.
 */
export function detectIsMobileDevice(
  userAgent?: string,
  platform?: string,
  maxTouchPoints?: number
): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const plat =
    platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '');
  const touch =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0);

  if (MOBILE_UA_RE.test(ua)) return true;
  if (plat === 'MacIntel' && touch > 1) return true;
  return false;
}

/**
 * Reads safe, optional hardware capability hints exposed by the browser.
 */
export function readBrowserSystemSpecs(
  isMobileDevice: boolean,
  isSoftwareGl: boolean,
  gpuTier: 'high' | 'low-power' | 'fallback',
  maxRenderDim: number
): SystemSpecInfo {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          deviceMemory?: number;
          connection?: { saveData?: boolean };
        })
      : null;

  return {
    isMobileDevice,
    isSoftwareGl,
    gpuTier,
    maxRenderDim,
    hardwareConcurrency:
      nav && typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
        ? nav.hardwareConcurrency
        : undefined,
    deviceMemoryGb:
      nav && typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0
        ? nav.deviceMemory
        : undefined,
    saveData: Boolean(nav?.connection?.saveData),
  };
}

/**
 * Evaluates whether the current device meets system requirements for 4K rendering.
 * 4K is strictly restricted to desktop PCs with hardware-accelerated WebGL, >= 3840px
 * render limits, Data Saver off, and >= 4 CPU cores / >= 4 GB RAM when reported.
 * Deliberately ignores cold-start gl.readPixels probe latency so real desktop GPUs
 * are never locked out of the 4K button by startup IPC/driver spin-up stalls.
 */
export function evaluateFourKSupport(specs: SystemSpecInfo): FourKSupportResult {
  if (specs.isSoftwareGl) {
    return { supported: false, reason: 'Unavailable on software WebGL' };
  }
  if (specs.isMobileDevice) {
    return { supported: false, reason: 'Desktop PC only' };
  }
  if (specs.saveData) {
    return { supported: false, reason: 'Disabled in Data Saver mode' };
  }
  if (specs.maxRenderDim < DESKTOP_4K_WIDTH) {
    return { supported: false, reason: 'GPU texture limit below 3840px' };
  }
  if (specs.hardwareConcurrency !== undefined && specs.hardwareConcurrency < 4) {
    return { supported: false, reason: 'Requires 4+ CPU cores' };
  }
  if (specs.deviceMemoryGb !== undefined && specs.deviceMemoryGb < 4) {
    return { supported: false, reason: 'Requires 4+ GB system RAM' };
  }
  return { supported: true, reason: '4K ready on this PC (up to 2.0 DPR)' };
}

/**
 * Queries the active WebGL context's safe maximum backing dimension so scaling
 * never exceeds GPU texture or renderbuffer limits.
 */
export function queryMaxWebglRenderDimension(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined
): number {
  if (!gl) return 4096;
  try {
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
    return Math.max(2048, Math.min(maxTex, maxRb));
  } catch {
    return 4096;
  }
}

export function loadResolutionPreset(): ResolutionPreset {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(RESOLUTION_STORAGE_KEY);
    if (raw === 'auto' || raw === '720p' || raw === '1080p' || raw === '1440p' || raw === '4k') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveResolutionPreset(preset: ResolutionPreset): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESOLUTION_STORAGE_KEY, preset);
  } catch {
    // ignore storage errors
  }
}

/**
 * Computes the target WebGL pixel ratio based on device class, hardware specs,
 * user-selected resolution preset, and the strict 2.0 DPR desktop ceiling.
 */
export function computeTargetPixelRatio(opts: TargetPixelRatioOptions): number {
  const {
    cssWidth,
    cssHeight,
    devicePixelRatio,
    isMobileDevice,
    isSoftwareGl,
    gpuTier = 'high',
    maxRenderDim = 4096,
    resolutionPreset = 'auto',
    systemSpecs,
  } = opts;

  if (isSoftwareGl) return 1;

  const safeDpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeW = Math.max(1, Number.isFinite(cssWidth) ? cssWidth : 1920);
  const safeH = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 1080);
  const safeMaxDim = Math.max(1024, Number.isFinite(maxRenderDim) ? maxRenderDim : 4096);
  const area = safeW * safeH;
  const dimCapRatio = safeMaxDim / Math.max(safeW, safeH);

  const fourKCheck = evaluateFourKSupport({
    isMobileDevice,
    isSoftwareGl,
    gpuTier,
    maxRenderDim: safeMaxDim,
    hardwareConcurrency: systemSpecs?.hardwareConcurrency,
    deviceMemoryGb: systemSpecs?.deviceMemoryGb,
    saveData: systemSpecs?.saveData,
  });

  if (isMobileDevice) {
    const mobileCeiling = Math.min(MOBILE_MAX_DPR, dimCapRatio);
    if (resolutionPreset === '720p') {
      return Math.max(0.5, Math.min(mobileCeiling, Math.sqrt(DESKTOP_720P_MAX_PIXELS / area)));
    }
    if (resolutionPreset === '1080p') {
      return Math.max(0.5, Math.min(mobileCeiling, Math.sqrt(DESKTOP_1080P_MAX_PIXELS / area)));
    }
    // Mobile never unlocks 4K; cap cleanly at 1.5x DPR
    return Math.max(0.5, Math.min(safeDpr, mobileCeiling));
  }

  const maxPixelBudget = fourKCheck.supported
    ? DESKTOP_4K_MAX_PIXELS
    : DESKTOP_1440P_MAX_PIXELS;
  const pixelCapRatio = Math.sqrt(maxPixelBudget / area);
  const ceiling = Math.max(0.5, Math.min(DESKTOP_MAX_DPR, pixelCapRatio, dimCapRatio));

  if (resolutionPreset === '720p') {
    return Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_720P_MAX_PIXELS / area)));
  }
  if (resolutionPreset === '1080p') {
    return Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_1080P_MAX_PIXELS / area)));
  }
  if (resolutionPreset === '1440p') {
    return Math.max(0.5, Math.min(ceiling, Math.sqrt(DESKTOP_1440P_MAX_PIXELS / area)));
  }
  if (resolutionPreset === '4k') {
    // Strictly falls back to 1440p ceiling if device fails spec check
    const targetPixels = fourKCheck.supported
      ? DESKTOP_4K_MAX_PIXELS
      : DESKTOP_1440P_MAX_PIXELS;
    return Math.max(0.5, Math.min(ceiling, Math.sqrt(targetPixels / area)));
  }

  // 'auto': supersample up to 4K (max 2.0 DPR) ONLY on spec-eligible high-tier desktop PCs
  if (fourKCheck.supported && gpuTier === 'high') {
    const ssaaTarget = Math.min(DESKTOP_4K_SSAA_MAX_DPR, pixelCapRatio);
    const desired = Math.max(safeDpr, ssaaTarget);
    return Math.max(0.5, Math.min(desired, ceiling));
  }

  // Non-4K or low-power desktop PCs match native DPR within budget without auto-supersampling
  return Math.max(0.5, Math.min(safeDpr, ceiling));
}

/**
 * Computes half-resolution HDR bloom buffer dimensions scaled for 4K desktop PCs
 * (up to 1920x1080) while keeping mobile (1280x720) and fallback tiers lightweight.
 */
export function computeBloomBufferSize(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
  isMobileDevice: boolean,
  adaptiveTier = 0
): BloomSizeResult {
  const safeW = Math.max(1, Number.isFinite(cssWidth) ? cssWidth : 1);
  const safeH = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 1);
  const safePr = Math.max(0.5, Number.isFinite(pixelRatio) ? pixelRatio : 1);

  if (adaptiveTier >= 2) {
    return {
      width: Math.min(576, Math.max(1, Math.floor(safeW * 0.45))),
      height: Math.min(324, Math.max(1, Math.floor(safeH * 0.45))),
    };
  }
  if (adaptiveTier === 1) {
    return {
      width: Math.min(720, Math.max(1, Math.floor(safeW * 0.5))),
      height: Math.min(405, Math.max(1, Math.floor(safeH * 0.5))),
    };
  }

  const physW = safeW * safePr;
  const physH = safeH * safePr;
  const maxW = isMobileDevice ? 1280 : 1920;
  const maxH = isMobileDevice ? 720 : 1080;

  return {
    width: Math.min(maxW, Math.max(1, Math.floor(physW * 0.5))),
    height: Math.min(maxH, Math.max(1, Math.floor(physH * 0.5))),
  };
}

/**
 * Computes shadow map resolution and PCFSoft bias parameters tuned for 4K desktop PCs
 * (crisp 2048px shadows with tight bias) while keeping mobile / lower presets (1024px)
 * and fallback tiers within strict frame budget.
 */
export function computeShadowMapSpec(
  isMobileDevice: boolean,
  isSoftwareGl: boolean,
  gpuTier: 'high' | 'low-power' | 'fallback' = 'high',
  resolutionPreset: ResolutionPreset = 'auto'
): ShadowMapSpec {
  if (isSoftwareGl || gpuTier === 'fallback') {
    return { enabled: false, mapSize: 0, bias: -0.0008, normalBias: 0.03, radius: 1.0 };
  }
  const explicitDesktop4K = !isMobileDevice && resolutionPreset === '4k';
  const highResShadow =
    !isMobileDevice &&
    resolutionPreset !== '720p' &&
    (gpuTier === 'high' || explicitDesktop4K);
  if (highResShadow) {
    return { enabled: true, mapSize: 2048, bias: -0.00035, normalBias: 0.018, radius: 2.2 };
  }
  return {
    enabled: gpuTier === 'high',
    mapSize: 1024,
    bias: -0.0006,
    normalBias: 0.028,
    radius: 1.6,
  };
}
