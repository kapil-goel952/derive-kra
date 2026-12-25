import assert from 'node:assert/strict';

import {
    interpolateVehicleRenderState,
    normalizeRenderAngle,
    interpolateWorldVehicleState
} from '../src/game/rendering/interpolation.ts';

const previous = {
    distance: 120,
    lateralPosition: -0.35,
    headingAngle: 3.1
};
const current = {
    distance: 132,
    lateralPosition: 0.45,
    headingAngle: -3.1
};
const rendered = {
    distance: 0,
    lateralPosition: 0,
    headingAngle: 0
};

interpolateVehicleRenderState(previous, current, 0.5, rendered);

assert.equal(rendered.distance, 126);
assert.ok(Math.abs(rendered.lateralPosition - 0.05) < 1e-9);
assert.ok(
    Math.abs(Math.abs(rendered.headingAngle) - Math.PI) < 0.05,
    'heading interpolation should take the short route across the angle wrap'
);

interpolateVehicleRenderState(previous, current, 0, rendered);
assert.equal(rendered.distance, previous.distance);
assert.ok(
    Math.abs(rendered.lateralPosition - previous.lateralPosition) < 1e-9,
    'the previous state should be returned at alpha zero'
);

interpolateVehicleRenderState(previous, current, 1, rendered);
assert.equal(rendered.distance, current.distance);
assert.ok(
    Math.abs(rendered.lateralPosition - current.lateralPosition) < 1e-9,
    'the latest state should be returned at alpha one'
);
assert.ok(
    Math.abs(normalizeRenderAngle(rendered.headingAngle - current.headingAngle)) < 1e-9
);

interpolateVehicleRenderState(previous, current, 4, rendered);
assert.equal(rendered.distance, current.distance, 'interpolation alpha should be clamped');

console.log('Render interpolation tests passed: smooth state blending and shortest-path heading interpolation.');


const previousWorld = { x: 10, z: 20, worldHeading: 3.1, steeringAngle: -0.2 };
const currentWorld = { x: 30, z: 60, worldHeading: -3.1, steeringAngle: 0.4 };
const renderedWorld = { x: 0, z: 0, worldHeading: 0, steeringAngle: 0 };

interpolateWorldVehicleState(previousWorld, currentWorld, 0.5, renderedWorld);
assert.equal(renderedWorld.x, 20);
assert.equal(renderedWorld.z, 40);
assert.ok(
    Math.abs(Math.abs(renderedWorld.worldHeading) - Math.PI) < 0.05,
    'world heading interpolation should take the shortest path across the angle wrap'
);
assert.ok(
    Math.abs(renderedWorld.steeringAngle - 0.1) < 1e-9,
    'steering wheel animation should interpolate smoothly'
);

console.log('World-space render interpolation tests passed: position, heading and steering.');
