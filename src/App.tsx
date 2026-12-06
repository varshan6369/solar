import { useCallback, useEffect, useState } from 'react';
import { CelestialBodyId, isCometId, isExoticBodyId, isPlanetOrSun, SpacecraftId } from './astronomy/planetsData';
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
import { CosmicScaleBar, CosmicTourState } from './components/CosmicScaleBar';
import { ExtragalacticInspector } from './components/ExtragalacticInspector';
import { CosmicWebDock } from './components/CosmicWebDock';
import { LiveFeedsDrawer } from './components/LiveFeedsDrawer';
import { CosmicCheckpoint, ExtragalacticTier } from './astronomy/extragalacticCatalog';
import {
  CosmicWebSettings,
  DEFAULT_COSMIC_WEB_SETTINGS,
} from './astronomy/cosmicWebConfig';
import { CosmicScaleSeekRequest } from './three/SolarSystemCanvas';

const THEME_CYCLE: GraphicsTheme[] = ['vibrant', 'natural', 'spectral'];

const STAGE_LABELS: Record<ViewMode, { short: string; full: string }> = {
  solar: { short: 'Solar System', full: 'SOLAR SYSTEM' },
  neighborhood: { short: 'Neighborhood', full: 'STELLAR NEIGHBORHOOD' },
  milkyway: { short: 'Milky Way', full: 'MILKY WAY GALAXY' },
  localgroup: { short: 'Local Group', full: 'LOCAL GROUP · 10 MLY' },
  virgo: { short: 'Virgo', full: 'VIRGO SUPERCLUSTER · 110 MLY' },
  supercluster: { short: 'Laniakea', full: 'LANIAKEA SUPERCLUSTER · 520 MLY' },
  cosmicweb: { short: 'Cosmic Web', full: 'COSMIC WEB · 2.5 GLY' },
  universe: { short: 'Universe', full: 'OBSERVABLE UNIVERSE · 93 GLY' },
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
  const [selectedExtragalacticId, setSelectedExtragalacticId] = useState<string | null>(null);
  const [cosmicWebSettings, setCosmicWebSettings] = useState<CosmicWebSettings>(
    DEFAULT_COSMIC_WEB_SETTINGS
  );
  const [extragalacticFocusNonce, setExtragalacticFocusNonce] = useState<number>(0);
  const [cosmicScaleSeekRequest, setCosmicScaleSeekRequest] =
    useState<CosmicScaleSeekRequest | null>(null);
  const [cosmicTour, setCosmicTour] = useState<CosmicTourState>({
    playing: false,
    direction: 'out',
    speed: 1,
  });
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
  const [trueScalePlanets, setTrueScalePlanets] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [showCredits, setShowCredits] = useState<boolean>(false);
  const [showLiveFeeds, setShowLiveFeeds] = useState<boolean>(false);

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
      if (id === 'ton618' && viewMode !== 'ton618') {
        setViewMode('ton618');
        setSelectedId('ton618');
        return;
      }
      if (id && isExoticBodyId(id) && viewMode !== id) {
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
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    if (viewMode === 'neighborhood') {
      setAutoTourActive(false);
      setSelectedLocalBodyId(null);
      setSelectedStellarId(null);
      setNeighborhoodFlyNonce((n) => n + 1);
      return;
    }
    if (
      viewMode === 'localgroup' ||
      viewMode === 'virgo' ||
      viewMode === 'supercluster' ||
      viewMode === 'cosmicweb' ||
      viewMode === 'universe'
    ) {
      setSelectedExtragalacticId(null);
      setOverviewNonce((n) => n + 1);
      return;
    }
    setSelectedId(null);
    setOverviewNonce((n) => n + 1);
  }, [viewMode]);

  const handleChangeViewMode = useCallback((nextMode: ViewMode) => {
    setAutoTourActive(false);
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setViewMode(nextMode);
    setSelectedLocalBodyId(null);
    setSelectedExtragalacticId(null);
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

  const handleCosmicTierHandoff = useCallback(
    (
      toStage: 'solar' | 'neighborhood' | 'milkyway' | ExtragalacticTier,
      targetDistUnits: number,
      _dirVec: { x: number; y: number; z: number }
    ) => {
      setAutoTourActive(false);
      setSelectedId(null);
      setSelectedStellarId(null);
      setSelectedLocalBodyId(null);
      setSelectedExtragalacticId(null);
      setSnapshot((prev) => ({ ...prev, cameraDistanceUnits: targetDistUnits }));
      setViewMode(toStage);
    },
    []
  );

  const handleUserInterruptTour = useCallback(() => {
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
  }, []);

  const handleToggleCosmicTour = useCallback(() => {
    stellarAudio.unlock();
    setCosmicTour((prev) => {
      const nextPlaying = !prev.playing;
      if (nextPlaying) {
        setDockCollapsed(true);
      }
      return { ...prev, playing: nextPlaying };
    });
  }, []);

  const handleStartUniverseToEarth = useCallback(() => {
    stellarAudio.unlock();
    setAutoTourActive(false);
    setSelectedId(null);
    setSelectedStellarId(null);
    setSelectedLocalBodyId(null);
    setSelectedExtragalacticId(null);
    setDockCollapsed(true);
    setCosmicScaleSeekRequest((prev) => ({
      u: 0.992,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setCosmicTour((prev) => ({
      playing: true,
      direction: 'in',
      speed: prev.speed,
    }));
  }, []);

  const handleToggleTourDirection = useCallback(() => {
    setCosmicTour((prev) => ({
      ...prev,
      direction: prev.direction === 'out' ? 'in' : 'out',
    }));
  }, []);

  const handleCycleTourSpeed = useCallback(() => {
    setCosmicTour((prev) => ({
      ...prev,
      speed: prev.speed === 0.5 ? 1 : prev.speed === 1 ? 2 : 0.5,
    }));
  }, []);

  const handleSeekCosmicLogU = useCallback((u: number) => {
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setSelectedExtragalacticId(null);
    setCosmicScaleSeekRequest((prev) => ({
      u,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleSelectCosmicCheckpoint = useCallback((cp: CosmicCheckpoint) => {
    stellarAudio.unlock();
    setCosmicTour((t) => (t.playing ? { ...t, playing: false } : t));
    setSelectedExtragalacticId(null);
    if (cp.focusEarth) {
      setViewMode('solar');
      setSelectedId('earth');
      setCosmicScaleSeekRequest((prev) => ({
        u: cp.u,
        focusEarth: true,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      return;
    }
    setSelectedId(null);
    setSelectedStellarId(null);
    setSelectedLocalBodyId(null);
    setCosmicScaleSeekRequest((prev) => ({
      u: cp.u,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleFocusExtragalactic = useCallback((id: string) => {
    setSelectedExtragalacticId(id);
    setExtragalacticFocusNonce((n) => n + 1);
  }, []);

  const handleEnterInnerExtragalacticTier = useCallback(() => {
    setSelectedExtragalacticId(null);
    if (viewMode === 'localgroup') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.36, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'virgo') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.50, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'supercluster') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.62, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'cosmicweb') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.74, nonce: (prev?.nonce ?? 0) + 1 }));
    } else if (viewMode === 'universe') {
      setCosmicScaleSeekRequest((prev) => ({ u: 0.87, nonce: (prev?.nonce ?? 0) + 1 }));
    }
  }, [viewMode]);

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

  const handleToggleCameraMode = useCallback(
    () => setCameraMode((m) => (m === 'orbit' ? 'free' : 'orbit')),
    []
  );
  const handleToggleHelical = useCallback(() => setHelicalMode((h) => !h), []);
  const handleToggleOrbits = useCallback(() => setShowOrbits((v) => !v), []);
  const handleToggleBelts = useCallback(() => setShowBelts((v) => !v), []);
  const handleToggleLabels = useCallback(() => setShowLabels((v) => !v), []);
  const handleToggleGravityWell = useCallback(() => setShowGravityWell((v) => !v), []);
  const handleToggleSpacetimeMatrix = useCallback(() => setShowSpacetimeMatrix((v) => !v), []);
  const handleCloseSpacetimeMatrix = useCallback(() => setShowSpacetimeMatrix(false), []);
  const handleToggleVectors = useCallback(() => setShowVectors((v) => !v), []);
  const handleToggleConstellations = useCallback(() => setShowConstellations((v) => !v), []);
  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);
  const handleToggleSolarFlares = useCallback(() => setShowSolarFlares((v) => !v), []);
  const handleToggleExposureMode = useCallback(
    () => setExposureMode((m) => (m === 'auto-hdr' ? 'physical-irradiance' : 'auto-hdr')),
    []
  );
  const handleToggleDockCollapsed = useCallback(() => setDockCollapsed((c) => !c), []);
  const handleOpenCredits = useCallback(() => setShowCredits(true), []);
  const handleCloseCredits = useCallback(() => setShowCredits(false), []);
  const handleZoomInSolar = useCallback(() => handleZoom(0.76), [handleZoom]);
  const handleZoomOutSolar = useCallback(() => handleZoom(1.32), [handleZoom]);
  const handleZoomInNeighborhood = useCallback(() => handleZoom(0.72), [handleZoom]);
  const handleZoomOutNeighborhood = useCallback(() => handleZoom(1.38), [handleZoom]);
  const handleToggleAutoTour = useCallback(() => setAutoTourActive((a) => !a), []);
  const handleWarpOutNeighborhood = useCallback(() => handleChangeViewMode('solar'), [handleChangeViewMode]);
  const handleExportPng = useCallback(() => setExportPngNonce((n) => n + 1), []);
  const handleNeighborhoodFly = useCallback(() => setNeighborhoodFlyNonce((n) => n + 1), []);
  const handleSelectLocalBodyFromInspector = useCallback(
    (localId: string | null) => handleSelectLocalBody(localId, selectedStellarId),
    [handleSelectLocalBody, selectedStellarId]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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
  const isExtragalactic =
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe';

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
        selectedExtragalacticId={selectedExtragalacticId}
        extragalacticFocusNonce={extragalacticFocusNonce}
        cosmicScaleSeekRequest={cosmicScaleSeekRequest}
        cosmicTour={cosmicTour}
        cosmicWebSettings={cosmicWebSettings}
        neighborhoodControls={neighborhoodControls}
        neighborhoodFlyNonce={neighborhoodFlyNonce}
        neighborhoodWaypoint={neighborhoodWaypoint}
        exportPngNonce={exportPngNonce}
        trueScalePlanets={trueScalePlanets}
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
        onSelectExtragalacticId={setSelectedExtragalacticId}
        onAutoCaptureStellar={handleAutoCaptureStellar}
        onSolarBridgeHandoff={handleSolarBridgeHandoff}
        onCosmicTierHandoff={handleCosmicTierHandoff}
        onUserInterruptTour={handleUserInterruptTour}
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
        hasSelection={
          isNeighborhood
            ? selectedStellarId !== null
            : isExtragalactic
              ? selectedExtragalacticId !== null
              : selectedId !== null
        }
        audioMuted={audioMuted}
        onChangeViewMode={handleChangeViewMode}
        onToggleCameraMode={handleToggleCameraMode}
        onToggleHelical={handleToggleHelical}
        onCycleTheme={handleCycleTheme}
        onToggleOrbits={handleToggleOrbits}
        onToggleBelts={handleToggleBelts}
        onToggleLabels={handleToggleLabels}
        onToggleGravityWell={handleToggleGravityWell}
        onToggleSpacetimeMatrix={handleToggleSpacetimeMatrix}
        onToggleVectors={handleToggleVectors}
        onToggleConstellations={handleToggleConstellations}
        onToggleAudioMute={handleToggleAudioMute}
        onReturnOverview={handleReturnOverview}
        liveFeedsOpen={showLiveFeeds}
        onToggleLiveFeeds={() => setShowLiveFeeds((v) => !v)}
        onSyncLive={handleSyncLive}
        onOpenCredits={handleOpenCredits}
      />

      {!isNeighborhood && !isExtragalactic && (
        <ViewportHandles
          viewMode={viewMode}
          cameraMode={cameraMode}
          flySpeed={flySpeed}
          azimuthDeg={snapshot.cameraAzimuthDeg}
          elevationDeg={snapshot.cameraElevationDeg}
          cameraDistanceUnits={snapshot.cameraDistanceUnits}
          onSelectPreset={handlePreset}
          onZoomIn={handleZoomInSolar}
          onZoomOut={handleZoomOutSolar}
          onMilkyWayZoom={handleMilkyWayZoom}
        />
      )}

      {!isNeighborhood && !isExtragalactic && showSpacetimeMatrix && (
        <SpacetimeMatrixPanel
          mode={matrixMode}
          warpStrength={matrixWarpStrength}
          probe={snapshot.matrixProbe}
          onChangeMode={setMatrixMode}
          onChangeWarp={setMatrixWarpStrength}
          onClose={handleCloseSpacetimeMatrix}
        />
      )}

      {warpStatus.active && (
        <div
          data-testid="ton618-warp-banner"
          className="pointer-events-none fixed top-[70px] left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-2xl glass-panel-elevated flex items-center gap-3 text-xs font-mono tracking-wider text-slate-100"
        >
          <span
            className={`font-semibold ${
              warpStatus.toStage === 'ton618' ? 'text-rose-300' : 'text-sky-300'
            }`}
          >
            {warpStatus.fromStage === warpStatus.toStage
              ? `Re-centering ${toInfo.short}`
              : warpStatus.progress < 0.3
                ? `Departing ${fromInfo.short}`
                : warpStatus.progress < 0.7
                  ? `${fromInfo.short} → ${toInfo.short}`
                  : `Approaching ${toInfo.short}`}
          </span>
          <span className="text-slate-400 tabular-nums">
            {Math.round(warpStatus.progress * 100)}%
          </span>
        </div>
      )}

      {!warpStatus.active && boundaryCue && (
        <div
          data-testid="boundary-crossing-banner"
          className="pointer-events-none fixed top-[70px] left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-2xl glass-panel-elevated text-[11px] font-mono tracking-wide text-sky-200 whitespace-nowrap"
        >
          {boundaryCue}
        </div>
      )}

      {!isNeighborhood && !isExtragalactic && selectedId && (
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

      {isExtragalactic && selectedExtragalacticId && (
        <ExtragalacticInspector
          selectedId={selectedExtragalacticId}
          onClose={() => setSelectedExtragalacticId(null)}
          onFocus={handleFocusExtragalactic}
          onEnterInnerTier={handleEnterInnerExtragalacticTier}
        />
      )}

      {(viewMode === 'virgo' ||
        viewMode === 'supercluster' ||
        viewMode === 'cosmicweb' ||
        viewMode === 'universe') && (
        <CosmicWebDock
          settings={cosmicWebSettings}
          tierLabel={
            viewMode === 'universe'
              ? 'Observable Universe · 93 Gly'
              : viewMode === 'cosmicweb'
                ? 'Cosmic Web · 2.5 Gly'
                : viewMode === 'virgo'
                  ? 'Virgo Supercluster · 110 Mly'
                  : 'Laniakea Supercluster · 520 Mly'
          }
          onChange={setCosmicWebSettings}
        />
      )}

      {!isNeighborhood && !isExtragalactic && (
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
          trueScalePlanets={trueScalePlanets}
          onToggleTrueScalePlanets={() => setTrueScalePlanets((v) => !v)}
          exposureMode={exposureMode}
          showSpacetimeMatrix={showSpacetimeMatrix}
          matrixWarpStrength={matrixWarpStrength}
          collapsed={dockCollapsed}
          onTogglePlay={handleTogglePlay}
          onChangeSpeed={setSpeedDaysPerSec}
          onScrubEpoch={handleScrubEpoch}
          onVisitBody={handleVisitBody}
          onReturnOverview={handleReturnOverview}
          onToggleSolarFlares={handleToggleSolarFlares}
          onToggleExposureMode={handleToggleExposureMode}
          onToggleSpacetimeMatrix={handleToggleSpacetimeMatrix}
          onChangeMatrixWarp={setMatrixWarpStrength}
          onMilkyWayZoom={handleMilkyWayZoom}
          onToggleCollapsed={handleToggleDockCollapsed}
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
              onOpenCredits={handleOpenCredits}
              onSelectLocalBody={handleSelectLocalBodyFromInspector}
              onFlyTo={handleNeighborhoodFly}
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
            onZoomIn={handleZoomInNeighborhood}
            onZoomOut={handleZoomOutNeighborhood}
            onReset={handleNeighborhoodReset}
            onRandomize={handleNeighborhoodRandomize}
            onToggleAutoTour={handleToggleAutoTour}
            onWarpOut={handleWarpOutNeighborhood}
            onExportPng={handleExportPng}
            onOpenCredits={handleOpenCredits}
          />
        </>
      )}

      <CosmicScaleBar
        viewMode={viewMode}
        cameraDistanceUnits={snapshot.cameraDistanceUnits}
        selectedId={selectedId}
        tour={cosmicTour}
        onToggleTour={handleToggleCosmicTour}
        onStartUniverseToEarth={handleStartUniverseToEarth}
        onToggleDirection={handleToggleTourDirection}
        onCycleSpeed={handleCycleTourSpeed}
        onSeekLogU={handleSeekCosmicLogU}
        onSelectCheckpoint={handleSelectCosmicCheckpoint}
      />

      <LiveFeedsDrawer
        open={showLiveFeeds}
        simJd={snapshot.julianDate}
        onClose={() => setShowLiveFeeds(false)}
        onFocusSpacecraft={(craftId: SpacecraftId) => {
          setShowLiveFeeds(false);
          setViewMode('solar');
          setSelectedId(craftId);
          setFlyToNonce((n) => n + 1);
        }}
        onFocusBody={(bodyId: CelestialBodyId) => {
          setShowLiveFeeds(false);
          setViewMode('solar');
          setSelectedId(bodyId);
          setFlyToNonce((n) => n + 1);
        }}
        onJumpToJd={(jd: number) => {
          setIsPlaying(false);
          handleScrubEpoch(jd);
        }}
      />

      <CreditsModal open={showCredits} onClose={handleCloseCredits} />
    </main>
  );
}
