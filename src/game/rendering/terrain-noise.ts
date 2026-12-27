import type { BiomeId } from '../world/types';

import { generateTerrainNormalMap, shadeTerrainNormal } from './terrain-normal-map.ts';

const OCTAVE_PERIODS = [2, 4, 8, 16, 32, 64, 128] as const;
const OCTAVE_WEIGHTS = [1, 0.62, 0.38, 0.23, 0.14, 0.085, 0.05] as const;

const TERRAIN_BASE_COLORS: Readonly<Record<BiomeId, readonly [number, number, number]>> = {
    desert: [207, 122, 60],
    snow: [190, 215, 229],
    jungle: [79, 116, 60],
    mountain: [136, 132, 113]
};

const TERRAIN_SEEDS: Readonly<Record<BiomeId, number>> = {
    desert: 0x2f6e2b1,
    snow: 0x5a17c3d,
    jungle: 0x73b9a41,
    mountain: 0x1d4e6f7
};

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(maximum, value));
}

function positiveModulo(value: number, modulus: number): number {
    return ((value % modulus) + modulus) % modulus;
}

function smooth(value: number): number {
    return value * value * (3 - 2 * value);
}

function hashGridPoint(x: number, y: number, seed: number): number {
    let value = Math.imul(x ^ seed, 0x45d9f3b);
    value = Math.imul(value ^ y, 0x45d9f3b);
    value ^= value >>> 16;
    return (value >>> 0) / 0xffffffff;
}

/** Smooth value noise that repeats exactly after 'period' grid cells. */
export function sampleTileableNoise(
    x: number,
    y: number,
    period: number,
    seed: number
): number {
    if (!Number.isInteger(period) || period < 1) {
        throw new RangeError('Noise period must be a positive integer.');
    }

    const floorX = Math.floor(x);
    const floorY = Math.floor(y);
    const x0 = positiveModulo(floorX, period);
    const y0 = positiveModulo(floorY, period);
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const blendX = smooth(x - floorX);
    const blendY = smooth(y - floorY);

    const topLeft = hashGridPoint(x0, y0, seed);
    const topRight = hashGridPoint(x1, y0, seed);
    const bottomLeft = hashGridPoint(x0, y1, seed);
    const bottomRight = hashGridPoint(x1, y1, seed);

    const top = topLeft + (topRight - topLeft) * blendX;
    const bottom = bottomLeft + (bottomRight - bottomLeft) * blendX;

    return top + (bottom - top) * blendY;
}

/** Deterministic multi-scale fractal noise, normalized to the 0..1 range. */
export function generateTileableNoiseField(size: number, seed: number): Float32Array {
    if (!Number.isInteger(size) || size < 16) {
        throw new RangeError('Noise texture size must be an integer of at least 16 pixels.');
    }

    const periods = OCTAVE_PERIODS.filter((period) => period <= size);
    const totalWeight = OCTAVE_WEIGHTS
        .slice(0, periods.length)
        .reduce((sum, weight) => sum + weight, 0);
    const field = new Float32Array(size * size);

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            let value = 0;

            for (let octave = 0; octave < periods.length; octave += 1) {
                const period = periods[octave];
                const weight = OCTAVE_WEIGHTS[octave];

                if (period === undefined || weight === undefined) continue;

                value += sampleTileableNoise(
                    (x / size) * period,
                    (y / size) * period,
                    period,
                    (seed + Math.imul(octave + 1, 0x9e3779b9)) >>> 0
                ) * weight;
            }

            field[y * size + x] = value / totalWeight;
        }
    }

    return field;
}

/**
 * Converts noise into a visibly varied biome albedo tile. A separate
 * deterministic fine-grain signal prevents the surface from looking airbrushed.
 */
export function generateTerrainTexturePixels(
    size: number,
    biomeId: BiomeId,
    seed = TERRAIN_SEEDS[biomeId]
): Uint8ClampedArray {
    const field = generateTileableNoiseField(size, seed);
    const normalMap = generateTerrainNormalMap(field, size);
    const [baseRed, baseGreen, baseBlue] = TERRAIN_BASE_COLORS[biomeId];
    const pixels = new Uint8ClampedArray(size * size * 4);

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const index = y * size + x;
            const noise = field[index] ?? 0.5;
            const grain = hashGridPoint(x, y, (seed ^ 0xa511e9b3) >>> 0) - 0.5;
            const broadContrast = (noise - 0.5) * 0.92;
            const fineContrast = grain * 0.2;
            const normalOffset = index * 3;
            const normalLighting = shadeTerrainNormal(
                normalMap[normalOffset] ?? 0,
                normalMap[normalOffset + 1] ?? 0,
                normalMap[normalOffset + 2] ?? 1
            );
            const brightness = clamp(
                (0.94 + broadContrast + fineContrast) * normalLighting,
                0.42,
                1.34
            );
            const hueVariation = (noise - 0.5) * 10 + grain * 7;
            const pixel = index * 4;

            pixels[pixel] = clamp(Math.round(baseRed * brightness + hueVariation), 0, 255);
            pixels[pixel + 1] = clamp(Math.round(baseGreen * brightness + hueVariation * 0.55), 0, 255);
            pixels[pixel + 2] = clamp(Math.round(baseBlue * brightness - hueVariation * 0.35), 0, 255);
            // The texture is an actual albedo layer, not a faint transparent tint.
            pixels[pixel + 3] = 238;
        }
    }

    return pixels;
}

/** Create a cached biome surface pattern. Call once at startup, not per frame. */
export function createTerrainNoisePattern(
    targetContext: CanvasRenderingContext2D,
    biomeId: BiomeId,
    size = 256
): CanvasPattern | null {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const textureContext = canvas.getContext('2d', { alpha: true });
    if (!textureContext) return null;

    const image = textureContext.createImageData(size, size);
    image.data.set(generateTerrainTexturePixels(size, biomeId));
    textureContext.putImageData(image, 0, 0);

    return targetContext.createPattern(canvas, 'repeat');
}
