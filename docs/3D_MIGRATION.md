# Minimal 3D driving prototype

The prototype intentionally keeps only the basic driving loop:

- PlayCanvas renders a simple ground, continuous procedural road and primitive car.
- The existing track generator supplies road samples.
- The existing arcade physics handles steering, acceleration, braking and road boundaries.
- Keyboard controls: W/A/S/D or arrow keys. Press R after leaving the road.

There are no scenery props, texture maps, PBR material helpers, weather effects, camera modes or decorative HUD systems. Visual detail can be added back after the driving and road foundation is stable.

## Local checks

```powershell
npm install
npm run typecheck
npm run build
npm run dev
```
