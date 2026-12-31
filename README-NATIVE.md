# Endless Drive — Native C++20

This branch is the native rewrite of the 3D racing prototype. PR #9 remains the TypeScript/PlayCanvas gameplay reference.

## Stack

- C++20 simulation and rendering
- SDL3 3.4.22 for desktop windowing and keyboard/gamepad/touch input
- Desktop OpenGL 3.1 (GLSL 1.40) with GLAD 2.0.8; minimum target includes Intel HD Graphics 2000-class hardware
- GLM 1.0.3 for math
- CMake 3.26+ with pinned FetchContent dependencies
- Android portability is planned with SDL3 Android integration and OpenGL ES 3.2 shaders

## Windows build

Install Visual Studio 2022 Build Tools with the Desktop development with C++ workload, CMake 3.26+, Git, Python 3.10+ and Jinja2.

From PowerShell at the repository root:

~~~powershell
python -m pip install jinja2
cmake -S . -B build -G "Visual Studio 17 2022" -A x64 -DRACING_BUILD_GAME=ON -DRACING_BUILD_TESTS=ON
cmake --build build --config Release
ctest --test-dir build -C Release --output-on-failure
~~~

The build copies the shader directory beside the executable, so run it from the build output folder:

~~~powershell
.\build\Release\endless_drive.exe
~~~

## Controls

- W / Up: accelerate
- S / Down: brake, then reverse from a stop
- A / Left: steer left
- D / Right: steer right
- R: restart with a new run seed
- Esc: exit

Touch input maps four lower-screen regions to left, right, throttle and brake.

## Port status

The native branch currently has the C++20 world generator, all 34 track-piece patterns, four biome definitions, Bezier/sway curves, elevation and bank profiles, baked surface segments, spatial-hash road projection, bounded chunk recycling, deterministic tileable terrain noise, road-clearance maths, 120 Hz vehicle physics, and pooled CPU track/prop meshes.

The SDL3/OpenGL desktop renderer targets OpenGL 3.1 / GLSL 1.40 for older integrated GPUs such as Intel HD Graphics 2000. The renderer uses explicitly bound shader attributes, directional lighting, procedural surface grain, a chase camera, speed HUD, touch input path and a fixed-step application loop. Visual effects and scene density will be tuned against this minimum hardware target; performance has not yet been measured on the target GPU. Runtime shaders resolve relative to the executable and are copied beside it for builds/installs. The first Windows/Linux native CI build is still pending, so the executable is not yet certified. Android Activity/Gradle packaging and an APK build remain a later platform milestone; an Android toolchain is not configured in the current build environment.

The native core tests cover seeded generation, biome coverage, chunk seams, projection, bounded chunk count, periodic noise, terrain clearance, acceleration, steering and off-road limits. A passing core suite is not a substitute for measuring 60 FPS on target hardware.


## Package a portable Windows build

After the native build and tests succeed, stage the executable and shader assets together:

~~~powershell
cmake --install build --config Release --prefix dist
.\dist\endless_drive.exe
~~~
