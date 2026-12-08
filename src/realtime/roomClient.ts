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

/**
 * Resolves the WebSocket origin from optional VITE_WS_ORIGIN (normalizing http->ws, https->wss)
 * or falls back to the current window.location.host.
 */
export function resolveRoomWsOrigin(configuredOrigin?: string): string {
  const raw = (configuredOrigin ?? '').trim().replace(/\/+$/, '');
  if (raw) {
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

export interface RoomSnapshot {
  status: RoomConnectionStatus;
  error: string | null;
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

export class ExplorationRoomClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private shouldReconnect = false;
  private desiredCode: string | null = null;
  private desiredCallsign = '';
  private lastPoseSentAt = 0;
  private lastLaserSentAt = 0;
  private pendingPose: RoomPosePayload | null = null;
  private poseFlushTimer: number | null = null;

  private state: RoomSnapshot = {
    status: 'disconnected',
    error: null,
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

  join(rawCode: string, callsign: string): void {
    const cleaned = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) {
      this.emit({ status: 'error', error: 'Room code must be 4–10 letters or numbers.' });
      return;
    }
    this.leave(true);
    this.desiredCode = cleaned;
    this.desiredCallsign = callsign.trim().slice(0, 24);
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket(false);
  }

  private openSocket(isRetry: boolean): void {
    if (!this.desiredCode) return;
    const configured =
      typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env
        ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_WS_ORIGIN
        : undefined;
    const wsOrigin = resolveRoomWsOrigin(configured);
    const params = new URLSearchParams({ room: this.desiredCode });
    if (this.desiredCallsign) params.set('name', this.desiredCallsign);
    const url = `${wsOrigin}/ws/rooms?${params.toString()}`;

    this.emit({
      status: isRetry ? 'reconnecting' : 'connecting',
      error: null,
      roomCode: this.desiredCode,
    });

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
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
        if (this.state.status === 'connecting') {
          this.emit({ error: 'Unable to reach room server.' });
        }
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null;
        if (!this.shouldReconnect) {
          this.emit({
            status: 'disconnected',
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
        const delay = Math.min(8000, 700 * Math.pow(1.6, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.emit({ status: 'reconnecting' });
        this.reconnectTimer = window.setTimeout(() => this.openSocket(true), delay);
      };
    } catch {
      this.emit({ status: 'error', error: 'WebSocket connection failed.' });
    }
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'room:init') {
      this.emit({
        status: 'connected',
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
      if (this.state.waypoints.some((w) => w.id === wp.id)) return; // Idempotent
      this.emit({ waypoints: [wp, ...this.state.waypoints].slice(0, 40) });
    } else if (type === 'waypoint:removed') {
      const id = String(msg.id || '');
      this.emit({ waypoints: this.state.waypoints.filter((w) => w.id !== id) });
    } else if (type === 'chat:message') {
      const cm = msg.message as RoomChatMessage | undefined;
      if (!cm?.id) return;
      if (this.state.messages.some((m) => m.id === cm.id)) return; // Idempotent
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
   * Throttled pose broadcast (~12 Hz max) to prevent flooding the room.
   */
  sendPose(pose: RoomPosePayload, force = false): void {
    if (!this.desiredCode) return;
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
    this.sendRaw({ type: 'peer:rename', callsign: clean });
  }

  claimTour(active: boolean): void {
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
    const id = makeEventId();
    this.sendRaw({ type: 'waypoint:add', id, ...input });
  }

  removeWaypoint(id: string): void {
    this.sendRaw({ type: 'waypoint:remove', id });
  }

  sendChat(text: string): void {
    const clean = text.trim().slice(0, 280);
    if (!clean) return;
    const id = makeEventId();
    this.sendRaw({ type: 'chat:send', id, text: clean });
  }

  /** Broadcasts authoritative planetarium timeline/focus state (honored for room leader). */
  sendPlanetariumState(patch: Partial<Omit<PlanetariumSyncState, 'updatedAt' | 'updatedBy'>>): void {
    this.sendRaw({ type: 'planetarium:sync', ...patch });
  }

  /** Broadcasts a shared 3D sky laser pointer ray (throttled ~16 Hz). */
  sendLaserPointer(input: {
    active: boolean;
    origin?: [number, number, number] | null;
    target?: [number, number, number] | null;
    label?: string;
  }): void {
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
    this.shouldReconnect = false;
    this.desiredCode = null;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.poseFlushTimer !== null) {
      clearTimeout(this.poseFlushTimer);
      this.poseFlushTimer = null;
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
      this.emit({
        status: 'disconnected',
        error: null,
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
