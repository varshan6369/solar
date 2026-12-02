import React, { useEffect } from 'react';
import { ExternalLink, X } from 'lucide-react';

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
}

const CREDIT_ITEMS = [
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
    source: 'ESA Gaia DR3 · CDS SIMBAD · Hipparcos',
    url: 'https://simbad.cds.unistra.fr/simbad/',
    details:
      'ICRS J2000 right ascension, declination, trigonometric parallaxes, and proper motions for Sol, Proxima, Barnard’s Star, Sirius A+B, Vega, Van Maanen’s Star, Luhman 16, WISE 0855, and Betelgeuse (Joyce et al. 2020 / Harper et al. 2017).',
  },
  {
    title: 'Transiting Exoplanets & Neutron Star Catalogues',
    source: 'NASA Exoplanet Archive · ATNF Pulsar Catalogue',
    url: 'https://www.atnf.csiro.au/research/pulsar/psrcat/',
    details:
      'TRAPPIST-1 seven-planet orbital periods and habitable zone radii (Agol et al. 2021) plus neutron star spin periods, glitches, and distance uncertainties for RX J1856.5−3754, Vela Pulsar, and Geminga.',
  },
];

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="credits-modal-title"
      data-testid="credits-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(3, 5, 11, 0.86)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#0A101D] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2
              id="credits-modal-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              Mission Data, Ephemeris & Asset Credits
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Scientific catalogs, open planetary cartography, and spacecraft models used in Helios.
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

        <div className="divide-y divide-slate-800/80 max-h-[68vh] overflow-y-auto px-5 py-2">
          {CREDIT_ITEMS.map((item) => (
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
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-[#070B14] text-[11px] text-slate-400">
          <span>Solar System Scope textures attributed under CC BY 4.0.</span>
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
