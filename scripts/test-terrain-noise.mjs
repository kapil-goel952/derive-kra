import assert from 'node:assert/strict';

import {
    generateTerrainTexturePixels,
    generateTileableNoiseField,
    sampleTileableNoise
} from '../src/game/rendering/terrain-noise.ts';

const size = 128;
const seed = 0x5eed1234;
const first = generateTileableNoiseField(size, seed);
const second = generateTileableNoiseField(size, seed);
const otherSeed = generateTileableNoiseField(size, seed + 1);

assert.equal(first.length, size * size);
assert.deepEqual(first, second, 'same seed must generate identical terrain noise');
assert.notDeepEqual(first, otherSeed, 'different seeds should generate different terrain noise');

let minimum = 1;
let maximum = 0;
let total = 0;

for (const value of first) {
    assert.ok(Number.isFinite(value), 'noise values must be finite');
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
    total += value;
}

const average = total / first.length;
assert.ok(minimum >= 0 && maximum <= 1, 'noise values must stay in the 0..1 range');
assert.ok(maximum - minimum > 0.12, 'noise field should contain visible tonal variation');
assert.ok(average > 0.25 && average < 0.75, 'noise should not collapse to pure dark or light');

for (const period of [2, 4, 8, 16, 32, 64, 128]) {
    for (let step = 0; step <= 16; step += 1) {
        const position = (period * step) / 16;
        const left = sampleTileableNoise(0, position, period, seed);
        const right = sampleTileableNoise(period, position, period, seed);
        const top = sampleTileableNoise(position, 0, period, seed);
        const bottom = sampleTileableNoise(position, period, period, seed);

        assert.ok(Math.abs(left - right) < 1e-12, 'noise must wrap seamlessly horizontally');
        assert.ok(Math.abs(top - bottom) < 1e-12, 'noise must wrap seamlessly vertically');
    }
}


for (const biomeId of ['desert', 'snow', 'jungle', 'mountain']) {
    const pixels = generateTerrainTexturePixels(128, biomeId);
    const luminanceValues = [];
    let transparentPixels = 0;

    for (let index = 0; index < pixels.length; index += 4) {
        const red = pixels[index] ?? 0;
        const green = pixels[index + 1] ?? 0;
        const blue = pixels[index + 2] ?? 0;
        const alpha = pixels[index + 3] ?? 0;

        luminanceValues.push(0.2126 * red + 0.7152 * green + 0.0722 * blue);
        if (alpha < 220) transparentPixels += 1;
    }

    const luminanceRange = Math.max(...luminanceValues) - Math.min(...luminanceValues);
    assert.ok(
        luminanceRange > 35,
        `${biomeId} texture needs strong enough contrast to be visible over flat terrain`
    );
    assert.equal(transparentPixels, 0, `${biomeId} albedo texture should not be nearly transparent`);
}

assert.throws(() => generateTileableNoiseField(8, seed), RangeError);
assert.throws(() => sampleTileableNoise(0, 0, 0, seed), RangeError);

console.log('Terrain noise tests passed: deterministic seeds, useful variation, normalized values and seamless tile edges.');
