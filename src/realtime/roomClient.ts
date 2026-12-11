import type { FirestoreRoomSession } from './firestoreRooms';

export interface RoomPeer {
  id: string;
  callsign: string;
  color: string;
  tier: string;
  targetLabel: string;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  cameraPos: [number, number, number] | null;
  cameraTarget: [number, number, number] | null;
  shipActive?: boolean;
  shipHull?: string;
  shipBoosting?: boolean;
  joinedAt: number;
}

export interface RoomWaypoint {
  id: string;
  author: string;
  color: string;
  title: string;
  note: string;
  tier: string;
  targetId: string | null;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  createdAt: number;
}

export interface RoomChatMessage {
  id: string;
  author: string;
  color: string;
  text: string;
  createdAt: number;
}

export type RoomConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type RoomDiagnosticState =
  | 'ok'
  | 'checking'
  | 'serverless_firestore'
  | 'auth_required'
  | 'serverless_no_ws'
  | 'unreachable'
  | null;
export type RoomTransportKind = 'websocket' | 'firestore' | null;

export interface RoomPosePayload {
  tier: string;
  targetLabel: string;
  exoplanetName: string | null;
  exoplanetMode: 'orbit' | 'surface' | null;
  cameraPos: [number, number, number] | null;
  cameraTarget: [number, number, number] | null;
  shipActive?: boolean;
  shipHull?: string;
  shipBoosting?: boolean;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function makeEventId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().slice(0, 16);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface PlanetariumSyncState {
  presenterLocked: boolean;
  simJd: number | null;
  speedDaysPerSec: number | null;
  isPlaying: boolean | null;
  viewMode: string | null;
  selectedId: string | null;
  updatedAt: number;
  updatedBy: string | null;
}

export interface PlanetariumLaserState {
  active: boolean;
  origin: [number, number, number] | null;
  target: [number, number, number] | null;
  label: string;
  color: string;
  authorId: string | null;
  authorName: string;
  updatedAt: number;
}

export const DEFAULT_PLANETARIUM_STATE: PlanetariumSyncState = {
  presenterLocked: false,
  simJd: null,
  speedDaysPerSec: null,
  isPlaying: null,
  viewMode: null,
  selectedId: null,
  updatedAt: 0,
  updatedBy: null,
};

export const DEFAULT_LASER_STATE: PlanetariumLaserState = {
  active: false,
  origin: null,
  target: null,
  label: '',
  color: '#38bdf8',
  authorId: null,
  authorName: '',
  updatedAt: 0,
};

/**
 * Velocity-aware extrapolation of a synced Julian Date so guest planets advance
 * smoothly between host sync packets without visible stutter-stepping.
 */
export function extrapolateSyncedJd(
  state: PlanetariumSyncState,
  nowMs = Date.now()
): number | null {
  if (state.simJd === null || !Number.isFinite(state.simJd)) return null;
  if (!state.isPlaying || state.speedDaysPerSec === null || !Number.isFinite(state.speedDaysPerSec)) {
    return state.simJd;
  }
  const elapsedSec = Math.max(0, Math.min(30, (nowMs - state.updatedAt) / 1000));
  return state.simJd + state.speedDaysPerSec * elapsedSec;
}

function isValidOriginInput(raw: string): boolean {
  if (!raw || /\s|@/.test(raw)) return false;
  const candidate = /^(ws|wss|http|https):\/\//i.test(raw) ? raw : `wss://${raw}`;
  try {
    const parsed = new URL(candidate);
    return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function getConfiguredWsOrigin(): string | undefined {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const val = import.meta.env.VITE_WS_ORIGIN?.trim();
    return val && isValidOriginInput(val) ? val : undefined;
  }
  return undefined;
}

/**
 * Resolves the WebSocket origin from optional VITE_WS_ORIGIN (normalizing http->ws, https->wss)
 * or falls back to the current window.location.host.
 */
export function resolveRoomWsOrigin(configuredOrigin?: string): string {
  const raw = (configuredOrigin ?? '').trim().replace(/\/+$/, '');
  if (raw && isValidOriginInput(raw)) {
    if (raw.startsWith('ws://') || raw.startsWith('wss://')) return raw;
    if (raw.startsWith('https://')) return `wss://${raw.slice('https://'.length)}`;
    if (raw.startsWith('http://')) return `ws://${raw.slice('http://'.length)}`;
    return `wss://${raw}`;
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }
  return 'ws://localhost:3000';
}

export function isServerlessHost(hostname?: string): boolean {
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location?.hostname || '' : '')
  ).toLowerCase();
  if (!host) return false;
  return (
    host.endsWith('.vercel.app') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.pages.dev')
  );
}

/**
 * Extracts a clean 4-10 char room code from either a direct code (e.g. "xk92mp")
 * or a pasted invite URL (e.g. "https://app.vercel.app/?room=XK92MP").
 */
export function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /[?&]room=/i.test(trimmed) || /^room=/i.test(trimmed)) {
    const match = trimmed.match(/(?:^|[?&])room=([a-zA-Z0-9]+)/i);
    if (match?.[1]) {
      return match[1].toUpperCase().slice(0, 10);
    }
    return '';
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export interface RoomSnapshot {
  status: RoomConnectionStatus;
  transport: RoomTransportKind;
  diagnostic: RoomDiagnosticState;
  error: string | null;
  guestAuthDisabled?: boolean;
  passcodeProtected?: boolean;
  passcodeRequired?: boolean;
  roomCode: string | null;
  selfId: string | null;
  leaderId: string | null;
  peers: RoomPeer[];
  waypoints: RoomWaypoint[];
  messages: RoomChatMessage[];
  planetarium: PlanetariumSyncState;
  laser: PlanetariumLaserState;
}

type Listener = (snap: RoomSnapshot) => void;

type FirebaseModule = typeof import('../firebase');

export interface RoomAuthFirebaseModule {
  auth: {
    currentUser: { uid: string; displayName?: string | null; isAnonymous?: boolean } | null;
    authStateReady?: () => Promise<void>;
  };
  googleProvider: unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onAuthStateChanged: (auth: any, cb: (user: any) => void) => () => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInAnonymously: (auth: any) => Promise<{ user: { uid: string; displayName?: string | null } | null }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInWithPopup: (auth: any, provider: any) => Promise<{ user: { uid: string; displayName?: string | null } | null }>;
}

export interface ExplorationRoomClientOptions {
  firebaseLoader?: () => Promise<RoomAuthFirebaseModule>;
}

export class ExplorationRoomClient {
  private ws: WebSocket | null = null;
  private firestoreSession: FirestoreRoomSession | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private shouldReconnect = false;
  private desiredCode: string | null = null;
  private desiredCallsign = '';
  private desiredPasscode = '';
  private lastPoseSentAt = 0;
  private lastLaserSentAt = 0;
  private pendingPose: RoomPosePayload | null = null;
  private poseFlushTimer: number | null = null;
  private pendingJoinAfterAuth: { code: string; callsign: string; passcode?: string } | null = null;
  private authUnsub: (() => void) | null = null;
  private joinSeq = 0;
  private customFirebaseLoader?: () => Promise<RoomAuthFirebaseModule>;

  constructor(options?: ExplorationRoomClientOptions) {
    this.customFirebaseLoader = options?.firebaseLoader;
  }

  private state: RoomSnapshot = {
    status: 'disconnected',
    transport: null,
    diagnostic: null,
    error: null,
    guestAuthDisabled: false,
    passcodeProtected: false,
    passcodeRequired: false,
    roomCode: null,
    selfId: null,
    leaderId: null,
    peers: [],
    waypoints: [],
    messages: [],
    planetarium: { ...DEFAULT_PLANETARIUM_STATE },
    laser: { ...DEFAULT_LASER_STATE },
  };

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): RoomSnapshot {
    return this.state;
  }

  private emit(patch: Partial<RoomSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) {
      l(this.state);
    }
  }

  private async getFirebaseModule(): Promise<RoomAuthFirebaseModule> {
    if (this.customFirebaseLoader) {
      return this.customFirebaseLoader();
    }
    return import('../firebase') as unknown as Promise<RoomAuthFirebaseModule>;
  }

  private async waitForAuthUser(
    fb: RoomAuthFirebaseModule
  ): Promise<RoomAuthFirebaseModule['auth']['currentUser']> {
    if (fb.auth.currentUser) return fb.auth.currentUser;
    if (typeof fb.auth.authStateReady === 'function') {
      try {
        await Promise.race([
          fb.auth.authStateReady(),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]);
        return fb.auth.currentUser;
      } catch {
        return fb.auth.currentUser;
      }
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(fb.auth.currentUser);
        }
      }, 1500);
      const unsub = fb.onAuthStateChanged(fb.auth, (user) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(user);
        }
      });
    });
  }

  private async ensureAuthListener(fb?: RoomAuthFirebaseModule): Promise<void> {
    if (this.authUnsub) return;
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return;
    const mod = fb ?? (await this.getFirebaseModule());
    this.authUnsub = mod.onAuthStateChanged(mod.auth, (user) => {
      if (user) {
        if (this.pendingJoinAfterAuth) {
          const pending = this.pendingJoinAfterAuth;
          this.pendingJoinAfterAuth = null;
          this.join(pending.code, pending.callsign, pending.passcode);
        } else if (this.state.diagnostic === 'auth_required') {
          this.emit({ diagnostic: 'serverless_firestore', error: null, guestAuthDisabled: false });
        }
      } else {
        if (this.firestoreSession) {
          this.firestoreSession.close();
          this.firestoreSession = null;
          this.emit({
            status: 'disconnected',
            transport: null,
            diagnostic: 'auth_required',
            roomCode: null,
            selfId: null,
            leaderId: null,
            peers: [],
            waypoints: [],
            messages: [],
            planetarium: { ...DEFAULT_PLANETARIUM_STATE },
            laser: { ...DEFAULT_LASER_STATE },
          });
        } else if (this.state.diagnostic === 'serverless_firestore') {
          this.emit({ diagnostic: 'auth_required' });
        }
      }
    });
  }

  /**
   * Signs in anonymously as a guest on serverless (Vercel) hosts and
   * automatically joins any pending room code. Falls back cleanly with a
   * clear console hint if Anonymous Auth is disabled.
   */
  async signInAsGuestForServerlessRooms(): Promise<boolean> {
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return false;
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      this.emit({ error: null, guestAuthDisabled: false });
      const cred = await fb.signInAnonymously(fb.auth);
      if (cred.user) {
        if (this.pendingJoinAfterAuth) {
          const pending = this.pendingJoinAfterAuth;
          this.pendingJoinAfterAuth = null;
          this.join(pending.code, pending.callsign, pending.passcode);
        } else {
          this.emit({ diagnostic: 'serverless_firestore', error: null, guestAuthDisabled: false });
        }
        return true;
      }
      return false;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        this.emit({
          guestAuthDisabled: true,
          error:
            'Guest sign-in (Anonymous) is not enabled in Firebase Console (Authentication → Sign-in method → Anonymous). You can sign in with Google below instead.',
        });
        return false;
      }
      this.emit({
        error: err instanceof Error ? err.message : 'Unable to start guest session.',
      });
      return false;
    }
  }

  /**
   * Signs in with Google for serverless (Vercel) Firestore room sync and
   * automatically continues joining any pending room code.
   */
  async signInForServerlessRooms(): Promise<boolean> {
    if (typeof window === 'undefined' && !this.customFirebaseLoader) return false;
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      this.emit({ error: null });
      const cred = await fb.signInWithPopup(fb.auth, fb.googleProvider);
      if (cred.user) {
        if (this.pendingJoinAfterAuth) {
          const pending = this.pendingJoinAfterAuth;
          this.pendingJoinAfterAuth = null;
          this.join(pending.code, pending.callsign, pending.passcode);
        } else {
          this.emit({ diagnostic: 'serverless_firestore', error: null, guestAuthDisabled: false });
        }
        return true;
      }
      return false;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return false;
      }
      if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' && window.location?.hostname
            ? window.location.hostname
            : 'this domain';
        this.emit({
          error: `Google sign-in is not yet authorized for "${host}". Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`,
        });
        return false;
      }
      if (code === 'auth/popup-blocked') {
        this.emit({
          error: 'Sign-in popup was blocked by your browser. Allow popups for this site or try Join as Guest.',
        });
        return false;
      }
      if (code === 'auth/operation-not-allowed') {
        this.emit({
          error: 'Google sign-in is not enabled in Firebase Console (Authentication → Sign-in method → Google).',
        });
        return false;
      }
      this.emit({
        error: err instanceof Error ? err.message : 'Unable to sign in with Google.',
      });
      return false;
    }
  }

  /**
   * Runs guest (default) or Google sign-in directly inside a user gesture and
   * immediately connects to the requested serverless room.
   */
  async signInAndJoin(
    rawCode: string,
    callsign: string,
    mode: 'guest' | 'google' = 'guest',
    passcode?: string
  ): Promise<boolean> {
    const cleaned = extractRoomCode(rawCode);
    if (cleaned.length < 4 || cleaned.length > 10) {
      this.emit({ status: 'error', error: 'Room code must be 4–10 letters or numbers.' });
      return false;
    }
    this.pendingJoinAfterAuth = {
      code: cleaned,
      callsign: callsign.trim().slice(0, 24),
      passcode: passcode?.trim().slice(0, 32),
    };
    this.emit({ roomCode: cleaned, error: null });
    const ok =
      mode === 'google'
        ? await this.signInForServerlessRooms()
        : await this.signInAsGuestForServerlessRooms();
    if (ok && this.pendingJoinAfterAuth) {
      const pending = this.pendingJoinAfterAuth;
      this.pendingJoinAfterAuth = null;
      this.join(pending.code, pending.callsign, pending.passcode);
    }
    return ok;
  }

  private async probeServerlessAuthState(): Promise<RoomDiagnosticState> {
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      const user = await this.waitForAuthUser(fb);
      const diag: RoomDiagnosticState = user ? 'serverless_firestore' : 'auth_required';
      this.emit({ diagnostic: diag });
      return diag;
    } catch {
      this.emit({ diagnostic: 'serverless_no_ws' });
      return 'serverless_no_ws';
    }
  }

  /**
   * Probes whether the active host exposes a live WebSocket room hub.
   * When deployed to serverless hosts (e.g. Vercel) without VITE_WS_ORIGIN,
   * `/api/health` reports `wsAvailable: false` and Helios routes multiplayer
   * through Firebase Firestore real-time rooms.
   */
  async probeAvailability(): Promise<RoomDiagnosticState> {
    if (getConfiguredWsOrigin()) {
      this.emit({ diagnostic: 'ok' });
      return 'ok';
    }
    if (typeof window === 'undefined') return null;
    this.emit({ diagnostic: 'checking' });
    if (isServerlessHost()) {
      return this.probeServerlessAuthState();
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) {
        return this.probeServerlessAuthState();
      }
      const data = (await res.json()) as { wsAvailable?: boolean };
      if (data.wsAvailable === false) {
        return this.probeServerlessAuthState();
      }
      this.emit({ diagnostic: 'ok' });
      return 'ok';
    } catch {
      return this.probeServerlessAuthState();
    }
  }

  join(rawCode: string, callsign: string, passcode?: string): void {
    const cleaned = extractRoomCode(rawCode);
    if (cleaned.length < 4 || cleaned.length > 10) {
      this.emit({
        status: 'error',
        error: 'Enter a 4–10 character room code (or paste a full invite link containing ?room=CODE).',
      });
      return;
    }
    this.leave(true);
    this.joinSeq += 1;
    this.desiredCode = cleaned;
    this.desiredCallsign = callsign.trim().slice(0, 24);
    this.desiredPasscode = passcode?.trim().slice(0, 32) ?? '';
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    void this.openSocketPreflight(this.joinSeq);
  }

  retry(): void {
    const code = this.desiredCode || this.state.roomCode;
    if (!code) {
      this.emit({ error: null });
      return;
    }
    this.join(code, this.desiredCallsign, this.desiredPasscode);
  }

  private async openSocketPreflight(seq: number): Promise<void> {
    if (!this.desiredCode || seq !== this.joinSeq) return;
    const configured = getConfiguredWsOrigin();
    if (!configured && typeof window !== 'undefined') {
      if (isServerlessHost()) {
        this.shouldReconnect = false;
        await this.startFirestoreSession(seq);
        return;
      }
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (seq !== this.joinSeq || !this.desiredCode) return;
        if (!res.ok) {
          this.shouldReconnect = false;
          await this.startFirestoreSession(seq);
          return;
        }
        const info = (await res.json()) as { wsAvailable?: boolean };
        if (info.wsAvailable === false) {
          this.shouldReconnect = false;
          await this.startFirestoreSession(seq);
          return;
        }
      } catch {
        if (seq !== this.joinSeq || !this.desiredCode) return;
        this.shouldReconnect = false;
        await this.startFirestoreSession(seq);
        return;
      }
    }
    if (seq !== this.joinSeq || !this.desiredCode) return;
    this.openSocket(false);
  }

  private async startFirestoreSession(seq: number): Promise<void> {
    const code = this.desiredCode;
    if (!code || seq !== this.joinSeq) return;
    this.emit({
      status: 'connecting',
      transport: 'firestore',
      error: null,
      roomCode: code,
    });
    try {
      const fb = await this.getFirebaseModule();
      await this.ensureAuthListener(fb);
      const user = await this.waitForAuthUser(fb);
      if (seq !== this.joinSeq || this.desiredCode !== code) return;

      if (!user) {
        this.pendingJoinAfterAuth = {
          code,
          callsign: this.desiredCallsign,
          passcode: this.desiredPasscode,
        };
        this.emit({
          status: 'disconnected',
          transport: 'firestore',
          diagnostic: 'auth_required',
          roomCode: code,
          error: null,
        });
        return;
      }

      this.pendingJoinAfterAuth = null;
      const effectiveCallsign =
        this.desiredCallsign || user.displayName?.trim().slice(0, 24) || 'Explorer';
      this.desiredCallsign = effectiveCallsign;

      const { FirestoreRoomSession } = await import('./firestoreRooms');
      if (seq !== this.joinSeq || this.desiredCode !== code) return;

      const session = new FirestoreRoomSession(
        code,
        user.uid,
        effectiveCallsign,
        {
          onPatch: (patch) => {
            if (this.firestoreSession === session) {
              this.emit(patch);
            }
          },
          getCallsign: () => this.desiredCallsign || 'Explorer',
        },
        this.desiredPasscode
      );
      this.firestoreSession = session;
      const initialPose = this.pendingPose;
      this.pendingPose = null;
      await session.start(initialPose);
    } catch (err) {
      if (seq !== this.joinSeq) return;
      this.emit({
        status: 'error',
        diagnostic: 'serverless_no_ws',
        roomCode: null,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to initialize serverless multiplayer room.',
      });
    }
  }

  private openSocket(isRetry: boolean): void {
    if (!this.desiredCode) return;
    const configured = getConfiguredWsOrigin();
    const wsOrigin = resolveRoomWsOrigin(configured);
    const params = new URLSearchParams({ room: this.desiredCode });
    if (this.desiredCallsign) params.set('name', this.desiredCallsign);
    const url = `${wsOrigin}/ws/rooms?${params.toString()}`;

    this.emit({
      status: isRetry ? 'reconnecting' : 'connecting',
      transport: 'websocket',
      error: null,
      roomCode: this.desiredCode,
    });

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      let everOpened = false;

      ws.onopen = () => {
        everOpened = true;
        this.reconnectAttempt = 0;
        this.emit({ diagnostic: 'ok', transport: 'websocket' });
        if (this.pendingPose) {
          this.sendRaw({ type: 'peer:pose', ...this.pendingPose });
          this.pendingPose = null;
        }
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleServerMessage(msg);
      };

      ws.onerror = () => {
        if (this.state.status === 'connecting' && configured) {
          this.emit({
            diagnostic: 'unreachable',
            error: 'Unable to reach room server. Verify the WebSocket host is awake and reachable.',
          });
        }
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null;
        if (!everOpened && !configured && this.shouldReconnect && this.desiredCode) {
          // Same-origin WebSocket upgrade blocked or unavailable (e.g. serverless / reverse proxy);
          // switch immediately to Firebase Firestore serverless sync instead of looping.
          this.shouldReconnect = false;
          void this.startFirestoreSession(this.joinSeq);
          return;
        }
        if (!this.shouldReconnect) {
          this.emit({
            status: 'disconnected',
            transport: null,
            roomCode: null,
            selfId: null,
            leaderId: null,
            peers: [],
            waypoints: [],
            messages: [],
            planetarium: { ...DEFAULT_PLANETARIUM_STATE },
            laser: { ...DEFAULT_LASER_STATE },
          });
          return;
        }
        if (ev.code === 1008 || ev.code === 1013) {
          this.shouldReconnect = false;
          this.emit({
            status: 'error',
            error: ev.reason || 'Room connection declined.',
          });
          return;
        }
        if (this.reconnectAttempt >= 4) {
          this.shouldReconnect = false;
          this.emit({
            status: 'error',
            diagnostic: 'unreachable',
            roomCode: null,
            error:
              'Room server unreachable after multiple attempts. Free hosts may take 30–60s to wake up—click Retry.',
          });
          return;
        }
        const delay = Math.min(8000, 900 * Math.pow(1.7, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.emit({ status: 'reconnecting' });
        this.reconnectTimer = window.setTimeout(() => this.openSocket(true), delay);
      };
    } catch {
      if (!configured && this.desiredCode) {
        this.shouldReconnect = false;
        void this.startFirestoreSession(this.joinSeq);
        return;
      }
      this.emit({
        status: 'error',
        diagnostic: 'unreachable',
        error: 'WebSocket connection failed.',
      });
    }
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'room:init') {
      this.emit({
        status: 'connected',
        transport: 'websocket',
        diagnostic: 'ok',
        error: null,
        roomCode: String(msg.roomCode || this.desiredCode || ''),
        selfId: String(msg.selfId || ''),
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
        peers: Array.isArray(msg.peers) ? (msg.peers as RoomPeer[]) : [],
        waypoints: Array.isArray(msg.waypoints) ? (msg.waypoints as RoomWaypoint[]) : [],
        messages: Array.isArray(msg.messages) ? (msg.messages as RoomChatMessage[]) : [],
        planetarium: msg.planetarium
          ? (msg.planetarium as PlanetariumSyncState)
          : { ...DEFAULT_PLANETARIUM_STATE },
        laser: msg.laser ? (msg.laser as PlanetariumLaserState) : { ...DEFAULT_LASER_STATE },
      });
    } else if (type === 'peer:joined') {
      const peer = msg.peer as RoomPeer | undefined;
      if (!peer?.id) return;
      if (this.state.peers.some((p) => p.id === peer.id)) return;
      this.emit({ peers: [...this.state.peers, peer] });
    } else if (type === 'peer:updated') {
      const peerId = String(msg.peerId || '');
      const patch = msg.patch as Partial<RoomPeer> | undefined;
      if (!peerId || !patch) return;
      this.emit({
        peers: this.state.peers.map((p) => (p.id === peerId ? { ...p, ...patch } : p)),
      });
    } else if (type === 'peer:left') {
      const peerId = String(msg.peerId || '');
      this.emit({
        peers: this.state.peers.filter((p) => p.id !== peerId),
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
      });
    } else if (type === 'tour:leader') {
      this.emit({
        leaderId: typeof msg.leaderId === 'string' ? msg.leaderId : null,
      });
    } else if (type === 'waypoint:added') {
      const wp = msg.waypoint as RoomWaypoint | undefined;
      if (!wp?.id) return;
      if (this.state.waypoints.some((w) => w.id === wp.id)) return;
      this.emit({ waypoints: [wp, ...this.state.waypoints].slice(0, 40) });
    } else if (type === 'waypoint:removed') {
      const id = String(msg.id || '');
      this.emit({ waypoints: this.state.waypoints.filter((w) => w.id !== id) });
    } else if (type === 'chat:message') {
      const cm = msg.message as RoomChatMessage | undefined;
      if (!cm?.id) return;
      if (this.state.messages.some((m) => m.id === cm.id)) return;
      this.emit({ messages: [...this.state.messages, cm].slice(-80) });
    } else if (type === 'planetarium:state') {
      const ps = msg.planetarium as PlanetariumSyncState | undefined;
      if (!ps) return;
      this.emit({ planetarium: ps });
    } else if (type === 'planetarium:pointer') {
      const laser = msg.laser as PlanetariumLaserState | undefined;
      if (!laser) return;
      this.emit({ laser });
    }
  }

  private sendRaw(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  /**
   * Throttled pose broadcast (~12 Hz WebSocket / ~1 Hz Firestore) to prevent flooding the room.
   */
  sendPose(pose: RoomPosePayload, force = false): void {
    if (!this.desiredCode) return;
    if (this.firestoreSession) {
      this.firestoreSession.sendPose(pose, force);
      return;
    }
    const now = performance.now();
    const minInterval = 80;
    if (!force && now - this.lastPoseSentAt < minInterval) {
      this.pendingPose = pose;
      if (this.poseFlushTimer === null) {
        this.poseFlushTimer = window.setTimeout(() => {
          this.poseFlushTimer = null;
          if (this.pendingPose) {
            const p = this.pendingPose;
            this.pendingPose = null;
            this.lastPoseSentAt = performance.now();
            this.sendRaw({ type: 'peer:pose', ...p });
          }
        }, minInterval - (now - this.lastPoseSentAt));
      }
      return;
    }
    this.pendingPose = null;
    this.lastPoseSentAt = now;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'peer:pose', ...pose });
    } else {
      this.pendingPose = pose;
    }
  }

  rename(callsign: string): void {
    const clean = callsign.trim().slice(0, 24);
    if (!clean) return;
    this.desiredCallsign = clean;
    if (this.firestoreSession) {
      this.firestoreSession.rename(clean);
      return;
    }
    this.sendRaw({ type: 'peer:rename', callsign: clean });
  }

  claimTour(active: boolean): void {
    if (this.firestoreSession) {
      this.firestoreSession.claimTour(active);
      return;
    }
    this.sendRaw({ type: 'tour:claim', active });
  }

  addWaypoint(input: {
    title: string;
    note: string;
    tier: string;
    targetId: string | null;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
  }): void {
    if (this.firestoreSession) {
      this.firestoreSession.addWaypoint(input);
      return;
    }
    const id = makeEventId();
    this.sendRaw({ type: 'waypoint:add', id, ...input });
  }

  removeWaypoint(id: string): void {
    if (this.firestoreSession) {
      this.firestoreSession.removeWaypoint(id);
      return;
    }
    this.sendRaw({ type: 'waypoint:remove', id });
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 280);
    if (!clean) return;
    if (this.firestoreSession) {
      this.firestoreSession.sendChat(clean);
      return;
    }
    const id = makeEventId();
    this.sendRaw({ type: 'chat:send', id, text: clean });
  }

  sendPlanetariumState(patch: Partial<Omit<PlanetariumSyncState, 'updatedAt' | 'updatedBy'>>): void {
    if (this.firestoreSession) {
      this.firestoreSession.sendPlanetariumState(patch);
      return;
    }
    this.sendRaw({ type: 'planetarium:sync', ...patch });
  }

  sendLaserPointer(input: {
    active: boolean;
    origin?: [number, number, number] | null;
    target?: [number, number, number] | null;
    label?: string;
  }): void {
    if (this.firestoreSession) {
      this.firestoreSession.sendLaserPointer(input);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (input.active && now - this.lastLaserSentAt < 60) return;
    this.lastLaserSentAt = now;
    this.sendRaw({
      type: 'planetarium:pointer',
      active: input.active,
      origin: input.active ? (input.origin ?? null) : null,
      target: input.active ? (input.target ?? null) : null,
      label: input.active ? (input.label ?? '') : '',
    });
  }

  leave(silent = false): void {
    this.joinSeq += 1;
    this.shouldReconnect = false;
    this.desiredCode = null;
    this.pendingJoinAfterAuth = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
    }
    if (this.firestoreSession) {
      this.firestoreSession.close();
      this.firestoreSession = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Left room');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    if (!silent) {
      this.desiredPasscode = '';
      this.emit({
        status: 'disconnected',
        transport: null,
        error: null,
        passcodeProtected: false,
        passcodeRequired: false,
        roomCode: null,
        selfId: null,
        leaderId: null,
        peers: [],
        waypoints: [],
        messages: [],
        planetarium: { ...DEFAULT_PLANETARIUM_STATE },
        laser: { ...DEFAULT_LASER_STATE },
      });
    }
  }
}

export const explorationRoomClient = new ExplorationRoomClient();
