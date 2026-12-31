# Endless Drive — Native C++20

This branch is the native rewrite of the 3D racing prototype. PR #9 remains the TypeScript/PlayCanvas gameplay reference.

## Stack

- C++20 simulation and rendering
- SDL3 3.4.22 for desktop windowing and keyboard/gamepad/touch input
- Desktop OpenGL 3.1 (GLSL 1.40) with GLAD 2.0.8; minimum target includes Intel HD Graphics 2000-class hardware
- GLM 1.0.3 for math
- CMake 3.26+ with pinned FetchContent dependencies
- Android portability is planned with SDL3 Android integration and OpenGL ES 3.2 shaders

## Current world-generation design

The current prototype contains one deterministic world. Its default seed is `0x5eed1234` in `src/world/noise.hpp`. Pressing **R** restarts the same map; it does not silently create a different map.

The world is no longer assembled from a hand-authored list of track-piece or biome chunks:

- **Terrain:** absolute-coordinate 2D gradient noise, multi-octave fractal noise, domain warping, broad landforms, rolling hills and ridged mountain masks. The same seed controls every terrain sample, so streamed boundaries agree.
- **Climate and surface regions:** seeded temperature, moisture and landform fields classify local environments. These affect the palette, roadside props and road surface. The regions emerge from the fields rather than a fixed sequence.
- **Road:** a continuous seeded heading/curvature profile, including broad noise variation and smoothly entered/ exited large bends. The route is integrated in 4m samples, with gradual banking and a terrain-following elevation profile limited to a 19% maximum grade.
- **Streaming:** 160m chunks with 40 intervals each are geometry and memory-management units only. They do not select the next road shape. The existing bounded pool, look-ahead generation and road spatial index remain in place.
- **Low-poly scenery:** roadside trees, rocks, desert formations and warning markers are placed deterministically from the climate and height fields. The player-following terrain mesh blends into the road shoulders.

This is the first terrain/track-generation pass. It intentionally prioritizes route shape, terrain variation and stable gameplay over detailed materials, textures or high-end graphics. The new seed and noise functions make the same map reproducible across runs and streamed chunks.

## Windows build

Install Visual Studio 2026 with the **Desktop development with C++** workload, CMake 3.26+, Git, Python 3.10+ and Jinja2.

From PowerShell at the repository root:

~~~powershell
python -m pip install jinja2
cmake -S . -B build-gl31 -G "Visual Studio 18 2026" -A x64 -DRACING_BUILD_GAME=ON -DRACING_BUILD_TESTS=ON
cmake --build build-gl31 --config Release --parallel
ctest --test-dir build-gl31 -C Release --output-on-failure
~~~

The build copies the shader directory beside the executable:

~~~powershell
.\build-gl31\Release\endless_drive.exe
~~~

## Controls

- W / Up: accelerate
- S / Down: brake, then reverse from a stop
- A / Left: steer left
- D / Right: steer right
- R: restart the same seeded world
- Esc: exit

Touch input maps four lower-screen regions to left, right, throttle and brake.

## Port status

The native branch has a C++20 world generator, deterministic noise and terrain math, continuous road generation, climate-based environmental regions, road projection, bounded chunk recycling, 120Hz vehicle physics, and pooled low-poly CPU/GPU track and prop meshes.

The SDL3/OpenGL desktop renderer targets OpenGL 3.1 / GLSL 1.40 for older integrated GPUs such as Intel HD Graphics 2000. The renderer uses explicitly bound shader attributes, directional lighting, procedural surface grain, a chase camera, speed HUD, touch input path and a fixed-step application loop. Visual effects and scene density will be tuned against this minimum hardware target; performance has not yet been measured on the target GPU.

The native core tests cover deterministic seeded roads, chunk seams, curvature/grade limits, non-repeating terrain samples, noise variation, road clearance, 50km streaming/projection, acceleration, steering and off-road limits. A passing core suite is not a substitute for measuring performance on target hardware.

Android Activity/Gradle packaging and an APK build remain a later platform milestone; an Android toolchain is not configured in the current build environment. Keep PR #10 in draft until Windows/Linux CI succeeds and gameplay has been checked on the target PC.

## Package a portable Windows build

After the native build and tests succeed, stage the executable and shader assets together:

~~~powershell
cmake --install build-gl31 --config Release --prefix dist
.\dist\endless_drive.exe
~~~
