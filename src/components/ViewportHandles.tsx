import React from 'react';
import { Compass, Minus, Plus } from 'lucide-react';
import { CameraMode, CameraPresetKind, MilkyWayZoomKind, ViewMode } from '../three/SolarSystemCanvas';

interface ViewportHandlesProps {
  viewMode: ViewMode;
  cameraMode: CameraMode;
  flySpeed: number;
  azimuthDeg: number;
  elevationDeg: number;
  cameraDistanceUnits: number;
  onSelectPreset: (preset: CameraPresetKind) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onMilkyWayZoom?: (kind: MilkyWayZoomKind) => void;
}

const ViewportHandlesInner: React.FC<ViewportHandlesProps> = ({
  viewMode,
  cameraMode,
  flySpeed,
  azimuthDeg,
  elevationDeg,
  cameraDistanceUnits,
  onSelectPreset,
  onZoomIn,
  onZoomOut,
  onMilkyWayZoom,
}) => {
  const isGalaxy = viewMode === 'milkyway';
  const distanceKly = cameraDistanceUnits * 0.5;

  return (
    <div
      aria-label="Camera orientation and zoom handles"
      data-testid="viewport-handles"
      className="pointer-events-auto hidden md:flex flex-col gap-2 fixed bottom-[68px] left-4 z-20 p-2.5 rounded-xl border border-slate-700/80 shadow-2xl text-slate-200"
      style={{ backgroundColor: 'rgba(10, 14, 24, 0.94)' }}
    >
      {/* Live 3D Orientation Gimbal Compass */}
      <div className="flex items-center gap-2.5 pb-1.5 border-b border-slate-800/90">
        <div
          aria-hidden="true"
          className="relative w-9 h-9 rounded-full border border-sky-400/40 bg-[#060911] flex items-center justify-center shrink-0"
        >
          <div
            className="w-6 h-6 flex items-center justify-center transition-transform duration-150"
            style={{ transform: `rotate(${-azimuthDeg}deg)` }}
          >
            <Compass className="w-4 h-4 text-sky-400" />
          </div>
        </div>
        <div className="font-mono text-[10px] leading-tight tabular-nums">
          <div className="text-slate-400">GIMBAL</div>
          <div className="text-sky-300">
            AZ {Math.round(((azimuthDeg % 360) + 360) % 360)}°
          </div>
          <div className="text-amber-300">EL {Math.round(elevationDeg)}°</div>
        </div>
      </div>

      {/* Camera View Angle Handles */}
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          data-testid="handle-top"
          onClick={() => onSelectPreset('ecliptic-top')}
          className="px-2 py-1 rounded text-[10px] font-mono bg-[#111829] hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border border-slate-800 hover:border-sky-400/50 transition-colors"
        >
          Top
        </button>
        <button
          type="button"
          data-testid="handle-edge"
          onClick={() => onSelectPreset('ecliptic-edge')}
          className="px-2 py-1 rounded text-[10px] font-mono bg-[#111829] hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border border-slate-800 hover:border-sky-400/50 transition-colors"
        >
          Edge
        </button>
        <button
          type="button"
          data-testid="handle-pole"
          onClick={() => onSelectPreset('north-pole')}
          className="px-2 py-1 rounded text-[10px] font-mono bg-[#111829] hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border border-slate-800 hover:border-sky-400/50 transition-colors"
        >
          North
        </button>
        <button
          type="button"
          data-testid="handle-apex"
          onClick={() => onSelectPreset('apex')}
          className="px-2 py-1 rounded text-[10px] font-mono bg-[#111829] hover:bg-amber-500/20 text-slate-300 hover:text-amber-200 border border-slate-800 hover:border-amber-400/50 transition-colors"
        >
          3/4
        </button>
      </div>

      {/* Zoom / Flight Throttle / Milky Way Scale Handles */}
      <div className="flex items-center gap-1 pt-0.5">
        <button
          type="button"
          data-testid="handle-zoom-in"
          onClick={
            isGalaxy && cameraMode === 'orbit' && onMilkyWayZoom
              ? () => onMilkyWayZoom('in')
              : onZoomIn
          }
          title={
            cameraMode === 'free'
              ? 'Increase flight speed'
              : isGalaxy
                ? 'Zoom In toward Milky Way'
                : 'Zoom in'
          }
          aria-label={
            cameraMode === 'free'
              ? 'Increase flight speed'
              : isGalaxy
                ? 'Zoom In toward Milky Way'
                : 'Zoom in'
          }
          className="flex-1 inline-flex items-center justify-center py-1 rounded bg-[#111829] hover:bg-emerald-500/20 text-slate-300 hover:text-emerald-200 border border-slate-800 hover:border-emerald-400/50 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid="handle-zoom-out"
          onClick={
            isGalaxy && cameraMode === 'orbit' && onMilkyWayZoom
              ? () => onMilkyWayZoom('out')
              : onZoomOut
          }
          title={
            cameraMode === 'free'
              ? 'Decrease flight speed'
              : isGalaxy
                ? 'Zoom Out from Milky Way'
                : 'Zoom out'
          }
          aria-label={
            cameraMode === 'free'
              ? 'Decrease flight speed'
              : isGalaxy
                ? 'Zoom Out from Milky Way'
                : 'Zoom out'
          }
          className="flex-1 inline-flex items-center justify-center py-1 rounded bg-[#111829] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-slate-800 hover:border-rose-400/50 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {isGalaxy && (
        <div
          data-testid="mw-distance-readout"
          className="pt-0.5 border-t border-slate-800/90 font-mono text-[9.5px] leading-tight text-cyan-300 tabular-nums text-center"
        >
          {distanceKly >= 100
            ? `${Math.round(distanceKly).toLocaleString()}k ly`
            : `${distanceKly.toFixed(1)}k ly`}
        </div>
      )}

      {cameraMode === 'free' && (
        <div className="pt-0.5 border-t border-slate-800/90 font-mono text-[9.5px] leading-tight text-emerald-300/95 tabular-nums text-center">
          <div>{Math.round(flySpeed)} u/s · Shift 3×</div>
          <div className="text-slate-400">WASD · Q/E · Drag</div>
        </div>
      )}
    </div>
  );
};

export const ViewportHandles = React.memo(ViewportHandlesInner);
