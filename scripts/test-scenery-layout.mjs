import assert from 'node:assert/strict';

import {
    getSceneryLateralOffset,
    getSceneryMaxHalfWidthWorld,
    getSceneryPropSize,
    SCENERY_ROAD_CLEARANCE
} from '../src/game/rendering/scenery-layout.ts';

const roadWidths = [7, 7.6, 7.8];
const propKinds = ['rock', 'tree', 'arch'];

for (const roadHalfWidth of roadWidths) {
    const offset = getSceneryLateralOffset(roadHalfWidth);
    assert.equal(offset, roadHalfWidth + SCENERY_ROAD_CLEARANCE);

    for (const kind of propKinds) {
        for (const seed of [0, 1, 2, 3, 4, 123456]) {
            const halfWidth = getSceneryMaxHalfWidthWorld(kind, seed);
            const roadGap = offset - halfWidth - roadHalfWidth;
            assert.ok(
                roadGap >= 2,
                `${kind} should keep at least two world units between its footprint and the road`
            );

            const farSize = getSceneryPropSize(1, kind, seed);
            const nearSize = getSceneryPropSize(12, kind, seed);
            assert.ok(farSize > 0);
            assert.ok(nearSize >= farSize);
            assert.ok(nearSize <= (kind === 'rock' ? 42 : kind === 'tree' ? 76 : 34));
        }
    }
}

assert.equal(getSceneryPropSize(0, 'rock', 0), 0);
assert.equal(getSceneryPropSize(Number.NaN, 'tree', 0), 0);
assert.throws(() => getSceneryLateralOffset(0), RangeError);

console.log('Scenery layout tests passed: roadside clearance, perspective scaling and size caps.');
