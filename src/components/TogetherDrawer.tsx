import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  Crown,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Navigation,
  RefreshCw,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  explorationRoomClient,
  extractRoomCode,
  generateRoomCode,
  RoomPeer,
  RoomSnapshot,
  RoomWaypoint,
} from '../realtime/roomClient';
import { SHIP_HULL_CATALOG } from '../three/playerSpaceship';

const HULL_LABEL_MAP = new Map(SHIP_HULL_CATALOG.map((h) => [h.id, h.label]));

interface TogetherDrawerProps {
  open: boolean;
  room: RoomSnapshot;
  followLeader: boolean;
  currentLocationLabel: string;
  onClose: () => void;
  onJoinRoom: (code: string, callsign: string, passcode?: string) => void;
  onLeaveRoom: () => void;
  onRename: (callsign: string) => void;
  onToggleLeadTour: (active: boolean) => void;
  onToggleFollowLeader: (follow: boolean) => void;
  onJumpToPeer: (peer: RoomPeer) => void;
  onPinWaypoint: (title: string, note: string) => void;
  onJumpToWaypoint: (wp: RoomWaypoint) => void;
  onRemoveWaypoint: (id: string) => void;
  onSendChat: (text: string) => void;
}

type DrawerTab = 'explorers' | 'waypoints' | 'chat';

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const TogetherDrawer: React.FC<TogetherDrawerProps> = ({
  open,
  room,
  followLeader,
  currentLocationLabel,
  onClose,
  onJoinRoom,
  onLeaveRoom,
  onRename,
  onToggleLeadTour,
  onToggleFollowLeader,
  onJumpToPeer,
  onPinWaypoint,
  onJumpToWaypoint,
  onRemoveWaypoint,
  onSendChat,
}) => {
  const [callsignInput, setCallsignInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem('helios_callsign') || '';
    } catch {
      return '';
    }
  });
  const [codeInput, setCodeInput] = useState('');
  const [createPasscode, setCreatePasscode] = useState('');
  const [joinPasscode, setJoinPasscode] = useState('');
  const [tab, setTab] = useState<DrawerTab>('explorers');
  const [copied, setCopied] = useState(false);
  const [wpTitle, setWpTitle] = useState('');
  const [wpNote, setWpNote] = useState('');
  const [chatText, setChatText] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tab === 'chat' && open) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [room.messages.length, tab, open]);

  useEffect(() => {
    if (open && room.status === 'disconnected' && room.diagnostic === null) {
      void explorationRoomClient.probeAvailability();
    }
  }, [open, room.status, room.diagnostic]);

  if (!open) return null;

  const isInRoom = room.status === 'connected' || room.status === 'reconnecting';
  const isLeader = Boolean(room.selfId && room.leaderId === room.selfId);
  const leaderPeer = room.leaderId ? room.peers.find((p) => p.id === room.leaderId) ?? null : null;

  const persistCallsign = (val: string) => {
    setCallsignInput(val);
    try {
      window.localStorage.setItem('helios_callsign', val);
    } catch {
      // Ignore storage failures
    }
  };

  const handleCreate = () => {
    const code = generateRoomCode();
    const cleanPass = createPasscode.trim();
    if (room.diagnostic === 'auth_required') {
      setAuthBusy(true);
      const mode = room.guestAuthDisabled ? 'google' : 'guest';
      void explorationRoomClient
        .signInAndJoin(code, callsignInput, mode, cleanPass)
        .finally(() => setAuthBusy(false));
      return;
    }
    onJoinRoom(code, callsignInput, cleanPass);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extractRoomCode(codeInput);
    if (cleaned.length < 4) return;
    const cleanPass = joinPasscode.trim();
    if (room.diagnostic === 'auth_required') {
      setAuthBusy(true);
      const mode = room.guestAuthDisabled ? 'google' : 'guest';
      void explorationRoomClient
        .signInAndJoin(cleaned, callsignInput, mode, cleanPass)
        .finally(() => setAuthBusy(false));
      return;
    }
    onJoinRoom(cleaned, callsignInput, cleanPass);
  };

  const handleUnlockJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCode = room.roomCode || extractRoomCode(codeInput);
    if (!targetCode || !joinPasscode.trim()) return;
    if (room.diagnostic === 'auth_required') {
      setAuthBusy(true);
      const mode = room.guestAuthDisabled ? 'google' : 'guest';
      void explorationRoomClient
        .signInAndJoin(targetCode, callsignInput, mode, joinPasscode.trim())
        .finally(() => setAuthBusy(false));
      return;
    }
    onJoinRoom(targetCode, callsignInput, joinPasscode.trim());
  };

  const handleGuestSignIn = async () => {
    setAuthBusy(true);
    try {
      await explorationRoomClient.signInAsGuestForServerlessRooms();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      await explorationRoomClient.signInForServerlessRooms();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!room.roomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', room.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = wpTitle.trim() || currentLocationLabel;
    onPinWaypoint(title, wpNote.trim());
    setWpTitle('');
    setWpNote('');
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText);
    setChatText('');
  };

  return (
    <aside
      aria-label="Shared Exploration Session"
      className="fixed top-[66px] right-3 sm:right-5 bottom-4 w-[min(390px,calc(100vw-24px))] z-30 flex flex-col rounded-2xl border border-white/12 bg-[#090e1a]/92 text-slate-100 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Shared Session
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {room.status === 'connected'
              ? `${room.transport === 'firestore' ? 'Connected (Serverless Sync)' : 'Connected'} · ${room.peers.length} ${room.peers.length === 1 ? 'explorer' : 'explorers'}`
              : room.status === 'reconnecting'
                ? 'Reconnecting to room…'
                : room.status === 'connecting'
                  ? 'Joining room…'
                  : 'Explore all 8 scales together in real time'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Shared Session"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {room.error && (
        <div
          role="alert"
          className="mx-4 mt-3 px-3 py-2.5 rounded-lg bg-rose-500/12 border border-rose-400/35 text-xs text-rose-100 space-y-2 shrink-0"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{room.error}</p>
          </div>
          {room.diagnostic !== 'serverless_no_ws' && room.diagnostic !== 'auth_required' && (
            <button
              type="button"
              onClick={() => explorationRoomClient.retry()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/25 hover:bg-rose-500/35 border border-rose-300/40 text-[11px] font-medium text-rose-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {!isInRoom ? (
        <div className="p-4 space-y-5 overflow-y-auto helios-scroll">
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
              Your Callsign
            </label>
            <input
              type="text"
              maxLength={24}
              value={callsignInput}
              onChange={(e) => persistCallsign(e.target.value)}
              placeholder="e.g. Cassini, Nova, Alex"
              className="w-full px-3 py-2 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
            />
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Room Passcode <span className="text-slate-500">(Optional)</span>
              </label>
              <input
                type="password"
                maxLength={32}
                value={createPasscode}
                onChange={(e) => setCreatePasscode(e.target.value)}
                placeholder="Leave blank for open room"
                className="w-full px-3 py-2 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
              />
              <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                Casual privacy only—keeps casual visitors out, not strong security.
              </p>
            </div>
            <button
              type="button"
              disabled={room.status === 'connecting' || authBusy}
              onClick={handleCreate}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              <span>Create Shared Room</span>
            </button>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {room.diagnostic === 'serverless_firestore'
                ? 'Generates a 6-character invite link synced live across serverless hosts via Firebase Firestore.'
                : room.diagnostic === 'auth_required'
                  ? 'Enter instantly as a Guest or sign in with Google to create or join synced serverless rooms.'
                  : 'Generates a 6-character invite link. Anyone with the link joins directly.'}
            </p>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <div className="flex-1 h-px bg-white/10" />
            <span>or join with code</span>
            <div className="flex-1 h-px bg-white/10" />
          </div>

          <form onSubmit={handleJoin} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={256}
              value={codeInput}
              onChange={(e) => setCodeInput(extractRoomCode(e.target.value))}
              placeholder="CODE or INVITE LINK"
              className="flex-1 px-3 py-2 rounded-lg bg-white/[0.05] border border-white/10 font-mono text-xs tracking-wider text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
            />
            <button
              type="submit"
              disabled={extractRoomCode(codeInput).length < 4 || room.status === 'connecting' || authBusy}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/12 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Join
            </button>
          </form>

          {room.passcodeRequired && (
            <form
              onSubmit={handleUnlockJoin}
              className="px-3.5 py-3 rounded-xl bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-100 space-y-2"
            >
              <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Passcode Required for {room.roomCode || 'Room'}</span>
              </div>
              <p className="text-amber-100/80 leading-relaxed">
                This room uses a casual privacy passcode (not strong security). Enter the passcode to unlock access.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  maxLength={32}
                  value={joinPasscode}
                  onChange={(e) => setJoinPasscode(e.target.value)}
                  placeholder="Enter room passcode"
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-lg bg-black/30 border border-amber-300/30 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-300/70"
                />
                <button
                  type="submit"
                  disabled={!joinPasscode.trim() || room.status === 'connecting' || authBusy}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  Unlock
                </button>
              </div>
            </form>
          )}

          {room.diagnostic === 'auth_required' && (
            <div className="px-3.5 py-3 rounded-xl bg-sky-500/10 border border-sky-400/30 text-[11px] text-sky-100 space-y-2.5">
              <div className="font-semibold text-sky-200">
                {room.roomCode
                  ? `Choose Sign-In to Join Room ${room.roomCode}`
                  : 'Serverless Multiplayer Ready'}
              </div>
              <p className="text-sky-100/80 leading-relaxed">
                This deployment syncs rooms via Firebase Firestore. Join instantly as an anonymous guest, or sign in with Google.
              </p>
              <div className="space-y-2">
                {!room.guestAuthDisabled && (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleGuestSignIn()}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {authBusy
                        ? 'Starting guest session…'
                        : room.roomCode
                          ? `Join ${room.roomCode} as Guest`
                          : 'Join as Guest'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleGoogleSignIn()}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                    room.guestAuthDisabled
                      ? 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                      : 'bg-white/10 hover:bg-white/15 border border-white/15 text-white'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {authBusy
                      ? 'Signing in…'
                      : room.roomCode
                        ? `Sign in with Google & Join ${room.roomCode}`
                        : 'Sign in with Google'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {room.diagnostic === 'serverless_no_ws' && !room.error && (
            <div className="px-3 py-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200 space-y-1">
              <div className="font-semibold">Dedicated WebSocket Hub Unavailable</div>
              <p className="text-amber-200/85 leading-relaxed">
                Configure <span className="font-mono">VITE_WS_ORIGIN</span> for raw WebSockets or sign in as Guest or with Google for Firebase Firestore room sync.
              </p>
            </div>
          )}

        </div>
      ) : (
        <>
          {/* Room Code & Tour Sync Strip */}
          <div className="px-4 py-3 space-y-2.5 border-b border-white/10 bg-white/[0.02]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <span>Room</span>
                <span className="font-mono font-semibold text-white tracking-wider">
                  {room.roomCode}
                </span>
                {room.passcodeProtected && (
                  <Lock className="w-3 h-3 text-amber-300" aria-label="Casual passcode lock enabled" />
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-300" />
                      <span className="text-emerald-200">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  title="Leave shared room"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 border border-white/10 text-[11px] text-slate-300 hover:text-rose-200 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Tour Leader Control */}
            {isLeader ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-400/12 border border-amber-400/35 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-medium">
                  <Crown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Leading synced tour</span>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleLeadTour(false)}
                  className="px-2 py-0.5 rounded-md bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium cursor-pointer"
                >
                  Stop
                </button>
              </div>
            ) : leaderPeer ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-400/12 border border-sky-400/35 text-[11px]">
                <span className="text-sky-100 truncate">
                  Tour led by <strong className="font-semibold">{leaderPeer.callsign}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onToggleFollowLeader(!followLeader)}
                  className={`px-2.5 py-0.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                    followLeader
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/18'
                  }`}
                >
                  {followLeader ? 'Following' : 'Follow'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onToggleLeadTour(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-[11px] font-medium text-slate-200 cursor-pointer transition-colors"
              >
                <Navigation className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                <span>Lead Synced Tour</span>
              </button>
            )}
          </div>

          {/* Segmented Tabs */}
          <div className="px-4 py-2 border-b border-white/10 flex items-center gap-1">
            {(
              [
                { id: 'explorers', label: `Explorers (${room.peers.length})`, icon: Users },
                { id: 'waypoints', label: `Pins (${room.waypoints.length})`, icon: MapPin },
                { id: 'chat', label: `Chat (${room.messages.length})`, icon: MessageSquare },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-400/20 text-sky-100 border border-sky-400/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Body */}
          {tab === 'explorers' && (
            <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
              {room.peers.map((peer) => {
                const isSelf = peer.id === room.selfId;
                const peerIsLeader = peer.id === room.leaderId;
                const loc = peer.exoplanetName
                  ? `${peer.exoplanetName} · ${peer.exoplanetMode === 'surface' ? 'Surface' : 'Orbit'}`
                  : peer.targetLabel || peer.tier;
                return (
                  <div key={peer.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-white">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: peer.color }}
                        />
                        <span className="truncate">{peer.callsign}</span>
                        {isSelf && <span className="text-[10px] text-slate-400">(You)</span>}
                        {peerIsLeader && (
                          <Crown className="w-3 h-3 text-amber-300 shrink-0" aria-label="Tour leader" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5 pl-4.5">
                        {loc}
                        {peer.shipHull && (
                          <span className="text-sky-300/85">
                            {' · '}
                            {HULL_LABEL_MAP.get(peer.shipHull as never) ?? peer.shipHull}
                            {peer.shipBoosting ? ' ⚡' : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => onJumpToPeer(peer)}
                        title={`Warp to ${peer.callsign}'s spacecraft`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-400/12 hover:bg-sky-400/22 border border-sky-400/30 text-[11px] text-sky-100 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <Compass className="w-3 h-3 text-sky-300" aria-hidden="true" />
                        <span>Warp</span>
                      </button>
                    )}
                  </div>
                );
              })}

              <div className="p-4">
                <label className="block text-[11px] text-slate-400 mb-1.5">Update Callsign</label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (callsignInput.trim()) onRename(callsignInput.trim());
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={24}
                    value={callsignInput}
                    onChange={(e) => persistCallsign(e.target.value)}
                    placeholder="New callsign"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400/70"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-white cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              </div>
            </div>
          )}

          {tab === 'waypoints' && (
            <div className="flex-1 flex flex-col min-h-0">
              <form onSubmit={handlePinSubmit} className="p-4 border-b border-white/10 space-y-2">
                <input
                  type="text"
                  maxLength={64}
                  value={wpTitle}
                  onChange={(e) => setWpTitle(e.target.value)}
                  placeholder={`Pin "${currentLocationLabel}"`}
                  className="w-full px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={180}
                    value={wpNote}
                    onChange={(e) => setWpNote(e.target.value)}
                    placeholder="Optional note for the group..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/45 text-[11px] font-medium text-sky-100 whitespace-nowrap cursor-pointer"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>Pin</span>
                  </button>
                </div>
              </form>

              <div className="flex-1 overflow-y-auto helios-scroll divide-y divide-white/[0.07]">
                {room.waypoints.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No waypoints pinned yet. Drop a pin so everyone can jump right to your view.
                  </div>
                ) : (
                  room.waypoints.map((wp) => (
                    <div key={wp.id} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onJumpToWaypoint(wp)}
                          className="text-left min-w-0 flex-1 group cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-white group-hover:text-sky-200 transition-colors truncate">
                            {wp.title}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {wp.author} · {wp.exoplanetName ? `${wp.exoplanetName} (${wp.exoplanetMode})` : wp.tier} ·{' '}
                            <span className="font-mono tabular-nums">{formatShortTime(wp.createdAt)}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWaypoint(wp.id)}
                          aria-label={`Remove ${wp.title}`}
                          className="p-1 rounded text-slate-500 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {wp.note && <p className="text-[11px] text-slate-300 leading-relaxed">{wp.note}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'chat' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto helios-scroll p-4 space-y-3">
                {room.messages.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Share notes or discoveries with everyone in room {room.roomCode}.
                  </div>
                ) : (
                  room.messages.map((m) => (
                    <div key={m.id} className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: m.color }}
                        />
                        <span className="font-medium text-slate-200">{m.author}</span>
                        <span className="text-slate-500 font-mono tabular-nums text-[10px]">
                          {formatShortTime(m.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 pl-3.5 leading-relaxed break-words">
                        {m.text}
                      </p>
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={handleChatSubmit} className="p-3 border-t border-white/10 flex items-center gap-2">
                <input
                  type="text"
                  maxLength={280}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Message room..."
                  className="flex-1 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim()}
                  aria-label="Send message"
                  className="p-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </>
      )}
    </aside>
  );
};
