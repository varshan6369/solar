import { useCallback, useEffect, useState } from 'react';
import { CelestialBodyId, isCometId, isExoticBodyId, isPlanetOrSun } from './astronomy/planetsData';
import { dateToJulianDate } from './astronomy/ephemeris';
import { computeSolarGalacticPosition } from './astronomy/galactic';
import { STELLAR_CATALOG, STELLAR_CATALOG_BY_ID } from './astronomy/stellarCatalog';
import {
  CameraMode,
  CameraPresetKind,
  DeepSpaceStage,
  ExposureMode,
  GraphicsTheme,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  SimulationSnapshot,
  SolarSystemCanvas,
  ViewMode,
} from './three/SolarSystemCanvas';
import {
  DEFAULT_NEIGHBORHOOD_CONTROLS,
  NeighborhoodControlsState,
} from './three/stellarModels';
import { stellarAudio } from './three/stellarAudio';
import { SpacetimeMatrixMode } from './three/spacetimeMatrix';
import { HeaderBar } from './components/HeaderBar';
import { ControlDock } from './components/ControlDock';
import { PlanetInspector } from './components/PlanetInspector';
import { SpacetimeMatrixPanel } from './components/SpacetimeMatrixPanel';
import { ViewportHandles } from './components/ViewportHandles';
import { CreditsModal } from './components/CreditsModal';
import { CatalogDrawer } from './components/CatalogDrawer';
import { ObjectInspector } from './components/ObjectInspector';
import { NeighborhoodDock } from './components/NeighborhoodDock';

const THEME_CYCLE: GraphicsTheme[] = ['vibrant', 'natural', 'spectral'];

const STAGE_LABELS: Record<ViewMode, { short: string; full: string }> = {
  solar: { short: 'Solar System', full: 'SOLAR SYSTEM' },
  neighborhood: { short: 'Neighborhood', full: 'STELLAR NEIGHBORHOOD · PHASE 1' },
  milkyway: { short: 'Milky Way', full: 'MILKY WAY GALAXY' },
  pulsar: { short: 'Crab Pulsar', full: 'CRAB PULSAR · PSR B0531+21' },
  'neutron-star': { short: 'Neutron Star', full: 'NEUTRON STAR · SCORPIUS X-1' },
  'stephenson-218': { short: 'Stephenson 2-18', full: 'STEPHENSON 2-18 · RSGC2 SUPERGIANT' },
  ton618: { short: 'TON 618', full: 'TON 618 · HYPERLUMINOUS QUASAR' },
};

function isDeepSpaceStage(mode: ViewMode): mode is DeepSpaceStage {
  return (
    mode === 'pulsar' ||
    mode === 'neutron-star' ||
    mode === 'stephenson-218' ||
    mode === 'ton618'
  );
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('solar');
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [helicalMode, setHelicalMode] = useState<boolean>(false);
  const [graphicsTheme, setGraphicsTheme] = useState<GraphicsTheme>('vibrant');
  const [exposureMode, setExposureMode] = useState<ExposureMode>('auto-hdr');
  const [flySpeed, setFlySpeed] = useState<number>(28);

  const [selectedId, setSelectedId] = useState<CelestialBodyId | null>(null);
  const [selectedStellarId, setSelectedStellarId] = useState<string | null>(null);
  const [selectedLocalBodyId, setSelectedLocalBodyId] = useState<string | null>(null);
  const [neighborhoodControls, setNeighborhoodControls] = useState<NeighborhoodControlsState>(
    DEFAULT_NEIGHBORHOOD_CONTROLS
  );
  const [neighborhoodFlyNonce, setNeighborhoodFlyNonce] = useState<number>(0);
  const [neighborhoodWaypoint, setNeighborhoodWaypoint] =
    useState<NeighborhoodWaypointRequest | null>(null);
  const [exportPngNonce, setExportPngNonce] = useState<number>(0);
  const [autoTourActive, setAutoTourActive] = useState<boolean>(false);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => stellarAudio.isMuted());

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speedDaysPerSec, setSpeedDaysPerSec] = useState<number>(1);
  const [showOrbits, setShowOrbits] = useState<boolean>(true);
  const [showBelts, setShowBelts] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showGravityWell, setShowGravityWell] = useState<boolean>(false);
  const [showSpacetimeMatrix, setShowSpacetimeMatrix] = useState<boolean>(false);
  const [matrixMode, setMatrixMode] = useState<SpacetimeMatrixMode>('tensor');
  const [matrixWarpStrength, setMatrixWarpStrength] = useState<number>(1.2);
  const [showVectors, setShowVectors] = useState<boolean>(false);
  const [showConstellations, setShowConstellations] = useState<boolean>(true);
  const [showSolarFlares, setShowSolarFlares] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [showCredits, setShowCredits] = useState<boolean>(false);

  const [overviewNonce, setOverviewNonce] = useState<number>(0);
  const [flyToNonce, setFlyToNonce] = useState<number>(0);
  const [syncLiveNonce, setSyncLiveNonce] = useState<number>(0);
  const [destinationWarpNonce, setDestinationWarpNonce] = useState<number>(0);
  const [warpStatus, setWarpStatus] = useState<{
    active: boolean;
    progress: number;
    fromStage: ViewMode;
    toStage: ViewMode;
  }>({ active: false, progress: 0, fromStage: 'solar', toStage: 'solar' });
  const [boundaryCue, setBoundaryCue] = useState<string | null>(null);
  const [cameraPresetRequest, setCameraPresetRequest] = useState<{
    preset: CameraPresetKind;
    nonce: number;
  } | null>(null);
  const [zoomRequest, setZoomRequest] = useState<{ factor: number; nonce: number } | null>(null);
  const [milkyWayZoomRequest, setMilkyWayZoomRequest] = useState<{
    kind: MilkyWayZoomKind;
    nonce: number;
  } | null>(null);
  const [epochJumpRequest, setEpochJumpRequest] = useState<{ jd: number; nonce: number } | null>(null);

  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(() => {
    const now = new Date();
    return {
      julianDate: dateToJulianDate(now),
      utcDate: now,
      planetStates: {},
      planetaryPhysics: {},
      barycenterOffset: {
        xAU: 0,
        yAU: 0,
        zAU: 0,
        offsetAU: 0,
        offsetKm: 0,
        offsetSolarRadii: 0,
        sceneX: 0,
        sceneY: 0,
        sceneZ: 0,
      },
      galacticState: computeSolarGalacticPosition(0.68),
      exoticStates: {},
      matrixProbe: null,
      cameraAzimuthDeg: 0,
      cameraElevationDeg: 28,
      cameraDistanceUnits: 228,
    };
  });

  const isLiveMode =
    Math.abs(speedDaysPerSec - 1 / 86400) < 1e-6 &&
    Math.abs(snapshot.utcDate.getTime() - Date.now()) < 120_000;

  const handleToggleAudioMute = useCallback(() => {
    const nextMuted = !stellarAudio.isMuted();
    stellarAudio.setMuted(nextMuted);
    setAudioMuted(nextMuted);
  }, []);

  const handleSelectBody = useCallback(
    (id: CelestialBodyId | null) => {
      if (id && isExoticBodyId(id) && viewMode !== 'milkyway' && viewMode !== id) {
        setViewMode(id);
      }
      setSelectedId(id);
    },
    [viewMode]
  );

  const handleVisitBody = useCallback(
    (id: CelestialBodyId) => {
      if (isExoticBodyId(id) && viewMode !== 'milkyway' && viewMode !== id) {
        setViewMode(id);
        setSelectedId(id);
        return;
      }
      setSelectedId(id);
      setFlyToNonce((n) => n + 1);
    },
    [viewMode]
  );

  const handleReturnOverview = useCallback(() => {
    if (viewMode === 'neighborhood') {
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setNeighborhoodFlyNonce((n) => n + 1);
      return;
    }
    setSelectedId(null);
    setOverviewNonce((n) => n + 1);
  }, [viewMode]);

  const handleChangeViewMode = useCallback((nextMode: ViewMode) => {
    setAutoTourActive(false);
    setViewMode(nextMode);
    setSelectedLocalBodyId(null);
    if (nextMode === 'neighborhood') {
      setSelectedId(null);
      setSelectedStellarId(null);
    } else if (nextMode === 'milkyway') {
      setSelectedStellarId(null);
      setSelectedId('solar-galactic');
    } else if (isDeepSpaceStage(nextMode)) {
      setSelectedStellarId(null);
      setSelectedId(nextMode);
    } else {
      setSelectedStellarId(null);
      setSelectedId(null);
    }
  }, []);

  const handleLaunchDeepSpaceWarp = useCallback(
    (stage: DeepSpaceStage) => {
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setSelectedId(stage);
      if (viewMode === stage) {
        setDestinationWarpNonce((n) => n + 1);
      } else {
        setViewMode(stage);
      }
    },
    [viewMode]
  );

  const handleSelectStellar = useCallback((id: string | null) => {
    stellarAudio.unlock();
    setSelectedLocalBodyId(null);
    setSelectedStellarId(id);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, []);

  const handleSelectLocalBody = useCallback(
    (localBodyId: string | null, parentStellarId?: string | null) => {
      stellarAudio.unlock();
      if (parentStellarId !== undefined && parentStellarId !== selectedStellarId) {
        setSelectedStellarId(parentStellarId);
      }
      setSelectedLocalBodyId(localBodyId);
      if (!localBodyId && (parentStellarId ?? selectedStellarId)) {
        setNeighborhoodFlyNonce((n) => n + 1);
      }
    },
    [selectedStellarId]
  );

  const handleAutoCaptureStellar = useCallback((stellarId: string | null) => {
    setSelectedStellarId((prev) => (prev === stellarId ? prev : stellarId));
    setSelectedLocalBodyId(null);
  }, []);

  const handleSolarBridgeHandoff = useCallback(
    (
      toStage: 'solar' | 'neighborhood',
      _dirVec: { x: number; y: number; z: number },
      targetStellarId?: string | null,
      silentRelease?: boolean
    ) => {
      stellarAudio.unlock();
      setAutoTourActive(false);
      setSelectedId(null);
      setSelectedLocalBodyId(null);
      setViewMode(toStage);
      if (toStage === 'neighborhood') {
        const star = targetStellarId ? STELLAR_CATALOG_BY_ID[targetStellarId] : null;
        setSelectedStellarId(targetStellarId ?? null);
        if (!silentRelease && star) {
          setBoundaryCue(`ENTERING ${star.name.toUpperCase()} (${star.distanceLy.toFixed(1)} LY)`);
        }
      } else {
        setSelectedStellarId(null);
        if (!silentRelease) {
          setBoundaryCue('APPROACHING SOL → SOLAR SYSTEM');
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!boundaryCue) return;
    const t = window.setTimeout(() => setBoundaryCue(null), 1800);
    return () => window.clearTimeout(t);
  }, [boundaryCue]);

  const handleChangeNeighborhoodControls = useCallback(
    (patch: Partial<NeighborhoodControlsState>) => {
      setNeighborhoodControls((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleNeighborhoodReset = useCallback(() => {
    setAutoTourActive(false);
    setNeighborhoodControls(DEFAULT_NEIGHBORHOOD_CONTROLS);
    setSelectedLocalBodyId(null);
    setSelectedStellarId(null);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, []);

  const handleNeighborhoodRandomize = useCallback(() => {
    setAutoTourActive(false);
    const pool = STELLAR_CATALOG.filter((e) => e.id !== selectedStellarId);
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? STELLAR_CATALOG[0];
    setSelectedLocalBodyId(null);
    setSelectedStellarId(pick.id);
    setNeighborhoodFlyNonce((n) => n + 1);
  }, [selectedStellarId]);

  const handleJumpCoordinates = useCallback(
    (raHours: number, decDeg: number, distanceLy: number, label: string) => {
      stellarAudio.unlock();
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setNeighborhoodWaypoint((prev) => ({
        raHours,
        decDeg,
        distanceLy,
        label,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
    },
    []
  );

  useEffect(() => {
    if (!autoTourActive || viewMode !== 'neighborhood') return;
    if (!selectedStellarId) {
      setSelectedLocalBodyId(null);
      setSelectedStellarId(STELLAR_CATALOG[0].id);
      setNeighborhoodFlyNonce((n) => n + 1);
    }
    const timer = window.setInterval(() => {
      setSelectedLocalBodyId(null);
      setSelectedStellarId((prev) => {
        const idx = STELLAR_CATALOG.findIndex((e) => e.id === prev);
        const nextIdx = (idx + 1) % STELLAR_CATALOG.length;
        return STELLAR_CATALOG[nextIdx].id;
      });
      setNeighborhoodFlyNonce((n) => n + 1);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [autoTourActive, viewMode, selectedStellarId]);

  const handleCycleTheme = useCallback(() => {
    setGraphicsTheme((prev) => {
      const idx = THEME_CYCLE.indexOf(prev);
      return THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    });
  }, []);

  const handleSyncLive = useCallback(() => {
    setSpeedDaysPerSec(1 / 86400);
    setIsPlaying(true);
    setSyncLiveNonce((n) => n + 1);
  }, []);

  const handleSimulationTick = useCallback((next: SimulationSnapshot) => {
    setSnapshot(next);
  }, []);

  const handlePreset = useCallback((preset: CameraPresetKind) => {
    setSelectedId(null);
    setCameraPresetRequest((prev) => ({ preset, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleZoom = useCallback((factor: number) => {
    setZoomRequest((prev) => ({ factor, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleMilkyWayZoom = useCallback((kind: MilkyWayZoomKind) => {
    setSelectedId(null);
    setMilkyWayZoomRequest((prev) => ({ kind, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleScrubEpoch = useCallback((jd: number) => {
    setEpochJumpRequest((prev) => ({ jd, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'f' || e.key === 'F') {
        setCameraMode((m) => (m === 'orbit' ? 'free' : 'orbit'));
      } else if (e.key === 'm' || e.key === 'M') {
        handleChangeViewMode(viewMode === 'solar' ? 'milkyway' : 'solar');
      } else if (e.key === 'n' || e.key === 'N') {
        handleChangeViewMode(viewMode === 'neighborhood' ? 'solar' : 'neighborhood');
      } else if (e.key === 'g' || e.key === 'G') {
        setShowGravityWell((v) => !v);
      } else if (e.key === 'x' || e.key === 'X') {
        setShowSpacetimeMatrix((v) => !v);
      } else if (e.key === 'v' || e.key === 'V') {
        setShowVectors((v) => !v);
      } else if (e.key === 'c' || e.key === 'C') {
        setShowConstellations((v) => !v);
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      } else if (e.key === 'Escape') {
        handleReturnOverview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChangeViewMode, handleReturnOverview, viewMode]);

  useEffect(() => {
    document.body.dataset.playing = String(isPlaying);
    document.body.dataset.selected =
      viewMode === 'neighborhood' ? (selectedStellarId ?? 'overview') : (selectedId ?? 'overview');
    document.body.dataset.speed = String(speedDaysPerSec);
    document.body.dataset.viewMode = viewMode;
    document.body.dataset.cameraMode = cameraMode;
    document.body.dataset.helical = String(helicalMode);
    document.body.dataset.theme = graphicsTheme;
    document.body.dataset.gravityWell = String(showGravityWell);
    document.body.dataset.spacetimeMatrix = String(showSpacetimeMatrix);
    document.body.dataset.matrixMode = matrixMode;
    document.body.dataset.vectors = String(showVectors);
    document.body.dataset.constellations = String(showConstellations);
    document.body.dataset.solarFlares = String(showSolarFlares);
    document.body.dataset.exposureMode = exposureMode;
    document.body.dataset.audioMuted = String(audioMuted);
  }, [
    isPlaying,
    selectedId,
    selectedStellarId,
    speedDaysPerSec,
    viewMode,
    cameraMode,
    helicalMode,
    graphicsTheme,
    showGravityWell,
    showSpacetimeMatrix,
    matrixMode,
    showVectors,
    showConstellations,
    showSolarFlares,
    exposureMode,
    audioMuted,
  ]);

  const fromInfo = STAGE_LABELS[warpStatus.fromStage] ?? STAGE_LABELS.solar;
  const toInfo = STAGE_LABELS[warpStatus.toStage] ?? STAGE_LABELS.ton618;
  const isNeighborhood = viewMode === 'neighborhood';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-black">
      <SolarSystemCanvas
        viewMode={viewMode}
        cameraMode={cameraMode}
        helicalMode={helicalMode}
        graphicsTheme={graphicsTheme}
        exposureMode={exposureMode}
        selectedId={selectedId}
        selectedStellarId={selectedStellarId}
        selectedLocalBodyId={selectedLocalBodyId}
        neighborhoodControls={neighborhoodControls}
        neighborhoodFlyNonce={neighborhoodFlyNonce}
        neighborhoodWaypoint={neighborhoodWaypoint}
        exportPngNonce={exportPngNonce}
        isPlaying={isPlaying}
        speedDaysPerSec={speedDaysPerSec}
        showOrbits={showOrbits}
        showBelts={showBelts}
        showLabels={showLabels}
        showGravityWell={showGravityWell}
        showSpacetimeMatrix={showSpacetimeMatrix}
        matrixMode={matrixMode}
        matrixWarpStrength={matrixWarpStrength}
        showVectors={showVectors}
        showConstellations={showConstellations}
        showSolarFlares={showSolarFlares}
        overviewNonce={overviewNonce}
        flyToNonce={flyToNonce}
        syncLiveNonce={syncLiveNonce}
        destinationWarpNonce={destinationWarpNonce}
        cameraPresetRequest={cameraPresetRequest}
        zoomRequest={zoomRequest}
        milkyWayZoomRequest={milkyWayZoomRequest}
        epochJumpRequest={epochJumpRequest}
        onSelectBody={handleSelectBody}
        onSelectStellarId={handleSelectStellar}
        onSelectLocalBody={handleSelectLocalBody}
        onAutoCaptureStellar={handleAutoCaptureStellar}
        onSolarBridgeHandoff={handleSolarBridgeHandoff}
        onSimulationTick={handleSimulationTick}
        onFlySpeedChange={setFlySpeed}
        onWarpProgress={setWarpStatus}
      />

      <HeaderBar
        utcDate={snapshot.utcDate}
        isLiveMode={isLiveMode}
        viewMode={viewMode}
        cameraMode={cameraMode}
        helicalMode={helicalMode}
        graphicsTheme={graphicsTheme}
        showOrbits={showOrbits}
        showBelts={showBelts}
        showLabels={showLabels}
        showGravityWell={showGravityWell}
        showSpacetimeMatrix={showSpacetimeMatrix}
        showVectors={showVectors}
        showConstellations={showConstellations}
        hasSelection={isNeighborhood ? selectedStellarId !== null : selectedId !== null}
        audioMuted={audioMuted}
        onChangeViewMode={handleChangeViewMode}
        onToggleCameraMode={() => setCameraMode((m) => (m === 'orbit' ? 'free' : 'orbit'))}
        onToggleHelical={() => setHelicalMode((h) => !h)}
        onCycleTheme={handleCycleTheme}
        onToggleOrbits={() => setShowOrbits((v) => !v)}
        onToggleBelts={() => setShowBelts((v) => !v)}
        onToggleLabels={() => setShowLabels((v) => !v)}
        onToggleGravityWell={() => setShowGravityWell((v) => !v)}
        onToggleSpacetimeMatrix={() => setShowSpacetimeMatrix((v) => !v)}
        onToggleVectors={() => setShowVectors((v) => !v)}
        onToggleConstellations={() => setShowConstellations((v) => !v)}
        onToggleAudioMute={handleToggleAudioMute}
        onReturnOverview={handleReturnOverview}
        onSyncLive={handleSyncLive}
        onOpenCredits={() => setShowCredits(true)}
      />

      {!isNeighborhood && (
        <ViewportHandles
          viewMode={viewMode}
          cameraMode={cameraMode}
          flySpeed={flySpeed}
          azimuthDeg={snapshot.cameraAzimuthDeg}
          elevationDeg={snapshot.cameraElevationDeg}
          cameraDistanceUnits={snapshot.cameraDistanceUnits}
          onSelectPreset={handlePreset}
          onZoomIn={() => handleZoom(0.76)}
          onZoomOut={() => handleZoom(1.32)}
          onMilkyWayZoom={handleMilkyWayZoom}
        />
      )}

      {!isNeighborhood && showSpacetimeMatrix && (
        <SpacetimeMatrixPanel
          mode={matrixMode}
          warpStrength={matrixWarpStrength}
          probe={snapshot.matrixProbe}
          onChangeMode={setMatrixMode}
          onChangeWarp={setMatrixWarpStrength}
          onClose={() => setShowSpacetimeMatrix(false)}
        />
      )}

      {warpStatus.active && (
        <div
          data-testid="ton618-warp-banner"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-xl border border-cyan-400/45 shadow-2xl flex items-center gap-3 text-xs font-mono tracking-wider uppercase text-slate-100"
          style={{ backgroundColor: 'rgba(10, 14, 24, 0.94)' }}
        >
          <span
            className={`font-semibold ${
              warpStatus.toStage === 'ton618' ? 'text-rose-400' : 'text-cyan-300'
            }`}
          >
            {warpStatus.fromStage === warpStatus.toStage
              ? `RE-CENTERING ${toInfo.full}`
              : warpStatus.progress < 0.3
                ? `DEPARTING ${fromInfo.full}`
                : warpStatus.progress < 0.7
                  ? `IN TRANSIT: ${fromInfo.short.toUpperCase()} → ${toInfo.short.toUpperCase()}`
                  : `APPROACHING ${toInfo.full}`}
          </span>
          <span className="text-slate-400 tabular-nums">
            {Math.round(warpStatus.progress * 100)}%
          </span>
        </div>
      )}

      {!warpStatus.active && boundaryCue && (
        <div
          data-testid="boundary-crossing-banner"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-xl border border-teal-400/45 shadow-2xl text-[11px] font-mono tracking-wider uppercase text-teal-200 whitespace-nowrap"
          style={{ backgroundColor: 'rgba(10, 14, 24, 0.94)' }}
        >
          {boundaryCue}
        </div>
      )}

      {!isNeighborhood && selectedId && (
        <PlanetInspector
          bodyId={selectedId}
          liveState={
            (isPlanetOrSun(selectedId) && selectedId !== 'sun') || isCometId(selectedId)
              ? snapshot.planetStates[selectedId]
              : undefined
          }
          bodyPhysics={
            (isPlanetOrSun(selectedId) && selectedId !== 'sun') || isCometId(selectedId)
              ? snapshot.planetaryPhysics[selectedId]
              : undefined
          }
          barycenterOffset={snapshot.barycenterOffset}
          galacticState={snapshot.galacticState}
          exoticStates={snapshot.exoticStates}
          onSelectBody={handleVisitBody}
          onFlyToBody={handleVisitBody}
          onTriggerDestinationWarp={handleLaunchDeepSpaceWarp}
          onClose={handleReturnOverview}
        />
      )}

      {!isNeighborhood && (
        <ControlDock
          viewMode={viewMode}
          cameraMode={cameraMode}
          flySpeed={flySpeed}
          isPlaying={isPlaying}
          speedDaysPerSec={speedDaysPerSec}
          currentJulianDate={snapshot.julianDate}
          currentYear={snapshot.utcDate.getUTCFullYear()}
          selectedId={selectedId}
          showSolarFlares={showSolarFlares}
          exposureMode={exposureMode}
          showSpacetimeMatrix={showSpacetimeMatrix}
          matrixWarpStrength={matrixWarpStrength}
          collapsed={dockCollapsed}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onChangeSpeed={setSpeedDaysPerSec}
          onScrubEpoch={handleScrubEpoch}
          onVisitBody={handleVisitBody}
          onReturnOverview={handleReturnOverview}
          onToggleSolarFlares={() => setShowSolarFlares((v) => !v)}
          onToggleExposureMode={() =>
            setExposureMode((m) => (m === 'auto-hdr' ? 'physical-irradiance' : 'auto-hdr'))
          }
          onToggleSpacetimeMatrix={() => setShowSpacetimeMatrix((v) => !v)}
          onChangeMatrixWarp={setMatrixWarpStrength}
          onMilkyWayZoom={handleMilkyWayZoom}
          onToggleCollapsed={() => setDockCollapsed((c) => !c)}
          onSelectPreset={handlePreset}
          onTriggerDestinationWarp={handleLaunchDeepSpaceWarp}
          onChangeViewMode={handleChangeViewMode}
        />
      )}

      {isNeighborhood && (
        <>
          <CatalogDrawer
            selectedStellarId={selectedStellarId}
            unitMode={neighborhoodControls.unitMode}
            onSelectStellarId={handleSelectStellar}
            onJumpCoordinates={handleJumpCoordinates}
          />

          {selectedStellarId && (
            <ObjectInspector
              stellarId={selectedStellarId}
              selectedLocalBodyId={selectedLocalBodyId}
              unitMode={neighborhoodControls.unitMode}
              binaryExaggerated={neighborhoodControls.binaryExaggerated}
              controls={neighborhoodControls}
              onChangeControls={handleChangeNeighborhoodControls}
              onOpenCredits={() => setShowCredits(true)}
              onSelectLocalBody={(localId) => handleSelectLocalBody(localId, selectedStellarId)}
              onFlyTo={() => setNeighborhoodFlyNonce((n) => n + 1)}
              onClose={handleReturnOverview}
            />
          )}

          <NeighborhoodDock
            controls={neighborhoodControls}
            selectedStellarId={selectedStellarId}
            cameraDistanceLy={snapshot.cameraDistanceUnits}
            autoTourActive={autoTourActive}
            onChangeControls={handleChangeNeighborhoodControls}
            onSelectStellarId={handleSelectStellar}
            onZoomIn={() => handleZoom(0.72)}
            onZoomOut={() => handleZoom(1.38)}
            onReset={handleNeighborhoodReset}
            onRandomize={handleNeighborhoodRandomize}
            onToggleAutoTour={() => setAutoTourActive((a) => !a)}
            onWarpOut={() => handleChangeViewMode('solar')}
            onExportPng={() => setExportPngNonce((n) => n + 1)}
            onOpenCredits={() => setShowCredits(true)}
          />
        </>
      )}

      <CreditsModal open={showCredits} onClose={() => setShowCredits(false)} />
    </main>
  );
}
