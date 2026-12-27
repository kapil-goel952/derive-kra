import assert from 'node:assert/strict';

import {
    generateTerrainNormalMap,
    sampleTerrainNormal,
    shadeTerrainNormal
} from '../src/game/rendering/terrain-normal-map.ts';

const size = 64;
const heightField = new Float32Array(size * size);

for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
        heightField[y * size + x] =
            0.5 + Math.sin((x / size) * Math.PI * 2) * 0.18 +
            Math.cos((y / size) * Math.PI * 2) * 0.12;
    }
}

const normals = generateTerrainNormalMap(heightField, size);
assert.equal(normals.length, size * size * 3, 'normal map must contain XYZ for every texel');

for (let index = 0; index < normals.length; index += 3) {
    const x = normals[index] ?? 0;
    const y = normals[index + 1] ?? 0;
    const z = normals[index + 2] ?? 0;
    const length = Math.hypot(x, y, z);

    assert.ok(Number.isFinite(length), 'normal components must be finite');
    assert.ok(Math.abs(length - 1) < 1e-5, 'every normal must be normalized');
    assert.ok(z > 0, 'terrain normals must face the upper hemisphere');
}

for (let y = 0; y < size; y += 1) {
    const left = sampleTerrainNormal(heightField, size, 0, y);
    const wrappedLeft = sampleTerrainNormal(heightField, size, size, y);
    assert.deepEqual(left, wrappedLeft, 'normal sampling must wrap horizontally');
}

for (let x = 0; x < size; x += 1) {
    const top = sampleTerrainNormal(heightField, size, x, 0);
    const wrappedTop = sampleTerrainNormal(heightField, size, x, size);
    assert.deepEqual(top, wrappedTop, 'normal sampling must wrap vertically');
}

const facingLight = shadeTerrainNormal(-0.48, -0.56, 0.68);
const facingAway = shadeTerrainNormal(0.48, 0.56, 0.68);
assert.ok(facingLight > facingAway, 'surfaces facing the light must receive more illumination');
assert.ok(facingAway >= 0.62, 'ambient floor must prevent crushed-black terrain');
assert.ok(facingLight <= 1, 'directional lighting must remain within the display range');

assert.throws(() => generateTerrainNormalMap(new Float32Array(8), 4), RangeError);
assert.throws(() => sampleTerrainNormal(heightField, 1, 0, 0), RangeError);

console.log('Terrain normal-map tests passed: normalized normals, seamless wrapping and directional lighting.');
