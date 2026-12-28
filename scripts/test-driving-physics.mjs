import assert from 'node:assert/strict';

import { CameraRig } from '../src/game/camera-rig.ts';
import {
    createCarState,
    evaluateRoadBoundary,
    normalizeAngle,
    updateCarPhysics
} from '../src/game/vehicle/arcade-physics.ts';

const straightCar = createCarState(0, 0, 0);

for (let frame = 0; frame < 120; frame += 1) {
    updateCarPhysics(straightCar, { steer: 0 }, 1 / 60, 'asphalt');
}

assert.ok(Math.abs(straightCar.x) < 1e-9, 'an unsteered car should not drift sideways on a straight');
assert.ok(straightCar.z > 80, 'the car should advance in world space');

const leftCar = createCarState(0, 0, 0);

for (let frame = 0; frame < 30; frame += 1) {
    updateCarPhysics(leftCar, { steer: -1 }, 1 / 60, 'asphalt');
}

assert.ok(leftCar.worldHeading < 0, 'left input should rotate the car nose left');
assert.ok(leftCar.x < 0, 'a left-facing car should move toward the left side of the world');
assert.ok(leftCar.steeringAngle < 0, 'the steering wheel should turn left while input is held');

const quickTapCar = createCarState(0, 0, 0);

for (let frame = 0; frame < 6; frame += 1) {
    updateCarPhysics(quickTapCar, { steer: -1 }, 1 / 60, 'asphalt');
}

assert.ok(
    quickTapCar.worldHeading < -0.035,
    'a brief steering input should produce a visible heading response within 100 ms'
);

const headingAfterRelease = leftCar.worldHeading;

for (let frame = 0; frame < 90; frame += 1) {
    updateCarPhysics(leftCar, { steer: 0 }, 1 / 60, 'asphalt');
}

assert.ok(Math.abs(leftCar.steeringAngle) < 0.002, 'steering should return to centre after release');
assert.ok(Math.abs(leftCar.yawRate) < 0.01, 'yaw rate should decay after release');
assert.ok(
    Math.abs(normalizeAngle(leftCar.worldHeading - headingAfterRelease)) < 0.02,
    'the car should stop continuing to rotate after release'
);

const rightCar = createCarState(0, 0, 0);

for (let frame = 0; frame < 30; frame += 1) {
    updateCarPhysics(rightCar, { steer: 1 }, 1 / 60, 'asphalt');
}

assert.ok(rightCar.worldHeading > 0, 'right input should rotate the car nose right');
assert.ok(rightCar.x > 0, 'a right-facing car should move toward the right side of the world');

const offRoadCar = createCarState(0, 0, 0);
const crash = evaluateRoadBoundary(offRoadCar, 1.15, 0, 7.6, 1 / 60);

assert.equal(crash.roadCondition, 'outside');
assert.equal(crash.crashed, true, 'crossing the hard road boundary should end the run');

const camera = new CameraRig();
camera.reset(0, 0, 0, 'chase');

camera.update(-3, 25, -0.3, 105, 'chase', 1 / 60);
const firstCameraHeading = camera.pose.heading;

assert.ok(firstCameraHeading < 0, 'the chase camera should begin turning with the car');
assert.ok(
    firstCameraHeading > -0.3,
    'the chase camera should lag smoothly instead of snapping to the car heading'
);

for (let frame = 0; frame < 90; frame += 1) {
    camera.update(-3, 25, -0.3, 105, 'chase', 1 / 60);
}

assert.ok(
    Math.abs(normalizeAngle(camera.pose.heading + 0.3)) < 0.01,
    'the chase camera should smoothly catch up with the car'
);

console.log('Driving tests passed: quick steering response, steering return, yaw damping, off-road failure and smooth camera follow.');
