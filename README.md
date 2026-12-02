# Helios — 3D Solar System Explorer

An interactive WebGL2 / Three.js astrophysical simulation spanning the Solar System, Milky Way galaxy, exotic stellar remnants (**Crab Pulsar**, **Scorpius X-1 Neutron Star**, **Stephenson 2-18**), and the hyperluminous quasar **TON 618**, unified by real-time **JPL Table 2 Keplerian ephemerides**, N-body perturbation telemetry, special-relativistic Doppler lensing, and a volumetric **3D Spacetime Metric Matrix Viewer**.

## Features

- **JPL Table 2 Keplerian Ephemeris (`3000 BC – 3000 AD`)**: Newton–Raphson Kepler solver, orbital-plane to J2000 ecliptic rotation, vis-viva orbital speeds, Solar System barycenter wobble, and live N-body perturbation arrows.
- **Physically Based Celestial Shaders**:
  - **Sun**: 3D Voronoi granulation photosphere, animated Fresnel corona, magnetic prominence loops, and eruptive solar flare ribbons.
  - **Terrestrial Worlds & Earth**: Sun-direction dark-side night-lights masking with smooth terminator blending, ocean specular roughness masking, independently drifting cloud layer, Rayleigh/Mie atmospheric rim scattering, and normal-mapped rocky relief.
  - **Gas & Ice Giants**: Zonal wind-band differential shear + bidirectional planet-on-ring and ring-on-planet raytraced shadows.
  - **Small Bodies & Spacecraft**: Photogrammetric Phobos/Deimos meshes, procedural Asteroid/Kuiper belts, Periodic Comet Borealis with dual dust/ion tails, and ISS / JWST / Juno / Voyager 1 models (with automatic `.glb` upgrade support).
- **Deep-Space & Relativistic Stages**:
  - **Milky Way**: Multi-layered barred spiral galaxy with logarithmic spiral arms, dark interstellar dust lanes, 12 major 3D constellations, and galactic helical Solar trajectory mode.
  - **Crab Pulsar & Scorpius X-1**: Dual-axis oblique dipole rotators (`~30°` magnetic inclination), volumetric 3D Simplex-noise relativistic lighthouse beams, magnetospheric field cages, and tidal accretion streams.
  - **Stephenson 2-18**: Red hypergiant convective photosphere with turbulent flare plumes and expanding dust shell.
  - **TON 618 Quasar**: Kerr/Schwarzschild GPU geodesic raymarcher with asymmetric event horizon shadow, $D^{3.4}$ Doppler-beamed accretion disk, and light-year-scale relativistic plasma jets.
- **Volumetric 3D Spacetime Metric Matrix Viewer**: Real-time gravity-well curvature lattice (`Tensor`, `Funnel`, `Waves` modes) with interactive cursor probing of escape velocity ($v_e / c$) and gravitational time dilation ($\sqrt{1 - r_s / r}$).
- **Hardware-Adaptive HDR Pipeline**: Half-float MSAA `EffectComposer` + `UnrealBloomPass` + ACES Filmic tone mapping on GPU hardware, with automatic software-WebGL fallback (`SwiftShader` / `llvmpipe`).

## Tech Stack

- **UI**: React 19, TypeScript, Tailwind CSS 4, Lucide icons
- **3D Engine**: Three.js (`0.187+`) with `DRACOLoader`, `KTX2Loader` (Basis Universal), `OrbitControls`, and custom GLSL shaders
- **Build & Test**: Vite 8, `tsx`, Node `node:test` astronomy suite

## Getting Started

```bash
# Install dependencies
npm install

# Start development server on port 3000
npm run dev

# Build production bundle
npm run build

# Type-check & lint
npm run lint

# Run orbital mechanics & ephemeris verification tests
npx tsx --test src/astronomy/*.test.ts
```

## Controls & Keyboard Shortcuts

| Input | Action |
| --- | --- |
| `Left-drag` / `Right-drag` / `Scroll` | Orbit, pan, and zoom (`Orbit Cam`) or look around + thrust speed (`Free Fly`) |
| `W A S D` / `Q E` / `Shift` | Move camera in 3D space (`Shift` boosts speed, `Alt` precision trim in Free Fly) |
| `Space` | Play / Pause ephemeris simulation |
| `F` | Toggle `Orbit Cam` / `Free Fly` 6-DOF camera |
| `M` | Switch between `Solar System` and `Milky Way` |
| `X` | Toggle Volumetric `3D Spacetime Matrix Viewer` |
| `G` | Toggle Solar System `Gravity Well` |
| `V` | Toggle velocity, gravity & N-body perturbation vectors |
| `C` | Toggle 3D constellations (Milky Way view) |
| `H` | Collapse / Expand bottom navigation dock |
| `Esc` | Return to active stage overview |

## Data, Textures & Credits

- **Orbital Ephemerides**: NASA / JPL Solar System Dynamics — *"Approximate Positions of the Planets"* Table 2 (`3000 BC – 3000 AD`, Standish).
- **Planetary & Lunar Textures**: [Solar System Scope](https://www.solarsystemscope.com/textures/) (licensed under **CC BY 4.0**) and [USGS Astrogeology Science Center](https://astrogeology.usgs.gov/search) (MESSENGER, LRO, Viking/MOLA public domain datasets).
- **Spacecraft & Small-Body 3D Models**: [NASA 3D Resources](https://science.nasa.gov/3d-resources/) (public domain).
- **Star Catalog**: [HYG Star Database](https://github.com/astronexus/HYG-Database) bright stars alongside J2000 navigation anchor stars.

See [`ASSETS.md`](./ASSETS.md) for optional 4K/2K texture, KTX2, Draco GLB, and star-catalog upgrade instructions.
