import type { BiomeId } from '../world/types';

const OCTAVE_PERIODS = [2, 4, 8, 16, 32, 64, 128] as const;
const OCTAVE_WEIGHTS = [1, 0.62, 0.38, 0.23, 0.14, 0.085, 0.05] as const;

const TERRAIN_TINTS: Readonly<Record<BiomeId, readonly [number, number, number]>> = {
    desert: [112, 68, 39],
    snow: [75, 102, 119],
    jungle: [34, 68, 39],
    mountain: [72, 72, 66]
};

const TERRAIN_SEEDS: Readonly<Record<BiomeId, number>> = {
    desert: 0x2f6e2b1,
    snow: 0x5a17c3d,
    jungle: 0x73b9a41,
    mountain: 0x1d4e6f7
};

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

/**
 * Creates a deterministic, seamless fractal-noise tile. This is generated
 * once per biome and cached by the renderer, never recalculated per frame.
 */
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

/** Build one small repeating RGBA texture for a biome; caller caches the pattern. */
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

    const field = generateTileableNoiseField(size, TERRAIN_SEEDS[biomeId]);
    const [red, green, blue] = TERRAIN_TINTS[biomeId];
    const image = textureContext.createImageData(size, size);

    for (let index = 0; index < field.length; index += 1) {
        const noise = field[index] ?? 0.5;
        const brightness = 0.68 + noise * 0.62;
        const pixel = index * 4;

        image.data[pixel] = Math.min(255, Math.round(red * brightness));
        image.data[pixel + 1] = Math.min(255, Math.round(green * brightness));
        image.data[pixel + 2] = Math.min(255, Math.round(blue * brightness));
        image.data[pixel + 3] = Math.round(34 + noise * 44);
    }

    textureContext.putImageData(image, 0, 0);
    return targetContext.createPattern(canvas, 'repeat');
}
