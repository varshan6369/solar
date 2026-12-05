import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Pause,
  Play,
} from 'lucide-react';
import {
  cameraToCosmicLogU,
  COSMIC_CHECKPOINTS,
  CosmicCheckpoint,
  formatCosmicReadout,
} from '../astronomy/extragalacticCatalog';
import { getScaleStoryForLogU } from '../astronomy/scaleStory';
import type { ViewMode } from '../three/solarTypes';

export interface CosmicTourState {
  playing: boolean;
  direction: 'out' | 'in';
  speed: 0.5 | 1 | 2;
}

interface CosmicScaleBarProps {
  viewMode: ViewMode;
  cameraDistanceUnits: number;
  selectedId: string | null;
  tour: CosmicTourState;
  onToggleTour: () => void;
  onToggleDirection: () => void;
  onCycleSpeed: () => void;
  onSeekLogU: (u: number) => void;
  onSelectCheckpoint: (cp: CosmicCheckpoint) => void;
}

export const CosmicScaleBar: React.FC<CosmicScaleBarProps> = ({
  viewMode,
  cameraDistanceUnits,
  selectedId,
  tour,
  onToggleTour,
  onToggleDirection,
  onCycleSpeed,
  onSeekLogU,
  onSelectCheckpoint,
}) => {
  const isOnLadder =
    viewMode === 'solar' ||
    viewMode === 'neighborhood' ||
    viewMode === 'milkyway' ||
    viewMode === 'localgroup' ||
    viewMode === 'supercluster' ||
    viewMode === 'universe';

  const logU = useMemo(
    () => (isOnLadder ? cameraToCosmicLogU(viewMode, cameraDistanceUnits) : 0.54),
    [isOnLadder, viewMode, cameraDistanceUnits]
  );

  const [showStory, setShowStory] = useState(true);

  const readout = useMemo(
    () => formatCosmicReadout(viewMode, cameraDistanceUnits, selectedId),
    [viewMode, cameraDistanceUnits, selectedId]
  );

  const story = useMemo(() => getScaleStoryForLogU(logU), [logU]);

  const activeCheckpointId = useMemo(() => {
    if (!isOnLadder) return '';
    if (viewMode === 'solar' && selectedId === 'earth' && cameraDistanceUnits < 14) {
      return 'earth';
    }
    let best = COSMIC_CHECKPOINTS[0];
    let bestDist = Infinity;
    for (const cp of COSMIC_CHECKPOINTS) {
      const d = Math.abs(cp.u - logU);
      if (d < bestDist) {
        bestDist = d;
        best = cp;
      }
    }
    return best.id;
  }, [isOnLadder, viewMode, selectedId, cameraDistanceUnits, logU]);

  const sliderVal = Math.round(logU * 1000);

  return (
    <div
      data-testid="cosmic-scale-bar"
      className="fixed bottom-0 inset-x-0 z-30 pointer-events-auto bg-[#060911]/92 backdrop-blur-md border-t border-white/10 px-3 sm:px-5 py-1.5 select-none"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col gap-1">
        {isOnLadder && showStory && (
          <div
            data-testid="scale-story-caption"
            className="hidden sm:flex items-baseline justify-between gap-4 pb-1.5 border-b border-white/10 text-[12px] leading-snug transition-opacity duration-200"
          >
            <div className="min-w-0 truncate flex items-baseline gap-2">
              <span className="font-display font-semibold tracking-tight text-white shrink-0">
                {story.title}
              </span>
              <span className="text-sky-400/60 shrink-0" aria-hidden="true">·</span>
              <span className="text-slate-300 truncate">{story.comparison}</span>
            </div>
            <span className="font-mono tabular-nums text-[10px] tracking-wider uppercase text-sky-300/85 whitespace-nowrap shrink-0">
              {story.scaleLabel}
            </span>
          </div>
        )}
        {/* Top micro-row: tour controls + unboxed tabular-nums cosmic readout */}
        <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTour}
              data-testid="cosmic-tour-toggle"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium tracking-wide transition-colors cursor-pointer ${
                tour.playing
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                  : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] border border-white/10'
              }`}
              title={tour.playing ? 'Pause Auto-Zoom Tour' : 'Start Continuous Cosmic Auto-Zoom Tour'}
            >
              {tour.playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{tour.playing ? 'Pause Tour' : 'Auto-Zoom'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDirection}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-300 text-[10px] font-mono uppercase tracking-wider transition-colors cursor-pointer"
              title="Toggle zoom tour direction"
            >
              {tour.direction === 'out' ? (
                <>
                  <span>Out</span>
                  <ArrowRight className="w-2.5 h-2.5 text-sky-400" />
                </>
              ) : (
                <>
                  <ArrowLeft className="w-2.5 h-2.5 text-amber-400" />
                  <span>In</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              className="px-1.5 py-1 rounded bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-slate-300 text-[10px] font-mono tabular-nums transition-colors cursor-pointer"
              title="Cycle tour zoom speed"
            >
              {tour.speed}×
            </button>

            <button
              type="button"
              onClick={() => onSelectCheckpoint(COSMIC_CHECKPOINTS[0])}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.03] hover:bg-white/[0.1] border border-white/10 text-slate-400 hover:text-slate-100 text-[10px] tracking-wide transition-colors cursor-pointer"
              title="Return to Earth"
            >
              <Compass className="w-2.5 h-2.5 text-sky-400" />
              <span>Earth</span>
            </button>

            <button
              type="button"
              onClick={() => setShowStory((s) => !s)}
              aria-pressed={showStory}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] tracking-wide transition-colors cursor-pointer ${
                showStory
                  ? 'bg-white/[0.07] border-sky-400/35 text-sky-200'
                  : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-100'
              }`}
              title="Toggle Scale-of-the-Universe narrative captions"
            >
              <BookOpen className="w-2.5 h-2.5" />
              <span>Story</span>
            </button>
          </div>

          {/* Unboxed monospace telemetry readout (zero-pill discipline) */}
          <div className="flex items-center gap-2 sm:gap-3 font-mono tabular-nums text-[11px] truncate">
            <span className="text-sky-300 font-medium">{readout.distanceText}</span>
            <span className="text-slate-600 hidden xs:inline">·</span>
            <span className="text-slate-400 hidden sm:inline">{readout.lightTimeText}</span>
            <span className="text-slate-600 hidden md:inline">·</span>
            <span className="text-slate-200 tracking-wide uppercase text-[10px] hidden md:inline">
              {readout.tierText}
            </span>
          </div>
        </div>

        {/* Bottom row: logarithmic scale scrubber + 7 clickable inside-out checkpoints */}
        <div className="relative pt-0.5 pb-0.5">
          <div className="relative flex items-center h-3.5">
            {/* Subtle gradient rail */}
            <div className="w-full h-[2px] bg-white/15 rounded-full overflow-hidden pointer-events-none">
              <div
                className="h-full bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300 transition-[width] duration-75"
                style={{ width: `${Math.max(0, Math.min(100, logU * 100))}%` }}
              />
            </div>

            {/* Tick marks */}
            {COSMIC_CHECKPOINTS.map((cp) => (
              <span
                key={`tick-${cp.id}`}
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[3px] h-[7px] rounded-full pointer-events-none ${
                  cp.u <= logU + 0.005 ? 'bg-sky-300/90' : 'bg-white/25'
                }`}
                style={{ left: `${cp.u * 100}%` }}
              />
            ))}

            {/* Native accessible range slider overlaid */}
            <input
              type="range"
              aria-label="Cosmic logarithmic scale from Earth to Observable Universe"
              min={0}
              max={1000}
              step={1}
              value={sliderVal}
              onChange={(e) => onSeekLogU(Number(e.target.value) / 1000)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
            />

            {/* Crisp thumb indicator */}
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow-[0_0_8px_rgba(56,189,248,0.95)] ring-2 ring-sky-400/80 pointer-events-none"
              style={{ left: `${Math.max(0, Math.min(100, logU * 100))}%` }}
            />
          </div>

          {/* Clickable checkpoint labels */}
          <div className="relative h-3.5 mt-0.5">
            {COSMIC_CHECKPOINTS.map((cp, idx) => {
              const isActive = cp.id === activeCheckpointId;
              const alignClass =
                idx === 0
                  ? 'translate-x-0 text-left'
                  : idx === COSMIC_CHECKPOINTS.length - 1
                  ? '-translate-x-full text-right'
                  : '-translate-x-1/2 text-center';
              return (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => onSelectCheckpoint(cp)}
                  data-testid={`cosmic-cp-${cp.id}`}
                  style={{ left: `${cp.u * 100}%` }}
                  className={`absolute top-0 ${alignClass} text-[9px] sm:text-[10px] font-mono tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'text-sky-300 font-semibold'
                      : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {cp.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
