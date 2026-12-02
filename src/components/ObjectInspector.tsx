import React from 'react';
import { AlertTriangle, ExternalLink, Navigation, X } from 'lucide-react';
import { formatLookbackTime, PC_TO_LY } from '../astronomy/coords';
import { STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';

interface ObjectInspectorProps {
  stellarId: string;
  unitMode: 'ly' | 'pc';
  binaryExaggerated: boolean;
  onFlyTo: () => void;
  onClose: () => void;
}

export const ObjectInspector: React.FC<ObjectInspectorProps> = ({
  stellarId,
  unitMode,
  binaryExaggerated,
  onFlyTo,
  onClose,
}) => {
  const entry = STELLAR_CATALOG_BY_ID[stellarId];
  if (!entry) return null;

  const formatDistWithUnc = () => {
    if (entry.distanceLy === 0) return `0.00 ${unitMode} (Origin)`;
    if (unitMode === 'pc') {
      const uncP = (entry.distanceUncertaintyPlusLy / PC_TO_LY).toFixed(
        entry.distancePc < 10 ? 3 : 1
      );
      const uncM = (entry.distanceUncertaintyMinusLy / PC_TO_LY).toFixed(
        entry.distancePc < 10 ? 3 : 1
      );
      const val =
        entry.distancePc < 10
          ? entry.distancePc.toFixed(3)
          : Math.round(entry.distancePc).toLocaleString('en-US');
      return uncP === uncM ? `${val} ± ${uncP} pc` : `${val} +${uncP}/−${uncM} pc`;
    }
    const uncP =
      entry.distanceUncertaintyPlusLy < 1
        ? entry.distanceUncertaintyPlusLy.toFixed(4)
        : Math.round(entry.distanceUncertaintyPlusLy).toLocaleString('en-US');
    const uncM =
      entry.distanceUncertaintyMinusLy < 1
        ? entry.distanceUncertaintyMinusLy.toFixed(4)
        : Math.round(entry.distanceUncertaintyMinusLy).toLocaleString('en-US');
    const val =
      entry.distanceLy < 100
        ? entry.distanceLy.toFixed(2)
        : Math.round(entry.distanceLy).toLocaleString('en-US');
    return uncP === uncM ? `${val} ± ${uncP} ly` : `${val} +${uncP}/−${uncM} ly`;
  };

  return (
    <aside
      aria-label={`Object telemetry for ${entry.name}`}
      data-testid="neighborhood-object-inspector"
      className="fixed top-16 right-3 z-20 w-[340px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-11.5rem)] md:max-h-[calc(100vh-15.5rem)] flex flex-col rounded-xl border border-slate-800 bg-[#070B14] shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 py-3 border-b border-slate-800 bg-[#0B1220]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: entry.accentColor }}
            />
            <h2 className="font-display text-sm font-semibold text-slate-100 truncate">
              {entry.name}
            </h2>
          </div>
          <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
            {entry.spectralClass}
            {entry.secondaryName ? ` · ${entry.secondaryName}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="inspector-flyto-btn"
            onClick={onFlyTo}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30 text-[11px] font-medium whitespace-nowrap"
          >
            <Navigation className="w-3 h-3" aria-hidden="true" />
            <span>Fly To</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            data-testid="inspector-close-btn"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto helios-scroll p-4 space-y-3.5 text-xs">
        {/* Notices & Scientific Caveats */}
        {entry.isContestedDistance && (
          <div
            data-testid="contested-distance-banner"
            className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 space-y-1"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Contested Distance</span>
            </div>
            {entry.distanceNote && (
              <p className="text-[11px] text-amber-100/90 leading-relaxed">{entry.distanceNote}</p>
            )}
          </div>
        )}

        {entry.falseColorLabel && (
          <div className="px-2.5 py-1.5 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/10 text-[11px] font-mono text-fuchsia-200">
            {entry.falseColorLabel}
          </div>
        )}

        {entry.companion && (
          <div className="p-2.5 rounded-lg border border-sky-500/30 bg-[#0B1220] space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-sky-200">Binary: {entry.companion.name}</span>
              <span className="font-mono text-[10px] text-amber-300">
                {binaryExaggerated ? 'Exaggerated sep' : 'Compact sep'}
              </span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 tabular-nums">
              {entry.companion.spectralClass} · {entry.companion.tempK.toLocaleString('en-US')} K ·{' '}
              {entry.companion.massSolar} M☉ · P = {entry.companion.orbitalPeriodYears} yr · True sep{' '}
              {entry.companion.trueAngularSepArcsec}
            </p>
          </div>
        )}

        {/* Astrometry & Kinematics Telemetry Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">ICRS RA (J2000)</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.raDisplay}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">ICRS Dec (J2000)</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.decDisplay}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Distance</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {formatDistWithUnc()}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Lookback Time</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-sky-300">
              {formatLookbackTime(entry.lookbackYears)}
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Effective Temp</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.tempK.toLocaleString('en-US')} K
            </div>
          </div>
          <div className="p-2 rounded-lg bg-[#0B1220] border border-slate-800">
            <div className="text-[10px] font-mono uppercase text-slate-400">Mass / Radius</div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
              {entry.massSolar} M☉ ·{' '}
              {entry.radiusKm ? `${entry.radiusKm} km` : `${entry.radiusSolar} R☉`}
            </div>
          </div>
        </div>

        {entry.properMotion && (
          <div className="p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-400">Proper Motion</div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-teal-300">
                {entry.properMotion.totalArcsecYr.toFixed(3)}″/yr
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-mono uppercase text-slate-400">Transverse vₜ</div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-100">
                {entry.properMotion.transverseVelKmS.toFixed(1)} km/s
              </div>
            </div>
          </div>
        )}

        {/* Unique Signature & Navigation Role */}
        <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300">
            Physical Signature
          </div>
          <div className="text-xs font-semibold text-slate-100">{entry.signatureTitle}</div>
          <p className="text-[11px] text-slate-300 leading-relaxed">{entry.signatureDescription}</p>
          <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span className="font-mono text-slate-300">Role:</span> {entry.navigationRole}
          </p>
        </div>

        {/* TRAPPIST-1 Transiting System Table */}
        {entry.trappistPlanets && (
          <div className="p-3 rounded-lg bg-[#0B1220] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300">
                7 Transiting Worlds (b–h)
              </span>
              <span className="text-[10px] font-mono text-slate-400">3 in HZ (e, f, g)</span>
            </div>
            <div className="space-y-1">
              {entry.trappistPlanets.map((tp) => (
                <div
                  key={tp.letter}
                  className="flex items-center justify-between text-[11px] font-mono tabular-nums py-0.5 border-b border-slate-800/60 last:border-none"
                >
                  <span className="flex items-center gap-1.5 text-slate-200">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: tp.colorHex }}
                    />
                    TRAPPIST-1{tp.letter}
                    {tp.inHabitableZone && (
                      <span className="px-1 rounded bg-teal-500/20 text-teal-300 text-[9px]">
                        HZ
                      </span>
                    )}
                  </span>
                  <span className="text-slate-400">
                    {tp.periodDays.toFixed(2)} d · {tp.radiusEarth.toFixed(2)} R⊕
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Authoritative Source Citation */}
        <div className="p-2.5 rounded-lg bg-[#0A101D] border border-slate-800 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase text-slate-400">Source Citation</div>
            <div className="text-[11px] font-medium text-sky-300 mt-0.5">{entry.sourceName}</div>
            <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">{entry.sourceDetails}</p>
          </div>
          <a
            href={entry.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#070B14] text-[10px] font-mono text-slate-200 hover:text-white hover:border-sky-400/50 shrink-0"
          >
            <span>Ref</span>
            <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </aside>
  );
};
