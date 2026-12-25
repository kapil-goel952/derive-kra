# Endless Drive

A lightweight browser driving game prototype built with **Canvas 2D + TypeScript + Vite**.

The game uses a pseudo-3D perspective view while keeping its world, vehicle physics and procedural generation in ordinary TypeScript data structures. It is not a 3D engine scene.

## Current features

- Endless road assembled from connected, sampled spline track pieces.
- Four biome regions: desert, snow, jungle and mountain.
- Five initial road-piece patterns per biome (20 total).
- Seeded biome and track-piece selection for reproducible runs.
- A bounded active chunk stream with reusable chunk and path-sample objects.
- World-space arcade steering—no lane snapping and no automatic road-following; the car must steer through bends.
- Road shoulder, surface grip, off-road failure and restart flow.
- Third-person chase and first-person cockpit views.
- Keyboard and touch steering.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Steer left | `A` / `←` | Left control |
| Steer right | `D` / `→` | Right control |
| Chase camera | `1` | Camera selector |
| Cockpit camera | `2` | Camera selector |
| Toggle camera | `C` | Camera selector |
| Restart | Click Restart after a crash | Tap Restart after a crash |

The car moves in world coordinates using its own heading. The road is projected into a smooth chase camera that follows the car. You must steer through bends; releasing a steering button recentres the steering and damps yaw, while the car continues along its current heading. If its front/rear footprint leaves the safe road boundary and cannot recover, the run ends.

## Development

Requirements: Node.js 22.23.2 or later.

```bash
npm install
npm run dev
```

## Validation

```bash
npm run typecheck
npm run lint
npm run world:test
npm run driving:test
npm run build
```

`world:test` checks deterministic seed reproduction, all four biome regions, the 20-piece starter library, spline seam continuity and bounded chunk streaming. `driving:test` checks continuous steering, the absence of automatic road-following and off-road failure.

## Architecture

See [Procedural World Design](docs/PROCEDURAL_WORLD_DESIGN.md) for the world hierarchy, biome rules, track-piece data contract, spline connection model, driving constraints, performance policy and future rendering upgrade path.

## Project phases

1. Procedural world foundation and player driving.
2. Traffic bots, obstacle sockets and collision behaviour.
3. Visual quality, audio, effects, profiling and performance tuning.

The current renderer is intentionally Canvas 2D. World generation and vehicle simulation are kept renderer-independent so a future WebGL/WebGPU renderer can reuse them if the visual direction requires true 3D.
