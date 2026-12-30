import assert from 'node:assert/strict';

import {
    generateTerrainTexturePixels,
    generateTileableNoiseField,
    sampleTileableNoise
} from '../src/game/rendering/terrain-noise.ts';
import {
    generateBiomeTerrainNoisePixels,
    generateRoadNoisePixels,
    generatePropNoisePixels
} from '../src/game/rendering/noise-textures.ts';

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

const terrainMaps = new Map();
for (const biomeId of ['desert', 'snow', 'jungle', 'mountain']) {
    const pixels = generateBiomeTerrainNoisePixels(size, biomeId);
    assert.equal(pixels.length, size * size * 4);
    assert.deepEqual(pixels, generateBiomeTerrainNoisePixels(size, biomeId));
    terrainMaps.set(biomeId, pixels);

    let minimum = 255;
    let maximum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
        minimum = Math.min(minimum, pixels[index] ?? 0);
        maximum = Math.max(maximum, pixels[index] ?? 0);
        assert.equal(pixels[index + 3], 255);
        assert.equal(pixels[index], pixels[index + 1]);
        assert.equal(pixels[index + 1], pixels[index + 2]);
    }
    assert.ok(maximum - minimum > 16, `${biomeId} terrain texture needs visible variation`);
}
assert.notDeepEqual(terrainMaps.get('desert'), terrainMaps.get('snow'));
assert.notDeepEqual(terrainMaps.get('jungle'), terrainMaps.get('mountain'));

function averageRoadBrightness(pixels, minU, maxU) {
    let total = 0;
    let count = 0;
    for (let y = 0; y < size; y += 1) {
        for (let x = Math.floor(minU * size); x < Math.ceil(maxU * size); x += 1) {
            total += pixels[(y * size + x) * 4] ?? 0;
            count += 1;
        }
    }
    return total / Math.max(1, count);
}

const roadPixels = generateRoadNoisePixels(size);
const propPixels = generatePropNoisePixels(size);
assert.equal(roadPixels.length, size * size * 4);
assert.equal(propPixels.length, size * size * 4);
assert.ok(averageRoadBrightness(roadPixels, 0.25, 0.33) <
    averageRoadBrightness(roadPixels, 0.45, 0.55) - 4, 'left tire lane should be darker');
assert.ok(averageRoadBrightness(roadPixels, 0.67, 0.75) <
    averageRoadBrightness(roadPixels, 0.45, 0.55) - 4, 'right tire lane should be darker');

for (const pixels of [roadPixels, propPixels]) {
    for (let index = 0; index < pixels.length; index += 4) {
        assert.equal(pixels[index + 3], 255);
        assert.equal(pixels[index], pixels[index + 1]);
        assert.equal(pixels[index + 1], pixels[index + 2]);
    }
}

assert.throws(() => generateTileableNoiseField(8, seed), RangeError);
assert.throws(() => sampleTileableNoise(0, 0, 0, seed), RangeError);
assert.throws(() => generateBiomeTerrainNoisePixels(8, 'desert'), RangeError);
assert.throws(() => generateRoadNoisePixels(8), RangeError);
assert.throws(() => generatePropNoisePixels(8), RangeError);

console.log('Terrain noise tests passed: tileable fBm, biome terrain patterns, road tire wear and pooled prop grain.');
