import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Crosshair,
  Eye,
  Flame,
  Map as MapIcon,
  OctagonX,
  Play,
  Rocket,
  X,
  Zap,
} from 'lucide-react';
import type { ViewMode } from '../three/solarTypes';
import {
  SHIP_HULL_CATALOG,
  ShipCameraView,
  ShipHullId,
  SpaceshipControlState,
  SpaceshipTelemetry,
  UNIVERSE_TIERS,
} from '../three/playerSpaceship';

interface SpaceshipHudProps {
  state: SpaceshipControlState;
  telemetry: SpaceshipTelemetry;
  viewMode: ViewMode;
  onChangeHull: (hull: ShipHullId) => void;
  onChangeView: (view: ShipCameraView) => void;
  onChangeThrottle: (throttle: number) => void;
  onToggleCruise: () => void;
  onSetBoosting: (boosting: boolean) => void;
  onBrake: () => void;
  onWarpToTier: (tier: ViewMode) => void;
  onExitShip: () => void;
}

export const SpaceshipHud: React.FC<SpaceshipHudProps> = ({
  state,
  telemetry,
  viewMode,
  onChangeHull,
  onChangeView,
  onChangeThrottle,
  onToggleCruise,
  onSetBoosting,
  onBrake,
  onWarpToTier,
  onExitShip,
}) => {
  const [warpMenuOpen, setWarpMenuOpen] = useState(false);
  const [fleetMenuOpen, setFleetMenuOpen] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const isCockpit = state.view === 'cockpit';
  const roll = Number.isFinite(telemetry.rollDeg) ? telemetry.rollDeg : 0;
  const throttlePct = Math.round(state.throttle * 100);
  const activeHull =
    SHIP_HULL_CATALOG.find((h) => h.id === state.hull) ?? SHIP_HULL_CATALOG[0];

  const relBeta = telemetry.relBeta ?? 0;

  // Lightweight zero-rerender DOM refs for the live game-style mouse-pointer direction indicator
  const steerLineRef = useRef<SVGLineElement | null>(null);
  const steerRingRef = useRef<SVGCircleElement | null>(null);
  const steerArrowRef = useRef<SVGPathElement | null>(null);
  const steerSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const hideIndicator = () => {
      if (steerSvgRef.current) steerSvgRef.current.style.opacity = '0';
    };
    const onMove = (e: PointerEvent) => {
      const svg = steerSvgRef.current;
      const line = steerLineRef.current;
      const ring = steerRingRef.current;
      const arrow = steerArrowRef.current;
      if (!svg || !line || !ring || !arrow) return;
      const isCanvas = e.target instanceof HTMLCanvasElement;
      if (!isCanvas || e.pointerType === 'touch' || e.altKey || document.pointerLockElement) {
        svg.style.opacity = '0';
        return;
      }
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const cx = w * 0.5;
      const cy = h * 0.44; // matches -6vh reticle offset (+0.12 NDC)
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      const deadzonePx = Math.min(w, h) * 0.042;
      if (dist <= deadzonePx) {
        svg.style.opacity = '0';
        return;
      }
      const angle = Math.atan2(dy, dx);
      const startX = cx + Math.cos(angle) * 24;
      const startY = cy + Math.sin(angle) * 24;
      const endX = e.clientX - Math.cos(angle) * 10;
      const endY = e.clientY - Math.sin(angle) * 10;

      line.setAttribute('x1', startX.toFixed(1));
      line.setAttribute('y1', startY.toFixed(1));
      line.setAttribute('x2', (dist > 36 ? endX : startX).toFixed(1));
      line.setAttribute('y2', (dist > 36 ? endY : startY).toFixed(1));

      ring.setAttribute('cx', e.clientX.toFixed(1));
      ring.setAttribute('cy', e.clientY.toFixed(1));

      const tipX = e.clientX + Math.cos(angle) * 14;
      const tipY = e.clientY + Math.sin(angle) * 14;
      const leftX = e.clientX + Math.cos(angle + 2.45) * 6;
      const leftY = e.clientY + Math.sin(angle + 2.45) * 6;
      const rightX = e.clientX + Math.cos(angle - 2.45) * 6;
      const rightY = e.clientY + Math.sin(angle - 2.45) * 6;
      arrow.setAttribute(
        'd',
        `M${tipX.toFixed(1)},${tipY.toFixed(1)} L${leftX.toFixed(1)},${leftY.toFixed(1)} L${rightX.toFixed(1)},${rightY.toFixed(1)} Z`
      );

      const alpha = Math.min(0.82, 0.25 + (dist - deadzonePx) / 260);
      svg.style.opacity = alpha.toFixed(2);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', hideIndicator);
    document.addEventListener('mouseleave', hideIndicator);

    const toggleLock = () => {
      try {
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        } else {
          const canvas = document.querySelector('canvas');
          if (canvas && typeof canvas.requestPointerLock === 'function') {
            void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
          }
        }
      } catch {
        // Pointer lock may be restricted in sandboxed frames
      }
    };
    const onLockChange = () => {
      const locked = Boolean(document.pointerLockElement);
      setPointerLocked(locked);
      if (locked) hideIndicator();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tgt = e.target;
      if (tgt instanceof HTMLInputElement || tgt instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyM') {
        e.preventDefault();
        toggleLock();
      }
    };
    document.addEventListener('pointerlockchange', onLockChange);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', hideIndicator);
      document.removeEventListener('mouseleave', hideIndicator);
      document.removeEventListener('pointerlockchange', onLockChange);
      window.removeEventListener('keydown', onKey);
      if (document.pointerLockElement) {
        try {
          document.exitPointerLock?.();
        } catch {
          // Ignore unlock failure on unmount
        }
      }
    };
  }, []);

  const handleTogglePointerLock = () => {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      } else {
        const canvas = document.querySelector('canvas');
        if (canvas && typeof canvas.requestPointerLock === 'function') {
          void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
        }
      }
    } catch {
      // Ignore if pointer lock is blocked
    }
  };

  return (
    <div
      data-testid="spaceship-hud"
      className="pointer-events-none fixed inset-0 z-30 select-none"
    >
      {/* First-Person Cockpit Canopy Struts (Cockpit view only) */}
      {isCockpit && (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="none"
            className="w-full h-full opacity-55"
          >
            <path d="M0,0 L270,185 L210,900 L0,900 Z" fill="#030712" fillOpacity="0.34" />
            <path d="M1440,0 L1170,185 L1230,900 L1440,900 Z" fill="#030712" fillOpacity="0.34" />
            <line x1="0" y1="0" x2="270" y2="185" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="2" />
            <line x1="270" y1="185" x2="210" y2="900" stroke="#38bdf8" strokeOpacity="0.16" strokeWidth="2" />
            <line x1="1440" y1="0" x2="1170" y2="185" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="2" />
            <line x1="1170" y1="185" x2="1230" y2="900" stroke="#38bdf8" strokeOpacity="0.16" strokeWidth="2" />
          </svg>
        </div>
      )}

      {/* Dynamic Mouse-Pointer Steering Tether (zero-click game flight aim) */}
      <svg
        ref={steerSvgRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full transition-opacity duration-100"
        style={{ opacity: 0 }}
      >
        <line
          ref={steerLineRef}
          stroke="#7dd3fc"
          strokeOpacity="0.45"
          strokeWidth="1.25"
          strokeDasharray="4 6"
        />
        <circle
          ref={steerRingRef}
          r="8"
          fill="none"
          stroke="#bae6fd"
          strokeOpacity="0.7"
          strokeWidth="1.2"
        />
        <path ref={steerArrowRef} fill="#bae6fd" fillOpacity="0.85" />
      </svg>

      {/* Center Minimal Direction-Pointer Reticle & Artificial Horizon */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center -translate-y-[6vh]"
      >
        <div
          className="relative w-28 h-28 flex items-center justify-center transition-transform duration-75"
          style={{ transform: `rotate(${(-roll * 0.65).toFixed(1)}deg)` }}
        >
          <svg viewBox="0 0 120 120" className="w-full h-full">
            <circle
              cx="60"
              cy="60"
              r={relBeta > 0.25 ? 36 : 28}
              fill="none"
              stroke={relBeta > 0.25 ? '#93c5fd' : '#38bdf8'}
              strokeOpacity={relBeta > 0.25 ? 0.42 : 0.24}
              strokeWidth="1.1"
              strokeDasharray="8 14"
            />
            {/* Arrow-key directional pointer chevrons */}
            <path d="M60,22 L56,28 L64,28 Z" fill="#7dd3fc" fillOpacity="0.45" />
            <path d="M60,98 L56,92 L64,92 Z" fill="#7dd3fc" fillOpacity="0.32" />
            <path d="M22,60 L28,56 L28,64 Z" fill="#7dd3fc" fillOpacity="0.38" />
            <path d="M98,60 L92,56 L92,64 Z" fill="#7dd3fc" fillOpacity="0.38" />
            <line x1="34" y1="60" x2="48" y2="60" stroke="#7dd3fc" strokeOpacity="0.44" strokeWidth="1.1" />
            <line x1="72" y1="60" x2="86" y2="60" stroke="#7dd3fc" strokeOpacity="0.44" strokeWidth="1.1" />
            <circle
              cx="60"
              cy="60"
              r="2.1"
              fill={relBeta > 0.25 ? '#dbeafe' : '#e0f2fe'}
              fillOpacity="0.88"
            />
          </svg>
        </div>
      </div>

      {/* TOP-LEFT CORNER: Tier Label + 13-Vehicle Fleet Selector + View */}
      <div className="pointer-events-auto fixed top-3.5 left-3.5 sm:top-4 sm:left-5 flex flex-col gap-1.5 items-start">
        <div className="flex items-center gap-2 text-xs">
          <Rocket className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          <span className="font-display font-semibold tracking-tight text-white drop-shadow">
            {telemetry.tierName}
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-sky-300 tabular-nums">
            {telemetry.tierIndex > 0 ? `Tier ${telemetry.tierIndex}/8` : 'Deep Space'}
          </span>
          {viewMode === 'milkyway' && (
            <>
              <span className="hidden md:inline text-slate-500" aria-hidden="true">·</span>
              <span className="hidden md:inline font-mono text-[10px] text-amber-300/95">
                Enter Neighborhood via Orion Spur Gate (26.7 kly)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Compact 13-Vehicle Fleet Dropdown (Ships, Rockets, NASA GLB Satellites) */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setFleetMenuOpen((v) => !v);
                setWarpMenuOpen(false);
              }}
              aria-expanded={fleetMenuOpen}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
                fleetMenuOpen
                  ? 'bg-sky-400/25 border-sky-400/50 text-white'
                  : 'bg-[#070b14]/80 border-white/12 text-white hover:bg-white/[0.1]'
              }`}
            >
              <span>{activeHull.label}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                  fleetMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {fleetMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-64 max-h-[62vh] overflow-y-auto rounded-2xl glass-panel-elevated p-1.5 space-y-0.5 z-40">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Fleet · Rockets &amp; Satellites ({SHIP_HULL_CATALOG.length})
                </div>
                {SHIP_HULL_CATALOG.map((item) => {
                  const active = state.hull === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeHull(item.id);
                        setFleetMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-400/22 text-white'
                          : 'text-slate-200 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="text-xs font-medium">{item.label}</div>
                      <div className="text-[10px] text-slate-400">{item.sub}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onChangeView(isCockpit ? 'chase' : 'cockpit');
            }}
            title="Switch between Chase and Cockpit camera"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#070b14]/80 border border-white/12 text-[11px] font-medium text-slate-200 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{isCockpit ? 'Cockpit' : 'Chase'}</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleTogglePointerLock();
            }}
            aria-pressed={pointerLocked}
            title="Toggle FPS Pointer Lock (M) · Esc releases cursor"
            className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
              pointerLocked
                ? 'bg-sky-400/25 border-sky-400/55 text-sky-100'
                : 'bg-[#070b14]/80 border-white/12 text-slate-300 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{pointerLocked ? 'Locked' : 'FPS Lock'}</span>
          </button>
        </div>
      </div>

      {/* TOP-RIGHT CORNER: Warp Map Popover + Exit Ship */}
      <div className="pointer-events-auto fixed top-3.5 right-3.5 sm:top-4 sm:right-5 flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setWarpMenuOpen((v) => !v);
              setFleetMenuOpen(false);
            }}
            aria-expanded={warpMenuOpen}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-medium transition-colors cursor-pointer ${
              warpMenuOpen
                ? 'bg-sky-400/25 border-sky-400/50 text-white'
                : 'bg-[#070b14]/80 border-white/12 text-slate-200 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Jump Map</span>
          </button>

          {warpMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl glass-panel-elevated p-1.5 space-y-0.5 z-40">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Jump to Tier (Keys 1–8)
              </div>
              {UNIVERSE_TIERS.map((tier) => {
                const active = viewMode === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onWarpToTier(tier.id);
                      setWarpMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-400/22 text-white font-medium'
                        : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="truncate">
                      <span className="font-mono text-[10px] text-slate-500 mr-1.5">
                        {tier.index}
                      </span>
                      {tier.name}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0 ml-2">
                      {tier.span}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onExitShip}
          title="Exit Spaceship (Esc)"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#070b14]/80 border border-white/12 hover:bg-rose-500/20 hover:border-rose-400/40 text-slate-200 hover:text-rose-100 text-[11px] font-medium transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Exit</span>
        </button>
      </div>

      {/* BOTTOM-LEFT CORNER: Speedometer, Relativistic β Factor, Throttle & Triggers */}
      <div className="pointer-events-auto fixed bottom-4 left-3.5 sm:bottom-5 sm:left-5 w-[240px] flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <div
            className={`font-mono tabular-nums text-xl sm:text-2xl font-semibold tracking-tight drop-shadow ${
              relBeta > 0.35 ? 'text-sky-200' : 'text-white'
            }`}
          >
            {telemetry.speedLabel}
          </div>
          <span
            title="Relativistic aberration & Doppler factor (β = v/c applied to real catalog stars)"
            className="font-mono tabular-nums text-[11px] font-medium text-sky-300/90"
          >
            {relBeta > 0.01 ? `β ${relBeta.toFixed(2)}c` : 'β 0.00c'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            aria-label="Throttle"
            type="range"
            min={0}
            max={100}
            value={throttlePct}
            onChange={(e) => onChangeThrottle(Number(e.target.value) / 100)}
            onPointerUp={(e) => e.currentTarget.blur()}
            onMouseUp={(e) => e.currentTarget.blur()}
            className="w-full celestial-slider h-2"
          />
          <span className="font-mono tabular-nums text-[10px] text-slate-300 w-8 text-right shrink-0">
            {throttlePct}%
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleCruise();
            }}
            aria-pressed={state.cruise}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
              state.cruise
                ? 'bg-sky-400/25 border-sky-400/50 text-sky-100'
                : 'bg-[#070b14]/75 border-white/12 text-slate-200 hover:bg-white/[0.1]'
            }`}
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            <span>{state.cruise ? 'Cruise' : 'Auto'}</span>
          </button>

          <button
            type="button"
            onPointerDown={() => onSetBoosting(true)}
            onPointerUp={(e) => {
              e.currentTarget.blur();
              onSetBoosting(false);
            }}
            onPointerLeave={() => onSetBoosting(false)}
            onClick={(e) => {
              e.currentTarget.blur();
              onSetBoosting(!state.boosting);
            }}
            aria-pressed={telemetry.boosting}
            className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
              telemetry.boosting
                ? 'bg-sky-300 border-sky-200 text-slate-950'
                : 'bg-sky-400/20 border-sky-400/40 text-sky-100 hover:bg-sky-400/30'
            }`}
          >
            {telemetry.boosting ? (
              <Zap className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Flame className="w-3 h-3" aria-hidden="true" />
            )}
            <span>Boost</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onBrake();
            }}
            title="Full stop (Z)"
            aria-label="Full stop"
            className="p-1.5 rounded-lg bg-[#070b14]/75 border border-white/12 hover:bg-rose-500/25 hover:border-rose-400/40 text-slate-300 hover:text-rose-100 transition-colors cursor-pointer"
          >
            <OctagonX className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT CORNER: Unboxed Heading & Quiet Flight Controls Legend */}
      <div className="fixed bottom-4 right-3.5 sm:bottom-5 sm:right-5 hidden sm:flex flex-col items-end gap-1 text-right">
        <div className="inline-flex items-center gap-2 font-mono tabular-nums text-xs text-slate-200 drop-shadow">
          <Compass className="w-3.5 h-3.5 text-sky-400/80" aria-hidden="true" />
          <span>HDG {String(Math.round(telemetry.headingDeg)).padStart(3, '0')}°</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span>
            PIT {telemetry.pitchDeg >= 0 ? '+' : ''}
            {Math.round(telemetry.pitchDeg)}°
          </span>
        </div>
        <div className="font-mono text-[10px] text-slate-400/90 drop-shadow">
          Mouse / ↑↓←→ steer · W/S fly · A/D strafe · E/Q climb · Shift/Space boost · Z stop · 1–8 jump
        </div>
      </div>
    </div>
  );
};
