# 3D racing scene and PBR materials

The 3D renderer uses PlayCanvas (already present in the project dependencies). The procedural track generator, biome definitions, path sampling, arcade physics and game state remain the source of gameplay/world data.

## PBR texture naming

Place matching texture sets under `public/materials/`:

```text
public/materials/
  car_albedo.png
  car_normal.png
  car_roughness.png
  asphalt_albedo.png
  asphalt_normal.png
  asphalt_roughness.png
```

Use linear/non-colour data for normal and roughness textures. The roughness map is grayscale: black is smooth and white is rough. `applyPbrTextureSet` maps it to PlayCanvas' gloss map and enables inversion, because the gloss channel is the inverse of roughness. Albedo textures should be authored in sRGB.

The helper in `src/game/3d/pbr-materials.ts` accepts already-loaded PlayCanvas textures:
- `albedo` → `StandardMaterial.diffuseMap`
- `normal` → `StandardMaterial.normalMap`
- `roughness` → `StandardMaterial.glossMap` with `glossInvert = true`

## Current conversion scope

The new entry point `src/game/3d/main.ts` creates the PlayCanvas 3D scene, perspective follow camera, outdoor light/fog, primitive road ribbon segments, ground, a modular player vehicle and low-poly roadside props. It retains the existing keyboard/touch controls and reuses the procedural track and arcade vehicle simulation.

The current scene uses procedural PBR-ready base materials; texture asset loading and assigning production art maps are the next content integration task. Existing lap counters are not present in the current 2D codebase; the existing distance HUD and off-road run-end behavior are retained.

## Local verification

```powershell
npm install
npm run typecheck
npm run lint
npm run build
npm run dev
```

Use W/Up to accelerate, S/Down to brake, A/D or arrow keys to steer, and C to switch between chase and first-person camera.
