import assert from 'node:assert/strict';

import {
    CHASE_CAR_SCREEN_Y_RATIO,
    getChaseCarScreenY
} from '../src/game/rendering/car-screen-layout.ts';
import { getTerrainPatternTransform } from '../src/game/rendering/terrain-scroll.ts';

for (const height of [480, 720, 864, 1080, 1440]) {
    assert.equal(
        getChaseCarScreenY(height),
        height * CHASE_CAR_SCREEN_Y_RATIO,
        'the chase car anchor must scale with the viewport but stay at a fixed height ratio'
    );
}

assert.throws(() => getChaseCarScreenY(0), RangeError);
assert.throws(() => getChaseCarScreenY(Number.NaN), RangeError);

const still = getTerrainPatternTransform(120, 0);
const movingForward = getTerrainPatternTransform(121, 0);
const movingSideways = getTerrainPatternTransform(120, 1);

assert.notEqual(
    still.f,
    movingForward.f,
    'terrain pattern phase must change as the player travels forward'
);
assert.notEqual(
    still.e,
    movingSideways.e,
    'terrain pattern phase must respond to lateral camera movement'
);
assert.equal(still.a, movingForward.a);
assert.equal(still.d, movingForward.d);

const tilePeriodInWorldUnits = (256 * 0.76) / 1.25;
const wrapped = getTerrainPatternTransform(120 + tilePeriodInWorldUnits, 0);
assert.ok(
    Math.abs(wrapped.f - still.f) < 1e-9,
    'terrain scroll must wrap seamlessly after one full texture period'
);

assert.throws(() => getTerrainPatternTransform(Number.NaN, 0), RangeError);
assert.throws(() => getTerrainPatternTransform(0, 0, 0), RangeError);

console.log('Render polish tests passed: stable chase-car anchor and continuous terrain texture scrolling.');
