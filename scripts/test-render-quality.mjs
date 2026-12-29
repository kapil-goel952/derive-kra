import assert from 'node:assert/strict';

import {
    MAX_RENDER_SCALE,
    MIN_RENDER_SCALE,
    nextRenderScale
} from '../src/game/rendering/render-quality.ts';

assert.equal(nextRenderScale(1, 60), 0.82, 'slow frames should reduce internal resolution');
assert.equal(nextRenderScale(0.82, 60), 0.67, 'resolution should reduce gradually');
assert.equal(nextRenderScale(0.67, 60), MIN_RENDER_SCALE, 'resolution must respect its lower bound');
assert.equal(nextRenderScale(MIN_RENDER_SCALE, 80), MIN_RENDER_SCALE, 'resolution must not fall below its lower bound');
assert.equal(nextRenderScale(0.7, 15), 0.75, 'fast frames should recover resolution gradually');
assert.equal(nextRenderScale(0.98, 15), MAX_RENDER_SCALE, 'resolution must respect its upper bound');
assert.equal(nextRenderScale(0.8, 26), 0.8, 'mid-range frame times should not cause quality oscillation');
assert.equal(nextRenderScale(0.8, Number.NaN), 0.8, 'invalid frame measurements should be ignored');

console.log('Render quality tests passed: adaptive scaling, hysteresis and bounds.');
