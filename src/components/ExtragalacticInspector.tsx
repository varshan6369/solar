import React from 'react';
import { motion } from 'motion/react';
import { INSPECTOR_RIGHT_MOTION } from '../utils/panelMotion';
import { Crosshair, X } from 'lucide-react';
import { EXTRAGALACTIC_BY_ID } from '../astronomy/extragalacticCatalog';
import { TelescopeMediaStrip } from './TelescopeMediaStrip';

interface ExtragalacticInspectorProps {
  selectedId: string | null;
  onClose: () => void;
  onFocus: (id: string) => void;
  onEnterInnerTier?: () => void;
}

const TIER_TITLES: Record<string, string> = {
  localgroup: 'Local Group · Tier 4',
  virgo: 'Virgo Supercluster · Tier 5',
  supercluster: 'Laniakea Supercluster · Tier 6',
  cosmicweb: 'Cosmic Web · Tier 7',
  universe: 'Observable Universe · Tier 8',
};

export const ExtragalacticInspector: React.FC<ExtragalacticInspectorProps> = ({
  selectedId,
  onClose,
  onFocus,
  onEnterInnerTier,
}) => {
  if (!selectedId) return null;
  const entry = EXTRAGALACTIC_BY_ID[selectedId];
  if (!entry) return null;

  const isHomeNode =
    entry.id === 'lg-milky-way' ||
    entry.id === 'vg-local-group' ||
    entry.id === 'sc-local-group' ||
    entry.id === 'cw-laniakea-node' ||
    entry.id === 'uni-laniakea';

  return (
    <motion.aside
      {...INSPECTOR_RIGHT_MOTION}
      data-testid="extragalactic-inspector"
      className="fixed top-[72px] right-3 sm:right-5 z-30 w-[min(324px,calc(100vw-24px))] max-h-[calc(100vh-260px)] overflow-y-auto inspector-scroll glass-panel-elevated rounded-2xl text-slate-100 pointer-events-auto"
    >
      {/* Accent hairline */}
      <div className="h-[2px] w-full" style={{ backgroundColor: entry.accentHex }} />

      <div className="p-4 space-y-3.5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-400">
              {TIER_TITLES[entry.tier] ?? 'Deep Space'}
            </p>
            <h2 className="text-base font-semibold tracking-tight text-white leading-snug mt-0.5">
              {entry.name}
            </h2>
            <p className="text-[11px] font-mono text-slate-300 mt-0.5">
              {entry.classification}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unboxed 2x2 tabular-nums metric grid */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-white/10 py-3 font-mono tabular-nums">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Distance</div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.distanceLabel}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Light Travel</div>
            <div className="text-xs text-sky-300 mt-0.5">{entry.lightTimeLabel}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Span / Diameter</div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.diameterLabel}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500">Mass / Redshift</div>
            <div className="text-xs text-slate-100 mt-0.5">{entry.massOrRedshift}</div>
          </div>
        </div>

        {/* Summary */}
        <p className="text-xs leading-relaxed text-slate-300">{entry.summary}</p>

        {/* Key highlights */}
        {entry.highlights.length > 0 && (
          <ul className="space-y-1.5 text-[11px] text-slate-400 border-t border-white/10 pt-2.5">
            {entry.highlights.map((h) => (
              <li key={h} className="flex items-start gap-2">
                <span
                  className="mt-1.5 w-1 h-1 rounded-full shrink-0"
                  style={{ backgroundColor: entry.accentHex }}
                />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Real Telescope Imagery & Mission Videos (NASA / Hubble / JWST / Chandra) */}
        <TelescopeMediaStrip
          query={
            entry.id.includes('andromeda') || entry.id.includes('m31')
              ? 'Andromeda galaxy Hubble'
              : entry.id.includes('triangulum') || entry.id.includes('m33')
                ? 'Triangulum galaxy M33 Hubble'
                : entry.id.includes('virgo') || entry.id.includes('m87')
                  ? 'M87 galaxy Hubble'
                  : entry.id.includes('centaurus')
                    ? 'Centaurus A galaxy'
                    : entry.id.includes('cmb') || entry.id.includes('horizon')
                      ? 'Planck cosmic microwave background'
                      : entry.id.includes('magellanic') || entry.id.includes('lmc')
                        ? 'Large Magellanic Cloud Hubble'
                        : entry.id.includes('smc')
                          ? 'Small Magellanic Cloud Hubble'
                          : entry.id.includes('web') || entry.id.includes('void') || entry.id.includes('wall')
                            ? 'cosmic web dark matter galaxy cluster'
                            : `${entry.name.split('(')[0].trim()} galaxy telescope`
          }
          label="Telescope Observations"
          includeVideo
          limit={3}
        />

        {/* Actions */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onFocus(entry.id)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full glass-control text-xs font-medium text-white cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-300" />
            <span>Center View</span>
          </button>
          {isHomeNode && onEnterInnerTier && (
            <button
              type="button"
              onClick={onEnterInnerTier}
              className="flex-1 inline-flex items-center justify-center px-3 py-1.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-medium text-sky-200 transition-colors cursor-pointer"
            >
              Zoom Inside
            </button>
          )}
        </div>
      </div>
    </motion.aside>
  );
};
