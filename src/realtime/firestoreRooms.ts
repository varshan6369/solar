import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_LASER_STATE,
  DEFAULT_PLANETARIUM_STATE,
  makeEventId,
  type PlanetariumLaserState,
  type PlanetariumSyncState,
  type RoomChatMessage,
  type RoomPeer,
  type RoomPosePayload,
  type RoomSnapshot,
  type RoomWaypoint,
} from './roomClient';
import {
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isPeerStale,
  mapFirestoreErrorMessage,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  sanitizePasscode,
  verifyPasscodeLock,
} from './firestoreSyncUtils';

export {
  createPasscodeSalt,
  createPoseQuotaScheduler,
  createThrottledErrorReporter,
  ensurePeerDocOnVisibilityReturn,
  FIRESTORE_ERROR_THROTTLE_MS,
  FIRESTORE_HEARTBEAT_MS,
  FIRESTORE_PEER_STALE_MS,
  hashRoomPasscode,
  hasSignificantPoseChange,
  isPeerStale,
  mapFirestoreErrorMessage,
  POSE_ORIENTATION_THRESHOLD_RAD,
  POSE_POSITION_THRESHOLD_UNITS,
  sanitizePasscode,
  verifyPasscodeLock,
};

const PEER_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#34d399',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#facc15',
  '#60a5fa',
] as const;

const VALID_HULLS = new Set(['interceptor', 'iss', 'jwst', 'juno', 'voyager1']);
export const FIRESTORE_POSE_THROTTLE_MS = 1000;
export const FIRESTORE_LASER_THROTTLE_MS = 250;

export function pickPeerColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

function sanitizeVec3(raw: [number, number, number] | null | undefined): [number, number, number] | null {
  if (!raw || raw.length !== 3) return null;
  const a = Number(raw[0]);
  const b = Number(raw[1]);
  const c = Number(raw[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
  return [
    Math.round(a * 100) / 100,
    Math.round(b * 100) / 100,
    Math.round(c * 100) / 100,
  ];
}

export function posesEquivalent(a: RoomPosePayload | null, b: RoomPosePayload): boolean {
  return !hasSignificantPoseChange(a, b);
}

function sanitizeHull(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return VALID_HULLS.has(s) ? s : 'interceptor';
}

function toFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

export function mapFirestorePeerDoc(
  id: string,
  data: Record<string, unknown>,
  nowMs = Date.now()
): (RoomPeer & { lastSeenAt: number }) | null {
  const lastSeenAt = toFiniteNumber(data.lastSeenAt) ?? toFiniteNumber(data.joinedAt) ?? 0;
  if (isPeerStale(lastSeenAt, nowMs)) {
    return null;
  }
  const cx = toFiniteNumber(data.camX);
  const cy = toFiniteNumber(data.camY);
  const cz = toFiniteNumber(data.camZ);
  const tx = toFiniteNumber(data.targetX);
  const ty = toFiniteNumber(data.targetY);
  const tz = toFiniteNumber(data.targetZ);
  const exoName = typeof data.exoplanetName === 'string' && data.exoplanetName.trim() ? data.exoplanetName : null;
  const exoMode =
    exoName && (data.exoplanetMode === 'orbit' || data.exoplanetMode === 'surface')
      ? data.exoplanetMode
      : null;

  return {
    id,
    callsign: sanitizeText(data.callsign, 24) || 'Explorer',
    color: sanitizeText(data.color, 16) || pickPeerColor(id),
    tier: sanitizeText(data.tier, 32) || 'solar',
    targetLabel: sanitizeText(data.targetLabel, 64) || 'Solar System',
    exoplanetName: exoName,
    exoplanetMode: exoMode,
    cameraPos: cx !== null && cy !== null && cz !== null ? [cx, cy, cz] : null,
    cameraTarget: tx !== null && ty !== null && tz !== null ? [tx, ty, tz] : null,
    shipActive: Boolean(data.shipActive),
    shipHull: sanitizeHull(data.shipHull),
    shipBoosting: Boolean(data.shipBoosting),
    joinedAt: toFiniteNumber(data.joinedAt) ?? nowMs,
    lastSeenAt,
  };
}

function formatFriendlyFirestoreError(err: unknown, contextLabel: string): string {
  return mapFirestoreErrorMessage(err, contextLabel);
}

export interface FirestoreRoomCallbacks {
  onPatch: (patch: Partial<RoomSnapshot>) => void;
  getCallsign: () => string;
}

export class FirestoreRoomSession {
  private roomCode: string;
  private uid: string;
  private callsign: string;
  private color: string;
  private passcode: string;
  private joinHash: string | null = null;
  private isPasscodeProtected = false;
  private callbacks: FirestoreRoomCallbacks;

  private unsubs: Unsubscribe[] = [];
  private heartbeatTimer: number | null = null;
  private poseFlushTimer: number | null = null;
  private staleHostCheckTimer: number | null = null;
  private closed = false;
  private connected = false;
  private hasJoinedMemberDoc = false;
  private joinedAt = Date.now();

  private hostUid = '';
  private rawLeaderId: string | null = null;
  private rawPeers: (RoomPeer & { lastSeenAt: number })[] = [];
  private lastPoseSentAt = 0;
  private lastCommittedPose: RoomPosePayload | null = null;
  private pendingPose: RoomPosePayload | null = null;
  private lastLaserSentAt = 0;
  private pageHideHandler: (() => void) | null = null;
  private visibilityChangeHandler: (() => void) | null = null;
  private hasSurfacedError = false;
  private errorReporter = createThrottledErrorReporter((message) => {
    this.hasSurfacedError = true;
    this.callbacks.onPatch({ error: message });
  });

  constructor(
    roomCode: string,
    uid: string,
    callsign: string,
    callbacks: FirestoreRoomCallbacks,
    passcode?: string
  ) {
    this.roomCode = roomCode;
    this.uid = uid;
    this.color = pickPeerColor(uid);
    this.callsign = sanitizeText(callsign, 24) || 'Explorer';
    this.passcode = sanitizePasscode(passcode);
    this.callbacks = callbacks;
  }

  private logFirestoreFailure(error: unknown, operationType: OperationType, path: string): void {
    try {
      handleFirestoreError(error, operationType, path);
    } catch {
      // Structured JSON already emitted to console by handleFirestoreError
    }
  }

  private reportSyncError(
    error: unknown,
    operationType: OperationType,
    path: string,
    contextLabel: string
  ): void {
    this.logFirestoreFailure(error, operationType, path);
    if (!this.closed) {
      this.errorReporter.report(error, contextLabel);
    }
  }

  private clearSurfaceError(): void {
    if (this.hasSurfacedError && !this.closed) {
      this.hasSurfacedError = false;
      this.callbacks.onPatch({ error: null });
    }
  }

  async start(initialPose?: RoomPosePayload | null): Promise<void> {
    if (this.closed) return;
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);

    this.callbacks.onPatch({
      status: 'connecting',
      transport: 'firestore',
      diagnostic: 'serverless_firestore',
      error: null,
      passcodeRequired: false,
      roomCode: this.roomCode,
      selfId: this.uid,
    });

    try {
      const existingRoom = await getDoc(roomRef);
      const now = Date.now();

      if (!existingRoom.exists()) {
        const roomPayload: Record<string, unknown> = {
          roomCode: this.roomCode,
          hostUid: this.uid,
          leaderPeerId: 'none',
          presenterLocked: false,
          laserActive: false,
          updatedAt: now,
        };
        if (this.passcode) {
          const salt = createPasscodeSalt();
          const hash = await hashRoomPasscode(salt, this.passcode);
          this.isPasscodeProtected = true;
          this.joinHash = hash;
          roomPayload.passcodeProtected = true;
          roomPayload.passcodeSalt = salt;
          await setDoc(roomRef, roomPayload);
          const lockRef = doc(db, 'rooms', this.roomCode, 'lock', 'config');
          await setDoc(lockRef, { passcodeHash: hash, updatedAt: now });
        } else {
          this.isPasscodeProtected = false;
          this.joinHash = null;
          roomPayload.passcodeProtected = false;
          await setDoc(roomRef, roomPayload);
        }
        this.hostUid = this.uid;
      } else {
        const d = existingRoom.data() as Record<string, unknown>;
        this.hostUid = typeof d.hostUid === 'string' ? d.hostUid : this.uid;
        this.isPasscodeProtected = Boolean(d.passcodeProtected);
        const salt = typeof d.passcodeSalt === 'string' ? d.passcodeSalt : '';

        if (this.isPasscodeProtected) {
          if (!this.passcode) {
            this.callbacks.onPatch({
              status: 'disconnected',
              passcodeProtected: true,
              passcodeRequired: true,
              roomCode: this.roomCode,
              error: 'This room requires a casual passcode to join.',
            });
            return;
          }
          if (!salt) {
            this.callbacks.onPatch({
              status: 'error',
              passcodeProtected: true,
              passcodeRequired: true,
              roomCode: this.roomCode,
              error: 'Room passcode metadata is incomplete. Ask the host for a fresh room link.',
            });
            return;
          }
          this.joinHash = await hashRoomPasscode(salt, this.passcode);
        } else {
          this.joinHash = null;
        }
      }

      if (this.closed) return;

      this.joinedAt = now;
      const startPose: RoomPosePayload = initialPose ?? {
        tier: 'solar',
        targetLabel: 'Solar System',
        exoplanetName: null,
        exoplanetMode: null,
        cameraPos: null,
        cameraTarget: null,
        shipActive: false,
        shipHull: 'interceptor',
        shipBoosting: false,
      };
      this.lastCommittedPose = startPose;

      const peerDoc = this.buildPeerDoc(startPose, now);

      await setDoc(peerRef, peerDoc);
      this.hasJoinedMemberDoc = true;
      if (this.closed) {
        void deleteDoc(peerRef).catch((err) => {
          this.logFirestoreFailure(err, OperationType.DELETE, peerPath);
        });
        return;
      }

      this.attachSubscriptions();
      this.startHeartbeat();
      this.attachUnloadCleanup();

      this.connected = true;
      this.callbacks.onPatch({
        status: 'connected',
        transport: 'firestore',
        diagnostic: 'serverless_firestore',
        error: null,
        passcodeProtected: this.isPasscodeProtected,
        passcodeRequired: false,
        roomCode: this.roomCode,
        selfId: this.uid,
      });
    } catch (err) {
      this.logFirestoreFailure(err, OperationType.WRITE, `${roomPath} / ${peerPath}`);
      if (!this.closed) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code).toLowerCase()
            : '';
        if (this.isPasscodeProtected && (code.includes('permission-denied') || String(err).toLowerCase().includes('permission'))) {
          this.callbacks.onPatch({
            status: 'error',
            passcodeProtected: true,
            passcodeRequired: true,
            roomCode: this.roomCode,
            error: 'Incorrect room passcode. Casual lock rejected access—check the passcode and try again.',
          });
          return;
        }
        this.callbacks.onPatch({
          status: 'error',
          error: formatFriendlyFirestoreError(err, 'Unable to join shared room'),
        });
      }
    }
  }

  private attachSubscriptions(): void {
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);

    // 1. Room metadata, planetarium sync & 3D sky laser pointer
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (this.closed || !snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        this.hostUid = typeof d.hostUid === 'string' ? d.hostUid : '';
        const rawLeader = typeof d.leaderPeerId === 'string' ? d.leaderPeerId : 'none';
        this.rawLeaderId = rawLeader === 'none' || !rawLeader ? null : rawLeader;

        const planetarium: PlanetariumSyncState = {
          presenterLocked: Boolean(d.presenterLocked),
          simJd: toFiniteNumber(d.simJd),
          speedDaysPerSec: toFiniteNumber(d.speedDaysPerSec),
          isPlaying: typeof d.isPlaying === 'boolean' ? d.isPlaying : null,
          viewMode: typeof d.viewMode === 'string' ? d.viewMode : null,
          selectedId: typeof d.selectedId === 'string' && d.selectedId ? d.selectedId : null,
          updatedAt: toFiniteNumber(d.updatedAt) ?? Date.now(),
          updatedBy: this.hostUid || null,
        };

        const laserActive = Boolean(d.laserActive);
        const lox = toFiniteNumber(d.laserOriginX);
        const loy = toFiniteNumber(d.laserOriginY);
        const loz = toFiniteNumber(d.laserOriginZ);
        const ltx = toFiniteNumber(d.laserTargetX);
        const lty = toFiniteNumber(d.laserTargetY);
        const ltz = toFiniteNumber(d.laserTargetZ);
        const laser: PlanetariumLaserState = laserActive
          ? {
              active: true,
              origin: lox !== null && loy !== null && loz !== null ? [lox, loy, loz] : null,
              target: ltx !== null && lty !== null && ltz !== null ? [ltx, lty, ltz] : null,
              label: sanitizeText(d.laserLabel, 64),
              color: sanitizeText(d.laserColor, 16) || '#38bdf8',
              authorId: null,
              authorName: '',
              updatedAt: toFiniteNumber(d.updatedAt) ?? Date.now(),
            }
          : { ...DEFAULT_LASER_STATE };

        this.callbacks.onPatch({
          leaderId: this.rawLeaderId,
          passcodeProtected: Boolean(d.passcodeProtected),
          planetarium,
          laser,
        });
      },
      (err) => {
        this.reportSyncError(err, OperationType.GET, roomPath, 'Room sync interrupted');
      }
    );

    // 2. Active room peers (bounded + sorted by joinedAt)
    const peersPath = `rooms/${this.roomCode}/peers`;
    const peersQ = query(collection(db, 'rooms', this.roomCode, 'peers'), orderBy('joinedAt', 'asc'), limit(24));
    const unsubPeers = onSnapshot(
      peersQ,
      (snap) => {
        if (this.closed) return;
        const now = Date.now();
        const active: (RoomPeer & { lastSeenAt: number })[] = [];
        for (const docSnap of snap.docs) {
          const mapped = mapFirestorePeerDoc(docSnap.id, docSnap.data() as Record<string, unknown>, now);
          if (mapped) active.push(mapped);
        }
        this.rawPeers = active;
        this.callbacks.onPatch({
          peers: active.map(({ lastSeenAt: _lastSeen, ...peer }) => peer),
        });
        this.scheduleStaleLeaderCheck();
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, peersPath, 'Unable to read room explorers');
      }
    );

    // 3. Shared waypoints (bounded)
    const wpsPath = `rooms/${this.roomCode}/waypoints`;
    const wpsQ = query(collection(db, 'rooms', this.roomCode, 'waypoints'), orderBy('createdAt', 'desc'), limit(40));
    const unsubWps = onSnapshot(
      wpsQ,
      (snap) => {
        if (this.closed) return;
        const waypoints: RoomWaypoint[] = snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const authorUid = typeof d.authorUid === 'string' ? d.authorUid : '';
          const exoName = typeof d.exoplanetName === 'string' && d.exoplanetName ? d.exoplanetName : null;
          const exoMode =
            exoName && (d.exoplanetMode === 'orbit' || d.exoplanetMode === 'surface')
              ? d.exoplanetMode
              : null;
          return {
            id: docSnap.id,
            author: sanitizeText(d.authorName, 24) || 'Explorer',
            color: pickPeerColor(authorUid),
            title: sanitizeText(d.title, 64) || 'Waypoint',
            note: sanitizeText(d.note, 140),
            tier: sanitizeText(d.tier, 32) || 'solar',
            targetId: typeof d.targetId === 'string' && d.targetId ? d.targetId : null,
            exoplanetName: exoName,
            exoplanetMode: exoMode,
            createdAt: toFiniteNumber(d.createdAt) ?? Date.now(),
          };
        });
        this.callbacks.onPatch({ waypoints });
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, wpsPath, 'Unable to sync waypoints');
      }
    );

    // 4. Bounded room chat messages
    const msgsPath = `rooms/${this.roomCode}/messages`;
    const msgsQ = query(collection(db, 'rooms', this.roomCode, 'messages'), orderBy('createdAt', 'desc'), limit(80));
    const unsubMsgs = onSnapshot(
      msgsQ,
      (snap) => {
        if (this.closed) return;
        const messages: RoomChatMessage[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              author: sanitizeText(d.authorName, 24) || 'Explorer',
              color: sanitizeText(d.color, 16) || '#38bdf8',
              text: sanitizeText(d.text, 280),
              createdAt: toFiniteNumber(d.createdAt) ?? Date.now(),
            };
          })
          .reverse();
        this.callbacks.onPatch({ messages });
      },
      (err) => {
        this.reportSyncError(err, OperationType.LIST, msgsPath, 'Unable to sync room chat');
      }
    );

    this.unsubs.push(unsubRoom, unsubPeers, unsubWps, unsubMsgs);
  }

  private scheduleStaleLeaderCheck(): void {
    if (this.staleHostCheckTimer !== null) return;
    this.staleHostCheckTimer = window.setTimeout(() => {
      this.staleHostCheckTimer = null;
      if (this.closed || !this.connected || !this.rawLeaderId) return;
      const leaderAlive = this.rawPeers.some((p) => p.id === this.rawLeaderId);
      if (!leaderAlive && this.rawPeers[0]?.id === this.uid) {
        const roomPath = `rooms/${this.roomCode}`;
        const roomRef = doc(db, 'rooms', this.roomCode);
        void updateDoc(roomRef, {
          hostUid: this.uid,
          leaderPeerId: 'none',
          presenterLocked: false,
          updatedAt: Date.now(),
        }).catch((err) => {
          this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to reset tour leader');
        });
      }
    }, 3500);
  }

  private startHeartbeat(): void {
    if (typeof window === 'undefined') return;
    this.heartbeatTimer = window.setInterval(() => {
      if (this.closed || !this.connected) return;
      const now = Date.now();
      // Only write heartbeat if no pose write happened recently
      if (now - this.lastPoseSentAt < FIRESTORE_HEARTBEAT_MS - 1500) return;
      this.lastPoseSentAt = now;
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      void updateDoc(peerRef, { lastSeenAt: now })
        .then(() => {
          this.clearSurfaceError();
        })
        .catch((err) => {
          this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Heartbeat sync failed');
        });
    }, FIRESTORE_HEARTBEAT_MS);
  }

  private buildPeerDoc(pose: RoomPosePayload, now: number): Record<string, unknown> {
    const peerDoc: Record<string, unknown> = {
      uid: this.uid,
      callsign: sanitizeText(this.callbacks.getCallsign() || this.callsign, 24) || 'Explorer',
      color: this.color,
      tier: sanitizeText(pose.tier, 32) || 'solar',
      targetLabel: sanitizeText(pose.targetLabel, 64) || 'Solar System',
      shipActive: Boolean(pose.shipActive),
      shipHull: sanitizeHull(pose.shipHull),
      shipBoosting: Boolean(pose.shipBoosting),
      joinedAt: this.joinedAt,
      lastSeenAt: now,
    };
    const exo = sanitizeText(pose.exoplanetName, 64);
    if (exo) {
      peerDoc.exoplanetName = exo;
      peerDoc.exoplanetMode = pose.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    }
    const camPos = sanitizeVec3(pose.cameraPos);
    if (camPos) {
      peerDoc.camX = camPos[0];
      peerDoc.camY = camPos[1];
      peerDoc.camZ = camPos[2];
    }
    const camTarget = sanitizeVec3(pose.cameraTarget);
    if (camTarget) {
      peerDoc.targetX = camTarget[0];
      peerDoc.targetY = camTarget[1];
      peerDoc.targetZ = camTarget[2];
    }
    if (this.joinHash) {
      peerDoc.joinHash = this.joinHash;
    }
    return peerDoc;
  }

  private async ensurePresenceOnReturn(): Promise<void> {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc) return;
    if (auth.currentUser?.uid !== this.uid) return;
    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
    const now = Date.now();
    try {
      await ensurePeerDocOnVisibilityReturn({
        visibilityState: typeof document !== 'undefined' ? document.visibilityState : 'visible',
        peerExists: async () => {
          try {
            const snap = await getDoc(peerRef);
            return snap.exists();
          } catch {
            return false;
          }
        },
        recreatePeerDoc: async () => {
          const fallbackPose: RoomPosePayload = this.lastCommittedPose ?? {
            tier: 'solar',
            targetLabel: 'Solar System',
            exoplanetName: null,
            exoplanetMode: null,
            cameraPos: null,
            cameraTarget: null,
            shipActive: false,
            shipHull: 'interceptor',
            shipBoosting: false,
          };
          this.joinedAt = now;
          this.lastPoseSentAt = now;
          await setDoc(peerRef, this.buildPeerDoc(fallbackPose, now));
        },
        touchHeartbeat: async () => {
          this.lastPoseSentAt = now;
          await updateDoc(peerRef, { lastSeenAt: now });
        },
      });
      this.clearSurfaceError();
    } catch (err) {
      this.reportSyncError(err, OperationType.WRITE, peerPath, 'Presence restore failed');
    }
  }

  private attachUnloadCleanup(): void {
    if (typeof window === 'undefined') return;
    this.pageHideHandler = () => {
      if (!this.hasJoinedMemberDoc) return;
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      void deleteDoc(peerRef).catch((err) => {
        this.logFirestoreFailure(err, OperationType.DELETE, peerPath);
      });
    };
    window.addEventListener('pagehide', this.pageHideHandler);
    if (typeof document !== 'undefined') {
      this.visibilityChangeHandler = () => {
        if (document.visibilityState === 'visible') {
          void this.ensurePresenceOnReturn();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityChangeHandler);
    }
  }

  sendPose(pose: RoomPosePayload, force = false): void {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc) return;
    if (!force && posesEquivalent(this.lastCommittedPose, pose)) return;

    const now = Date.now();
    if (!force && now - this.lastPoseSentAt < FIRESTORE_POSE_THROTTLE_MS) {
      this.pendingPose = pose;
      if (this.poseFlushTimer === null && typeof window !== 'undefined') {
        const waitMs = Math.max(50, FIRESTORE_POSE_THROTTLE_MS - (now - this.lastPoseSentAt));
        this.poseFlushTimer = window.setTimeout(() => {
          this.poseFlushTimer = null;
          if (this.pendingPose && !this.closed) {
            const next = this.pendingPose;
            this.pendingPose = null;
            this.commitPose(next);
          }
        }, waitMs);
      }
      return;
    }

    this.pendingPose = null;
    this.commitPose(pose);
  }

  private commitPose(pose: RoomPosePayload): void {
    if (this.closed || !this.connected || !this.hasJoinedMemberDoc) return;
    const now = Date.now();
    this.lastPoseSentAt = now;
    this.lastCommittedPose = pose;

    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);

    const patch: Record<string, unknown> = {
      tier: sanitizeText(pose.tier, 32) || 'solar',
      targetLabel: sanitizeText(pose.targetLabel, 64) || 'Solar System',
      shipActive: Boolean(pose.shipActive),
      shipHull: sanitizeHull(pose.shipHull),
      shipBoosting: Boolean(pose.shipBoosting),
      lastSeenAt: now,
    };

    const exo = sanitizeText(pose.exoplanetName, 64);
    if (exo) {
      patch.exoplanetName = exo;
      patch.exoplanetMode = pose.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    } else {
      patch.exoplanetName = deleteField();
      patch.exoplanetMode = deleteField();
    }

    const camPos = sanitizeVec3(pose.cameraPos);
    if (camPos) {
      patch.camX = camPos[0];
      patch.camY = camPos[1];
      patch.camZ = camPos[2];
    }
    const camTarget = sanitizeVec3(pose.cameraTarget);
    if (camTarget) {
      patch.targetX = camTarget[0];
      patch.targetY = camTarget[1];
      patch.targetZ = camTarget[2];
    }

    void updateDoc(peerRef, patch)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Position sync failed');
      });
  }

  rename(callsign: string): void {
    const clean = sanitizeText(callsign, 24);
    if (!clean || this.closed || !this.hasJoinedMemberDoc) return;
    this.callsign = clean;
    const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
    const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
    void updateDoc(peerRef, { callsign: clean, lastSeenAt: Date.now() })
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, peerPath, 'Unable to update callsign');
      });
  }

  claimTour(active: boolean): void {
    if (this.closed || !this.connected) return;
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    const nextLeader = active ? this.uid : 'none';
    const patch: Record<string, unknown> = {
      hostUid: this.uid,
      leaderPeerId: nextLeader,
      updatedAt: Date.now(),
    };
    if (!active) {
      patch.presenterLocked = false;
    }
    void updateDoc(roomRef, patch)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to update tour leader');
      });
  }

  addWaypoint(input: {
    title: string;
    note: string;
    tier: string;
    targetId: string | null;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
  }): void {
    if (this.closed || !this.connected) return;
    const title = sanitizeText(input.title, 64);
    if (!title) return;
    const id = makeEventId();
    const wpPath = `rooms/${this.roomCode}/waypoints/${id}`;
    const wpRef = doc(db, 'rooms', this.roomCode, 'waypoints', id);
    const payload: Record<string, unknown> = {
      authorUid: this.uid,
      authorName: sanitizeText(this.callbacks.getCallsign() || this.callsign, 24) || 'Explorer',
      title,
      tier: sanitizeText(input.tier, 32) || 'solar',
      createdAt: Date.now(),
    };
    const note = sanitizeText(input.note, 140);
    if (note) payload.note = note;
    const targetId = sanitizeText(input.targetId, 64);
    if (targetId) payload.targetId = targetId;
    const exo = sanitizeText(input.exoplanetName, 64);
    if (exo) {
      payload.exoplanetName = exo;
      payload.exoplanetMode = input.exoplanetMode === 'surface' ? 'surface' : 'orbit';
    }

    void setDoc(wpRef, payload)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.CREATE, wpPath, 'Unable to pin waypoint');
      });
  }

  removeWaypoint(id: string): void {
    const cleanId = sanitizeText(id, 64);
    if (!cleanId || this.closed || !this.connected) return;
    const wpPath = `rooms/${this.roomCode}/waypoints/${cleanId}`;
    const wpRef = doc(db, 'rooms', this.roomCode, 'waypoints', cleanId);
    void deleteDoc(wpRef)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.DELETE, wpPath, 'Unable to remove waypoint');
      });
  }

  sendChat(text: string): void {
    if (this.closed || !this.connected) return;
    const clean = sanitizeText(text, 280);
    if (!clean) return;
    const id = makeEventId();
    const msgPath = `rooms/${this.roomCode}/messages/${id}`;
    const msgRef = doc(db, 'rooms', this.roomCode, 'messages', id);
    void setDoc(msgRef, {
      authorUid: this.uid,
      authorName: sanitizeText(this.callbacks.getCallsign() || this.callsign, 24) || 'Explorer',
      color: this.color,
      text: clean,
      createdAt: Date.now(),
    })
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.CREATE, msgPath, 'Unable to send chat message');
      });
  }

  sendPlanetariumState(patch: Partial<Omit<PlanetariumSyncState, 'updatedAt' | 'updatedBy'>>): void {
    if (this.closed || !this.connected) return;
    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    const updatePayload: Record<string, unknown> = {
      hostUid: this.uid,
      leaderPeerId: this.uid,
      updatedAt: Date.now(),
    };
    if (typeof patch.presenterLocked === 'boolean') {
      updatePayload.presenterLocked = patch.presenterLocked;
    }
    if (typeof patch.simJd === 'number' && Number.isFinite(patch.simJd)) {
      updatePayload.simJd = patch.simJd;
    }
    if (typeof patch.speedDaysPerSec === 'number' && Number.isFinite(patch.speedDaysPerSec)) {
      updatePayload.speedDaysPerSec = Math.max(-10000, Math.min(10000, patch.speedDaysPerSec));
    }
    if (typeof patch.isPlaying === 'boolean') {
      updatePayload.isPlaying = patch.isPlaying;
    }
    if (typeof patch.viewMode === 'string') {
      const vm = sanitizeText(patch.viewMode, 32);
      if (vm) updatePayload.viewMode = vm;
    }
    if (patch.selectedId === null) {
      updatePayload.selectedId = deleteField();
    } else if (typeof patch.selectedId === 'string') {
      const sid = sanitizeText(patch.selectedId, 64);
      updatePayload.selectedId = sid ? sid : deleteField();
    }

    void updateDoc(roomRef, updatePayload)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to sync planetarium clock');
      });
  }

  sendLaserPointer(input: {
    active: boolean;
    origin?: [number, number, number] | null;
    target?: [number, number, number] | null;
    label?: string;
  }): void {
    if (this.closed || !this.connected) return;
    const now = Date.now();
    if (input.active && now - this.lastLaserSentAt < FIRESTORE_LASER_THROTTLE_MS) return;
    this.lastLaserSentAt = now;

    const roomPath = `rooms/${this.roomCode}`;
    const roomRef = doc(db, 'rooms', this.roomCode);
    if (!input.active) {
      void updateDoc(roomRef, {
        laserActive: false,
        laserLabel: '',
        updatedAt: now,
      }).catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to clear laser pointer');
      });
      return;
    }

    const patch: Record<string, unknown> = {
      laserActive: true,
      laserLabel: sanitizeText(input.label ?? '', 64),
      laserColor: this.color,
      updatedAt: now,
    };
    const orig = sanitizeVec3(input.origin);
    if (orig) {
      patch.laserOriginX = orig[0];
      patch.laserOriginY = orig[1];
      patch.laserOriginZ = orig[2];
    }
    const tgt = sanitizeVec3(input.target);
    if (tgt) {
      patch.laserTargetX = tgt[0];
      patch.laserTargetY = tgt[1];
      patch.laserTargetZ = tgt[2];
    }

    void updateDoc(roomRef, patch)
      .then(() => {
        this.clearSurfaceError();
      })
      .catch((err) => {
        this.reportSyncError(err, OperationType.UPDATE, roomPath, 'Unable to sync laser pointer');
      });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;

    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
    }
    if (this.staleHostCheckTimer !== null) {
      clearTimeout(this.staleHostCheckTimer);
      this.staleHostCheckTimer = null;
    }
    if (this.pageHideHandler && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
    if (this.visibilityChangeHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe error
      }
    }
    this.unsubs = [];

    if (this.hasJoinedMemberDoc && auth.currentUser?.uid === this.uid) {
      const remaining = this.rawPeers.filter((p) => p.id !== this.uid);
      const roomPath = `rooms/${this.roomCode}`;
      if (this.rawLeaderId === this.uid || this.hostUid === this.uid) {
        const nextHost = remaining[0]?.id ?? this.uid;
        const roomRef = doc(db, 'rooms', this.roomCode);
        void updateDoc(roomRef, {
          hostUid: nextHost,
          leaderPeerId: 'none',
          presenterLocked: false,
          updatedAt: Date.now(),
        }).catch((err) => {
          this.logFirestoreFailure(err, OperationType.UPDATE, roomPath);
        });
      }
      const peerPath = `rooms/${this.roomCode}/peers/${this.uid}`;
      const peerRef = doc(db, 'rooms', this.roomCode, 'peers', this.uid);
      void deleteDoc(peerRef).catch((err) => {
        this.logFirestoreFailure(err, OperationType.DELETE, peerPath);
      });
      this.hasJoinedMemberDoc = false;
    }
  }
}
