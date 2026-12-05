import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  Compass,
  Info,
  Navigation,
  Orbit,
  Palette,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Stars,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraMode, GraphicsTheme, ViewMode } from '../three/SolarSystemCanvas';

interface HeaderBarProps {
  utcDate: Date;
  isLiveMode: boolean;
  viewMode: ViewMode;
  cameraMode: CameraMode;
  helicalMode: boolean;
  graphicsTheme: GraphicsTheme;
  showOrbits: boolean;
  showBelts: boolean;
  showLabels: boolean;
  showGravityWell: boolean;
  showSpacetimeMatrix: boolean;
  showVectors: boolean;
  showConstellations: boolean;
  hasSelection: boolean;
  audioMuted: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleCameraMode: () => void;
  onToggleHelical: () => void;
  onCycleTheme: () => void;
  onToggleOrbits: () => void;
  onToggleBelts: () => void;
  onToggleLabels: () => void;
  onToggleGravityWell: () => void;
  onToggleSpacetimeMatrix: () => void;
  onToggleVectors: () => void;
  onToggleConstellations: () => void;
  onToggleAudioMute: () => void;
  onReturnOverview: () => void;
  liveFeedsOpen: boolean;
  onToggleLiveFeeds: () => void;
  onSyncLive: () => void;
  onOpenCredits: () => void;
}

function formatUtcCompact(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} UTC`;
}

const DEEP_SPACE_ITEMS: ReadonlyArray<{
  id: ViewMode;
  testId: string;
  label: string;
  sub: string;
}> = [
  {
    id: 'pulsar',
    testId: 'view-pulsar-btn',
    label: 'Crab Pulsar & M1',
    sub: 'NASA Chandra 3D X-ray shell',
  },
  {
    id: 'neutron-star',
    testId: 'view-neutron-star-btn',
    label: 'Neutron Star',
    sub: 'Relativistic Einstein lensing',
  },
  {
    id: 'stephenson-218',
    testId: 'view-stephenson-218-btn',
    label: 'Stephenson 2-18',
    sub: 'Red hypergiant convection',
  },
  {
    id: 'ton618',
    testId: 'view-ton618-btn',
    label: 'TON 618 Quasar',
    sub: 'Raymarched Kerr black hole',
  },
];

const HeaderBarInner: React.FC<HeaderBarProps> = ({
  utcDate,
  isLiveMode,
  viewMode,
  cameraMode,
  helicalMode,
  graphicsTheme,
  showOrbits,
  showBelts,
  showLabels,
  showGravityWell,
  showSpacetimeMatrix,
  showVectors,
  showConstellations,
  hasSelection,
  audioMuted,
  onChangeViewMode,
  onToggleCameraMode,
  onToggleHelical,
  onCycleTheme,
  onToggleOrbits,
  onToggleBelts,
  onToggleLabels,
  onToggleGravityWell,
  onToggleSpacetimeMatrix,
  onToggleVectors,
  onToggleConstellations,
  onToggleAudioMute,
  onReturnOverview,
  liveFeedsOpen,
  onToggleLiveFeeds,
  onSyncLive,
  onOpenCredits,
}) => {
  const [deepMenuOpen, setDeepMenuOpen] = useState(false);
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const deepRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (deepRef.current && !deepRef.current.contains(e.target as Node)) {
        setDeepMenuOpen(false);
      }
      if (layersRef.current && !layersRef.current.contains(e.target as Node)) {
        setLayersMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const themeLabel =
    graphicsTheme === 'vibrant' ? 'Vibrant' : graphicsTheme === 'spectral' ? 'Spectral' : 'Natural';
  const isExtragalactic =
    viewMode === 'localgroup' || viewMode === 'supercluster' || viewMode === 'universe';
  const isDeepSpace =
    viewMode === 'pulsar' ||
    viewMode === 'neutron-star' ||
    viewMode === 'stephenson-218' ||
    viewMode === 'ton618';
  const activeDeepItem = DEEP_SPACE_ITEMS.find((i) => i.id === viewMode);

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-4 sm:gap-6 px-4 sm:px-6 h-12 bg-gradient-to-b from-[#05070E]/95 via-[#05070E]/75 to-transparent">
      {/* Zone 1: Single-line Brand Wordmark */}
      <button
        type="button"
        onClick={onReturnOverview}
        className="pointer-events-auto font-display text-lg font-semibold tracking-tight text-white hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded"
      >
        Helios
      </button>

      {/* Zone 2: Clean Single-Line Stage Navigation (Never overflows laptop screens) */}
      <nav
        aria-label="Cosmic scale stages"
        className="pointer-events-auto flex items-center gap-3 sm:gap-5 text-xs font-medium min-w-0"
      >
        <button
          type="button"
          data-testid="view-solar-btn"
          onClick={() => onChangeViewMode('solar')}
          aria-pressed={viewMode === 'solar'}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            viewMode === 'solar'
              ? 'text-white border-sky-400'
              : 'text-slate-400 border-transparent hover:text-slate-100'
          }`}
        >
          Solar System
        </button>

        <button
          type="button"
          data-testid="view-neighborhood-btn"
          onClick={() => onChangeViewMode('neighborhood')}
          aria-pressed={viewMode === 'neighborhood'}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            viewMode === 'neighborhood'
              ? 'text-white border-teal-400'
              : 'text-slate-400 border-transparent hover:text-slate-100'
          }`}
        >
          Nearby Stars
        </button>

        <button
          type="button"
          data-testid="view-milkyway-btn"
          onClick={() => onChangeViewMode('milkyway')}
          aria-pressed={viewMode === 'milkyway'}
          className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            viewMode === 'milkyway'
              ? 'text-white border-amber-400'
              : 'text-slate-400 border-transparent hover:text-slate-100'
          }`}
        >
          Milky Way
        </button>

        {/* Deep Space Dropdown (Crab Pulsar Chandra 3D, Neutron Star, St 2-18, TON 618) */}
        <div ref={deepRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="deep-space-menu-btn"
            onClick={() => {
              setDeepMenuOpen((v) => !v);
              setLayersMenuOpen(false);
            }}
            aria-expanded={deepMenuOpen}
            className={`inline-flex items-center gap-1 py-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              isDeepSpace
                ? 'text-white border-sky-400'
                : 'text-slate-400 border-transparent hover:text-slate-100'
            }`}
          >
            <span>{activeDeepItem ? activeDeepItem.label : 'Deep Space'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${deepMenuOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {deepMenuOpen && (
            <div className="absolute left-0 top-full mt-2 w-60 rounded-xl bg-[#080D18]/98 backdrop-blur-md border border-slate-800 shadow-2xl py-1.5 z-40">
              {DEEP_SPACE_ITEMS.map((item) => {
                const active = viewMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={item.testId}
                    onClick={() => {
                      onChangeViewMode(item.id);
                      setDeepMenuOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/15 text-white'
                        : 'text-slate-200 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="text-xs font-medium">{item.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{item.sub}</div>
                  </button>
                );
              })}
              <div className="my-1 border-t border-slate-800" />
              {(
                [
                  { id: 'localgroup', label: 'Local Group', sub: 'Milky Way & Andromeda · 10 Mly' },
                  { id: 'supercluster', label: 'Laniakea Supercluster', sub: '100,000 galaxies · 520 Mly' },
                  { id: 'universe', label: 'Observable Universe', sub: 'Cosmic web & CMB · 93 Gly' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onChangeViewMode(item.id);
                    setDeepMenuOpen(false);
                  }}
                  className={`w-full text-left px-3.5 py-1.5 transition-colors cursor-pointer ${
                    viewMode === item.id
                      ? 'bg-sky-500/15 text-white'
                      : 'text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="text-xs font-medium">{item.label}</div>
                  <div className="text-[10px] text-slate-500">{item.sub}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        {hasSelection && (
          <button
            type="button"
            onClick={onReturnOverview}
            className="hidden md:inline-flex items-center gap-1 py-1 border-b-2 border-transparent text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Overview</span>
          </button>
        )}
      </nav>

      {/* Zone 3: Focused Utility Controls + Primary Live Feeds Action */}
      <div className="pointer-events-auto flex items-center gap-2 shrink-0">
        <span
          data-testid="sim-utc-clock"
          className="hidden xl:inline font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap pr-1"
        >
          {formatUtcCompact(utcDate)}
        </span>

        {/* Camera Orbit / Free Fly */}
        <button
          type="button"
          data-testid="camera-mode-btn"
          onClick={onToggleCameraMode}
          aria-pressed={cameraMode === 'free'}
          title="Toggle Orbit vs Free Fly 6-DOF camera (F)"
          className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            cameraMode === 'free'
              ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/50'
              : 'bg-[#0B101B]/90 text-slate-300 border-slate-800 hover:text-white hover:border-slate-600'
          }`}
        >
          {cameraMode === 'free' ? (
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{cameraMode === 'free' ? 'Free Fly' : 'Orbit'}</span>
        </button>

        {/* Layers & View Options Popover */}
        <div ref={layersRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="layers-menu-btn"
            onClick={() => {
              setLayersMenuOpen((v) => !v);
              setDeepMenuOpen(false);
            }}
            aria-expanded={layersMenuOpen}
            title="Viewport layers, physics overlays, theme & credits"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              layersMenuOpen
                ? 'bg-slate-800 text-white border-slate-600'
                : 'bg-[#0B101B]/90 text-slate-300 border-slate-800 hover:text-white hover:border-slate-600'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">View</span>
          </button>

          {layersMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-60 rounded-xl bg-[#080D18]/98 backdrop-blur-md border border-slate-800 shadow-2xl p-2 z-40 space-y-1 text-xs">
              <div className="px-2 py-1 text-[10px] font-mono text-slate-500">
                Overlays & Layers
              </div>
              {[
                { label: 'Orbit Lines', active: showOrbits, onClick: onToggleOrbits, show: !isDeepSpace },
                { label: 'Asteroid & Kuiper Belts', active: showBelts, onClick: onToggleBelts, show: viewMode === 'solar' },
                { label: 'Object Labels', active: showLabels, onClick: onToggleLabels, show: true },
                { label: 'Velocity & Gravity Vectors', active: showVectors, onClick: onToggleVectors, show: viewMode === 'solar' || viewMode === 'milkyway' },
                { label: 'Helical Vortex Mode', active: helicalMode, onClick: onToggleHelical, show: viewMode === 'solar' },
                { label: 'Spacetime Gravity Well', active: showGravityWell, onClick: onToggleGravityWell, show: viewMode === 'solar' },
                { label: 'Constellations', active: showConstellations, onClick: onToggleConstellations, show: viewMode === 'milkyway' },
              ]
                .filter((i) => i.show)
                .map((row) => (
                  <button
                    key={row.label}
                    type="button"
                    onClick={row.onClick}
                    aria-pressed={row.active}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <span>{row.label}</span>
                    <span className={`font-mono text-[10px] ${row.active ? 'text-sky-300' : 'text-slate-500'}`}>
                      {row.active ? 'On' : 'Off'}
                    </span>
                  </button>
                ))}

              {viewMode !== 'neighborhood' && !isExtragalactic && (
                <button
                  type="button"
                  data-testid="spacetime-matrix-btn"
                  onClick={onToggleSpacetimeMatrix}
                  aria-pressed={showSpacetimeMatrix}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Box className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                    <span>3D Spacetime Matrix</span>
                  </span>
                  <span className={`font-mono text-[10px] ${showSpacetimeMatrix ? 'text-cyan-300' : 'text-slate-500'}`}>
                    {showSpacetimeMatrix ? 'On' : 'Off'}
                  </span>
                </button>
              )}

              <div className="my-1 border-t border-slate-800" />

              <button
                type="button"
                onClick={onCycleTheme}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Color Profile</span>
                </span>
                <span className="font-mono text-[10px] text-slate-300">{themeLabel}</span>
              </button>

              <button
                type="button"
                onClick={onSyncLive}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Sync Live UTC</span>
                </span>
                <span className={`font-mono text-[10px] ${isLiveMode ? 'text-sky-300' : 'text-slate-500'}`}>
                  {isLiveMode ? 'Live' : 'Sync'}
                </span>
              </button>

              <button
                type="button"
                data-testid="audio-mute-btn"
                onClick={onToggleAudioMute}
                aria-pressed={audioMuted}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  {audioMuted ? (
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                  )}
                  <span>Soundscape</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {audioMuted ? 'Muted' : 'On'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLayersMenuOpen(false);
                  onOpenCredits();
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Sources & Credits</span>
                </span>
                <span className="sr-only">Open credits</span>
              </button>

              <span className="sr-only">
                <Sparkles className="w-3 h-3" />
                <Stars className="w-3 h-3" />
              </span>
            </div>
          )}
        </div>

        {/* Primary Action: Live NASA / JPL Feeds & Eclipses */}
        <button
          type="button"
          data-testid="live-feeds-btn"
          onClick={onToggleLiveFeeds}
          aria-pressed={liveFeedsOpen}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
            liveFeedsOpen
              ? 'bg-sky-400 text-slate-950'
              : 'bg-sky-500/20 text-sky-100 border border-sky-400/45 hover:bg-sky-500/30'
          }`}
        >
          <Radio className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Live Feeds</span>
        </button>
      </div>
    </header>
  );
};

export const HeaderBar = React.memo(HeaderBarInner);
