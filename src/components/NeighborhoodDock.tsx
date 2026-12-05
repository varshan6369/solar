import React, { useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Minus,
  Orbit,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { PC_TO_LY } from '../astronomy/coords';
import { STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import { STELLAR_PHYSICS_CONFIG } from '../astronomy/stellarPhysicsConfig';
import { NeighborhoodControlsState, StellarScaleMode } from '../three/stellarModels';

interface NeighborhoodDockProps {
  controls: NeighborhoodControlsState;
  selectedStellarId: string | null;
  cameraDistanceLy: number;
  autoTourActive: boolean;
  onChangeControls: (patch: Partial<NeighborhoodControlsState>) => void;
  onSelectStellarId: (id: string | null) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onReset: () => void;
  onRandomize: () => void;
  onToggleAutoTour: () => void;
  onWarpOut: () => void;
  onExportPng: () => void;
  onOpenCredits?: () => void;
}

interface SliderSpec {
  key: keyof NeighborhoodControlsState;
  label: string;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
}

const SLIDER_SPECS: SliderSpec[] = [
  { key: 'starGain', label: 'Star Gain', min: 0.4, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'starSize', label: 'Body Scale', min: 0.4, max: 2.2, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { key: 'bloom', label: 'Bloom', min: 0, max: 1.2, step: 0.02, fmt: (v) => v.toFixed(2) },
  { key: 'exposure', label: 'Exposure', min: 0.6, max: 1.8, step: 0.02, fmt: (v) => v.toFixed(2) },
  { key: 'timeScale', label: 'Time Rate', min: 0, max: 4, step: 0.1, fmt: (v) => `${v.toFixed(1)}×` },
  { key: 'cameraDrift', label: 'Cam Drift', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'labelRangeLy', label: 'Label Range', min: 20, max: 1200, step: 10, fmt: (v) => `${Math.round(v)} ly` },
  { key: 'flareBeamIntensity', label: 'Flare/Beam', min: 0.2, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
];

const NeighborhoodDockInner: React.FC<NeighborhoodDockProps> = ({
  controls,
  selectedStellarId,
  cameraDistanceLy,
  autoTourActive,
  onChangeControls,
  onSelectStellarId,
  onZoomIn,
  onZoomOut,
  onReset,
  onRandomize,
  onToggleAutoTour,
  onWarpOut,
  onExportPng,
  onOpenCredits,
}) => {
  const [showSliders, setShowSliders] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 768
  );

  const camDistFormatted =
    controls.unitMode === 'pc'
      ? `${(cameraDistanceLy / PC_TO_LY).toFixed(2)} pc`
      : `${cameraDistanceLy < 100 ? cameraDistanceLy.toFixed(2) : Math.round(cameraDistanceLy)} ly`;

  const isTrueRatioActive =
    controls.scaleMode === 'true-ratio' ||
    (controls.scaleMode === 'auto' && Boolean(selectedStellarId) && selectedStellarId !== 'sol');
  const activeScaleLabel = isTrueRatioActive
    ? 'Scale: True Ratios (Focused)'
    : 'Scale: Compressed (Overview)';
  const selectedPhys = selectedStellarId ? STELLAR_PHYSICS_CONFIG[selectedStellarId] : undefined;

  return (
    <section
      aria-label="Stellar Neighborhood Controls"
      data-testid="neighborhood-dock"
      className="fixed bottom-[68px] left-1/2 -translate-x-1/2 z-20 w-[min(1040px,calc(100vw-1.5rem))] rounded-xl border border-slate-800 bg-[#070B14] shadow-2xl overflow-hidden"
    >
      {/* Top Action Bar + Scale HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-[#0B1220]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSliders((s) => !s)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Controls (8)</span>
            {showSliders ? (
              <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3 h-3 text-slate-400" aria-hidden="true" />
            )}
          </button>

          <select
            aria-label="Jump to stellar catalog object"
            data-testid="neighborhood-jump-select"
            value={selectedStellarId ?? ''}
            onChange={(e) => onSelectStellarId(e.target.value || null)}
            className="px-2 py-1 rounded-md border border-slate-700 bg-[#030509] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          >
            <option value="">Jump To (Overview)</option>
            {STELLAR_CATALOG.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} ({entry.distanceLy === 0 ? 'Origin' : `${entry.distanceLy.toFixed(1)} ly`})
              </option>
            ))}
          </select>

          <select
            aria-label="Render quality"
            value={controls.quality}
            onChange={(e) => onChangeControls({ quality: e.target.value as 'high' | 'balanced' })}
            className="px-2 py-1 rounded-md border border-slate-700 bg-[#030509] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          >
            <option value="high">Quality: High</option>
            <option value="balanced">Quality: Balanced</option>
          </select>

          <select
            aria-label="Radius scale mode"
            data-testid="scale-mode-select"
            value={controls.scaleMode}
            onChange={(e) => onChangeControls({ scaleMode: e.target.value as StellarScaleMode })}
            className="px-2 py-1 rounded-md border border-slate-700 bg-[#030509] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          >
            <option value="auto">{activeScaleLabel}</option>
            <option value="compressed">Scale: Compressed (Log)</option>
            <option value="true-ratio">Scale: True Ratios</option>
          </select>

          <button
            type="button"
            data-testid="texture-res-toggle-btn"
            onClick={() =>
              onChangeControls({
                textureResolution: controls.textureResolution === '2k' ? '8k' : '2k',
              })
            }
            title="Toggle Sun SDO texture resolution (2K default / optional 8K)"
            className="px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-mono text-amber-200 hover:border-amber-400/50 whitespace-nowrap"
          >
            Tex: {controls.textureResolution.toUpperCase()}
          </button>

          <button
            type="button"
            data-testid="unit-toggle-btn"
            onClick={() => onChangeControls({ unitMode: controls.unitMode === 'ly' ? 'pc' : 'ly' })}
            className="px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-mono text-sky-300 hover:border-sky-400/50 whitespace-nowrap"
          >
            Units: {controls.unitMode}
          </button>

          {selectedPhys?.spinPeriodMs && (
            <span
              data-testid="pulsar-slowmo-badge"
              className="px-2 py-1 rounded bg-sky-500/15 border border-sky-400/40 text-[11px] font-mono tabular-nums text-sky-200 whitespace-nowrap"
            >
              ×{controls.pulsarSlowdown} slow motion ({selectedPhys.spinPeriodMs} ms real)
            </span>
          )}

          {selectedStellarId === 'wise-0855' && (
            <button
              type="button"
              data-testid="wise-mode-dock-btn"
              onClick={() =>
                onChangeControls({
                  wiseViewMode: controls.wiseViewMode === 'infrared' ? 'visible' : 'infrared',
                })
              }
              className="px-2 py-1 rounded border border-fuchsia-400/45 bg-fuchsia-500/15 text-[11px] font-mono text-fuchsia-200 hover:bg-fuchsia-500/25 whitespace-nowrap"
            >
              {controls.wiseViewMode === 'infrared'
                ? 'Infrared false-color (JWST view)'
                : 'Visible (near-black plum)'}
            </button>
          )}
        </div>

        {/* Scale HUD + Primary Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(onZoomIn || onZoomOut) && (
            <div className="inline-flex items-center rounded-md border border-slate-700 bg-[#070B14] overflow-hidden">
              {onZoomOut && (
                <button
                  type="button"
                  aria-label="Zoom out"
                  data-testid="neighborhood-zoom-out-btn"
                  onClick={onZoomOut}
                  className="px-2 py-1 text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors"
                >
                  <Minus className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
              {onZoomIn && (
                <button
                  type="button"
                  aria-label="Zoom in"
                  data-testid="neighborhood-zoom-in-btn"
                  onClick={onZoomIn}
                  className="px-2 py-1 border-l border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <span
            data-testid="neighborhood-scale-hud"
            className="px-2 py-1 rounded bg-[#030509] border border-slate-800 text-[11px] font-mono tabular-nums text-slate-300 whitespace-nowrap"
          >
            Sol Dist: {camDistFormatted}
          </span>

          <button
            type="button"
            data-testid="neighborhood-autotour-btn"
            onClick={onToggleAutoTour}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
              autoTourActive
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                : 'bg-[#070B14] text-slate-200 border-slate-700 hover:text-white'
            }`}
          >
            {autoTourActive ? (
              <Square className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Play className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{autoTourActive ? 'Stop Tour' : 'Auto-Tour'}</span>
          </button>

          <button
            type="button"
            data-testid="neighborhood-randomize-btn"
            onClick={onRandomize}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
          >
            <Shuffle className="w-3 h-3 text-teal-400" aria-hidden="true" />
            <span>Randomize</span>
          </button>

          <button
            type="button"
            data-testid="neighborhood-reset-btn"
            onClick={onReset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            data-testid="neighborhood-export-png-btn"
            onClick={onExportPng}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
          >
            <Camera className="w-3 h-3 text-sky-400" aria-hidden="true" />
            <span>PNG</span>
          </button>

          {onOpenCredits && (
            <button
              type="button"
              data-testid="neighborhood-credits-btn"
              onClick={onOpenCredits}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#070B14] text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
            >
              <BookOpen className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span>Credits</span>
            </button>
          )}

          <button
            type="button"
            data-testid="neighborhood-warp-out-btn"
            onClick={onWarpOut}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-400/45 bg-amber-500/15 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
          >
            <Orbit className="w-3 h-3" aria-hidden="true" />
            <span>Warp Out</span>
          </button>
        </div>
      </div>

      {/* Expandable 8 Sliders + Layer Toggles */}
      {showSliders && (
        <div className="p-3 space-y-2.5 bg-[#070B14] max-h-[45vh] overflow-y-auto helios-scroll">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-x-3 gap-y-2">
            {SLIDER_SPECS.map((spec) => {
              const val = controls[spec.key] as number;
              return (
                <label key={spec.key} className="block space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="text-slate-400 truncate">{spec.label}</span>
                    <span className="text-slate-200 tabular-nums">{spec.fmt(val)}</span>
                  </div>
                  <input
                    type="range"
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={val}
                    data-testid={`slider-${spec.key}`}
                    onChange={(e) =>
                      onChangeControls({ [spec.key]: Number(e.target.value) } as Partial<NeighborhoodControlsState>)
                    }
                    className="w-full celestial-slider"
                  />
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/80">
            {(
              [
                { key: 'showLabels', label: 'Labels' },
                { key: 'showScaleRings', label: 'Scale Rings' },
                { key: 'showGasClouds', label: 'Gas Clouds' },
                { key: 'pmTimeLapse', label: 'PM Time-Lapse' },
                { key: 'enhancedColor', label: 'Enhanced Color' },
                { key: 'binaryExaggerated', label: 'Binary Exag.' },
                { key: 'decorativeBackdrop', label: 'HYG Backdrop (Decorative)' },
              ] as const
            ).map((t) => {
              const active = controls[t.key];
              return (
                <button
                  key={t.key}
                  type="button"
                  data-testid={`toggle-${t.key}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChangeControls({ [t.key]: !active } as Partial<NeighborhoodControlsState>)
                  }
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-[#0B1220] text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

export const NeighborhoodDock = React.memo(NeighborhoodDockInner);
