# Development roadmap

The game is being built in small, testable stages. Performance constraints apply to every stage; the final stage is a dedicated profiling and optimization pass.

## 1. Map — in progress

- Build a lightweight practice circuit from simple static geometry.
- Keep the centre-line route in one reusable waypoint list.
- Establish the lighting, camera framing, and world scale.
- Acceptance: the map loads without console errors and the full circuit is visible in the browser.

## 2. Player car

- Add a procedural low-poly car, then replace it with an optimized model if needed.
- Implement responsive arcade handling: acceleration, braking, steering, grip, and reset.
- Add a third-person follow camera.
- Acceptance: the car can complete a lap using keyboard controls and remains stable at different frame rates.

## 3. Bots

- Reuse the map's waypoint route for AI opponents.
- Start with lightweight waypoint following and speed control.
- Add basic steering, spacing, and collision avoidance only after route following is reliable.
- Acceptance: several bots can drive the circuit without requiring a full rigid-body simulation.

## 4. Polish and performance

- Profile representative low-end PCs and mobile devices before tuning.
- Add adaptive resolution, visibility culling, instancing or batching, and object pooling where measurements justify them.
- Add mobile touch controls, audio, and visual polish.
- Acceptance: record frame-time and memory results on target devices; avoid claiming a universal frame rate.

## Performance guardrails

- Prefer static, low-poly world geometry and shared materials.
- Keep real-time shadows, post-processing, and full physics out of the early milestones unless a measured need justifies them.
- Keep update logic delta-time based.
- Increase render resolution and visual quality only after profiling.
