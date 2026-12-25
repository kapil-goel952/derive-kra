import assert from 'node:assert/strict';

import {
    createCarState,
    updateCarPhysics
} from '../src/game/vehicle/arcade-physics.ts';

const straightCar = createCarState(0);

for (let frame = 0; frame < 120; frame += 1) {
    updateCarPhysics(straightCar, { steer: 0 }, 1 / 60, 'asphalt', 0, 7.6);
}

assert.ok(Math.abs(straightCar.lateralPosition) < 1e-9, 'a straight road should not move an unsteered car sideways');

const curveCar = createCarState(0);

for (let frame = 0; frame < 45; frame += 1) {
    const roadHeading = (frame / 44) * 0.18;
    updateCarPhysics(curveCar, { steer: 0 }, 1 / 60, 'asphalt', roadHeading, 7.6);
}

assert.ok(curveCar.lateralPosition < 0, 'an unsteered car should drift relative to a bending road');

const steeredCar = createCarState(0);

for (let frame = 0; frame < 18; frame += 1) {
    updateCarPhysics(steeredCar, { steer: 1 }, 1 / 60, 'asphalt', 0, 7.6);
}

assert.ok(steeredCar.worldHeading > 0, 'steering right should rotate the car heading right');
assert.ok(steeredCar.lateralPosition > 0, 'steering right should move the car laterally right');

const offRoadCar = createCarState(0);
offRoadCar.lateralPosition = 1.1;

const crash = updateCarPhysics(
    offRoadCar,
    { steer: 0 },
    1 / 60,
    'asphalt',
    0,
    7.6
);

assert.equal(crash.roadCondition, 'outside');
assert.equal(crash.crashed, true, 'crossing the hard road boundary should end the run');

console.log('Driving physics tests passed: no auto-follow, player steering and off-road failure.');
