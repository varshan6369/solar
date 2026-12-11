import type { RoomPosePayload } from './roomClient';

export const FIRESTORE_ERROR_THROTTLE_MS = 10_000;
export const FIRESTORE_HEARTBEAT_MS = 10_000;
export const FIRESTORE_PEER_STALE_MS = 30_000;
export const POSE_POSITION_THRESHOLD_UNITS = 0.05;
export const POSE_ORIENTATION_THRESHOLD_RAD = 0.015;

export function isPeerStale(lastSeenAt: number, nowMs = Date.now()): boolean {
  return nowMs - lastSeenAt > FIRESTORE_PEER_STALE_MS;
}

function normalizedForward(
  pos: [number, number, number] | null | undefined,
  target: [number, number, number] | null | undefined
): [number, number, number] | null {
  if (!pos || !target) return null;
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const len = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(len) || len < 1e-5) return null;
  return [dx / len, dy / len, dz / len];
}

export function hasSignificantPoseChange(
  prev: RoomPosePayload | null,
  next: RoomPosePayload,
  posThreshold = POSE_POSITION_THRESHOLD_UNITS,
  angleThresholdRad = POSE_ORIENTATION_THRESHOLD_RAD
): boolean {
  if (!prev) return true;
  if (
    prev.tier !== next.tier ||
    prev.targetLabel !== next.targetLabel ||
    prev.exoplanetName !== next.exoplanetName ||
    prev.exoplanetMode !== next.exoplanetMode ||
    Boolean(prev.shipActive) !== Boolean(next.shipActive) ||
    (prev.shipHull ?? 'interceptor') !== (next.shipHull ?? 'interceptor') ||
    Boolean(prev.shipBoosting) !== Boolean(next.shipBoosting)
  ) {
    return true;
  }

  const pA = prev.cameraPos;
  const pB = next.cameraPos;
  if (Boolean(pA) !== Boolean(pB)) return true;
  if (pA && pB) {
    const posDist = Math.hypot(pB[0] - pA[0], pB[1] - pA[1], pB[2] - pA[2]);
    if (posDist >= posThreshold) return true;
  }

  const tA = prev.cameraTarget;
  const tB = next.cameraTarget;
  if (Boolean(tA) !== Boolean(tB)) return true;
  if (tA && tB) {
    const fA = normalizedForward(pA, tA);
    const fB = normalizedForward(pB, tB);
    if (fA && fB) {
      const dot = Math.max(-1, Math.min(1, fA[0] * fB[0] + fA[1] * fB[1] + fA[2] * fB[2]));
      if (Math.acos(dot) >= angleThresholdRad) return true;
    } else {
      const targetDist = Math.hypot(tB[0] - tA[0], tB[1] - tA[1], tB[2] - tA[2]);
      if (targetDist >= posThreshold) return true;
    }
  }

  return false;
}

export function createPoseQuotaScheduler(ops: {
  poseThrottleMs: number;
  heartbeatMs: number;
  nowFn?: () => number;
  onWritePose: (pose: RoomPosePayload, now: number) => void;
  onWriteHeartbeat: (now: number) => void;
}) {
  const nowFn = ops.nowFn ?? (() => Date.now());
  let lastCommittedPose: RoomPosePayload | null = null;
  let lastWriteAt = -Infinity;

  return {
    setInitialPose(pose: RoomPosePayload, now = nowFn()): void {
      lastCommittedPose = pose;
      lastWriteAt = now;
    },
    trySendPose(pose: RoomPosePayload, force = false): 'written' | 'skipped_idle' | 'throttled' {
      if (!force && !hasSignificantPoseChange(lastCommittedPose, pose)) {
        return 'skipped_idle';
      }
      const now = nowFn();
      if (!force && now - lastWriteAt < ops.poseThrottleMs) {
        return 'throttled';
      }
      lastCommittedPose = pose;
      lastWriteAt = now;
      ops.onWritePose(pose, now);
      return 'written';
    },
    tickHeartbeat(): boolean {
      const now = nowFn();
      if (now - lastWriteAt < ops.heartbeatMs - 1500) {
        return false;
      }
      lastWriteAt = now;
      ops.onWriteHeartbeat(now);
      return true;
    },
  };
}

export async function ensurePeerDocOnVisibilityReturn(ops: {
  visibilityState: string;
  peerExists: () => Promise<boolean>;
  recreatePeerDoc: () => Promise<void>;
  touchHeartbeat: () => Promise<void>;
}): Promise<'recreated' | 'refreshed' | 'ignored'> {
  if (ops.visibilityState !== 'visible') {
    return 'ignored';
  }
  const exists = await ops.peerExists();
  if (!exists) {
    await ops.recreatePeerDoc();
    return 'recreated';
  }
  await ops.touchHeartbeat();
  return 'refreshed';
}

export function mapFirestoreErrorMessage(err: unknown, contextLabel: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = `${code} ${msg}`.toLowerCase();

  if (lower.includes('resource-exhausted') || lower.includes('quota exceeded')) {
    return `${contextLabel}: Firestore daily quota reached. Usage resets at midnight Pacific.`;
  }
  if (lower.includes('permission-denied') || lower.includes('permission')) {
    return `${contextLabel}: Permission denied. Check Firestore rules or your sign-in session.`;
  }
  if (lower.includes('unavailable') || lower.includes('client is offline') || lower.includes('network')) {
    return `${contextLabel}: Firestore service temporarily unavailable. Check your connection and retry.`;
  }
  return `${contextLabel}: ${msg}`;
}

export function createThrottledErrorReporter(
  onAlert: (message: string) => void,
  throttleMs = FIRESTORE_ERROR_THROTTLE_MS,
  nowFn: () => number = () => Date.now()
): { report: (err: unknown, contextLabel: string) => boolean; reset: () => void } {
  let lastAlertAt = -Infinity;
  return {
    report(err: unknown, contextLabel: string): boolean {
      const now = nowFn();
      if (now - lastAlertAt < throttleMs) {
        return false;
      }
      lastAlertAt = now;
      onAlert(mapFirestoreErrorMessage(err, contextLabel));
      return true;
    },
    reset(): void {
      lastAlertAt = -Infinity;
    },
  };
}

export const PASSCODE_MAX_LENGTH = 32;

export function sanitizePasscode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, PASSCODE_MAX_LENGTH);
}

export function createPasscodeSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashRoomPasscode(salt: string, passcode: string): Promise<string> {
  const cleanSalt = sanitizePasscode(salt) || salt.trim();
  const cleanPass = sanitizePasscode(passcode);
  const input = `${cleanSalt}:${cleanPass}`;
  const data = new TextEncoder().encode(input);
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto subtle SHA-256 is unavailable in this environment.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPasscodeLock(
  salt: string,
  expectedHash: string,
  candidatePasscode: string | null | undefined
): Promise<'allow' | 'missing_passcode' | 'wrong_passcode'> {
  const clean = sanitizePasscode(candidatePasscode);
  if (!clean) return 'missing_passcode';
  const candidateHash = await hashRoomPasscode(salt, clean);
  return candidateHash === expectedHash ? 'allow' : 'wrong_passcode';
}

