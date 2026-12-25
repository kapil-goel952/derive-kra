# Procedural World and Driving Architecture

**Status:** Architecture baseline for the next playable iteration  
**Rendering baseline:** Canvas 2D pseudo-3D  
**World model:** Seeded, spline-connected track pieces streamed through a bounded chunk pool

## Product decisions

1. Keep the game 2D for the current milestone. The renderer may use perspective projection, layered scenery and sprite/vector assets to create a pseudo-3D chase view.
2. Keep only two camera modes: third-person chase (default) and first-person cockpit.
3. Do not snap the player to one of three lanes. Steering controls continuous lateral movement.
4. The road does not steer the player. The car can leave the road, lose grip and end the run.
5. A hard off-road excursion or collision with a future traffic/obstacle entity ends the run and offers restart.
6. The endless world consists of four biome regions—desert, snow, jungle and mountain—with five initial track-piece definitions per biome.
7. The same world seed must reproduce biome order, track-piece order and track geometry. Art/scenery randomness uses independent derived seeds so adding a decorative variation does not reshuffle the road.

## World hierarchy

```
WorldSeed
└── WorldDirector
    ├── BiomeRegion (8–12 pieces initially)
    │   ├── TrackPieceDefinition (one of 5 biome patterns)
    │   ├── TrackPieceDefinition
    │   └── ...
    ├── BiomeTransition (blend between region palettes)
    └── ChunkStream
        ├── ActiveChunkPool (ahead of player)
        └── RecycledChunkPool (behind player)
```

A biome is a region, not a per-piece random choice. The director keeps a biome active for a run of pieces, then selects a different biome and marks the first piece of the new region as a transition. This avoids rapid desert/snow/jungle colour flicker.

## Initial biome content

| Biome | Initial piece patterns | Visual language |
|---|---|---|
| Desert | canyon straight, dune sweeper, sandstone S-curve, dry wash, rock arch | warm sandstone, scrub, mesas, dust |
| Snow | pine straight, frozen bend, alpine S-curve, covered pass, downhill curve | cool sky, pines, snowbanks, occasional ice surface |
| Jungle | canopy straight, river bridge, vine sweeper, jungle S-curve, waterfall pass | dense foliage, layered canopy, water and humid haze |
| Mountain | cliff road, left hairpin, right switchback, tunnel, viaduct | exposed rock, cliffs, retaining walls and bridges |

The first release uses five data-driven patterns per biome (20 total). The patterns are definitions, not separate rendering implementations. Each definition supplies length, curve/exit tangent, selection weight, difficulty, road width, surface and scenery style. Definitions also expose optional scenery, traffic and obstacle sockets. The socket contracts are in place now; the initial 20 patterns leave traffic and obstacle sockets empty until those systems are authored. New patterns are added as data, not by changing the generator.

## Track connection model

Each piece is a cubic Bézier centreline in local coordinates. Its local entry tangent points forward. Its exit tangent is part of the definition. The generator transforms the piece by the previous piece's end position and heading. The next piece inherits that heading, so the centreline position and tangent match at the seam (C1 continuity).

Every piece is sampled at fixed intervals and stores world-space samples with cumulative distance. The renderer projects those samples into the pseudo-3D view. The player and future traffic use the same cumulative-distance/lateral-offset coordinate system.

The generator filters candidates by:
- current biome;
- unlock/difficulty ceiling;
- recent piece repetition;
- consecutive bend direction/strength;
- lateral drift bounds and a safe exit angle.

A candidate is never accepted solely because it has a high random weight. It must pass connection and safety constraints first.

## Determinism

The run has one world seed. Biome selection and per-piece selection use deterministic random streams derived from the world seed and chunk index. Scenery variation has a separate derived seed. Replaying a seed should recreate the same road. Tests should assert identical piece IDs and sampled coordinates for identical seeds.

## Streaming and memory

- Keep a bounded number of chunks behind and ahead of the player.
- Recycle chunk containers; do not allocate/destroy a road object every time it leaves the view.
- Keep path samples inside each chunk and reuse the sample array when a chunk is recycled.
- Generate new chunks only when the look-ahead buffer falls below its target.
- Remove old chunks only after they are outside the camera's rear retention range.
- Keep decoration/traffic/obstacle spawn sockets as metadata on the track piece. The current format supports them, while the first content pass only supplies biome-level scenery. Future systems can populate socket data without changing the generator or track format.

## Player and road rules

Player state is world-space:
- world position (X/Z);
- world heading and steering angle;
- yaw rate and speed;
- projected track distance and lateral offset (measured in fractions of road half-width);
- off-road duration.

The car advances in the direction of its own heading. Steering input changes heading through a damped yaw rate; the steering angle returns to centre when the input is released, and yaw rate decays quickly. The world position is then projected onto the nearest active track segment to determine track progress, lateral offset and surface. The car is never advanced along the centreline automatically. No auto-lane-centering, lane snapping or road magnet is permitted. Surface grip affects the steering response and off-road drag.

Road state is determined from the car footprint relative to the road edges:
- within the safe asphalt: normal grip;
- shoulder: reduced grip and speed, visual dust/snow/gravel feedback;
- beyond the hard boundary or unable to recover within the grace period: game over.

The footprint check includes the front and rear extent projected by the car's heading, so a car pointed off the road can fail even if its centre is still near the road centreline.

The collision system will later use the same coordinates for traffic and obstacles. A damaging collision ends the run and invokes the same game-over/restart flow.

## Camera and rendering layers

Only two cameras are in scope:
- **Chase:** smaller rear-view player car near the lower part of the screen; a speed-aware smoothed camera follows the car's world heading and position.
- **Cockpit:** same track simulation and world coordinates, with a dashboard/windscreen overlay and steering-wheel animation.

Road edges, lane markings, scenery and the player car are transformed through the same camera-space projection. The renderer does not draw the road on a fixed screen-forward axis.

Rendering layers are intentionally separate:
1. biome sky and distant silhouettes;
2. terrain/horizon;
3. distant roadside props;
4. road surface and edge markings;
5. near roadside props;
6. traffic/obstacles (future);
7. player car;
8. dust/snow/impact effects;
9. HUD and game-over UI.

The renderer consumes world samples and biome palette data. It does not make procedural generation or physics decisions.

## Performance policy

Initial conservative targets:
- a bounded active chunk count;
- bounded scenery and particle counts;
- device pixel ratio capped by a quality setting;
- no per-frame creation of track chunks, gradients for every decoration, or large temporary arrays;
- fixed-step simulation with render interpolation;
- profile before introducing workers, complex caching or adaptive quality.

Canvas guidance: pre-render repeated/static artwork when profiling shows repeated path drawing is expensive; consider OffscreenCanvas/Worker rendering only when the main-thread profile justifies it. These are later optimizations, not automatic complexity.

## Future rendering upgrade

World generation, track samples, vehicle state, collision queries and biome data must not depend on Canvas APIs. Canvas is the current renderer only. A future WebGL/WebGPU renderer may consume the same world and vehicle data without replacing the generator or driving model.

## Acceptance checks

- Same seed creates the same biome and piece sequence.
- All four biomes appear over a sufficiently long seeded run.
- Every biome has at least five valid piece definitions.
- No consecutive piece seam has a positional or heading discontinuity.
- Active chunks remain bounded while the player advances indefinitely.
- Steering is continuous, not lane-based.
- The car can go off-road and trigger game over; restart resets the run.
- Front/rear car footprint is used for road-boundary evaluation.
- Only chase and cockpit camera controls are exposed.
- Typecheck, lint, formatting and production build pass.
