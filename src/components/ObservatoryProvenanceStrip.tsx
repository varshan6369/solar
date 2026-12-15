import React, { useEffect, useRef, useState } from 'react';
import type { EphemerisFrame, EphemerisProvenance } from '../astronomy/horizonsVectors';
import type { SkySurveyId } from '../astronomy/healpix';
import type { MarkerMode, MarsLayerMode, ScaleMode } from './AutoMarkersOverlay';
import { ESCAPE_PRIORITY, registerEscapeHandler } from '../hooks/escapeStack';

interface ObservatoryProvenanceStripProps {
  ephemerisSource: EphemerisProvenance;
  ephemerisFrame: EphemerisFrame;
  scaleMode: ScaleMode;
  markerMode: MarkerMode;
  skySurvey: SkySurveyId;
  marsLayer: MarsLayerMode;
  onToggleScaleMode: () => void;
  onCycleMarkerMode: () => void;
  onChangeSkySurvey: (survey: SkySurveyId) => void;
  onToggleMarsLayer: () => void;
  onToggleEphemerisFrame: () => void;
}

const SURVEY_LABELS: Record<SkySurveyId, string> = {
  'dss2-color': 'Color',
  '2mass-color': 'Infrared',
  'minimal-stars': 'Stars',
};

const SURVEY_ORDER: ReadonlyArray<SkySurveyId> = ['dss2-color', '2mass-color', 'minimal-stars'];

const MARKER_LABELS: Record<MarkerMode, string> = {
  auto: 'Auto',
  always: 'On',
  off: 'Off',
};

/**
 * Plain-English observatory control strip with a compact Guide popover explaining
 * ephemeris provenance, 1:1 spacing vs planet radii, reference frames, sky surveys,
 * Mars imagery layers, and flight-deck units. Sized with >=40px mobile touch targets.
 */
export const ObservatoryProvenanceStrip: React.FC<ObservatoryProvenanceStripProps> = ({
  ephemerisSource,
  ephemerisFrame,
  scaleMode,
  markerMode,
  skySurvey,
  marsLayer,
  onToggleScaleMode,
  onCycleMarkerMode,
  onChangeSkySurvey,
  onToggleMarsLayer,
  onToggleEphemerisFrame,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isLive = ephemerisSource === 'horizons-live';

  useEffect(() => {
    if (!guideOpen) return;
    const offEsc = registerEscapeHandler('provenance-guide-popover', ESCAPE_PRIORITY.POPOVER, () => {
      setGuideOpen(false);
      return true;
    });
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setGuideOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      offEsc();
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [guideOpen]);

  const handleCycleSurvey = () => {
    const idx = SURVEY_ORDER.indexOf(skySurvey);
    onChangeSkySurvey(SURVEY_ORDER[(idx + 1) % SURVEY_ORDER.length]);
  };

  return (
    <div ref={rootRef} className="pointer-events-auto relative z-30 flex flex-col items-center px-2">
      {guideOpen && (
        <div
          role="dialog"
          aria-label="Observatory Guide"
          className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(92vw,400px)] rounded-2xl glass-panel-elevated px-4 py-3.5 text-left text-[12px] leading-relaxed text-slate-200 z-40"
        >
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/[0.1]">
            <h3 className="font-display text-[13px] font-semibold text-white tracking-tight">
              Observatory guide
            </h3>
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="min-h-[28px] px-2.5 rounded-lg text-[11px] glass-control text-slate-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              Close
            </button>
          </div>
          <dl className="space-y-2 text-[11.5px] text-slate-300">
            <div>
              <dt className="font-medium text-sky-200">1:1 Spacing vs Compact</dt>
              <dd className="text-slate-300/90">
                1:1 Spacing preserves real planetary distance ratios while enlarging planet spheres slightly so you can spot them. Compact pulls outer planets closer for overview framing.
              </dd>
            </div>
            <div>
              <dt className="font-medium text-emerald-200">JPL Live vs Analytical</dt>
              <dd className="text-slate-300/90">
                Live state vectors come from NASA JPL Horizons interpolated continuously. Analytical fallback uses local orbital models whenever offline.
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-100">Frame: Sun vs SSB</dt>
              <dd className="text-slate-300/90">
                Sun centers on our star (500@10). SSB centers on the Solar System Barycenter (500@0), revealing the Sun&apos;s slight wobble around Jupiter and Saturn.
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-100">Sky Survey &amp; Mars Layer</dt>
              <dd className="text-slate-300/90">
                Switch real sky plates between visible color (DSS2), near-infrared (2MASS), or stars only. Near Mars, switch Viking true-color albedo with MOLA elevation relief.
              </dd>
            </div>
            <div>
              <dt className="font-medium text-amber-200">Solar Lighting (Compressed)</dt>
              <dd className="text-slate-300/90">
                Uses compressed heliocentric exposure (r<sup>−0.22</sup>, not raw 1/r²) so Mercury and Venus pop brighter while Jupiter–Neptune stay visible instead of dropping 6,028× into black.
              </dd>
            </div>
            <div className="pt-1.5 border-t border-white/[0.08] font-mono text-[10.5px] text-slate-400 tabular-nums">
              AU = Earth–Sun distance · m/s² = gravity/drag · kg/m³ = air density · TTI = time to impact
            </div>
          </dl>
        </div>
      )}

      <div
        data-testid="observatory-provenance-strip"
        className="flex items-center max-w-[calc(100vw-1rem)] overflow-x-auto scrollbar-none glass-panel rounded-full px-1 text-[10.5px] font-medium text-white/90"
      >
        <div
          className="flex items-center gap-1.5 min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0"
          title={
            isLive
              ? `Live JPL Horizons state vectors (${ephemerisFrame === 'ssb' ? 'SSB 500@0' : 'Heliocentric 500@10'})`
              : 'Local analytical orbital model active'
          }
        >
          <span
            className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
              isLive ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]' : 'bg-amber-400/90'
            }`}
            aria-hidden="true"
          />
          <span className={isLive ? 'text-emerald-200' : 'text-amber-200'}>
            {isLive ? 'JPL Live' : 'Analytical'}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleScaleMode}
          className={`min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70 ${
            scaleMode === 'true-1to1' ? 'text-sky-200' : 'text-slate-300'
          }`}
        >
          {scaleMode === 'true-1to1' ? '1:1 Spacing' : 'Compact'}
        </button>

        <button
          type="button"
          onClick={onToggleEphemerisFrame}
          className={`min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70 ${
            ephemerisFrame === 'ssb' ? 'text-sky-200' : 'text-slate-200'
          }`}
        >
          Frame: {ephemerisFrame === 'ssb' ? 'SSB' : 'Sun'}
        </button>

        <button
          type="button"
          onClick={onCycleMarkerMode}
          className="min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.09] text-slate-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70"
        >
          Markers: {MARKER_LABELS[markerMode]}
        </button>

        <button
          type="button"
          onClick={handleCycleSurvey}
          className="min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.09] text-sky-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70"
        >
          Sky: {SURVEY_LABELS[skySurvey]}
        </button>

        <button
          type="button"
          onClick={onToggleMarsLayer}
          className={`min-h-[34px] sm:min-h-[28px] px-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70 ${
            marsLayer === 'mars-mola' ? 'text-amber-200' : 'text-slate-200'
          }`}
        >
          Mars: {marsLayer === 'mars-mola' ? 'Elevation' : 'Color'}
        </button>

        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          aria-expanded={guideOpen}
          aria-label="Open observatory guide"
          className={`min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[30px] px-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-white/[0.1] rounded-r-xl focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-300/70 ${
            guideOpen ? 'bg-sky-400/18 text-sky-200' : 'text-slate-300'
          }`}
        >
          ?
        </button>
      </div>
    </div>
  );
};
