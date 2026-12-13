/**
 * Real-sky 3D extragalactic point layer backed by `/api/catalog/2mrs` (with seamless fallback
 * to the curated NED/CF4 landmark galaxy, cluster & supercluster snapshot).
 * Positions sit at exact Galactic Cartesian coordinates scaled in Mpc.
 */

import * as THREE from 'three';
import {
  type GalaxyCatalogDataset,
  type GalaxyCatalogSource,
  LANDMARK_GALAXY_CATALOG,
} from '../astronomy/galaxyCatalog';

export interface RealGalaxyLayerHandle {
  group: THREE.Group;
  getSource: () => GalaxyCatalogSource;
  dispose: () => void;
}

function buildPointsFromCatalog(
  dataset: GalaxyCatalogDataset,
  unitsPerMpc: number,
  pointSize: number
): THREE.Points {
  const count = dataset.galaxies.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const g = dataset.galaxies[i];
    const i3 = i * 3;
    // Map Galactic Cartesian (X=GC, Y=rot, Z=NGP) into Three.js Y-up
    positions[i3] = g.gxMpc * unitsPerMpc;
    positions[i3 + 1] = g.gzMpc * unitsPerMpc;
    positions[i3 + 2] = -g.gyMpc * unitsPerMpc;

    if (g.kind === 'supercluster') {
      colors[i3] = 1.0;
      colors[i3 + 1] = 0.78;
      colors[i3 + 2] = 0.45;
    } else if (g.kind === 'cluster') {
      colors[i3] = 0.68;
      colors[i3 + 1] = 0.85;
      colors[i3 + 2] = 1.0;
    } else {
      colors[i3] = 0.86;
      colors[i3 + 1] = 0.91;
      colors[i3 + 2] = 1.0;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: pointSize,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const pts = new THREE.Points(geo, mat);
  pts.name = 'real-galaxy-catalog-layer';
  return pts;
}

export function createRealGalaxyLayer(unitsPerMpc = 1.4, pointSize = 3.4): RealGalaxyLayerHandle {
  const group = new THREE.Group();
  group.name = 'real-galaxy-catalog-group';

  let currentSource: GalaxyCatalogSource = LANDMARK_GALAXY_CATALOG.source;
  let activePoints = buildPointsFromCatalog(LANDMARK_GALAXY_CATALOG, unitsPerMpc, pointSize);
  group.add(activePoints);
  let disposed = false;

  if (typeof fetch === 'function') {
    void fetch('/api/catalog/2mrs?limit=1500')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GalaxyCatalogDataset | null) => {
        if (disposed || !data || !Array.isArray(data.galaxies) || data.galaxies.length < 10) {
          return;
        }
        const nextPoints = buildPointsFromCatalog(data, unitsPerMpc, pointSize);
        group.remove(activePoints);
        activePoints.geometry.dispose();
        (activePoints.material as THREE.Material).dispose();
        activePoints = nextPoints;
        currentSource = data.source;
        group.add(activePoints);
      })
      .catch(() => {
        // Keep curated landmark snapshot seamlessly
      });
  }

  return {
    group,
    getSource: () => currentSource,
    dispose: () => {
      disposed = true;
      group.remove(activePoints);
      activePoints.geometry.dispose();
      (activePoints.material as THREE.Material).dispose();
    },
  };
}
