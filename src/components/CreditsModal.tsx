import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { STELLAR_ASSET_MANIFEST } from '../astronomy/assetManifest';
import { EXTRA_SOURCE_CREDITS } from '../astronomy/provenanceCatalog';

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
}

const CATALOG_CREDIT_ITEMS = [
  {
    title: 'Planetary & Lunar Surface Textures',
    source: 'Solar System Scope (CC BY 4.0)',
    url: 'https://www.solarsystemscope.com/textures/',
    details:
      'High-resolution equirectangular planetary albedos, Earth day/night/cloud/normal/specular maps, and planetary ring profiles.',
  },
  {
    title: 'Mission Mosaics & Elevation Relief',
    source: 'USGS Astrogeology Science Center',
    url: 'https://astrogeology.usgs.gov/search',
    details:
      'MESSENGER MDIS Mercury global mosaic, LRO LOLA/WAC lunar elevation data, and Mars MOLA / Viking topography.',
  },
  {
    title: 'Spacecraft & Small-Body 3D Models',
    source: 'NASA 3D Resources (Public Domain)',
    url: 'https://science.nasa.gov/3d-resources/',
    details:
      'Photogrammetric Phobos & Deimos meshes plus high-detail 3D spacecraft models for ISS, JWST, Juno, and Voyager 1.',
  },
  {
    title: 'Orbital Ephemerides (3000 BC – 3000 AD)',
    source: 'NASA / JPL Solar System Dynamics — Table 2',
    url: 'https://ssd.jpl.nasa.gov/planets/approx_pos.html',
    details:
      'Consistent Standish JPL Table 2a/2b Keplerian elements and secular rates with Newton–Raphson solver and N-body perturbation metrics.',
  },
  {
    title: 'J2000 Stellar Astrometry & Constellations',
    source: 'HYG Astronomical Star Catalog',
    url: 'https://github.com/astronexus/HYG-Database',
    details:
      'B-V color-index spectral classification and J2000 equatorial-to-ecliptic star positions for the 56,000-star parallax field.',
  },
  {
    title: 'Stellar Neighborhood Astrometry & Parallaxes',
    source: 'ESA Gaia DR3 · CDS SIMBAD · CHARA/MIRC (Monnier 2012)',
    url: 'https://simbad.cds.unistra.fr/simbad/',
    details:
      'ICRS J2000 right ascension, declination, trigonometric parallaxes, Vega gravity darkening (T ∝ g^0.231), and proper motions for all 13 neighborhood targets.',
  },
  {
    title: 'Transiting Exoplanets & Neutron Star Catalogues',
    source: 'NASA Exoplanet Archive · ATNF Pulsar Catalogue',
    url: 'https://www.atnf.csiro.au/research/pulsar/psrcat/',
    details:
      'TRAPPIST-1 seven-planet orbital periods (1.5–19 d, Agol et al. 2021) plus neutron star spin periods (Vela 89 ms, Geminga 237 ms) and thermal parameters.',
  },
  {
    title: 'Observatory Scenario Architecture & GlobeBrowsing Concepts',
    source: 'OpenSpace Project (MIT License, Copyright 2014–2026)',
    url: 'https://github.com/OpenSpace/OpenSpace',
    details:
      'Scenario profile structure (default, eclipse, nightsky, missions, spaceweather) and public planetary WMTS layer patterns adapted under MIT license with attribution.',
  },
  {
    title: 'Planetary WMTS Tile Mosaics & Shaded Relief',
    source: 'NASA Solar System Treks (Public Domain)',
    url: 'https://trek.nasa.gov/',
    details:
      'Live OGC equirectangular WMTS visual imagery and color shaded-relief mosaics for Moon (LRO WAC/LOLA), Mars (Viking/MOLA), Mercury (MESSENGER MDIS), Ceres (Dawn), and Vesta (Dawn).',
  },
];

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<'assets' | 'catalogs'>('assets');
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector =
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const root = dialogRef.current;
    const initialList = root ? Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)) : [];
    initialList[0]?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && root) {
        const items = Array.from(root.querySelectorAll<HTMLElement>(focusableSelector));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocused?.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      data-testid="credits-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-2xl rounded-2xl glass-panel-elevated overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2
              id="credits-modal-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              Mission Data, 3D Models &amp; Asset Credits
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Verified CC0, CC BY 4.0, and public-domain models, textures, and observational references.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close credits"
            data-testid="credits-close-btn"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-5 py-2.5 border-b border-slate-800 bg-[#070B14]">
          <button
            type="button"
            onClick={() => setTab('assets')}
            className={`px-3 py-1 rounded-md text-xs font-mono border transition-colors ${
              tab === 'assets'
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#0B1220] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Stellar Asset Manifest ({STELLAR_ASSET_MANIFEST.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('catalogs')}
            className={`px-3 py-1 rounded-md text-xs font-mono border transition-colors ${
              tab === 'catalogs'
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-[#0B1220] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Catalogs &amp; Ephemerides ({CATALOG_CREDIT_ITEMS.length + EXTRA_SOURCE_CREDITS.length})
          </button>
        </div>

        <div className="divide-y divide-slate-800/80 max-h-[64vh] overflow-y-auto px-5 py-2 helios-scroll">
          {tab === 'assets'
            ? STELLAR_ASSET_MANIFEST.map((asset) => (
                <div key={asset.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-slate-700 bg-[#070B14] text-slate-300">
                          {asset.kind}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300">
                          {asset.license}
                        </span>
                        {asset.optional && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-slate-700 text-slate-400">
                            optional
                          </span>
                        )}
                      </div>
                      <h3 className="text-xs font-semibold text-slate-100 mt-1">
                        {asset.targetName} — {asset.name}
                      </h3>
                      <p className="text-[11px] text-sky-300 mt-0.5">{asset.author}</p>
                    </div>
                    <a
                      href={asset.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1322] text-[11px] font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition-colors shrink-0"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  {asset.localPath && (
                    <p className="text-[10px] font-mono text-amber-200/90 bg-[#070B14] border border-slate-800 rounded px-2 py-1 break-all">
                      Local path: {asset.localPath}
                      {asset.optional8kLocalPath ? `  (8K: ${asset.optional8kLocalPath})` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400 leading-relaxed">{asset.notes}</p>
                </div>
              ))
            : CATALOG_CREDIT_ITEMS.map((item) => (
                <div key={item.title} className="py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
                        {item.title}
                      </h3>
                      <p className="text-xs text-sky-300 mt-0.5">{item.source}</p>
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1322] text-[11px] font-medium text-slate-200 hover:text-white hover:border-sky-400/50 transition-colors shrink-0"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{item.details}</p>
                </div>
              ))}
          {tab === 'catalogs' &&
            EXTRA_SOURCE_CREDITS.map((extra) => (
              <div key={extra.name} className="py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
                      {extra.name}
                    </h3>
                    <p className="text-xs text-emerald-300/90 font-mono mt-0.5">{extra.license}</p>
                  </div>
                </div>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{extra.detail}</p>
              </div>
            ))}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-[#070B14] text-[11px] text-slate-400">
          <span>Missing local assets automatically fall back to physics-driven shaders.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
