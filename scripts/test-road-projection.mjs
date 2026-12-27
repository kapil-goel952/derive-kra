import assert from 'node:assert/strict';

import { clipPolygonToDepthRange } from '../src/game/rendering/road-projection.ts';

const nearCrossing = clipPolygonToDepthRange(
    [
        { lateral: -3, depth: 1 },
        { lateral: 3, depth: 1 },
        { lateral: 3, depth: 12 },
        { lateral: -3, depth: 12 }
    ],
    2.2,
    1000
);
assert.ok(nearCrossing.length >= 4, 'a road polygon crossing the near plane must remain visible');
assert.ok(nearCrossing.every((point) => point.depth >= 2.2 - 1e-9));
assert.ok(
    nearCrossing.some((point) => Math.abs(point.depth - 2.2) < 1e-9),
    'the near-plane intersection should be preserved'
);

const behindCamera = clipPolygonToDepthRange(
    [
        { lateral: -2, depth: -8 },
        { lateral: 2, depth: -8 },
        { lateral: 2, depth: 1 },
        { lateral: -2, depth: 1 }
    ],
    2.2,
    1000
);
assert.equal(behindCamera.length, 0, 'a polygon entirely behind the near plane should be discarded');

const farCrossing = clipPolygonToDepthRange(
    [
        { lateral: -1, depth: 900 },
        { lateral: 1, depth: 900 },
        { lateral: 1, depth: 1100 },
        { lateral: -1, depth: 1100 }
    ],
    2.2,
    1000
);
assert.ok(farCrossing.length >= 4);
assert.ok(farCrossing.every((point) => point.depth <= 1000 + 1e-9));

const alreadyVisible = [
    { lateral: -2, depth: 5 },
    { lateral: 2, depth: 5 },
    { lateral: 2, depth: 20 },
    { lateral: -2, depth: 20 }
];
assert.deepEqual(
    clipPolygonToDepthRange(alreadyVisible, 2.2, 1000),
    alreadyVisible,
    'a polygon inside the view depth range should remain unchanged'
);

console.log('Road projection tests passed: near/far clipping preserves road polygons crossing the camera planes.');
