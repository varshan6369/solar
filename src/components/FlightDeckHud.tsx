import React from 'react';
import type { SpaceshipTelemetry } from '../three/playerSpaceship';

interface FlightDeckHudProps {
  telemetry: SpaceshipTelemetry;
  visible: boolean;
}

function formatAltitude(altKm: number | undefined): string {
  if (altKm === undefined || !Number.isFinite(altKm)) return '---';
  if (altKm >= 1_000_000) return `${(altKm / 149_597_870.7).toFixed(3)} AU`;
  if (altKm >= 10_000) return `${Math.round(altKm).toLocaleString('en-US')} km`;
  return `${altKm.toFixed(1)} km`;
}

/**
 * Toggleable aerospace Flight Deck avionics overlay inside spaceship pilot mode.
 * Displays artificial horizon ladder, live prograde velocity vector, nearest solid-body
 * gravity, barometric atmospheric drag, altitude, and impact alerts.
 */
export const FlightDeckHud: React.FC<FlightDeckHudProps> = ({ telemetry, visible }) => {
  if (!visible) return null;

  const pitch = Number.isFinite(telemetry.pitchDeg) ? telemetry.pitchDeg : 0;
  const roll = Number.isFinite(telemetry.rollDeg) ? telemetry.rollDeg : 0;
  const grav = telemetry.gravityAccelMs2 ?? 0;
  const drag = telemetry.dragAccelMs2 ?? 0;
  const atmo = telemetry.atmosphereDensityKgM3 ?? 0;
  const contact = telemetry.contactState ?? 'clear';
  const tti = telemetry.timeToImpactS ?? null;
  const proX = (telemetry.progradeOffsetX ?? 0) * 44;
  const proY = (telemetry.progradeOffsetY ?? 0) * 44;

  const contactStyle =
    contact === 'impact'
      ? 'border-rose-400/70 bg-rose-950/75 text-rose-100'
      : contact === 'atmosphere'
        ? 'border-amber-400/60 bg-amber-950/60 text-amber-100'
        : 'border-white/[0.11] bg-[#04070f]/75 text-emerald-200/90';

  const contactLabel =
    contact === 'impact'
      ? 'SURFACE CONTACT'
      : contact === 'atmosphere'
        ? 'ATMO DRAG'
        : 'CLEAR';

  return (
    <div
      data-testid="flight-deck-hud"
      className="pointer-events-none fixed inset-0 z-20 select-none"
      aria-label="Flight Deck Avionics"
    >
      {/* Dynamic Artificial Horizon Pitch Ladder & Prograde Vector Pip */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative w-56 h-40 overflow-hidden opacity-75">
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              transform: `rotate(${(-roll).toFixed(1)}deg) translateY(${Math.max(
                -42,
                Math.min(42, pitch * 1.1)
              ).toFixed(1)}px)`,
            }}
          >
            <svg viewBox="0 0 220 120" className="w-full h-full">
              {/* Horizon line */}
              <line x1="16" y1="60" x2="86" y2="60" stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="1" />
              <line x1="134" y1="60" x2="204" y2="60" stroke="#38bdf8" strokeOpacity="0.45" strokeWidth="1" />
              {/* +10 / -10 pitch rungs */}
              <line x1="56" y1="38" x2="88" y2="38" stroke="#7dd3fc" strokeOpacity="0.3" strokeWidth="0.9" />
              <line x1="132" y1="38" x2="164" y2="38" stroke="#7dd3fc" strokeOpacity="0.3" strokeWidth="0.9" />
              <line x1="56" y1="82" x2="88" y2="82" stroke="#7dd3fc" strokeOpacity="0.3" strokeWidth="0.9" />
              <line x1="132" y1="82" x2="164" y2="82" stroke="#7dd3fc" strokeOpacity="0.3" strokeWidth="0.9" />
              <text x="169" y="41" fill="#94a3b8" fontSize="8" fontFamily="monospace">+10</text>
              <text x="169" y="85" fill="#94a3b8" fontSize="8" fontFamily="monospace">-10</text>
            </svg>
          </div>

          {/* Prograde velocity vector marker */}
          <div
            className="absolute left-1/2 top-1/2"
            style={{ transform: `translate(calc(-50% + ${proX.toFixed(1)}px), calc(-50% + ${proY.toFixed(1)}px))` }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="4.5" fill="none" stroke="#34d399" strokeWidth="1.2" strokeOpacity="0.88" />
              <line x1="10" y1="1.5" x2="10" y2="5.5" stroke="#34d399" strokeWidth="1.2" />
              <line x1="1.5" y1="10" x2="5.5" y2="10" stroke="#34d399" strokeWidth="1.2" />
              <line x1="14.5" y1="10" x2="18.5" y2="10" stroke="#34d399" strokeWidth="1.2" />
            </svg>
          </div>
        </div>
      </div>

      {/* Compact Left Avionics Strip: Nearest Solid Body Telemetry */}
      <div className="hidden sm:flex fixed left-5 top-1/2 -translate-y-1/2 flex-col bg-[#04070f]/78 backdrop-blur-md border border-white/[0.11] font-mono text-[10px] tabular-nums w-44 divide-y divide-white/[0.08]">
        <div className="px-2.5 py-1.5 flex items-center justify-between text-slate-400 uppercase tracking-wider">
          <span>REF</span>
          <span className="text-sky-200 font-medium truncate ml-2">
            {telemetry.nearestBodyName ?? telemetry.tierName}
          </span>
        </div>
        <div className="px-2.5 py-1.5 flex items-center justify-between">
          <span className="text-slate-400">ALT</span>
          <span className="text-slate-100">{formatAltitude(telemetry.altitudeKm)}</span>
        </div>
        <div className="px-2.5 py-1.5 flex items-center justify-between">
          <span className="text-slate-400">GRAV</span>
          <span className="text-slate-100">
            {grav >= 0.01 ? `${grav.toFixed(2)} m/s²` : `${(grav * 1000).toFixed(2)} mm/s²`}
          </span>
        </div>
        <div className="px-2.5 py-1.5 flex items-center justify-between">
          <span className="text-slate-400">DRAG</span>
          <span className={drag > 0.1 ? 'text-amber-200' : 'text-slate-300'}>
            {drag >= 0.01 ? `${drag.toFixed(2)} m/s²` : '0.00 m/s²'}
          </span>
        </div>
        {atmo > 1e-6 && (
          <div className="px-2.5 py-1.5 flex items-center justify-between">
            <span className="text-slate-400">ATMO</span>
            <span className="text-amber-200">{atmo.toExponential(1)} kg/m³</span>
          </div>
        )}
        <div className={`px-2.5 py-1.5 flex items-center justify-between border-t ${contactStyle}`}>
          <span>{contactLabel}</span>
          {tti !== null && tti < 120 && (
            <span className="font-semibold">TTI {tti.toFixed(1)}s</span>
          )}
        </div>
      </div>
    </div>
  );
};
