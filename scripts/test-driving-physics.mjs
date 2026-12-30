import assert from 'node:assert/strict';

import { CarController, readKeyboardInput } from '../src/game/3d/car-controller.ts';
import { CameraRig } from '../src/game/camera-rig.ts';
import {
    createCarState,
    evaluateRoadBoundary,
    normalizeAngle,
    updateCarPhysics
} from '../src/game/vehicle/arcade-physics.ts';

assert.equal(readKeyboardInput(new Set(['a'])).steer, -1, 'A should steer left in the 3D view');
assert.equal(readKeyboardInput(new Set(['arrowleft'])).steer, -1, 'Left arrow should steer left');
assert.equal(readKeyboardInput(new Set(['d'])).steer, 1, 'D should steer right');
assert.equal(readKeyboardInput(new Set(['arrowright'])).steer, 1, 'Right arrow should steer right');

const spawnSample = {
    distance: 42,
    x: 3,
    z: 42,
    heading: 0,
    y: 0,
    pitch: 0,
    bank: 0
};
let spawnResetCalled = false;
const spawnTrack = {
    reset: () => {
        spawnResetCalled = true;
    },
    sampleAt: (distance) => ({ ...spawnSample, distance })
};
const spawnedController = new CarController(spawnTrack, spawnSample);
assert.equal(spawnedController.state.distance, 42, 'the car should retain its forward spawn distance');
spawnedController.restart(0x51f15e, 42);
assert.equal(spawnedController.state.distance, 42, 'R restart should preserve the forward spawn distance');
assert.equal(spawnedController.state.x, 3, 'R restart should return to the offset spawn position');
assert.equal(spawnResetCalled, true, 'R restart should reset the track generator');

const parkedCar = createCarState(0, 0, 0);
assert.equal(parkedCar.speedMph, 0, 'a new run must start stationary');
for (let frame = 0; frame < 180; frame += 1) {
    updateCarPhysics(parkedCar, { steer: 0, throttle: false, brake: false }, 1 / 60, 'asphalt', 0.35);
}
assert.equal(parkedCar.speedMph, 0, 'the car must remain stationary without throttle');
assert.equal(parkedCar.z, 0, 'the car must not travel without throttle');
assert.equal(parkedCar.worldHeading, 0, 'a curving road must not auto-rotate an unsteered car');

const reverseCar = createCarState(0, 0, 0);
for (let frame = 0; frame < 90; frame += 1) {
    updateCarPhysics(reverseCar, { steer: 0, throttle: false, brake: true }, 1 / 60, 'asphalt', 0);
}
assert.ok(reverseCar.speedMph < -5, 'holding brake at a standstill should engage reverse');
assert.ok(reverseCar.z < -1, 'reverse should move the car backwards');

const straightCar = createCarState(0, 0, 0);
for (let frame = 0; frame < 120; frame += 1) {
    updateCarPhysics(straightCar, { steer: 0, throttle: true, brake: false }, 1 / 60, 'asphalt', 0);
}
assert.ok(Math.abs(straightCar.x) < 1e-9, 'an unsteered car should travel straight on a straight road');
assert.ok(straightCar.z > 20, 'the car should advance in world space');

const leftCar = createCarState(0, 0, 0);
leftCar.speedMph = 80;
for (let frame = 0; frame < 30; frame += 1) {
    updateCarPhysics(leftCar, readKeyboardInput(new Set(['a'])), 1 / 60, 'asphalt', 0);
}
assert.ok(leftCar.worldHeading > 0, 'A should rotate the car left in the 3D view');
assert.ok(leftCar.x > 0, 'A should move the car toward the visible left side');
assert.ok(leftCar.steeringAngle > 0, 'the steering angle should follow the corrected left input');

const briefTapCar = createCarState(0, 0, 0);
briefTapCar.speedMph = 80;
for (let frame = 0; frame < 6; frame += 1) {
    updateCarPhysics(briefTapCar, readKeyboardInput(new Set(['arrowleft'])), 1 / 60, 'asphalt', 0);
}
assert.ok(briefTapCar.worldHeading > 0.01, 'a brief left tap should produce a visible left turn');

const headingAfterInput = leftCar.worldHeading;
for (let frame = 0; frame < 90; frame += 1) {
    updateCarPhysics(leftCar, { steer: 0 }, 1 / 60, 'asphalt', 0);
}
assert.ok(Math.abs(leftCar.steeringAngle) < 0.002, 'steering should return to centre after release');
assert.ok(Math.abs(leftCar.yawRate) < 0.03, 'yaw should settle after steering is released');
assert.ok(
    Math.abs(normalizeAngle(leftCar.worldHeading - headingAfterInput)) < 0.04,
    'the car should retain its independent heading instead of auto-aligning with the road'
);

const offsetCar = createCarState(0, 0, 0);
const offsetResult = evaluateRoadBoundary(offsetCar, 0.4, 0, 7.6, 1 / 60);
assert.equal(offsetResult.roadCondition, 'asphalt');
assert.equal(offsetCar.lateralPosition, 0.4, 'stability must not magnetically recenter the car');

const rightCar = createCarState(0, 0, 0);
rightCar.speedMph = 80;
for (let frame = 0; frame < 30; frame += 1) {
    updateCarPhysics(rightCar, readKeyboardInput(new Set(['d'])), 1 / 60, 'asphalt', 0);
}
assert.ok(rightCar.worldHeading < 0, 'D should rotate the car right in the 3D view');
assert.ok(rightCar.x < 0, 'D should move the car toward the visible right side');

const offRoadCar = createCarState(0, 0, 0);
const crash = evaluateRoadBoundary(offRoadCar, 1.15, 0, 7.6, 1 / 60);
assert.equal(crash.roadCondition, 'outside');
assert.equal(crash.crashed, true, 'crossing the hard road boundary should end the run');

const camera = new CameraRig();
camera.reset(0, 0, 0, 'chase');
camera.update(-3, 25, -0.3, 105, 'chase', 1 / 60);
const firstCameraHeading = camera.pose.heading;
assert.ok(firstCameraHeading < 0, 'the chase camera should begin turning with the car');
assert.ok(firstCameraHeading > -0.3, 'the chase camera should lag instead of snapping to car heading');

for (let frame = 0; frame < 15; frame += 1) {
    camera.update(-3, 25, -0.3, 105, 'chase', 1 / 60);
}
assert.ok(
    normalizeAngle(camera.pose.heading + 0.3) > 0.05,
    'the car should retain a visible heading lead while the chase camera follows'
);

for (let frame = 0; frame < 75; frame += 1) {
    camera.update(-3, 25, -0.3, 105, 'chase', 1 / 60);
}
assert.ok(Math.abs(normalizeAngle(camera.pose.heading + 0.3)) < 0.01, 'the chase camera should catch up smoothly');

for (const speedMph of [0, 105]) {
    const distanceCamera = new CameraRig();
    distanceCamera.reset(0, 0, 0, 'chase');

    for (let frame = 0; frame < 120; frame += 1) {
        distanceCamera.update(0, 0, 0, speedMph, 'chase', 1 / 60);
    }

    const followDistance = Math.hypot(
        distanceCamera.pose.x,
        distanceCamera.pose.z
    );
    assert.ok(
        Math.abs(followDistance - 18) < 0.02,
        'the chase camera should retain the same follow distance at every speed'
    );
}


function createStraightSlopeTrack(slope) {
    return {
        reset() {},
        sampleAt(distance) {
            return {
                distance,
                x: 0,
                z: distance,
                heading: 0,
                y: slope * distance,
                pitch: Math.atan(slope),
                bank: 0
            };
        },
        projectPosition(x, z) {
            const pitch = Math.atan(slope);
            return {
                x: 0,
                z,
                heading: 0,
                distance: z,
                y: slope * z,
                pitch,
                bank: 0,
                normalX: 0,
                normalY: Math.cos(pitch),
                normalZ: -Math.sin(pitch),
                lateralOffset: x,
                roadHalfWidth: 7.6,
                surface: 'asphalt',
                biomeId: 'mountain',
                chunkIndex: 0,
                launchRamp: false
            };
        }
    };
}

for (const slope of [0.42, -0.42]) {
    const slopeTrack = createStraightSlopeTrack(slope);
    const slopeStart = slopeTrack.sampleAt(0);
    const slopeController = new CarController(slopeTrack, slopeStart);
    slopeController.state.speedMph = 145;

    const slopeResult = slopeController.update(
        { steer: 0, throttle: false, brake: false },
        0.05
    );
    const roadY = slope * slopeController.state.z;

    assert.equal(slopeResult.crashed, false, 'steep road slopes must not trigger off-road recovery');
    assert.ok(
        Math.abs(slopeController.height + 0.325 - roadY) < 0.04,
        'sub-stepped ground contact must keep the chassis bottom on the road on uphill and downhill slopes'
    );
    assert.ok(
        Math.abs(slopeController.pitch - Math.atan(slope)) < 0.04,
        'car pitch should align smoothly to the precomputed road surface normal'
    );
}

const airborneTrack = createStraightSlopeTrack(0.08);
const airborneController = new CarController(airborneTrack, airborneTrack.sampleAt(0));
airborneController.state.speedMph = 105;
airborneController.airborne = true;
airborneController.height = 3;
airborneController.verticalVelocity = -120;
const landingResult = airborneController.update(
    { steer: 0, throttle: false, brake: false },
    0.05
);
const landingRoadY = 0.08 * airborneController.state.z;
assert.equal(landingResult.crashed, false, 'vertical landing contact must not count as an off-road crash');
assert.equal(airborneController.airborne, false, 'the chassis should settle when it reaches the road');
assert.equal(airborneController.verticalVelocity, 0, 'downward velocity should be cleared at contact');
assert.ok(
    Math.abs(airborneController.height + 0.325 - landingRoadY) < 0.04,
    'landing should clamp the car body to the road surface without penetration'
);

const lateralTrack = createStraightSlopeTrack(0.2);
const lateralController = new CarController(lateralTrack, lateralTrack.sampleAt(0));
lateralController.state.x = 20;
const lateralResult = lateralController.update(
    { steer: 0, throttle: false, brake: false },
    1 / 120
);
assert.equal(lateralResult.crashed, true, 'only a lateral departure beyond the road boundary should crash');

console.log('Driving tests passed: steering, cached surface projections, sub-stepped uphill/downhill contact, anti-tunnelling landing, lateral-only off-road recovery and stable chase-camera follow.');
