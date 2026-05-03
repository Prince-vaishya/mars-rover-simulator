# Mars Rover Simulator

A browser-based 3D game where you drive a rover across real Mars terrain data, manage resources, and complete science missions. Built with Three.js, TypeScript, and Vite.

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Add your NASA API key
Create a `.env` file in the project root (it's gitignored so it stays private):
```
VITE_NASA_API_KEY=your_key_here
```
Get a free key at [api.nasa.gov](https://api.nasa.gov) — takes 2 minutes.

### 3. Run the dev server
```bash
npm run dev
```
Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## Controls

| Key | Action |
|---|---|
| `W` / `↑` | Drive forward |
| `S` / `↓` | Drive backward |
| `A` / `←` | Turn left |
| `D` / `→` | Turn right |
| `C` | Toggle camera (third-person / first-person) |

---

## Other Commands

```bash
npm run build    # Production build → output goes to dist/
npm run preview  # Preview the production build locally
```

---

## Project Structure

```
MarsRover/
├── index.html              # Entry point — canvas + HUD shell
├── src/
│   ├── main.ts             # Creates Engine, starts loop
│   ├── engine/
│   │   ├── Engine.ts       # Scene, renderer, cameras, game loop
│   │   └── InputManager.ts # Keyboard state tracker
│   ├── rover/
│   │   ├── RoverMesh.ts        # Detailed 6-wheel rover model with solar panels + RTG
│   │   ├── RoverController.ts  # Movement logic with momentum + airborne physics
│   │   └── RoverPhysics.ts     # Rapier world, rock colliders, rover kinematic body
│   ├── terrain/            # Added in Phase 2
│   │   ├── TerrainLoader.ts
│   │   ├── TerrainMesh.ts
│   │   └── TerrainNoise.ts
│   ├── systems/            # Added in Phase 4
│   │   ├── ResourceManager.ts
│   │   ├── MissionSystem.ts
│   │   └── NasaApiClient.ts
│   ├── hud/                # Added in Phase 4
│   │   ├── HUD.ts
│   │   ├── MiniMap.ts
│   │   └── hud.css
│   └── utils/
│       └── MathUtils.ts    # lerp, clamp, degToRad helpers
├── public/assets/
│   ├── heightmaps/         # MOLA elevation data PNG (added Phase 2)
│   └── textures/           # Mars surface texture (added Phase 2)
├── docs/
│   └── HOW_IT_WORKS.md     # Deep technical explanation of every system
└── .env                    # Your NASA API key — never commit this
```

---

## Build Phases

| Phase | Status | What it adds |
|---|---|---|
| 1 — Foundation | ✅ Done | Rover box, WASD movement, dual camera |
| 2 — Terrain | ✅ Done | MOLA heightmap, Perlin noise fallback, surface following, slope detection |
| 3 — Physics | ✅ Done | Rapier physics world, momentum + friction, Mars gravity/airborne, 50 rocks, collision push-out, detailed 6-wheel rover mesh |
| 4 — Systems | 🔜 Next | Battery, missions, NASA photo scans, HUD, mini-map |

---

## Data Sources

- **Terrain elevation** — [MOLA DEM from USGS](https://astrogeology.usgs.gov/search/map/Mars/GlobalSurveyor/MOLA) — real Mars height data
- **Surface texture** — [Mars Trek (NASA)](https://trek.nasa.gov/mars/) — satellite imagery
- **Rover photos** — [NASA Mars Rover Photos API](https://api.nasa.gov) — real images from Curiosity

---

## Tech Stack

- [Three.js](https://threejs.org/) — 3D rendering
- [Rapier](https://rapier.rs/) — physics (Phase 3)
- [TypeScript](https://www.typescriptlang.org/) — type safety
- [Vite](https://vitejs.dev/) — dev server and bundler

---

## Architecture Overview

See [`docs/HOW_IT_WORKS.md`](docs/HOW_IT_WORKS.md) for a full explanation of every system, design decision, and concept used in this project.
