import React from 'react';
import {
  Box,
  Compass,
  Info,
  Navigation,
  Orbit,
  Palette,
  Radio,
  RotateCcw,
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

function formatUtcTimestamp(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss} UTC`;
}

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
  const themeLabel =
    graphicsTheme === 'vibrant' ? 'Vibrant' : graphicsTheme === 'spectral' ? 'Spectral' : 'Natural';
  const isExtragalactic =
    viewMode === 'localgroup' || viewMode === 'supercluster' || viewMode === 'universe';

  return (
    <header
      className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5 py-2.5"
      style={{
        background:
          'linear-gradient(to bottom, rgba(5, 7, 13, 0.94) 0%, rgba(5, 7, 13, 0.62) 72%, rgba(5, 7, 13, 0) 100%)',
      }}
    >
      {/* Zone 1: Brand + Stage View Switcher (Solar | Milky Way | Pulsar | Neutron Star | Stephenson 2-18 | TON 618) */}
      <div className="pointer-events-auto flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
        <button
          type="button"
          onClick={onReturnOverview}
          className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 rounded"
        >
          Helios
        </button>

        <div
          role="group"
          aria-label="Scale view switcher"
          className="flex items-center p-0.5 rounded-lg bg-[#0A101D] border border-slate-800 shrink-0 overflow-x-auto max-w-[66vw] sm:max-w-none"
        >
          <button
            type="button"
            data-testid="view-solar-btn"
            onClick={() => onChangeViewMode('solar')}
            aria-pressed={viewMode === 'solar'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
              viewMode === 'solar'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="xl:hidden">Solar</span>
            <span className="hidden xl:inline">Solar System</span>
          </button>
          <button
            type="button"
            data-testid="view-neighborhood-btn"
            onClick={() => onChangeViewMode('neighborhood')}
            aria-pressed={viewMode === 'neighborhood'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-teal-400 ${
              viewMode === 'neighborhood'
                ? 'bg-teal-500/20 text-teal-200 border border-teal-400/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="xl:hidden">Nearby</span>
            <span className="hidden xl:inline">Stellar Neighborhood</span>
          </button>
          <button
            type="button"
            data-testid="view-milkyway-btn"
            onClick={() => onChangeViewMode('milkyway')}
            aria-pressed={viewMode === 'milkyway'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
              viewMode === 'milkyway'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="md:hidden">MW</span>
            <span className="hidden md:inline">Milky Way</span>
          </button>
          <button
            type="button"
            data-testid="view-pulsar-btn"
            onClick={() => onChangeViewMode('pulsar')}
            aria-pressed={viewMode === 'pulsar'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
              viewMode === 'pulsar'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="lg:hidden">Pulsar</span>
            <span className="hidden lg:inline">Crab Pulsar</span>
          </button>
          <button
            type="button"
            data-testid="view-neutron-star-btn"
            onClick={() => onChangeViewMode('neutron-star')}
            aria-pressed={viewMode === 'neutron-star'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
              viewMode === 'neutron-star'
                ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="lg:hidden">Neutron</span>
            <span className="hidden lg:inline">Neutron Star</span>
          </button>
          <button
            type="button"
            data-testid="view-stephenson-218-btn"
            onClick={() => onChangeViewMode('stephenson-218')}
            aria-pressed={viewMode === 'stephenson-218'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-rose-400 ${
              viewMode === 'stephenson-218'
                ? 'bg-amber-500/20 text-rose-100 border border-rose-400/50'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <span className="lg:hidden">St2-18</span>
            <span className="hidden lg:inline">Stephenson 2-18</span>
          </button>
          <button
            type="button"
            data-testid="view-ton618-btn"
            onClick={() => onChangeViewMode('ton618')}
            aria-pressed={viewMode === 'ton618'}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-rose-400 ${
              viewMode === 'ton618'
                ? 'bg-rose-500/20 text-rose-200 border border-rose-400/45'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            TON 618
          </button>
        </div>
      </div>

      {/* Zone 2: Camera Mode, 3D Spacetime Matrix, Physics & Layer Toggles */}
      <nav
        aria-label="Viewport navigation and layers"
        className="pointer-events-auto hidden lg:flex items-center gap-3 text-xs font-medium shrink-0"
      >
        <button
          type="button"
          data-testid="camera-mode-btn"
          onClick={onToggleCameraMode}
          aria-pressed={cameraMode === 'free'}
          title="Toggle between Orbit and Free Fly 6-DOF camera (F)"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
            cameraMode === 'free'
              ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/50'
              : 'bg-[#0D1322] text-slate-300 border-slate-700 hover:text-white hover:border-slate-500'
          }`}
        >
          {cameraMode === 'free' ? (
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{cameraMode === 'free' ? 'Free Fly' : 'Orbit Cam'}</span>
        </button>

        {viewMode !== 'neighborhood' && !isExtragalactic && (
          <button
            type="button"
            data-testid="spacetime-matrix-btn"
            onClick={onToggleSpacetimeMatrix}
            aria-pressed={showSpacetimeMatrix}
            title="Toggle volumetric 3D Spacetime Metric Matrix Viewer (X)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
              showSpacetimeMatrix
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/55'
                : 'bg-[#0D1322] text-slate-300 border-slate-700 hover:text-white hover:border-cyan-400/40'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>3D Matrix</span>
          </button>
        )}

        {viewMode === 'solar' && (
          <button
            type="button"
            data-testid="helical-mode-btn"
            onClick={onToggleHelical}
            aria-pressed={helicalMode}
            title="Show Solar System traveling along its galactic helical trajectory"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
              helicalMode
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-[#0D1322] text-slate-300 border-slate-700 hover:text-white hover:border-slate-500'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Helical</span>
          </button>
        )}

        {viewMode !== 'neighborhood' && (
          <button
            type="button"
            data-testid="theme-cycle-btn"
            onClick={onCycleTheme}
            title="Switch color & graphics spectrum (Natural / Vibrant / Spectral)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-[#0D1322] text-slate-200 border-slate-700 hover:border-fuchsia-400/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Palette className="w-3.5 h-3.5 text-fuchsia-400" aria-hidden="true" />
            <span>{themeLabel}</span>
          </button>
        )}

        {viewMode === 'solar' && (
          <button
            type="button"
            data-testid="gravity-well-btn"
            onClick={onToggleGravityWell}
            aria-pressed={showGravityWell}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              showGravityWell
                ? 'text-fuchsia-200 border-fuchsia-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Gravity Well
          </button>
        )}

        {viewMode !== 'ton618' && viewMode !== 'neighborhood' && (
          <>
            {!isExtragalactic && (
              <button
                type="button"
                data-testid="physics-vectors-btn"
                onClick={onToggleVectors}
                aria-pressed={showVectors}
                className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  showVectors
                    ? 'text-emerald-200 border-emerald-400'
                    : 'text-slate-400 border-transparent hover:text-slate-200'
                }`}
              >
                Vectors
              </button>
            )}

            <button
              type="button"
              onClick={onToggleOrbits}
              aria-pressed={showOrbits}
              className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                showOrbits
                  ? 'text-slate-100 border-sky-400'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {isExtragalactic ? 'Rings' : 'Orbits'}
            </button>
          </>
        )}

        {viewMode === 'solar' && (
          <button
            type="button"
            onClick={onToggleBelts}
            aria-pressed={showBelts}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              showBelts
                ? 'text-slate-100 border-sky-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Belts
          </button>
        )}

        {viewMode === 'milkyway' && (
          <button
            type="button"
            data-testid="constellations-toggle-btn"
            onClick={onToggleConstellations}
            aria-pressed={showConstellations}
            title="Toggle major celestial constellation lines (C)"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              showConstellations
                ? 'text-sky-200 border-sky-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            <Stars className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Constellations</span>
          </button>
        )}

        {viewMode !== 'neighborhood' && (
          <button
            type="button"
            onClick={onToggleLabels}
            aria-pressed={showLabels}
            className={`whitespace-nowrap shrink-0 pb-0.5 border-b transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
              showLabels
                ? 'text-slate-100 border-sky-400'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            Labels
          </button>
        )}

        {hasSelection && (
          <button
            type="button"
            onClick={onReturnOverview}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 pb-0.5 border-b border-transparent text-amber-300 hover:text-amber-200 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Overview</span>
          </button>
        )}
      </nav>

      {/* Zone 3: Mobile Matrix + Camera + Constellations + Live UTC Clock & Sync */}
      <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-3 shrink-0">
        <button
          type="button"
          data-testid="spacetime-matrix-mobile-btn"
          onClick={onToggleSpacetimeMatrix}
          aria-pressed={showSpacetimeMatrix}
          title="Toggle 3D Spacetime Matrix"
          className={`lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
            showSpacetimeMatrix
              ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
              : 'bg-[#0D1322] text-slate-300 border-slate-700'
          }`}
        >
          <Box className="w-3 h-3 text-cyan-400" aria-hidden="true" />
          <span className="hidden sm:inline">Matrix</span>
        </button>

        {viewMode === 'milkyway' && (
          <button
            type="button"
            data-testid="constellations-toggle-mobile-btn"
            onClick={onToggleConstellations}
            aria-pressed={showConstellations}
            title="Toggle constellation lines"
            className={`lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
              showConstellations
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#0D1322] text-slate-300 border-slate-700'
            }`}
          >
            <Stars className="w-3 h-3" aria-hidden="true" />
            <span className="hidden sm:inline">Constellations</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleCameraMode}
          aria-pressed={cameraMode === 'free'}
          className={`lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${
            cameraMode === 'free'
              ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/50'
              : 'bg-[#0D1322] text-slate-300 border-slate-700'
          }`}
        >
          {cameraMode === 'free' ? (
            <Navigation className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Orbit className="w-3 h-3" aria-hidden="true" />
          )}
          <span>{cameraMode === 'free' ? 'Free' : 'Orbit'}</span>
        </button>

        <span
          data-testid="sim-utc-clock"
          className="hidden xl:inline font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap shrink-0"
        >
          {formatUtcTimestamp(utcDate)}
        </span>

        <button
          type="button"
          data-testid="live-feeds-btn"
          onClick={onToggleLiveFeeds}
          aria-pressed={liveFeedsOpen}
          title="Live NASA NeoWs, JPL Horizons missions, Eclipses, APOD & EPIC Earth"
          className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
            liveFeedsOpen
              ? 'bg-sky-500/25 text-sky-100 border-sky-400/55'
              : 'bg-[#0D1322] text-slate-200 border-slate-700 hover:border-sky-400/45 hover:text-white'
          }`}
        >
          <Radio className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          <span className="hidden sm:inline">Live Feeds</span>
        </button>

        <button
          type="button"
          onClick={onSyncLive}
          className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
            isLiveMode
              ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
              : 'bg-[#0D1322] text-slate-200 border-slate-700 hover:border-slate-500 hover:text-white'
          }`}
        >
          <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Live UTC</span>
          <span className="sm:hidden">Live</span>
        </button>

        <button
          type="button"
          data-testid="audio-mute-btn"
          onClick={onToggleAudioMute}
          aria-pressed={audioMuted}
          title={audioMuted ? 'Unmute astrophysical soundscape' : 'Mute astrophysical soundscape'}
          className={`inline-flex items-center gap-1 px-2 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
            audioMuted
              ? 'bg-[#0D1322] text-slate-400 border-slate-700 hover:text-slate-200'
              : 'bg-teal-500/15 text-teal-200 border-teal-400/45 hover:bg-teal-500/25'
          }`}
        >
          {audioMuted ? (
            <VolumeX className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-400" aria-hidden="true" />
          ) : (
            <Volume2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-teal-300" aria-hidden="true" />
          )}
          <span className="hidden md:inline">{audioMuted ? 'Muted' : 'Audio'}</span>
        </button>

        <button
          type="button"
          data-testid="credits-open-btn"
          onClick={onOpenCredits}
          title="Mission data, ephemeris & texture credits"
          aria-label="Mission data and asset credits"
          className="inline-flex items-center gap-1 px-2 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border bg-[#0D1322] text-slate-300 border-slate-700 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <Info className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-400" aria-hidden="true" />
          <span className="hidden md:inline">Credits</span>
        </button>
      </div>
    </header>
  );
};

export const HeaderBar = React.memo(HeaderBarInner);
