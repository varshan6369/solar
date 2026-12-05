import React from 'react';
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronUp,
  Compass,
  Flame,
  Orbit,
  Pause,
  Play,
  Satellite,
  Sparkles,
  Sun,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  COMETS_BY_ID,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  REGIONS_BY_ID,
  SPACECRAFT_BY_ID,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { dateToJulianDate } from '../astronomy/ephemeris';
import {
  CameraMode,
  CameraPresetKind,
  DeepSpaceStage,
  ExposureMode,
  MilkyWayZoomKind,
  ViewMode,
} from '../three/SolarSystemCanvas';

export interface SpeedPreset {
  id: string;
  label: string;
  daysPerSec: number;
}

export const SPEED_PRESETS: SpeedPreset[] = [
  { id: 'realtime', label: 'Real 1×', daysPerSec: 1 / 86400 },
  { id: '1hr', label: '1 hr/s', daysPerSec: 1 / 24 },
  { id: '1day', label: '1 day/s', daysPerSec: 1 },
  { id: '1wk', label: '1 wk/s', daysPerSec: 7 },
  { id: '1mo', label: '1 mo/s', daysPerSec: 30 },
  { id: '1yr', label: '1 yr/s', daysPerSec: 365.25 },
];

const EPOCH_MIN_JD = dateToJulianDate(new Date(Date.UTC(2000, 0, 1)));
const EPOCH_MAX_JD = dateToJulianDate(new Date(Date.UTC(2050, 0, 1)));

interface ControlDockProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  flySpeed: number;
  isPlaying: boolean;
  speedDaysPerSec: number;
  currentJulianDate: number;
  currentYear: number;
  selectedId: CelestialBodyId | null;
  showSolarFlares: boolean;
  exposureMode: ExposureMode;
  showSpacetimeMatrix: boolean;
  matrixWarpStrength: number;
  collapsed: boolean;
  onTogglePlay: () => void;
  onChangeSpeed: (daysPerSec: number) => void;
  onScrubEpoch: (jd: number) => void;
  onVisitBody: (id: CelestialBodyId) => void;
  onReturnOverview: () => void;
  onToggleSolarFlares: () => void;
  onToggleExposureMode: () => void;
  onToggleSpacetimeMatrix: () => void;
  onChangeMatrixWarp: (strength: number) => void;
  onMilkyWayZoom: (kind: MilkyWayZoomKind) => void;
  onToggleCollapsed: () => void;
  onSelectPreset: (preset: CameraPresetKind) => void;
  onTriggerDestinationWarp: (stage: DeepSpaceStage) => void;
  onChangeViewMode: (mode: ViewMode) => void;
}

function formatSpeedLabel(daysPerSec: number): string {
  if (daysPerSec < 0.001) return '1× Real-Time';
  if (daysPerSec < 1) return `${(daysPerSec * 24).toFixed(1)} hr/s`;
  if (daysPerSec < 14) return `${daysPerSec.toFixed(1)} d/s`;
  if (daysPerSec < 60) return `${(daysPerSec / 7).toFixed(1)} wk/s`;
  return `${(daysPerSec / 365.25).toFixed(2)} yr/s`;
}

const ControlDockInner: React.FC<ControlDockProps> = ({
  viewMode,
  cameraMode,
  flySpeed,
  isPlaying,
  speedDaysPerSec,
  currentJulianDate,
  currentYear,
  selectedId,
  showSolarFlares,
  exposureMode,
  showSpacetimeMatrix,
  matrixWarpStrength,
  collapsed,
  onTogglePlay,
  onChangeSpeed,
  onScrubEpoch,
  onVisitBody,
  onReturnOverview,
  onToggleSolarFlares,
  onToggleExposureMode,
  onToggleSpacetimeMatrix,
  onChangeMatrixWarp,
  onMilkyWayZoom,
  onToggleCollapsed,
  onSelectPreset,
  onTriggerDestinationWarp,
  onChangeViewMode,
}) => {
  const isExoticHero =
    viewMode === 'pulsar' || viewMode === 'neutron-star' || viewMode === 'stephenson-218';
  const minLog = Math.log10(1 / 86400);
  const maxLog = Math.log10(365.25);
  const sliderVal = Math.max(
    0,
    Math.min(100, ((Math.log10(Math.max(1 / 86400, speedDaysPerSec)) - minLog) / (maxLog - minLog)) * 100)
  );

  const epochVal = Math.max(
    0,
    Math.min(100, ((currentJulianDate - EPOCH_MIN_JD) / (EPOCH_MAX_JD - EPOCH_MIN_JD)) * 100)
  );

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value) / 100;
    const days = Math.pow(10, minLog + pct * (maxLog - minLog));
    onChangeSpeed(days);
  };

  const handleEpochChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value) / 100;
    const targetJd = EPOCH_MIN_JD + pct * (EPOCH_MAX_JD - EPOCH_MIN_JD);
    onScrubEpoch(targetJd);
  };

  return (
    <div
      className="pointer-events-none fixed bottom-[88px] left-1/2 z-20 w-[min(1080px,95vw)] md:w-[min(960px,calc(100vw-290px))] lg:w-[min(1080px,calc(100vw-300px))] transition-transform duration-300 ease-out"
      style={{
        transform: collapsed ? 'translate(-50%, calc(100% + 16px))' : 'translate(-50%, 0)',
      }}
    >
      {/* Collapse / Expand tab */}
      <div className="flex justify-center mb-1.5">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Show Controls' : 'Hide Controls'}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg text-[11px] font-medium text-slate-300 hover:text-white border border-b-0 border-slate-700/80 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          style={{
            backgroundColor: 'rgba(10, 14, 24, 0.96)',
            transform: collapsed ? 'translateY(-44px)' : 'none',
          }}
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hide Controls</span>
            </>
          )}
        </button>
      </div>

      {/* Main Dock Surface */}
      <div
        className="pointer-events-auto rounded-xl border border-slate-700/75 shadow-2xl px-3.5 py-2.5 flex flex-col gap-2"
        style={{ backgroundColor: 'rgba(10, 14, 24, 0.96)' }}
      >
        {/* Row 1: Play / Pause + Speed Presets + Epoch / Matrix Warp + Speed Slider */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause simulation' : 'Play simulation'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>

            <div
              role="group"
              aria-label="Simulation speed presets"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#060911] border border-slate-800 overflow-x-auto"
            >
              {SPEED_PRESETS.map((preset) => {
                const active =
                  Math.abs(Math.log10(speedDaysPerSec) - Math.log10(preset.daysPerSec)) < 0.08;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeSpeed(preset.daysPerSec)}
                    aria-pressed={active}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      active
                        ? 'bg-slate-700/90 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {cameraMode === 'free' && (
              <span data-testid="freefly-hint" className="sr-only">
                WASD · Drag · Q/E · Shift 3× · {Math.round(flySpeed)} u/s
              </span>
            )}
          </div>

          {/* Interactive 3D Matrix Tensor Warp / Epoch Scrubber + Speed Multiplier */}
          <div className="hidden md:flex items-center gap-3 shrink-0">
            {showSpacetimeMatrix ? (
              <div className="flex items-center gap-2 border-r border-slate-800 pr-3">
                <label htmlFor="matrix-warp-range" className="text-[11px] text-cyan-300 whitespace-nowrap">
                  3D Warp
                </label>
                <input
                  id="matrix-warp-range"
                  data-testid="matrix-warp-slider"
                  type="range"
                  min={0.4}
                  max={2.6}
                  step={0.1}
                  value={matrixWarpStrength}
                  onChange={(e) => onChangeMatrixWarp(Number(e.target.value))}
                  aria-label="3D Spacetime Matrix gravitational curvature warp"
                  className="celestial-slider w-20"
                />
                <span className="font-mono text-[11px] text-cyan-200 tabular-nums w-8 text-right">
                  {matrixWarpStrength.toFixed(1)}×
                </span>
              </div>
            ) : (
              <div className="hidden xl:flex items-center gap-2 border-r border-slate-800 pr-3">
                <label htmlFor="epoch-scrub" className="text-[11px] text-amber-300/90 whitespace-nowrap">
                  Epoch
                </label>
                <input
                  id="epoch-scrub"
                  data-testid="epoch-scrubber"
                  type="range"
                  min={0}
                  max={100}
                  step={0.25}
                  value={epochVal}
                  onChange={handleEpochChange}
                  aria-label="Scrub orbital epoch between 2000 and 2050"
                  className="celestial-slider w-24"
                />
                <span className="font-mono text-[11px] text-amber-200 tabular-nums w-10 text-right">
                  {currentYear}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <label htmlFor="speed-range" className="text-[11px] text-slate-400 whitespace-nowrap">
                Rate
              </label>
              <input
                id="speed-range"
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={sliderVal}
                onChange={handleSliderChange}
                aria-label="Orbital speed multiplier"
                className="celestial-slider w-20"
              />
              <span
                data-testid="speed-readout"
                className="font-mono text-[11px] text-sky-300 tabular-nums w-[72px] text-right whitespace-nowrap"
              >
                {formatSpeedLabel(speedDaysPerSec)}
              </span>
            </div>
          </div>
        </div>

        {/* Hairline divider */}
        <div className="h-px bg-slate-800/90" />

        {/* Row 2: Quick Destinations + Exotic Stars + Milky Way Scale Zoom Controls */}
        <div className="flex items-center justify-between gap-2.5">
          <nav
            aria-label="Celestial destinations"
            className="flex items-center gap-0.5 overflow-x-auto pb-0.5 min-w-0 flex-1"
          >
            {viewMode === 'solar' ? (
              <>
                {BODY_ORDER.map((id) => {
                  const body = CELESTIAL_BODIES[id];
                  const isSelected = selectedId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onVisitBody(id)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: body.accentColor }}
                      />
                      <span>{body.name}</span>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                {(['asteroid-belt', 'kuiper-belt'] as const).map((rId) => {
                  const isSelected = selectedId === rId;
                  return (
                    <button
                      key={rId}
                      type="button"
                      data-testid={`dest-${rId}`}
                      onClick={() => onVisitBody(rId)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <Sparkles className="w-3 h-3 text-slate-400" aria-hidden="true" />
                      <span>{rId === 'asteroid-belt' ? 'Asteroid Belt' : 'Kuiper Belt'}</span>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                {SPACECRAFT_ORDER.map((sId) => {
                  const craft = SPACECRAFT_BY_ID[sId];
                  const isSelected = selectedId === sId;
                  return (
                    <button
                      key={sId}
                      type="button"
                      data-testid={`dest-${sId}`}
                      onClick={() => onVisitBody(sId)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'bg-slate-800 text-sky-200 border border-sky-500/50'
                          : 'text-sky-300/90 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <Satellite className="w-3 h-3" aria-hidden="true" />
                      <span>{sId === 'jwst' ? 'JWST' : craft.name}</span>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                {COMET_ORDER.map((cId) => {
                  const comet = COMETS_BY_ID[cId];
                  const isSelected = selectedId === cId;
                  return (
                    <button
                      key={cId}
                      type="button"
                      data-testid={`dest-${cId}`}
                      title={comet.name}
                      onClick={() => onVisitBody(cId)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'bg-slate-800 text-cyan-200 border border-cyan-400/60'
                          : 'text-cyan-300/90 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <Sparkles className="w-3 h-3 text-cyan-400" aria-hidden="true" />
                      <span>Comet</span>
                    </button>
                  );
                })}
              </>
            ) : viewMode === 'milkyway' ? (
              <>
                {(['sagittarius-a', 'solar-galactic'] as const).map((rId) => {
                  const region = REGIONS_BY_ID[rId];
                  const isSelected = selectedId === rId;
                  return (
                    <button
                      key={rId}
                      type="button"
                      data-testid={`dest-${rId}`}
                      onClick={() => onVisitBody(rId)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isSelected
                          ? 'bg-slate-800 text-white border border-slate-600'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: region.accentColor }}
                      />
                      <span>{rId === 'sagittarius-a' ? 'Sgr A*' : 'Solar System'}</span>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                {EXOTIC_ORDER.map((eId) => {
                  const ex = EXOTIC_BODIES_BY_ID[eId];
                  const isSelected = selectedId === eId;
                  return (
                    <button
                      key={eId}
                      type="button"
                      data-testid={`dest-${eId}`}
                      onClick={() => onVisitBody(eId)}
                      aria-pressed={isSelected}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                        isSelected
                          ? 'bg-slate-800 text-white border border-cyan-400/55'
                          : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: ex.accentColor }}
                      />
                      <span>{ex.name}</span>
                    </button>
                  );
                })}

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                <button
                  type="button"
                  data-testid="mw-zoom-in-btn"
                  onClick={() => onMilkyWayZoom('in')}
                  title="Zoom In toward Milky Way Galactic Core"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 border border-emerald-400/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <ZoomIn className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Zoom In</span>
                </button>

                <button
                  type="button"
                  data-testid="mw-zoom-out-btn"
                  onClick={() => onMilkyWayZoom('out')}
                  title="Zoom Out from Milky Way into Intergalactic Space"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 border border-cyan-400/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <ZoomOut className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  <span>Zoom Out from Milky Way</span>
                </button>

                <button
                  type="button"
                  onClick={onReturnOverview}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/50 whitespace-nowrap shrink-0"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Disk</span>
                </button>

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-0.5 shrink-0" />

                <button
                  type="button"
                  data-testid="mw-to-ton618-btn"
                  onClick={() => onTriggerDestinationWarp('ton618')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-400/45 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-rose-400"
                >
                  <Zap className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                  <span>TON 618</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </>
            ) : isExoticHero ? (
              <>
                {(() => {
                  const ex = EXOTIC_BODIES_BY_ID[viewMode];
                  const diskLabel =
                    viewMode === 'pulsar'
                      ? 'Einstein Lens & Beams'
                      : viewMode === 'neutron-star'
                        ? 'Accretion Disk & Lens'
                        : 'Convective Photosphere';
                  return (
                    <>
                      <button
                        type="button"
                        data-testid={`dest-${viewMode}`}
                        onClick={() => {
                          onVisitBody(viewMode);
                          onSelectPreset('hero-core');
                        }}
                        aria-pressed={selectedId === viewMode}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                          selectedId === viewMode
                            ? 'bg-sky-500/20 text-sky-100 border border-sky-400/50'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: ex.accentColor }}
                        />
                        <span>{ex.name} Core</span>
                      </button>

                      <button
                        type="button"
                        data-testid="dest-hero-disk"
                        onClick={() => onSelectPreset('hero-disk')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-amber-200 hover:text-white hover:bg-amber-500/15 border border-transparent hover:border-amber-400/40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Orbit className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        <span>{diskLabel}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="dest-hero-companion"
                        onClick={() => onSelectPreset('hero-companion')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-cyan-200 hover:text-white hover:bg-cyan-500/15 border border-transparent hover:border-cyan-400/40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                        <span>{ex.companionOrbit.name}</span>
                      </button>

                      <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-1 shrink-0" />

                      <button
                        type="button"
                        data-testid="replay-destination-warp-btn"
                        onClick={() => onTriggerDestinationWarp(viewMode)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 border border-cyan-400/45 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Zap className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                        <span>Re-center {ex.name} Hero</span>
                      </button>

                      <button
                        type="button"
                        data-testid="hero-to-mw-btn"
                        onClick={() => onChangeViewMode('milkyway')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/50 whitespace-nowrap shrink-0"
                      >
                        <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Return to Milky Way</span>
                      </button>
                    </>
                  );
                })()}
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="dest-ton618"
                  onClick={() => {
                    onVisitBody('ton618');
                    onSelectPreset('ton618-core');
                  }}
                  aria-pressed={selectedId === 'ton618'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-rose-400 ${
                    selectedId === 'ton618'
                      ? 'bg-rose-500/20 text-rose-100 border border-rose-400/50'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0 bg-rose-500" />
                  <span>TON 618 Core</span>
                </button>

                <button
                  type="button"
                  data-testid="dest-ton618-disk"
                  onClick={() => onSelectPreset('ton618-disk')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-amber-200 hover:text-white hover:bg-amber-500/15 border border-transparent hover:border-amber-400/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Orbit className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Accretion Disk</span>
                </button>

                <button
                  type="button"
                  data-testid="dest-ton618-jet"
                  onClick={() => onSelectPreset('ton618-jet')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-sky-200 hover:text-white hover:bg-sky-500/15 border border-transparent hover:border-sky-400/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  <span>Polar Plasma Jet</span>
                </button>

                <span aria-hidden="true" className="w-px h-4 bg-slate-800 mx-1 shrink-0" />

                <button
                  type="button"
                  data-testid="replay-ton618-warp-btn"
                  onClick={() => onTriggerDestinationWarp('ton618')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-400/45 transition-colors whitespace-nowrap shrink-0"
                >
                  <Zap className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                  <span>Re-center TON 618 Hero</span>
                </button>

                <button
                  type="button"
                  data-testid="ton618-to-mw-btn"
                  onClick={() => onChangeViewMode('milkyway')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/50 whitespace-nowrap shrink-0"
                >
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Return to Milky Way</span>
                </button>
              </>
            )}
          </nav>

          {/* Right Quick Action Strip: Exposure Mode + Solar Flares (Solar) + 3D Matrix Toggle (All Views) */}
          <div className="flex items-center gap-1.5 border-l border-slate-800 pl-2.5 shrink-0">
            {viewMode === 'solar' && (
              <>
                <button
                  type="button"
                  data-testid="exposure-mode-toggle-btn"
                  onClick={onToggleExposureMode}
                  aria-pressed={exposureMode === 'physical-irradiance'}
                  title="Switch between Auto HDR and physical 1/r² solar irradiance exposure"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    exposureMode === 'physical-irradiance'
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-[#060911] text-slate-300 border-slate-800 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <Sun
                    className={`w-3.5 h-3.5 ${
                      exposureMode === 'physical-irradiance' ? 'text-sky-400' : 'text-amber-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{exposureMode === 'physical-irradiance' ? '1/r² Lux' : 'Auto HDR'}</span>
                </button>
                <button
                  type="button"
                  data-testid="solar-flares-toggle-btn"
                  onClick={onToggleSolarFlares}
                  aria-pressed={showSolarFlares}
                  title="Toggle active Solar Flare ribbon particle emitter"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    showSolarFlares
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                      : 'bg-[#060911] text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <Flame
                    className={`w-3.5 h-3.5 ${showSolarFlares ? 'text-amber-400' : 'text-slate-500'}`}
                    aria-hidden="true"
                  />
                  <span>Solar Flares</span>
                </button>
              </>
            )}
            <button
              type="button"
              data-testid="dock-matrix-toggle-btn"
              onClick={onToggleSpacetimeMatrix}
              aria-pressed={showSpacetimeMatrix}
              title="Toggle 3D Spacetime Metric Matrix Viewer (X)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                showSpacetimeMatrix
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/55'
                  : 'bg-[#060911] text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <Box
                className={`w-3.5 h-3.5 ${showSpacetimeMatrix ? 'text-cyan-400' : 'text-slate-500'}`}
                aria-hidden="true"
              />
              <span>3D Matrix</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ControlDock = React.memo(ControlDockInner);
