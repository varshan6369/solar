import * as THREE from 'three';
import {
  EXTRAGALACTIC_CATALOG,
  ExtragalacticEntry,
  ExtragalacticTier,
  UNIVERSE_CMB_RADIUS_UNITS,
} from '../astronomy/extragalacticCatalog';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';

export interface ExtragalacticStageHandles {
  root: THREE.Group;
  localGroupRoot: THREE.Group;
  superclusterRoot: THREE.Group;
  universeRoot: THREE.Group;
  interactablesByTier: Record<ExtragalacticTier, THREE.Object3D[]>;
  getEntryWorldPos: (id: string, out: THREE.Vector3) => boolean;
  getRecommendedFocusDistance: (id: string) => number;
  update: (
    rawDt: number,
    ambientTime: number,
    activeTier: ExtragalacticTier | null,
    selectedId: string | null,
    hoveredId: string | null,
    showRings: boolean
  ) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0.0, '#ffffff');
    g.addColorStop(0.18, innerHex);
    g.addColorStop(0.52, midHex);
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDistanceRing(
  radius: number,
  colorHex: number,
  opacity: number,
  segs = 128
): THREE.LineLoop {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineLoop(geo, mat);
}

function buildSpiralGalaxyPoints(
  radius: number,
  count: number,
  coreColor: THREE.Color,
  armColor: THREE.Color,
  arms: number,
  seed: number,
  dotMap: THREE.Texture
): THREE.Points {
  const rand = seededRand(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const u = rand();
    const isBulge = u < 0.24;
    let x = 0;
    let y = 0;
    let z = 0;
    let radialT = 0;
    if (isBulge) {
      const r = Math.pow(rand(), 1.9) * radius * 0.28;
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      x = r * Math.sin(ph) * Math.cos(th);
      y = r * Math.cos(ph) * 0.42;
      z = r * Math.sin(ph) * Math.sin(th);
      radialT = r / radius;
    } else {
      const r = (0.14 + Math.pow(rand(), 0.78) * 0.86) * radius;
      const armIdx = Math.floor(rand() * arms);
      const baseAngle = (armIdx / arms) * Math.PI * 2;
      const twist = (r / radius) * Math.PI * 2.55;
      const spread = (rand() - 0.5) * (0.55 + (r / radius) * 0.55);
      const a = baseAngle + twist + spread;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      y = (rand() - 0.5) * radius * 0.06 * (1.2 - r / radius);
      radialT = r / radius;
    }
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;

    tmp.copy(coreColor).lerp(armColor, Math.min(1, Math.pow(radialT, 0.65)));
    const lum = (isBulge ? 1.0 : 0.45 + rand() * 0.55) * (1.05 - radialT * 0.45);
    col[i * 3] = tmp.r * lum;
    col[i * 3 + 1] = tmp.g * lum;
    col[i * 3 + 2] = tmp.b * lum;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: Math.max(0.32, radius * 0.14),
    map: dotMap,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.94,
    alphaTest: 0.01,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geo, mat);
}

function buildDwarfGalaxyPoints(
  radius: number,
  count: number,
  color: THREE.Color,
  seed: number,
  dotMap: THREE.Texture
): THREE.Points {
  const rand = seededRand(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = Math.pow(rand(), 1.55) * radius;
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(2 * rand() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th) * 1.25;
    pos[i * 3 + 1] = r * Math.cos(ph) * 0.55;
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    const lum = 0.45 + (1 - r / radius) * 0.65;
    col[i * 3] = color.r * lum;
    col[i * 3 + 1] = color.g * lum;
    col[i * 3 + 2] = color.b * lum;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: Math.max(0.28, radius * 0.22),
    map: dotMap,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.84,
    alphaTest: 0.01,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geo, mat);
}

function createCmbHorizonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.62 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vDir = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vDir;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        // Crisp luminous limb ring at the 93 Gly edge, whisper-subtle inside so the Cosmic Web stays center stage
        float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), 2.1);
        vec3 p = vDir * 5.2 + vec3(uTime * 0.004, 0.0, -uTime * 0.003);
        float n = fbm3(p) * 0.5 + 0.5;
        float fine = snoise(vDir * 14.0) * 0.5 + 0.5;
        float temp = clamp(n * 0.72 + fine * 0.28, 0.0, 1.0);

        // Subtle Planck-inspired CMB anisotropy palette (deep indigo-blue -> cyan -> warm amber)
        vec3 coldCol = vec3(0.07, 0.18, 0.42);
        vec3 midCol = vec3(0.16, 0.55, 0.72);
        vec3 warmCol = vec3(0.82, 0.52, 0.22);
        vec3 col = temp < 0.5
          ? mix(coldCol, midCol, temp * 2.0)
          : mix(midCol, warmCol, (temp - 0.5) * 2.0);

        float alpha = (0.09 + rim * 0.92) * uOpacity;
        gl_FragColor = vec4(col * (0.85 + rim * 0.95), clamp(alpha, 0.0, 0.78));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createExtragalacticStage(isMobile = false): ExtragalacticStageHandles {
  const root = new THREE.Group();
  root.name = 'extragalactic-cosmic-stage';
  root.visible = false;

  const localGroupRoot = new THREE.Group();
  localGroupRoot.name = 'tier-local-group';
  localGroupRoot.visible = false;

  const superclusterRoot = new THREE.Group();
  superclusterRoot.name = 'tier-laniakea-supercluster';
  superclusterRoot.visible = false;

  const universeRoot = new THREE.Group();
  universeRoot.name = 'tier-observable-universe';
  universeRoot.visible = false;

  root.add(localGroupRoot, superclusterRoot, universeRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const sharedHitGeo = new THREE.SphereGeometry(1, 12, 10);
  disposables.push(sharedHitGeo);

  const softDotTex = createGlowTexture('rgba(255, 255, 255, 0.85)', 'rgba(255, 255, 255, 0.22)');
  const warmGlowTex = createGlowTexture('#fef08a', 'rgba(251, 191, 36, 0.35)');
  const coolGlowTex = createGlowTexture('#bae6fd', 'rgba(56, 189, 248, 0.32)');
  const roseGlowTex = createGlowTexture('#fbcfe8', 'rgba(244, 114, 182, 0.28)');
  const amberGlowTex = createGlowTexture('#fed7aa', 'rgba(249, 115, 22, 0.32)');
  disposables.push(softDotTex, warmGlowTex, coolGlowTex, roseGlowTex, amberGlowTex);

  const interactablesByTier: Record<ExtragalacticTier, THREE.Object3D[]> = {
    localgroup: [],
    supercluster: [],
    universe: [],
  };
  const nodeById: Record<string, THREE.Object3D> = {};
  const reticleById: Record<string, { line: THREE.LineLoop; mat: THREE.LineBasicMaterial }> = {};
  const rotatingDisks: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const scaleRingsGroups: THREE.Group[] = [];

  const registerInteractiveNode = (entry: ExtragalacticEntry, parent: THREE.Group, node: THREE.Group) => {
    node.position.set(entry.pos.x, entry.pos.y, entry.pos.z);
    parent.add(node);
    nodeById[entry.id] = node;

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(sharedHitGeo, hitMat);
    hitMesh.scale.setScalar(Math.max(entry.visualRadius * 1.45, 2.5));
    hitMesh.userData.extragalacticId = entry.id;
    node.add(hitMesh);
    disposables.push(hitMat);
    interactablesByTier[entry.tier].push(hitMesh);

    const ring = createDistanceRing(
      entry.visualRadius * 1.45,
      new THREE.Color(entry.accentHex).getHex(),
      0,
      64
    );
    ring.rotation.x = Math.PI * 0.08;
    node.add(ring);
    const ringMat = ring.material as THREE.LineBasicMaterial;
    disposables.push(ring.geometry, ringMat);
    reticleById[entry.id] = { line: ring, mat: ringMat };
  };

  // =========================================================================
  // TIER 5: LOCAL GROUP (1 unit = 0.05 Mly)
  // =========================================================================
  const lgRings = new THREE.Group();
  for (const [r, major] of [
    [20, false],  // 1 Mly
    [50, true],   // 2.5 Mly (Andromeda)
    [100, true],  // 5 Mly
    [200, false], // 10 Mly
  ] as const) {
    const loop = createDistanceRing(r, major ? 0x38bdf8 : 0x334155, major ? 0.16 : 0.09);
    lgRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  localGroupRoot.add(lgRings);
  scaleRingsGroups.push(lgRings);

  // Subtle background field of distant surrounding galaxies (Sculptor / M81 / Centaurus A groups)
  {
    const rand = seededRand(5012);
    const count = isMobile ? 450 : 900;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 85 + Math.pow(rand(), 0.7) * 260;
      const th = rand() * Math.PI * 2;
      const ph = Math.acos((rand() * 2 - 1) * 0.75); // Slight Local Sheet flattening
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) * 0.55;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      const warm = rand();
      const lum = 0.25 + rand() * 0.48;
      col[i * 3] = (0.7 + warm * 0.3) * lum;
      col[i * 3 + 1] = (0.75 + warm * 0.15) * lum;
      col[i * 3 + 2] = (1.0 - warm * 0.25) * lum;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.2,
      map: softDotTex,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      alphaTest: 0.01,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    localGroupRoot.add(pts);
    disposables.push(geo, mat);
  }

  // Milky Way <-> Andromeda gravitational trajectory filament
  {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(19, 8.5, 16),
      new THREE.Vector3(38, 14, 31),
    ]);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    localGroupRoot.add(new THREE.Line(geo, mat));
    disposables.push(geo, mat);
  }

  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'localgroup')) {
    const g = new THREE.Group();
    if (entry.kind === 'spiral') {
      const disk = buildSpiralGalaxyPoints(
        entry.visualRadius,
        entry.id === 'lg-andromeda' ? (isMobile ? 900 : 1800) : isMobile ? 550 : 1100,
        new THREE.Color(entry.id === 'lg-andromeda' ? '#fde68a' : '#fff7ed'),
        new THREE.Color(entry.accentHex),
        entry.id === 'lg-triangulum' ? 3 : 4,
        entry.id.length * 917 + 13,
        softDotTex
      );
      if (entry.tilt) g.rotation.set(entry.tilt[0], entry.tilt[1], entry.tilt[2]);
      g.add(disk);
      disposables.push(disk.geometry, disk.material as THREE.Material);
      rotatingDisks.push({ obj: disk, speed: entry.id === 'lg-andromeda' ? 0.045 : 0.065 });

      const coreMat = new THREE.SpriteMaterial({
        map: entry.id === 'lg-andromeda' ? warmGlowTex : coolGlowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.setScalar(entry.visualRadius * 1.4);
      g.add(core);
      disposables.push(coreMat);
    } else {
      const cloud = buildDwarfGalaxyPoints(
        entry.visualRadius,
        isMobile ? 160 : 320,
        new THREE.Color(entry.accentHex),
        entry.id.length * 431 + 7,
        softDotTex
      );
      g.add(cloud);
      disposables.push(cloud.geometry, cloud.material as THREE.Material);

      const coreMat = new THREE.SpriteMaterial({
        map: entry.id === 'lg-m110' ? warmGlowTex : coolGlowTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const core = new THREE.Sprite(coreMat);
      core.scale.setScalar(entry.visualRadius * 1.9);
      g.add(core);
      disposables.push(coreMat);
    }
    registerInteractiveNode(entry, localGroupRoot, g);
  }

  // =========================================================================
  // TIER 6: VIRGO & LANIAKEA SUPERCLUSTER (1 unit = 2.0 Mly)
  // =========================================================================
  const scRings = new THREE.Group();
  for (const [r, major] of [
    [25, false],  // 50 Mly
    [75, true],   // 150 Mly
    [150, true],  // 300 Mly
    [300, false], // 600 Mly
  ] as const) {
    const loop = createDistanceRing(r, major ? 0xf59e0b : 0x334155, major ? 0.14 : 0.08);
    scRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  superclusterRoot.add(scRings);
  scaleRingsGroups.push(scRings);

  const scEntries = EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'supercluster');
  const attractorPos = new THREE.Vector3(98, -6, 54);

  // Laniakea sweeping gravitational velocity-flow streams converging into Great Attractor
  {
    const rand = seededRand(8821);
    const streamCount = isMobile ? 28 : 54;
    const flowPositions: number[] = [];
    const flowColors: number[] = [];
    const cStart = new THREE.Color('#38bdf8');
    const cMid = new THREE.Color('#fbbf24');
    const cEnd = new THREE.Color('#f97316');
    const tmp = new THREE.Color();

    for (let s = 0; s < streamCount; s++) {
      const angle = (s / streamCount) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const dist = 65 + rand() * 165;
      const yOff = (rand() - 0.5) * 115;
      const start = new THREE.Vector3(
        attractorPos.x + Math.cos(angle) * dist,
        attractorPos.y + yOff,
        attractorPos.z + Math.sin(angle) * dist
      );
      const mid1 = start
        .clone()
        .lerp(attractorPos, 0.36)
        .add(new THREE.Vector3((rand() - 0.5) * 28, (rand() - 0.5) * 22, (rand() - 0.5) * 28));
      const mid2 = start
        .clone()
        .lerp(attractorPos, 0.72)
        .add(new THREE.Vector3((rand() - 0.5) * 16, (rand() - 0.5) * 14, (rand() - 0.5) * 16));
      const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, attractorPos]);
      const pts = curve.getPoints(22);
      for (let i = 0; i < pts.length - 1; i++) {
        const t0 = i / (pts.length - 1);
        const t1 = (i + 1) / (pts.length - 1);
        flowPositions.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
        tmp.copy(t0 < 0.5 ? cStart : cMid).lerp(t0 < 0.5 ? cMid : cEnd, (t0 % 0.5) * 2);
        const fade0 = Math.sin(t0 * Math.PI) * 0.85 + 0.15;
        flowColors.push(tmp.r * fade0, tmp.g * fade0, tmp.b * fade0);
        tmp.copy(t1 < 0.5 ? cStart : cMid).lerp(t1 < 0.5 ? cMid : cEnd, (t1 % 0.5) * 2);
        const fade1 = Math.sin(t1 * Math.PI) * 0.85 + 0.15;
        flowColors.push(tmp.r * fade1, tmp.g * fade1, tmp.b * fade1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(flowPositions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(flowColors, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    superclusterRoot.add(new THREE.LineSegments(geo, mat));
    disposables.push(geo, mat);
  }

  // Galaxy swarm scattered along major supercluster bridges
  {
    const rand = seededRand(9044);
    const totalPts = isMobile ? 2800 : 5600;
    const pos = new Float32Array(totalPts * 3);
    const col = new Float32Array(totalPts * 3);
    const hubs = scEntries.map((e) => new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z));
    const hubCols = scEntries.map((e) => new THREE.Color(e.accentHex));
    const tmp = new THREE.Color();

    for (let i = 0; i < totalPts; i++) {
      const a = Math.floor(rand() * hubs.length);
      const b = rand() < 0.65 ? Math.min(hubs.length - 1, (a + 1) % hubs.length) : 5; // bias toward Great Attractor
      const t = rand();
      const spread = 10 + Math.sin(t * Math.PI) * 26 + Math.pow(rand(), 2) * 32;
      const p = hubs[a].clone().lerp(hubs[b], t);
      pos[i * 3] = p.x + (rand() - 0.5) * spread * 2;
      pos[i * 3 + 1] = p.y + (rand() - 0.5) * spread * 1.4;
      pos[i * 3 + 2] = p.z + (rand() - 0.5) * spread * 2;
      tmp.copy(hubCols[a]).lerp(hubCols[b], t);
      const lum = 0.28 + rand() * 0.72;
      col[i * 3] = tmp.r * lum;
      col[i * 3 + 1] = tmp.g * lum;
      col[i * 3 + 2] = tmp.b * lum;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.8,
      map: softDotTex,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      alphaTest: 0.01,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    superclusterRoot.add(new THREE.Points(geo, mat));
    disposables.push(geo, mat);
  }

  for (const entry of scEntries) {
    const g = new THREE.Group();
    const map =
      entry.kind === 'attractor'
        ? amberGlowTex
        : entry.id === 'sc-shapley'
          ? roseGlowTex
          : entry.id === 'sc-local-group' || entry.id === 'sc-fornax'
            ? coolGlowTex
            : warmGlowTex;
    const mat = new THREE.SpriteMaterial({
      map,
      transparent: true,
      opacity: entry.kind === 'attractor' ? 0.92 : 0.76,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.setScalar(entry.visualRadius * 2.8);
    g.add(sp);
    disposables.push(mat);
    registerInteractiveNode(entry, superclusterRoot, g);
  }

  // =========================================================================
  // TIER 7: OBSERVABLE UNIVERSE & COSMIC WEB (1 unit = 0.12 Gly)
  // =========================================================================
  const uniRings = new THREE.Group();
  for (const [r, major] of [
    [83.3, false],                     // 10 Gly
    [208.3, true],                     // 25 Gly
    [UNIVERSE_CMB_RADIUS_UNITS, true], // 46.5 Gly radius (93 Gly diameter)
  ] as const) {
    const loop = createDistanceRing(r, major ? 0x38bdf8 : 0x475569, major ? 0.2 : 0.09, 160);
    uniRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  universeRoot.add(uniRings);
  scaleRingsGroups.push(uniRings);

  // Procedural 3D Voronoi-edge Cosmic Web sculpted inside the 46.5 Gly sphere
  {
    const rand = seededRand(13800);
    const seedCount = 46;
    const voidCenters: THREE.Vector3[] = [];
    // Include Boötes Void at its catalog position
    voidCenters.push(new THREE.Vector3(-46, 28, -34));
    for (let i = 1; i < seedCount; i++) {
      const r = Math.pow(rand(), 0.45) * (UNIVERSE_CMB_RADIUS_UNITS * 0.92);
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      voidCenters.push(
        new THREE.Vector3(
          r * Math.sin(ph) * Math.cos(th),
          r * Math.cos(ph),
          r * Math.sin(ph) * Math.sin(th)
        )
      );
    }

    const webCount = isMobile ? 5500 : 10_500;
    const pos = new Float32Array(webCount * 3);
    const col = new Float32Array(webCount * 3);
    const pTmp = new THREE.Vector3();
    const cNode = new THREE.Color('#fef08a');
    const cFil = new THREE.Color('#f59e0b');
    const cDeep = new THREE.Color('#818cf8');
    const cRim = new THREE.Color('#38bdf8');
    const cOut = new THREE.Color();

    let placed = 0;
    let guard = 0;
    const maxR = UNIVERSE_CMB_RADIUS_UNITS * 0.965;
    while (placed < webCount && guard < webCount * 14) {
      guard++;
      const r = Math.pow(rand(), 0.36) * maxR;
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      pTmp.set(
        r * Math.sin(ph) * Math.cos(th),
        r * Math.cos(ph),
        r * Math.sin(ph) * Math.sin(th)
      );
      // Compute distance to 2 closest void seeds; accept points near Voronoi walls/edges
      let d1 = 1e9;
      let d2 = 1e9;
      let d3 = 1e9;
      for (let k = 0; k < voidCenters.length; k++) {
        const d = pTmp.distanceToSquared(voidCenters[k]);
        if (d < d1) {
          d3 = d2;
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d3 = d2;
          d2 = d;
        } else if (d < d3) {
          d3 = d;
        }
      }
      const sd1 = Math.sqrt(d1);
      const sd2 = Math.sqrt(d2);
      const sd3 = Math.sqrt(d3);
      const wallGap = sd2 - sd1;
      const edgeGap = sd3 - sd1;
      if (wallGap > 14.5) continue; // Carve dark cosmic voids

      pos[placed * 3] = pTmp.x;
      pos[placed * 3 + 1] = pTmp.y;
      pos[placed * 3 + 2] = pTmp.z;

      const isKnot = edgeGap < 18.0;
      const radialFrac = r / maxR;
      if (isKnot) {
        cOut.copy(cNode).lerp(cRim, radialFrac * 0.45);
      } else {
        cOut.copy(cFil).lerp(cDeep, Math.min(1, radialFrac * 0.95));
      }
      const lum = (isKnot ? 0.95 : 0.42 + (1 - wallGap / 14.5) * 0.45) * (1.0 - radialFrac * 0.25);
      col[placed * 3] = cOut.r * lum;
      col[placed * 3 + 1] = cOut.g * lum;
      col[placed * 3 + 2] = cOut.b * lum;
      placed++;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, placed * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, placed * 3), 3));
    const mat = new THREE.PointsMaterial({
      size: 4.4,
      map: softDotTex,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      alphaTest: 0.01,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const webPts = new THREE.Points(geo, mat);
    universeRoot.add(webPts);
    rotatingDisks.push({ obj: webPts, speed: 0.004 });
    disposables.push(geo, mat);
  }

  // Luminous CMB Horizon Sphere (93 Gly diameter = 46.5 Gly radius)
  const cmbGeo = new THREE.SphereGeometry(UNIVERSE_CMB_RADIUS_UNITS, 48, 32);
  const cmbMat = createCmbHorizonMaterial();
  const cmbMesh = new THREE.Mesh(cmbGeo, cmbMat);
  cmbMesh.name = 'cmb-horizon-sphere';
  cmbMesh.renderOrder = -1;
  universeRoot.add(cmbMesh);
  disposables.push(cmbGeo, cmbMat);

  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'universe')) {
    const g = new THREE.Group();
    if (entry.kind === 'void') {
      const voidRing = createDistanceRing(entry.visualRadius, 0x64748b, 0.28, 48);
      const voidRing2 = createDistanceRing(entry.visualRadius, 0x64748b, 0.18, 48);
      voidRing2.rotation.x = Math.PI * 0.5;
      g.add(voidRing, voidRing2);
      disposables.push(
        voidRing.geometry,
        voidRing.material as THREE.Material,
        voidRing2.geometry,
        voidRing2.material as THREE.Material
      );
    } else if (entry.kind !== 'horizon') {
      const map =
        entry.id === 'uni-laniakea'
          ? coolGlowTex
          : entry.id === 'uni-hercules-wall' || entry.id === 'uni-huge-lqg'
            ? roseGlowTex
            : warmGlowTex;
      const mat = new THREE.SpriteMaterial({
        map,
        transparent: true,
        opacity: entry.id === 'uni-laniakea' ? 0.95 : 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar(entry.visualRadius * 2.2);
      g.add(sp);
      disposables.push(mat);
    }
    registerInteractiveNode(entry, universeRoot, g);
  }

  return {
    root,
    localGroupRoot,
    superclusterRoot,
    universeRoot,
    interactablesByTier,
    getEntryWorldPos: (id, out) => {
      const obj = nodeById[id];
      if (!obj) return false;
      obj.getWorldPosition(out);
      return true;
    },
    getRecommendedFocusDistance: (id) => {
      const entry = EXTRAGALACTIC_CATALOG.find((e) => e.id === id);
      if (!entry) return 80;
      if (entry.tier === 'localgroup') return Math.max(14, entry.visualRadius * 5.2);
      if (entry.tier === 'supercluster') return Math.max(32, entry.visualRadius * 6.5);
      if (entry.kind === 'horizon') return 520;
      return Math.max(60, entry.visualRadius * 4.5);
    },
    update: (rawDt, ambientTime, activeTier, selectedId, hoveredId, showRings) => {
      root.visible = activeTier !== null;
      if (!activeTier) return;
      localGroupRoot.visible = activeTier === 'localgroup';
      superclusterRoot.visible = activeTier === 'supercluster';
      universeRoot.visible = activeTier === 'universe';

      for (let i = 0; i < scaleRingsGroups.length; i++) {
        scaleRingsGroups[i].visible = showRings;
      }

      if (activeTier === 'universe') {
        cmbMat.uniforms.uTime.value = ambientTime;
      }

      for (let i = 0; i < rotatingDisks.length; i++) {
        rotatingDisks[i].obj.rotation.y += rawDt * rotatingDisks[i].speed;
      }

      for (const entry of EXTRAGALACTIC_CATALOG) {
        if (entry.tier !== activeTier) continue;
        const ret = reticleById[entry.id];
        if (!ret) continue;
        const targetOp = selectedId === entry.id ? 0.85 : hoveredId === entry.id ? 0.55 : 0;
        ret.mat.opacity = THREE.MathUtils.damp(ret.mat.opacity, targetOp, 10, rawDt);
        ret.line.visible = ret.mat.opacity > 0.01;
        if (ret.line.visible) {
          ret.line.rotation.z = ambientTime * 0.28;
        }
      }
    },
    dispose: () => {
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
