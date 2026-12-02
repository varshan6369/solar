# Helios — Real-Mission & Open Astrophysics Asset Pipeline

Helios loads external planetary textures, normal maps, compressed `.ktx2` / Draco `.glb` spacecraft models, and catalog star data from `public/` whenever present, falling back seamlessly to bundled textures and procedural models when optional high-res packs are not installed.

> **No AI-generated planetary textures**: All maps listed below come exclusively from NASA, USGS Astrogeology, Solar System Scope (CC BY 4.0), and the HYG Astronomical Database.

---

## 1. Planetary Textures (`public/textures/`)

### Recommended Primary Pack — Solar System Scope (CC BY 4.0)
- **Source**: <https://www.solarsystemscope.com/textures/>
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Resolution Targets**:
  - **4K (`4096×2048`)** for Earth & Moon
  - **2K (`2048×1024`)** for Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, and ring strips

| Body | Map Type | Target Filename (`public/textures/`) | Source Pack File / Notes |
| --- | --- | --- | --- |
| **Mercury** | Albedo | `mercury.jpg` (or `.ktx2`) | `2k_mercury.jpg` |
| Mercury | Normal Map | `mercury_normal.ktx2` / `mercury_normal.jpg` | Derived from USGS MESSENGER DEM (preferred over `mercurybump.jpg`) |
| **Venus** | Albedo | `venusmap.jpg` (or `.ktx2`) | `2k_venus_surface.jpg` |
| Venus | Cloud / Atmosphere | `venus_atmosphere.jpg` (or `.ktx2`) | `2k_venus_atmosphere.jpg` |
| Venus | Normal Map | `venus_normal.ktx2` / `venus_normal.jpg` | Derived from Magellan SAR topography (preferred over `venusbump.jpg`) |
| **Earth** | Day Albedo | `earth_daymap.jpg` (or `.ktx2`) | `8k_earth_daymap.jpg` → resized to `4096×2048` |
| Earth | Night Lights | `earth_nightmap.jpg` (or `.ktx2`) | `8k_earth_nightmap.jpg` → resized to `4096×2048` (dark-side masked) |
| Earth | Normal Map | `earth_normalmap.jpg` (or `.ktx2`) | `8k_earth_normal_map.tif` → resized to `4096×2048` |
| Earth | Specular / Ocean Mask | `earth_specularmap.jpg` (or `.ktx2`) | `8k_earth_specular_map.tif` → resized to `4096×2048` |
| Earth | Cloud Layer | `earth_atmosphere.jpg` (or `.ktx2`) | `8k_earth_clouds.jpg` → resized to `4096×2048` |
| **Moon** | Albedo | `moon.jpg` (or `.ktx2`) | `8k_moon.jpg` → resized to `4096×2048` |
| Moon | Normal Map | `moon_normal.ktx2` / `moon_normal.jpg` | Derived from LRO LOLA DEM (preferred over `moonbump.jpg`) |
| **Mars** | Albedo | `marsmap.jpg` (or `.ktx2`) | `2k_mars.jpg` or `8k_mars.jpg` → `2048×1024` |
| Mars | Normal Map | `mars_normal.ktx2` / `mars_normal.jpg` | `mars_normal.jpg` from MOLA DEM (preferred over `marsbump.jpg`) |
| **Jupiter** | Albedo | `jupiter.jpg` (or `.ktx2`) | `2k_jupiter.jpg` |
| **Saturn** | Albedo | `saturnmap.jpg` (or `.ktx2`) | `2k_saturn.jpg` |
| Saturn | Ring Alpha / Color Strip | `saturn_ring.png` (or `.ktx2`) | `2k_saturn_ring_alpha.png` (1D radial strip or normalized 2D ring) |
| **Uranus** | Albedo | `uranus.jpg` (or `.ktx2`) | `2k_uranus.jpg` |
| Uranus | Ring Alpha / Color Strip | `uranus_ring.png` (or `.ktx2`) | `uranus_ring.png` (normalized to radial strip at runtime) |
| **Neptune** | Albedo | `neptune.jpg` (or `.ktx2`) | `2k_neptune.jpg` |

### High-Resolution USGS Astrogeology Mosaics (Optional Upgrades)
- **Source Portal**: <https://astrogeology.usgs.gov/search>
- **MESSENGER Mercury MDIS Global Mosaic + MLA DEM**:
  `https://astrogeology.usgs.gov/search/map/mercury_messenger_mdis_global_mosaic_665m`
- **Lunar Reconnaissance Orbiter (LRO) WAC Global Mosaic + LOLA DEM**:
  `https://astrogeology.usgs.gov/search/map/moon_lro_wac_global_mosaic_100m`
- **Mars Viking / MGS MOLA Colorized & Elevation Mosaics**:
  `https://astrogeology.usgs.gov/search/map/mars_viking_mdim21_global_mosaic`

---

## 2. Spacecraft & Small-Body 3D Models (`public/models/`)

| Asset | Target Filename | Source URL (NASA 3D Resources / Public Domain) | Size Budget |
| --- | --- | --- | --- |
| **International Space Station** | `public/models/iss.glb` | <https://science.nasa.gov/3d-resources/international-space-station/> (`github.com/nasa/NASA-3D-Resources`) | `< 500 KB` |
| **James Webb Space Telescope** | `public/models/jwst.glb` | <https://science.nasa.gov/3d-resources/james-webb-space-telescope/> | `< 500 KB` |
| **Juno Orbiter** | `public/models/juno.glb` | <https://science.nasa.gov/3d-resources/juno/> | `< 500 KB` |
| **Voyager 1** | `public/models/voyager1.glb` | <https://science.nasa.gov/3d-resources/voyager/> | `< 500 KB` |
| **Phobos** (bundled) | `public/models/phobos.glb` | NASA / MRO photogrammetric shape model | Target `< 300 KB` after Draco + Simplify |
| **Deimos** (bundled) | `public/models/deimos.glb` | NASA / Viking photogrammetric shape model | Target `< 300 KB` after Draco + Simplify |
| **Asteroid Pack** (bundled) | `public/models/asteroidPack.glb` | Small-body asteroid mesh pack | Draco + KTX2 compatible |

---

## 3. Astronomical Star Catalog (`public/data/hyg_bright.json`)

- **Source**: HYG Database (`hygdata_v3.csv` / AstroNexus) — <https://github.com/astronexus/HYG-Database>
- **Target Path**: `public/data/hyg_bright.json`
- **Format**: JSON array of bright stars (`mag <= 6.0`, up to 5,000 entries):
  ```json
  [
    { "raHours": 6.752477, "decDeg": -16.716116, "mag": -1.46, "ci": 0.00 }
  ]
  ```
- **Fallback**: Until `hyg_bright.json` is placed in `public/data/`, Helios automatically seeds 42 exact J2000 bright navigation stars (Sirius, Canopus, Rigil Kentaurus, Arcturus, Vega, Capella, Rigel, Procyon, Betelgeuse, Polaris, etc.) transformed to J2000 Ecliptic coordinates alongside the 56,000-star galactic distribution.

---

## 4. Optimization & Compression Pipeline (`@gltf-transform/cli` + KTX-Software)

`src/three/repoAssets.ts` initializes both `DRACOLoader` (`/draco/`) and `KTX2Loader` (`/basis/`), and automatically probes `.ktx2` companions before falling back to `.jpg` / `.png`.

Install optimization tools globally or with `npx`:

```bash
npm install -g @gltf-transform/cli
```

### A. Resize & Transcode Planetary Textures to KTX2 (UASTC for Normals, ETC1S for Albedo)

```bash
# 4K Earth & Moon
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 \
  public/textures/earth_daymap.ktx2 raw/8k_earth_daymap.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 --assign_oetf linear \
  public/textures/earth_normalmap.ktx2 raw/8k_earth_normal_map.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 \
  public/textures/moon.ktx2 raw/8k_moon.png
toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 4096x2048 --assign_oetf linear \
  public/textures/moon_normal.ktx2 raw/moon_lro_normal.png

# 2K Rocky & Gas Giant Maps
for name in mercury venusmap marsmap jupiter saturnmap uranus neptune; do
  toktx --t2 --encode etc1s --qlevel 192 --genmipmap --resize 2048x1024 \
    "public/textures/${name}.ktx2" "raw/${name}.png"
done

for nrm in mercury_normal venus_normal mars_normal; do
  toktx --t2 --encode uastc --uastc_quality 2 --genmipmap --resize 2048x1024 --assign_oetf linear \
    "public/textures/${nrm}.ktx2" "raw/${nrm}.png"
done
```

### B. Simplify & Compress Phobos / Deimos (`< 300 KB`) and Spacecraft (`< 500 KB`)

```bash
# Small rocky moons (< 300 KB)
gltf-transform simplify raw/phobos.glb /tmp/phobos_simp.glb --ratio 0.22 --error 0.002
gltf-transform resize /tmp/phobos_simp.glb /tmp/phobos_res.glb --width 1024 --height 1024
gltf-transform ktx2 /tmp/phobos_res.glb /tmp/phobos_ktx.glb --slots "{baseColorTexture,normalTexture}"
gltf-transform draco /tmp/phobos_ktx.glb public/models/phobos.glb --method edgebreaker

gltf-transform simplify raw/deimos.glb /tmp/deimos_simp.glb --ratio 0.25 --error 0.002
gltf-transform resize /tmp/deimos_simp.glb /tmp/deimos_res.glb --width 1024 --height 1024
gltf-transform ktx2 /tmp/deimos_res.glb /tmp/deimos_ktx.glb --slots "{baseColorTexture,normalTexture}"
gltf-transform draco /tmp/deimos_ktx.glb public/models/deimos.glb --method edgebreaker

# NASA Spacecraft GLBs (< 500 KB each)
for craft in iss jwst juno voyager1; do
  gltf-transform simplify "raw/${craft}.glb" "/tmp/${craft}_simp.glb" --ratio 0.35 --error 0.0015
  gltf-transform resize "/tmp/${craft}_simp.glb" "/tmp/${craft}_res.glb" --width 1024 --height 1024
  gltf-transform ktx2 "/tmp/${craft}_res.glb" "/tmp/${craft}_ktx.glb"
  gltf-transform draco "/tmp/${craft}_ktx.glb" "public/models/${craft}.glb" --method edgebreaker
done
```
