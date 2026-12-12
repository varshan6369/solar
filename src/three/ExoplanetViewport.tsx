import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { loadIfFlagEnabled, resolveRenderingFlags } from './featureFlags';
import { VIZ_FILL_DISCLOSURE, VIZ_FILL_INTENSITY } from './pr45Runtime';
import {
  classifyExoplanet,
  ExoplanetDerivedPhysics,
  ExoplanetRecord,
} from '../astronomy/exoplanets';
import { initRepoAssetLoaders } from './repoAssets';
import {
  buildAnimatedLander,
  buildAuroraCurtains,
  buildAutonomousRover,
  buildBiomeAnimatedFx,
  buildDisplacedRockGeometry,
  buildSurfaceDetailTextures,
  fbm2,
  hash2,
  LanderRig,
  loadCompanionMoon,
  loadOrbitalRelaySpacecraft,
  ridged2,
  RoverRig,
  sampleTerrainHeight,
  upgradeRocksWithNasaGlb,
} from './exoplanetSurfaceModels';

export type SurfaceCameraMode = 'orbit' | 'rover' | 'walk';

export interface ExoplanetViewportProps {
  planet: ExoplanetRecord;
  mode: 'orbit' | 'surface';
  starElevationDeg: number;
  surfaceCameraMode?: SurfaceCameraMode;
  animationsPlaying?: boolean;
  remoteCameraPose?: {
    pos: [number, number, number];
    target: [number, number, number];
  } | null;
  followLeader?: boolean;
  onUserBreakFollow?: () => void;
  onCameraPose?: (pos: [number, number, number], target: [number, number, number]) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildOrbitalPlanetTextures(phys: ExoplanetDerivedPhysics): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture | null;
  clouds: THREE.CanvasTexture | null;
} {
  const w = 512;
  const h = 256;
  const s = phys.seed & 0xffff;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(w, h);

  let emCanvas: HTMLCanvasElement | null = null;
  let emCtx: CanvasRenderingContext2D | null = null;
  let emImg: ImageData | null = null;
  if (phys.biome === 'lava-world') {
    emCanvas = document.createElement('canvas');
    emCanvas.width = w;
    emCanvas.height = h;
    emCtx = emCanvas.getContext('2d')!;
    emImg = emCtx.createImageData(w, h);
  }

  const c1 = new THREE.Color(phys.terrainPrimaryHex);
  const c2 = new THREE.Color(phys.terrainSecondaryHex);
  const c3 = new THREE.Color(phys.terrainAccentHex);
  const cLiq = phys.liquidHex ? new THREE.Color(phys.liquidHex) : null;
  const tmp = new THREE.Color();

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    for (let px = 0; px < w; px++) {
      const u = px / w;
      const lon = u * Math.PI * 2;
      const sx = cosLat * Math.cos(lon);
      const sz = cosLat * Math.sin(lon);
      const idx = (py * w + px) * 4;

      if (phys.biome === 'gas-giant' || phys.biome === 'mini-neptune') {
        const turb = fbm2(sx * 3.1 + 10, sz * 3.1 + sinLat * 4.5, s, 4);
        const band = Math.sin((sinLat * 9.5 + turb * 2.4) * Math.PI * 0.5) * 0.5 + 0.5;
        const storm = ridged2(sx * 4.2 + turb, sz * 4.2 + sinLat * 2.2, s + 44, 3);
        tmp.copy(c1).lerp(c2, band).lerp(c3, Math.pow(storm, 2.2) * 0.55);
        const bv = Math.round(band * 180 + storm * 75);
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
        bImg.data[idx + 3] = 255;
      } else {
        const n = fbm2(sx * 2.4 + 4, sz * 2.4 + sinLat * 2.4, s, 5);
        const r = ridged2(sx * 4.0 - 3, sz * 4.0 + sinLat * 3.2, s + 19, 3);
        const elev = n * 0.72 + r * 0.28;
        const polar = Math.abs(sinLat);

        if (phys.biome === 'lava-world') {
          const crack = 1 - Math.abs(fbm2(sx * 6.5, sz * 6.5 + sinLat * 6.5, s + 7, 4) * 2 - 1);
          const hot = crack > 0.84 || elev < 0.34;
          tmp.copy(c1).lerp(c2, elev);
          if (hot) {
            const glow = Math.min(1, Math.max(0, (crack - 0.82) * 5.2 + (elev < 0.34 ? 0.65 : 0)));
            tmp.lerp(c3, glow);
            if (emImg) {
              emImg.data[idx] = Math.round(255 * glow);
              emImg.data[idx + 1] = Math.round(112 * glow * glow);
              emImg.data[idx + 2] = Math.round(22 * glow * glow);
              emImg.data[idx + 3] = 255;
            }
          } else if (emImg) {
            emImg.data[idx] = emImg.data[idx + 1] = emImg.data[idx + 2] = 0;
            emImg.data[idx + 3] = 255;
          }
        } else if (
          cLiq &&
          ((phys.biome === 'ocean-hycean' && elev < 0.64) ||
            (phys.biome === 'temperate-rocky' && elev < 0.48))
        ) {
          const depth = elev / (phys.biome === 'ocean-hycean' ? 0.64 : 0.48);
          tmp.copy(cLiq).multiplyScalar(0.55 + depth * 0.65);
          if (polar > 0.82) tmp.lerp(c3, (polar - 0.82) * 5.2);
        } else {
          tmp.copy(c1).lerp(c2, Math.min(1, elev * 1.15));
          if (elev > 0.72 || polar > 0.78) {
            tmp.lerp(c3, Math.max((elev - 0.72) * 3.1, (polar - 0.78) * 4.0));
          }
        }
        const bv = Math.max(0, Math.min(255, Math.round(elev * 255)));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
        bImg.data[idx + 3] = 255;
      }

      aImg.data[idx] = Math.round(tmp.r * 255);
      aImg.data[idx + 1] = Math.round(tmp.g * 255);
      aImg.data[idx + 2] = Math.round(tmp.b * 255);
      aImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;

  let emissive: THREE.CanvasTexture | null = null;
  if (emCanvas && emCtx && emImg) {
    emCtx.putImageData(emImg, 0, 0);
    emissive = new THREE.CanvasTexture(emCanvas);
    emissive.colorSpace = THREE.SRGBColorSpace;
    emissive.wrapS = THREE.RepeatWrapping;
  }

  let clouds: THREE.CanvasTexture | null = null;
  if (phys.hasClouds && phys.biome !== 'gas-giant' && phys.biome !== 'mini-neptune') {
    const cCanvas = document.createElement('canvas');
    cCanvas.width = w;
    cCanvas.height = h;
    const cCtx = cCanvas.getContext('2d')!;
    const cImg = cCtx.createImageData(w, h);
    const tint = new THREE.Color(phys.cloudTintHex);
    for (let py = 0; py < h; py++) {
      const lat = (py / (h - 1) - 0.5) * Math.PI;
      const cosLat = Math.cos(lat);
      const sinLat = Math.sin(lat);
      for (let px = 0; px < w; px++) {
        const lon = (px / w) * Math.PI * 2;
        const n = fbm2(
          cosLat * Math.cos(lon) * 3.8 + 20,
          cosLat * Math.sin(lon) * 3.8 + sinLat * 4.5,
          s + 313,
          4
        );
        const alpha = THREE.MathUtils.smoothstep(n, 0.51, 0.78);
        const idx = (py * w + px) * 4;
        cImg.data[idx] = Math.round(tint.r * 255);
        cImg.data[idx + 1] = Math.round(tint.g * 255);
        cImg.data[idx + 2] = Math.round(tint.b * 255);
        cImg.data[idx + 3] = Math.round(alpha * 215);
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    clouds = new THREE.CanvasTexture(cCanvas);
    clouds.colorSpace = THREE.SRGBColorSpace;
    clouds.wrapS = THREE.RepeatWrapping;
  }

  return { albedo, bump, emissive, clouds };
}

const _tmpVec = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _chaseDesired = new THREE.Vector3();

const ExoplanetViewport: React.FC<ExoplanetViewportProps> = ({
  planet,
  mode,
  starElevationDeg,
  surfaceCameraMode = 'orbit',
  animationsPlaying = true,
  remoteCameraPose,
  followLeader,
  onUserBreakFollow,
  onCameraPose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const starElevRef = useRef<number>(starElevationDeg);
  const camModeRef = useRef<SurfaceCameraMode>(surfaceCameraMode);
  const animPlayingRef = useRef<boolean>(animationsPlaying);
  const remotePoseRef = useRef(remoteCameraPose);
  const followRef = useRef(Boolean(followLeader));
  const onBreakFollowRef = useRef(onUserBreakFollow);
  const onPoseRef = useRef(onCameraPose);
  const [entryFlash, setEntryFlash] = useState(false);

  starElevRef.current = starElevationDeg;
  camModeRef.current = surfaceCameraMode;
  animPlayingRef.current = animationsPlaying;
  remotePoseRef.current = remoteCameraPose;
  followRef.current = Boolean(followLeader);
  onBreakFollowRef.current = onUserBreakFollow;
  onPoseRef.current = onCameraPose;

  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      setEntryFlash(true);
      const t = window.setTimeout(() => setEntryFlash(false), 520);
      return () => window.clearTimeout(t);
    }
  }, [mode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const phys = classifyExoplanet(planet);
    const isSoftwareGl = detectSoftwareGl();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = mode === 'surface' ? 1.1 : 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    renderer.shadowMap.enabled = !isSoftwareGl && mode === 'surface';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    initRepoAssetLoaders(renderer);

    const scene = new THREE.Scene();
    scene.environment = null;
    const vizFill = new THREE.HemisphereLight(0x8aa4d6, 0x161922, VIZ_FILL_INTENSITY);
    vizFill.name = 'visualization-fill-light';
    vizFill.userData.disclosure = VIZ_FILL_DISCLOSURE;
    scene.add(vizFill);

    const flags = resolveRenderingFlags();
    const disposables: Array<{ dispose: () => void }> = [];
    let disposed = false;
    loadIfFlagEnabled(flags.enableSvsSpaceIbl, async () => {
      const loader = new EXRLoader();
      const raw = await loader.loadAsync('/textures/svs_milkyway_1k.exr');
      if (disposed) { raw.dispose(); return null; }
      raw.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromEquirectangular(raw);
      raw.dispose();
      pmrem.dispose();
      if (disposed) { envRT.dispose(); return null; }
      scene.environment = envRT.texture;
      disposables.push(envRT);
      return envRT;
    }).catch(() => {});

    const camera = new THREE.PerspectiveCamera(
      mode === 'surface' ? 58 : 42,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      1500
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;

    const onControlStart = () => {
      if (followRef.current) {
        onBreakFollowRef.current?.();
      }
    };
    controls.addEventListener('start', onControlStart);

    const starColor = new THREE.Color(phys.starColorHex);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const isDisposed = () => disposed;

    // Animated node handles
    let globeMesh: THREE.Mesh | null = null;
    let cloudMesh: THREE.Mesh | null = null;
    let skyMat: THREE.ShaderMaterial | null = null;
    let liquidMat: THREE.ShaderMaterial | null = null;
    let cloudSeaMat: THREE.ShaderMaterial | null = null;
    let keyLight: THREE.DirectionalLight | null = null;
    let rimLight: THREE.DirectionalLight | null = null;
    let dustPoints: THREE.Points | null = null;
    let dustBaseY: Float32Array | null = null;
    let landerRig: LanderRig | null = null;
    let roverRig: RoverRig | null = null;
    let auroraRig: { group: THREE.Group; update: (elapsed: number, elev: number) => void } | null = null;
    let biomeFxRig: { group: THREE.Group; update: (elapsed: number, dt: number) => void } | null = null;
    let relayOrbiter: THREE.Group | null = null;
    let companionMoon: THREE.Group | null = null;
    let terrainTimeUniform: { value: number } | null = null;
    let meteorLine: THREE.Line | null = null;
    let meteorMat: THREE.LineBasicMaterial | null = null;
    let upperCloudPuffs: THREE.InstancedMesh | null = null;
    let stormFlashLight: THREE.PointLight | null = null;

    if (mode === 'orbit') {
      scene.background = new THREE.Color('#04060c');
      camera.position.set(18, 9.5, 31);
      controls.target.set(0, 0, 0);
      controls.minDistance = 15.5;
      controls.maxDistance = 95;

      // Crisp background starfield
      const starCount = 3200;
      const starPos = new Float32Array(starCount * 3);
      const starCol = new Float32Array(starCount * 3);
      const cTmp = new THREE.Color();
      for (let i = 0; i < starCount; i++) {
        const u = hash2(i, 1, phys.seed);
        const v = hash2(i, 2, phys.seed);
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const rad = 380 + hash2(i, 3, phys.seed) * 180;
        starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
        starPos[i * 3 + 1] = rad * Math.cos(phi);
        starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
        const tint = hash2(i, 4, phys.seed);
        cTmp.setHSL(
          tint < 0.3 ? 0.6 : tint > 0.7 ? 0.09 : 0.56,
          0.26,
          0.66 + hash2(i, 5, phys.seed) * 0.32
        );
        starCol[i * 3] = cTmp.r;
        starCol[i * 3 + 1] = cTmp.g;
        starCol[i * 3 + 2] = cTmp.b;
      }
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      sGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
      const sMat = new THREE.PointsMaterial({
        size: 1.15,
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      });
      scene.add(new THREE.Points(sGeo, sMat));
      disposables.push(sGeo, sMat);

      keyLight = new THREE.DirectionalLight(starColor, 3.2);
      keyLight.position.set(110, 26, 65);
      scene.add(keyLight);
      scene.add(new THREE.HemisphereLight('#6082a8', '#0a0f1c', 0.25));

      const starVisualR = THREE.MathUtils.clamp(5.5 + phys.apparentStarDeg * 0.55, 5.5, 19);
      const starGeo = new THREE.SphereGeometry(starVisualR, 32, 24);
      const starMat = new THREE.MeshBasicMaterial({ color: starColor });
      const starMesh = new THREE.Mesh(starGeo, starMat);
      starMesh.position.set(175, 42, -135);
      scene.add(starMesh);
      disposables.push(starGeo, starMat);

      const coronaGeo = new THREE.SphereGeometry(starVisualR * 2.2, 24, 18);
      const coronaMat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: starColor } },
        vertexShader: `
          varying vec3 vNorm;
          varying vec3 vView;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNorm = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec3 vNorm;
          varying vec3 vView;
          void main() {
            float d = max(0.0, dot(vNorm, vView));
            float a = pow(d, 3.3) * 0.68;
            gl_FragColor = vec4(uColor * 1.25, a);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const corona = new THREE.Mesh(coronaGeo, coronaMat);
      corona.position.copy(starMesh.position);
      scene.add(corona);
      disposables.push(coronaGeo, coronaMat);

      const textures = buildOrbitalPlanetTextures(phys);
      textures.albedo.anisotropy = maxAniso;
      textures.bump.anisotropy = maxAniso;
      disposables.push(textures.albedo, textures.bump);
      if (textures.emissive) disposables.push(textures.emissive);
      if (textures.clouds) disposables.push(textures.clouds);

      const gGeo = new THREE.SphereGeometry(11.5, 72, 48);
      const gMat = new THREE.MeshStandardMaterial({
        map: textures.albedo,
        bumpMap: textures.bump,
        bumpScale: phys.biome === 'gas-giant' ? 0.08 : 0.38,
        roughness: phys.biome === 'ocean-hycean' ? 0.38 : phys.biome === 'ice-world' ? 0.44 : 0.82,
        metalness: phys.biome === 'ocean-hycean' ? 0.16 : 0.04,
        emissive: textures.emissive ? new THREE.Color('#ff5a14') : new THREE.Color('#000000'),
        emissiveMap: textures.emissive ?? undefined,
        emissiveIntensity: textures.emissive ? 1.65 : 0,
      });
      globeMesh = new THREE.Mesh(gGeo, gMat);
      scene.add(globeMesh);
      disposables.push(gGeo, gMat);

      if (textures.clouds) {
        const cGeo = new THREE.SphereGeometry(11.76, 64, 40);
        const cMat = new THREE.MeshStandardMaterial({
          map: textures.clouds,
          transparent: true,
          opacity: 0.74,
          depthWrite: false,
          roughness: 0.92,
        });
        cloudMesh = new THREE.Mesh(cGeo, cMat);
        scene.add(cloudMesh);
        disposables.push(cGeo, cMat);
      }

      const atmoGeo = new THREE.SphereGeometry(12.28, 64, 40);
      const atmoColor = new THREE.Color(phys.skyHorizonHex);
      const atmoMat = new THREE.ShaderMaterial({
        uniforms: {
          uAtmoColor: { value: atmoColor },
          uSunDir: { value: new THREE.Vector3(110, 26, 65).normalize() },
          uOpacity: { value: phys.atmosphereOpacity },
        },
        vertexShader: `
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vViewDir = normalize(cameraPosition - wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uAtmoColor;
          uniform vec3 uSunDir;
          uniform float uOpacity;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;
          void main() {
            float rim = 1.0 - max(0.0, dot(vWorldNormal, vViewDir));
            float sunSide = smoothstep(-0.35, 0.75, dot(vWorldNormal, uSunDir));
            float intensity = pow(rim, 3.0) * (0.28 + 0.95 * sunSide) * uOpacity;
            gl_FragColor = vec4(uAtmoColor * 1.2, intensity);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(atmoGeo, atmoMat));
      disposables.push(atmoGeo, atmoMat);

      const ringGeo = new THREE.RingGeometry(16.2, 16.28, 96);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(ringGeo, ringMat));
      disposables.push(ringGeo, ringMat);

      // Load real free NASA spacecraft GLB orbiting the exoplanet
      void loadOrbitalRelaySpacecraft(phys.seed, isDisposed).then((craft) => {
        if (!craft || isDisposed()) return;
        craft.scale.setScalar(1.35);
        relayOrbiter = craft;
        scene.add(craft);
      });

      // Load real free NASA companion moon GLB
      void loadCompanionMoon(phys.seed, isDisposed).then((moon) => {
        if (!moon || isDisposed()) return;
        moon.scale.setScalar(1.4);
        companionMoon = moon;
        scene.add(moon);
      });
    } else {
      // ── UPGRADED SURFACE LANDING / UPPER CLOUD DECK MODE ───────────────────
      const horizonCol = new THREE.Color(phys.skyHorizonHex);
      const zenithCol = new THREE.Color(phys.skyZenithHex);
      scene.background = horizonCol.clone();
      scene.fog = new THREE.FogExp2(horizonCol.getHex(), phys.canLandSolid ? 0.0076 : 0.0062);

      camera.position.set(-9.5, phys.canLandSolid ? 4.8 : 19, 14.5);
      controls.target.set(3.2, phys.canLandSolid ? 2.2 : 10, -10);
      controls.minDistance = 3.5;
      controls.maxDistance = phys.canLandSolid ? 58 : 90;
      controls.maxPolarAngle = phys.canLandSolid ? Math.PI * 0.49 : Math.PI * 0.56;

      // Sky-Scattering Dome v2: Rayleigh + Mie + animated drifting cirrus clouds + twilight stars
      const skyGeo = new THREE.SphereGeometry(540, 56, 36);
      const apparentRad = THREE.MathUtils.clamp(
        ((phys.apparentStarDeg * Math.PI) / 180) * 0.65,
        0.015,
        0.22
      );
      skyMat = new THREE.ShaderMaterial({
        uniforms: {
          uZenith: { value: zenithCol },
          uHorizon: { value: horizonCol },
          uStarColor: { value: starColor },
          uCloudTint: { value: new THREE.Color(phys.cloudTintHex) },
          uHasClouds: { value: phys.hasClouds ? 1.0 : 0.25 },
          uSunDir: { value: new THREE.Vector3(0.4, 0.35, -0.84).normalize() },
          uStarAngularRad: { value: apparentRad },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uZenith;
          uniform vec3 uHorizon;
          uniform vec3 uStarColor;
          uniform vec3 uCloudTint;
          uniform float uHasClouds;
          uniform vec3 uSunDir;
          uniform float uStarAngularRad;
          uniform float uTime;
          varying vec3 vDir;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          float fbmCloud(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = p * 2.08 + vec2(1.7, -1.2);
              a *= 0.5;
            }
            return v;
          }

          float hash31(vec3 p) {
            p = fract(p * 0.1031);
            p += dot(p, p.yzx + 33.33);
            return fract((p.x + p.y) * p.z);
          }

          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y, 0.0, 1.0);
            float dayFactor = smoothstep(-0.18, 0.35, uSunDir.y);

            vec3 nightZenith = uZenith * 0.14;
            vec3 nightHorizon = uHorizon * 0.16;
            vec3 sky = mix(
              mix(nightHorizon, uHorizon, dayFactor),
              mix(nightZenith, uZenith, dayFactor),
              pow(h, 0.5)
            );

            // Mie forward-scattering halo around host star
            vec3 sunN = normalize(uSunDir);
            float cosAng = dot(d, sunN);
            float ang = acos(clamp(cosAng, -1.0, 1.0));
            float mie = exp(-ang * 4.0) * 0.58 + exp(-ang * 14.0) * 0.72;
            sky += uStarColor * mie * smoothstep(-0.15, 0.08, d.y + 0.12) * (0.32 + 0.68 * dayFactor);

            // Limb-darkened host star disc
            float disc = 1.0 - smoothstep(uStarAngularRad * 0.82, uStarAngularRad * 1.06, ang);
            float limb = clamp(1.0 - (ang / max(0.001, uStarAngularRad)), 0.0, 1.0);
            sky = mix(sky, uStarColor * (1.4 + 0.9 * pow(limb, 0.42)), disc * smoothstep(-0.04, 0.02, d.y));

            // Animated high-altitude cirrus cloud layer
            if (d.y > 0.03 && uHasClouds > 0.05) {
              vec2 cuv = d.xz / (d.y + 0.22) * 1.35 + vec2(uTime * 0.018, uTime * 0.006);
              float cn = fbmCloud(cuv);
              float cMask = smoothstep(0.48, 0.82, cn) * smoothstep(0.03, 0.26, d.y) * uHasClouds;
              vec3 cLit = mix(uCloudTint * (0.28 + 0.72 * dayFactor), uStarColor * 1.25, pow(max(0.0, cosAng), 4.0) * 0.65);
              sky = mix(sky, cLit, cMask * 0.46);
            }

            // Crisp twilight / night zenith stars
            float starVis = smoothstep(0.14, 0.68, h) * (1.0 - dayFactor * 0.78);
            if (starVis > 0.02) {
              vec3 cell = floor(d * 220.0);
              float rnd = hash31(cell);
              if (rnd > 0.996) {
                float b = (rnd - 0.996) / 0.004;
                float twinkle = 0.78 + 0.22 * sin(uTime * 3.5 + rnd * 90.0);
                sky += vec3(0.88, 0.93, 1.0) * b * twinkle * starVis;
              }
            }

            gl_FragColor = vec4(sky, 1.0);
          }
        `,
        side: THREE.BackSide,
        depthWrite: false,
      });
      scene.add(new THREE.Mesh(skyGeo, skyMat));
      disposables.push(skyGeo, skyMat);

      // Animated alien aurora curtains
      auroraRig = buildAuroraCurtains(phys);
      scene.add(auroraRig.group);

      // Occasional high-altitude micrometeor streak
      const mGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(14, -4.5, 3),
      ]);
      meteorMat = new THREE.LineBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0,
      });
      meteorLine = new THREE.Line(mGeo, meteorMat);
      scene.add(meteorLine);
      disposables.push(mGeo, meteorMat);

      // Real free NASA companion moon suspended in the alien sky
      void loadCompanionMoon(phys.seed, isDisposed).then((moon) => {
        if (!moon || isDisposed()) return;
        moon.scale.setScalar(13.5);
        moon.position.set(-140, 86, -245);
        companionMoon = moon;
        scene.add(moon);
      });

      // Real free NASA reconnaissance spacecraft gliding smoothly across high sky
      void loadOrbitalRelaySpacecraft(phys.seed, isDisposed).then((craft) => {
        if (!craft || isDisposed()) return;
        craft.scale.setScalar(2.4);
        craft.position.set(-90, 56, -110);
        relayOrbiter = craft;
        scene.add(craft);
      });

      // Balanced 3-point warm/cool outdoor lighting rig
      keyLight = new THREE.DirectionalLight(starColor, 2.85);
      keyLight.castShadow = !isSoftwareGl;
      if (keyLight.castShadow) {
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.left = -48;
        keyLight.shadow.camera.right = 48;
        keyLight.shadow.camera.top = 48;
        keyLight.shadow.camera.bottom = -48;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.03;
      }
      scene.add(keyLight);

      rimLight = new THREE.DirectionalLight(phys.skyHorizonHex, 0.55);
      rimLight.position.set(-45, 22, 60);
      scene.add(rimLight);

      const hemi = new THREE.HemisphereLight(phys.skyHorizonHex, phys.terrainPrimaryHex, 0.72);
      scene.add(hemi);

      if (phys.canLandSolid) {
        // High-detail procedural heightfield terrain with slope stratification & tileable PBR micro-detail
        const size = 360;
        const segs = isSoftwareGl ? 112 : 168;
        const tGeo = new THREE.PlaneGeometry(size, size, segs, segs);
        tGeo.rotateX(-Math.PI / 2);

        const pos = tGeo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const cLow = new THREE.Color(phys.terrainPrimaryHex);
        const cMid = new THREE.Color(phys.terrainSecondaryHex);
        const cHigh = new THREE.Color(phys.terrainAccentHex);
        const cTmp = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          const y = sampleTerrainHeight(x, z, phys);
          pos.setY(i, y);

          const micro = hash2(Math.round(x * 2), Math.round(z * 2), phys.seed + 5) * 0.1 - 0.05;
          const strata = Math.sin(y * 1.45) * 0.06;
          if (phys.biome === 'lava-world') {
            const lavaNear = THREE.MathUtils.clamp(1 - (y + 1.1) / 2.4, 0, 1);
            cTmp.copy(cLow).lerp(cMid, THREE.MathUtils.clamp(y / 14, 0, 1));
            cTmp.lerp(cHigh, lavaNear * 0.48);
          } else {
            const tMid = THREE.MathUtils.clamp((y + 1.6) / 9.5, 0, 1);
            const tHigh = THREE.MathUtils.clamp((y - 7.2) / 10.5, 0, 1);
            cTmp.copy(cLow).lerp(cMid, tMid).lerp(cHigh, tHigh);
          }
          cTmp.offsetHSL(0, 0, micro + strata);
          colors[i * 3] = cTmp.r;
          colors[i * 3 + 1] = cTmp.g;
          colors[i * 3 + 2] = cTmp.b;
        }
        tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        tGeo.computeVertexNormals();

        const detailTex = buildSurfaceDetailTextures(phys, maxAniso);
        disposables.push(detailTex.bumpMap, detailTex.roughnessMap);

        const tMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          bumpMap: detailTex.bumpMap,
          bumpScale: phys.biome === 'ice-world' ? 0.22 : 0.45,
          roughnessMap: detailTex.roughnessMap,
          roughness: phys.biome === 'ice-world' ? 0.45 : 0.92,
          metalness: phys.biome === 'ice-world' ? 0.16 : 0.05,
        });

        // Inject custom GLSL slope stratification, frost/wet-shoreline, & pulsing magma veins
        terrainTimeUniform = { value: 0 };
        const isLava = phys.biome === 'lava-world';
        const hasWater = Boolean(phys.liquidHex && !isLava);
        const isFrosty = phys.biome === 'ice-world' || phys.biome === 'temperate-rocky';
        const uTimeRef = terrainTimeUniform;

        tMat.onBeforeCompile = (shader) => {
          shader.uniforms.uSurfTime = uTimeRef;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
               varying vec3 vSurfWorldPos;
               varying vec3 vSurfWorldNorm;`
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
               vec4 swp = modelMatrix * vec4(transformed, 1.0);
               vSurfWorldPos = swp.xyz;
               vSurfWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
               uniform float uSurfTime;
               varying vec3 vSurfWorldPos;
               varying vec3 vSurfWorldNorm;`
            )
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
               float slope = 1.0 - clamp(vSurfWorldNorm.y, 0.0, 1.0);
               float band = sin(vSurfWorldPos.y * 3.1 + sin(vSurfWorldPos.x * 0.12) * 1.4) * 0.5 + 0.5;
               diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.76 + 0.34 * band), smoothstep(0.18, 0.55, slope) * 0.65);
               ${
                 isFrosty
                   ? `float frost = smoothstep(5.5, 13.0, vSurfWorldPos.y) * smoothstep(0.45, 0.12, slope);
                      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.98), frost * 0.55);`
                   : ''
               }
               ${
                 hasWater
                   ? `float wet = 1.0 - smoothstep(-0.2, 0.85, vSurfWorldPos.y);
                      diffuseColor.rgb *= (1.0 - wet * 0.32);`
                   : ''
               }`
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
               ${
                 isLava
                   ? `float crack = sin(vSurfWorldPos.x * 0.55 + sin(vSurfWorldPos.z * 0.42)) * cos(vSurfWorldPos.z * 0.48);
                      float vein = smoothstep(0.72, 0.95, abs(crack)) * (1.0 - smoothstep(-0.8, 3.2, vSurfWorldPos.y));
                      float pulse = 0.65 + 0.35 * sin(uSurfTime * 2.2 + vSurfWorldPos.x * 0.3);
                      totalEmissiveRadiance += vec3(1.5, 0.42, 0.06) * vein * pulse;`
                   : ''
               }`
            );
        };

        const terrain = new THREE.Mesh(tGeo, tMat);
        terrain.receiveShadow = !isSoftwareGl;
        scene.add(terrain);
        disposables.push(tGeo, tMat);

        // Gerstner-displaced animated liquid ocean / convective magma sea
        if (phys.liquidHex) {
          const wSegs = isSoftwareGl ? 32 : 68;
          const wGeo = new THREE.PlaneGeometry(360, 360, wSegs, wSegs);
          wGeo.rotateX(-Math.PI / 2);
          liquidMat = new THREE.ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uBaseColor: { value: new THREE.Color(phys.liquidHex) },
              uSkyColor: { value: horizonCol },
              uStarColor: { value: starColor },
              uSunDir: { value: new THREE.Vector3(0.4, 0.35, -0.84).normalize() },
              uIsLava: { value: isLava ? 1.0 : 0.0 },
            },
            vertexShader: `
              uniform float uTime;
              uniform float uIsLava;
              varying vec3 vWorldPos;
              varying float vCrest;
              void main() {
                vec3 p = position;
                float amp = uIsLava > 0.5 ? 0.08 : 0.22;
                float w1 = sin(p.x * 0.16 + uTime * 1.15) * cos(p.z * 0.14 - uTime * 0.85);
                float w2 = sin((p.x * 0.24 - p.z * 0.21) + uTime * 1.65) * 0.55;
                float h = (w1 + w2) * amp;
                p.y += h;
                vCrest = smoothstep(0.12, 0.34, h);
                vec4 wp = modelMatrix * vec4(p, 1.0);
                vWorldPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
              }
            `,
            fragmentShader: `
              uniform float uTime;
              uniform vec3 uBaseColor;
              uniform vec3 uSkyColor;
              uniform vec3 uStarColor;
              uniform vec3 uSunDir;
              uniform float uIsLava;
              varying vec3 vWorldPos;
              varying float vCrest;

              float wave(vec2 p, float t) {
                return sin(p.x * 0.5 + t * 1.25) * cos(p.y * 0.42 - t * 0.95) * 0.5
                     + sin((p.x + p.y) * 0.92 - t * 1.8) * 0.25
                     + cos((p.x - p.y * 1.3) * 1.4 + t * 2.1) * 0.12;
              }

              void main() {
                vec2 p = vWorldPos.xz;
                float dist = length(vWorldPos - cameraPosition);
                float fogF = 1.0 - exp(-pow(dist * 0.0076, 2.0));

                if (uIsLava > 0.5) {
                  float w = wave(p * 0.3, uTime * 0.42) * 0.5 + 0.5;
                  float w2 = wave(p * 0.72 + vec2(3.1, -uTime * 0.18), uTime * 0.3) * 0.5 + 0.5;
                  float crust = smoothstep(0.3, 0.78, w * 0.7 + w2 * 0.3);
                  vec3 col = mix(vec3(0.09, 0.04, 0.04), vec3(1.5, 0.44, 0.06), crust);
                  col = mix(col, vec3(2.0, 1.3, 0.42), pow(crust, 3.8));
                  gl_FragColor = vec4(mix(col, uSkyColor, clamp(fogF, 0.0, 1.0)), 1.0);
                  return;
                }

                float w1 = wave(p, uTime);
                float w2 = wave(p + vec2(0.32, 0.0), uTime);
                float w3 = wave(p + vec2(0.0, 0.32), uTime);
                vec3 norm = normalize(vec3((w1 - w2) * 0.24, 1.0, (w1 - w3) * 0.24));
                vec3 viewDir = normalize(cameraPosition - vWorldPos);
                float fresnel = pow(1.0 - max(0.0, dot(norm, viewDir)), 3.0);
                vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
                float spec = pow(max(0.0, dot(norm, halfVec)), 96.0);
                float sparkle = pow(max(0.0, dot(norm, halfVec)), 28.0) * 0.28;
                vec3 col = mix(uBaseColor * 0.82, uSkyColor * 0.96, 0.22 + fresnel * 0.72);
                col += vec3(0.82, 0.93, 0.98) * vCrest * 0.18;
                col += uStarColor * (spec * 1.65 + sparkle);
                gl_FragColor = vec4(mix(col, uSkyColor, clamp(fogF, 0.0, 1.0)), 0.96);
              }
            `,
            transparent: !isLava,
          });
          const water = new THREE.Mesh(wGeo, liquidMat);
          water.position.y = isLava ? -0.95 : -0.15;
          scene.add(water);
          disposables.push(wGeo, liquidMat);
        }

        // Instanced geological rocks — starts with displaced procedural mesh, upgrades async to real NASA GLB!
        const rockCount = 175;
        const rGeo = buildDisplacedRockGeometry(phys.seed, phys.biome === 'ice-world');
        const rMat = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          bumpMap: detailTex.bumpMap,
          bumpScale: 0.28,
          roughness: phys.biome === 'ice-world' ? 0.26 : 0.84,
          metalness: phys.biome === 'ice-world' ? 0.22 : 0.08,
        });
        const rocks = new THREE.InstancedMesh(rGeo, rMat, rockCount);
        rocks.castShadow = !isSoftwareGl;
        rocks.receiveShadow = !isSoftwareGl;
        const dummy = new THREE.Object3D();
        const rBase = new THREE.Color(phys.terrainSecondaryHex);
        const rTint = new THREE.Color();
        let placed = 0;
        for (let i = 0; i < rockCount * 3 && placed < rockCount; i++) {
          const ang = hash2(i, 11, phys.seed) * Math.PI * 2;
          const rad = 14 + hash2(i, 12, phys.seed) * 105;
          const rx = Math.cos(ang) * rad;
          const rz = Math.sin(ang) * rad;
          const ry = sampleTerrainHeight(rx, rz, phys);
          if (phys.liquidHex && ry < (phys.biome === 'lava-world' ? -0.35 : 0.28)) continue;
          const isMonolith = i % 17 === 0 && rad > 28;
          const sx = isMonolith
            ? 2.8 + hash2(i, 13, phys.seed) * 2.6
            : 0.45 + hash2(i, 13, phys.seed) * 1.95;
          const sy = sx * (isMonolith ? 1.45 : 0.65 + hash2(i, 14, phys.seed) * 0.9);
          const sz = sx * (0.72 + hash2(i, 15, phys.seed) * 0.56);
          dummy.position.set(rx, ry - 0.18, rz);
          dummy.rotation.set(
            (hash2(i, 16, phys.seed) - 0.5) * 0.32,
            hash2(i, 17, phys.seed) * Math.PI * 2,
            (hash2(i, 18, phys.seed) - 0.5) * 0.32
          );
          dummy.scale.set(sx, sy, sz);
          dummy.updateMatrix();
          rocks.setMatrixAt(placed, dummy.matrix);
          rTint.copy(rBase).offsetHSL(0, 0, (hash2(i, 19, phys.seed) - 0.5) * 0.18);
          rocks.setColorAt(placed, rTint);
          placed++;
        }
        rocks.count = placed;
        rocks.instanceMatrix.needsUpdate = true;
        if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
        rocks.computeBoundingSphere();
        scene.add(rocks);
        disposables.push(rMat);

        // Hot-swap rock geometry with free NASA Bennu / Phobos / AsteroidPack GLB
        void upgradeRocksWithNasaGlb(rocks, phys, isDisposed);

        // Upgraded 11-part animated scientific lander with sweeping LIDAR scan cone
        landerRig = buildAnimatedLander(phys);
        scene.add(landerRig.group);

        // Autonomous 6-wheel patrolling rover hugging true terrain normal
        roverRig = buildAutonomousRover(phys);
        scene.add(roverRig.group);

        // Biome-specific animated FX (cryo-geysers, volcanic vents, dust devil, or wind-swaying fronds)
        biomeFxRig = buildBiomeAnimatedFx(phys);
        scene.add(biomeFxRig.group);
      } else {
        // ── UPPER CLOUD DECK FOR GAS GIANTS / MINI-NEPTUNES ──────────────────
        const cGeo = new THREE.PlaneGeometry(480, 480, 56, 56);
        cGeo.rotateX(-Math.PI / 2);
        cloudSeaMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uFlash: { value: 0 },
            uColA: { value: new THREE.Color(phys.terrainPrimaryHex) },
            uColB: { value: new THREE.Color(phys.terrainSecondaryHex) },
            uColC: { value: new THREE.Color(phys.terrainAccentHex) },
            uSky: { value: horizonCol },
          },
          vertexShader: `
            uniform float uTime;
            varying vec3 vWp;
            void main() {
              vec3 p = position;
              p.y += sin(p.x * 0.045 + uTime * 0.45) * cos(p.z * 0.04 - uTime * 0.3) * 3.6;
              vec4 wp = modelMatrix * vec4(p, 1.0);
              vWp = wp.xyz;
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uFlash;
            uniform vec3 uColA;
            uniform vec3 uColB;
            uniform vec3 uColC;
            uniform vec3 uSky;
            varying vec3 vWp;

            float n2(vec2 p) {
              return sin(p.x) * cos(p.y) * 0.5 + 0.5;
            }

            void main() {
              vec2 uv = vWp.xz * 0.042 + vec2(uTime * 0.22, 0.0);
              float swirl = n2(uv) * 0.5 + n2(uv * 2.1 + vec2(1.7, -uTime * 0.12)) * 0.3 + n2(uv * 4.3) * 0.2;
              float band = sin(vWp.z * 0.062 + swirl * 4.2) * 0.5 + 0.5;
              vec3 col = mix(uColA, uColB, band);
              col = mix(col, uColC, smoothstep(0.58, 0.92, swirl) * 0.78);

              // Deep internal storm lightning pulse
              float cell = exp(-length(vWp.xz - vec2(-22.0, -48.0)) * 0.032);
              col += vec3(0.75, 0.88, 1.0) * cell * uFlash * 1.4;

              float dist = length(vWp - cameraPosition);
              float fogF = 1.0 - exp(-pow(dist * 0.0062, 2.0));
              gl_FragColor = vec4(mix(col, uSky, clamp(fogF, 0.0, 1.0)), 1.0);
            }
          `,
        });
        const deck = new THREE.Mesh(cGeo, cloudSeaMat);
        deck.position.y = 0;
        scene.add(deck);
        disposables.push(cGeo, cloudSeaMat);

        // Drifting sunlit instanced ammonia cloud puffs above the main deck
        const puffGeo = new THREE.IcosahedronGeometry(3.2, 1);
        const puffMat = new THREE.MeshStandardMaterial({
          color: phys.cloudTintHex,
          roughness: 0.95,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        });
        upperCloudPuffs = new THREE.InstancedMesh(puffGeo, puffMat, 48);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < 48; i++) {
          dummy.position.set(
            (hash2(i, 81, phys.seed) - 0.5) * 180,
            4 + hash2(i, 82, phys.seed) * 10,
            (hash2(i, 83, phys.seed) - 0.5) * 180
          );
          dummy.scale.set(
            2.2 + hash2(i, 84, phys.seed) * 3.5,
            0.45 + hash2(i, 85, phys.seed) * 0.5,
            1.4 + hash2(i, 86, phys.seed) * 2.2
          );
          dummy.updateMatrix();
          upperCloudPuffs.setMatrixAt(i, dummy.matrix);
        }
        upperCloudPuffs.instanceMatrix.needsUpdate = true;
        upperCloudPuffs.computeBoundingSphere();
        scene.add(upperCloudPuffs);
        disposables.push(puffGeo, puffMat);

        stormFlashLight = new THREE.PointLight('#bae6fd', 0, 140, 1.4);
        stormFlashLight.position.set(-22, 12, -48);
        scene.add(stormFlashLight);
      }

      // Drifting atmospheric dust / ember / ice-crystal particles
      const dustCount = 380;
      const dPos = new Float32Array(dustCount * 3);
      dustBaseY = new Float32Array(dustCount);
      for (let i = 0; i < dustCount; i++) {
        dPos[i * 3] = (hash2(i, 30, phys.seed) - 0.5) * 100;
        const y = (phys.canLandSolid ? 0.6 : 6) + hash2(i, 31, phys.seed) * 20;
        dPos[i * 3 + 1] = y;
        dustBaseY[i] = y;
        dPos[i * 3 + 2] = (hash2(i, 32, phys.seed) - 0.5) * 100;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      const dMat = new THREE.PointsMaterial({
        color: phys.biome === 'lava-world' ? '#ff944d' : phys.cloudTintHex,
        size: phys.biome === 'lava-world' ? 0.34 : 0.24,
        transparent: true,
        opacity: phys.biome === 'lava-world' ? 0.82 : 0.45,
        depthWrite: false,
      });
      dustPoints = new THREE.Points(dGeo, dMat);
      scene.add(dustPoints);
      disposables.push(dGeo, dMat);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let lastTime = performance.now();
    let simElapsed = 0;
    let lastPoseEmit = 0;
    let nextMeteorAt = 4.5;
    let meteorStartAt = -10;
    let prevCamMode: SurfaceCameraMode = camModeRef.current;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 90);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const rawDt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      const activeDt = animPlayingRef.current && !prefersReducedMotion ? rawDt : 0;
      simElapsed += activeDt;

      if (globeMesh) {
        globeMesh.rotation.y += activeDt * 0.055;
      }
      if (cloudMesh) {
        cloudMesh.rotation.y += activeDt * 0.082;
      }
      if (mode === 'orbit') {
        if (relayOrbiter) {
          const oa = simElapsed * 0.24;
          relayOrbiter.position.set(
            Math.cos(oa) * 16.4,
            Math.sin(oa * 1.2) * 3.8,
            Math.sin(oa) * 16.4
          );
          relayOrbiter.lookAt(0, 0, 0);
        }
        if (companionMoon) {
          const ma = simElapsed * 0.07 + 1.8;
          companionMoon.position.set(
            Math.cos(ma) * 29,
            Math.sin(ma) * 4.5 + 3,
            Math.sin(ma) * 29
          );
          companionMoon.rotation.y += activeDt * 0.14;
        }
      }

      if (mode === 'surface') {
        const elevRad = THREE.MathUtils.degToRad(starElevRef.current);
        const az = 0.42;
        _sunDir
          .set(
            Math.cos(elevRad) * Math.sin(az),
            Math.sin(elevRad),
            -Math.cos(elevRad) * Math.cos(az)
          )
          .normalize();
        if (skyMat) {
          skyMat.uniforms.uSunDir.value.copy(_sunDir);
          skyMat.uniforms.uTime.value = simElapsed;
        }
        if (keyLight) {
          keyLight.position.copy(_sunDir).multiplyScalar(85);
          keyLight.intensity = THREE.MathUtils.clamp(0.45 + Math.sin(elevRad) * 2.9, 0.3, 3.2);
        }
        if (rimLight) {
          rimLight.intensity = THREE.MathUtils.clamp(0.25 + Math.sin(elevRad) * 0.45, 0.2, 0.65);
        }
        if (terrainTimeUniform) {
          terrainTimeUniform.value = simElapsed;
        }
        if (liquidMat) {
          liquidMat.uniforms.uTime.value = simElapsed;
          liquidMat.uniforms.uSunDir.value.copy(_sunDir);
        }
        if (cloudSeaMat) {
          cloudSeaMat.uniforms.uTime.value = simElapsed;
          const stormPulse =
            Math.pow(Math.max(0, Math.sin(simElapsed * 1.7) * Math.sin(simElapsed * 5.3)), 18) *
            1.4;
          cloudSeaMat.uniforms.uFlash.value = stormPulse;
          if (stormFlashLight) stormFlashLight.intensity = stormPulse * 28;
        }
        if (upperCloudPuffs && activeDt > 0) {
          upperCloudPuffs.position.x = (simElapsed * 1.4) % 40;
        }
        if (auroraRig) {
          auroraRig.update(simElapsed, starElevRef.current);
        }
        if (landerRig) {
          landerRig.update(simElapsed, activeDt);
        }
        if (roverRig) {
          roverRig.update(simElapsed, activeDt);
        }
        if (biomeFxRig) {
          biomeFxRig.update(simElapsed, activeDt);
        }
        if (companionMoon) {
          companionMoon.rotation.y += activeDt * 0.04;
        }
        if (relayOrbiter) {
          const rx = ((simElapsed * 4.2) % 280) - 140;
          relayOrbiter.position.set(rx, 54 + Math.sin(simElapsed * 0.15) * 4, -108);
          relayOrbiter.rotation.y = Math.PI * 0.5;
          relayOrbiter.rotation.z = Math.sin(simElapsed * 0.3) * 0.08;
        }
        // Shooting star streak animation
        if (meteorLine && meteorMat) {
          if (simElapsed > nextMeteorAt && starElevRef.current < 32) {
            meteorStartAt = simElapsed;
            nextMeteorAt = simElapsed + 6.5 + hash2(Math.round(simElapsed * 10), 3, phys.seed) * 9;
            meteorLine.position.set(
              (hash2(Math.round(simElapsed), 8, phys.seed) - 0.5) * 260,
              140 + hash2(Math.round(simElapsed), 9, phys.seed) * 70,
              -280
            );
          }
          const age = simElapsed - meteorStartAt;
          if (age >= 0 && age < 0.85) {
            meteorLine.position.x += activeDt * 95;
            meteorLine.position.y -= activeDt * 30;
            meteorMat.opacity = Math.sin((age / 0.85) * Math.PI) * 0.85;
          } else {
            meteorMat.opacity = 0;
          }
        }
        if (dustPoints && dustBaseY && activeDt > 0) {
          const pAttr = dustPoints.geometry.attributes.position as THREE.BufferAttribute;
          const windSpd = phys.biome === 'desert-rocky' ? 2.8 : phys.biome === 'lava-world' ? 1.4 : 0.85;
          for (let i = 0; i < dustBaseY.length; i++) {
            let x = pAttr.getX(i) + activeDt * windSpd;
            if (x > 50) x = -50;
            pAttr.setX(i, x);
            pAttr.setY(i, dustBaseY[i] + Math.sin(simElapsed * 0.9 + i) * 0.45);
          }
          pAttr.needsUpdate = true;
        }

        // Surface camera mode choreography (Orbit / Rover Chase / Eye-level Walk)
        if (!followRef.current) {
          const cMode = camModeRef.current;
          if (cMode === 'rover' && roverRig) {
            _chaseDesired
              .copy(roverRig.position)
              .addScaledVector(roverRig.forward, -5.8)
              .add(new THREE.Vector3(0, 2.75, 0));
            const lambda = 4.2;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _chaseDesired.x, lambda, rawDt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _chaseDesired.y, lambda, rawDt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _chaseDesired.z, lambda, rawDt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, roverRig.position.x, lambda, rawDt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, roverRig.position.y + 0.9, lambda, rawDt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, roverRig.position.z, lambda, rawDt);
          } else if (cMode === 'walk' && prevCamMode !== 'walk' && phys.canLandSolid) {
            const wy = sampleTerrainHeight(-4, 8, phys);
            camera.position.set(-4, Math.max(0.5, wy) + 1.85, 8);
            controls.target.set(5.4, Math.max(0.5, wy) + 2.0, -4.8);
          } else if (cMode === 'orbit' && prevCamMode !== 'orbit') {
            camera.position.set(-9.5, phys.canLandSolid ? 4.8 : 19, 14.5);
            controls.target.set(3.2, phys.canLandSolid ? 2.2 : 10, -10);
          }
          prevCamMode = cMode;
        }
      }

      // Smooth remote tour-leader camera sync
      if (followRef.current && remotePoseRef.current) {
        const rp = remotePoseRef.current;
        _tmpVec.set(rp.pos[0], rp.pos[1], rp.pos[2]);
        _tmpTarget.set(rp.target[0], rp.target[1], rp.target[2]);
        const lambda = 6.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _tmpVec.x, lambda, rawDt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _tmpVec.y, lambda, rawDt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _tmpVec.z, lambda, rawDt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _tmpTarget.x, lambda, rawDt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _tmpTarget.y, lambda, rawDt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _tmpTarget.z, lambda, rawDt);
      }

      controls.update();
      renderer.render(scene, camera);

      if (!followRef.current && onPoseRef.current && now - lastPoseEmit > 100) {
        lastPoseEmit = now;
        onPoseRef.current(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z]
        );
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // Ignore disposal errors
        }
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [planet, mode]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#04060c]">
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          entryFlash ? 'opacity-80' : 'opacity-0'
        }`}
        style={{
          background:
            mode === 'surface'
              ? 'radial-gradient(circle at center, rgba(245,158,11,0.28), rgba(5,7,13,0.92))'
              : 'radial-gradient(circle at center, rgba(56,189,248,0.22), rgba(5,7,13,0.92))',
        }}
      />
    </div>
  );
};

export default ExoplanetViewport;
