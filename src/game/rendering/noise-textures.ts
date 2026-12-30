import * as pc from 'playcanvas';

import type { BiomeId } from '../world/types';
import { sampleTileableNoise } from './terrain-noise.ts';

const TEXTURE_SIZE = 256;
const FIELD_SIZE = 128;
export const TERRAIN_NOISE_WORLD_REPEAT = 96;
export const ROAD_NOISE_WORLD_REPEAT = 12;

const SEEDS: Readonly<Record<BiomeId, number>> = {
    desert: 0x2f6e2b1,
    snow: 0x5a17c3d,
    jungle: 0x73b9a41,
    mountain: 0x1d4e6f7
};

export interface ProceduralNoiseTextures {
    readonly terrain: Readonly<Record<BiomeId, pc.Texture>>;
    readonly road: pc.Texture;
    readonly props: pc.Texture;
}

const fieldCache = new Map<BiomeId, Float32Array>();

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
    const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}

function wrap(value: number, period: number): number {
    return ((value % period) + period) % period;
}

function sampleField(field: Float32Array, size: number, u: number, v: number): number {
    const px = wrap(u, 1) * size;
    const py = wrap(v, 1) * size;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = (x0 + 1) % size;
    const y1 = (y0 + 1) % size;
    const tx = px - x0;
    const ty = py - y0;
    const a = field[y0 * size + x0] ?? 0.5;
    const b = field[y0 * size + x1] ?? 0.5;
    const c = field[y1 * size + x0] ?? 0.5;
    const d = field[y1 * size + x1] ?? 0.5;
    const top = a + (b - a) * tx;
    const bottom = c + (d - c) * tx;
    return top + (bottom - top) * ty;
}

/** Build tileable biome fBm: wind-aligned sand, snow drifts, forest patches and rock bands. */
export function generateBiomeTerrainNoiseField(size: number, biomeId: BiomeId): Float32Array {
    if (!Number.isInteger(size) || size < 16) {
        throw new RangeError('Terrain noise field size must be an integer of at least 16.');
    }
    const seed = SEEDS[biomeId];
    const field = new Float32Array(size * size);
    const xPeriod = biomeId === 'desert' ? 16 : biomeId === 'mountain' ? 24 : 16;
    const yPeriod = biomeId === 'desert' || biomeId === 'mountain' ? 64 : 16;
    const period = biomeId === 'desert' || biomeId === 'mountain' ? 8 : 16;

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const u = x / size;
            const v = y / size;
            const broad = sampleTileableNoise(u * 4, v * 4, 4, seed);
            const medium = sampleTileableNoise(
                u * xPeriod, v * yPeriod, period, (seed ^ 0x9e3779b9) >>> 0
            );
            const fine = sampleTileableNoise(
                u * 64, v * 64, 64, (seed ^ 0xa511e9b3) >>> 0
            );
            let value: number;

            if (biomeId === 'desert') {
                const ripples = 1 - Math.abs(medium * 2 - 1);
                value = broad * 0.28 + medium * 0.28 + ripples * 0.26 + fine * 0.18;
            } else if (biomeId === 'snow') {
                const drifts = smoothstep(0.34, 0.72, broad * 0.65 + medium * 0.35);
                value = broad * 0.32 + drifts * 0.46 + fine * 0.22;
            } else if (biomeId === 'jungle') {
                const patches = smoothstep(0.22, 0.78, medium * 0.72 + broad * 0.28);
                value = broad * 0.28 + patches * 0.48 + fine * 0.24;
            } else {
                const bands = 1 - Math.abs(medium * 2 - 1);
                value = broad * 0.3 + medium * 0.34 + bands * 0.18 + fine * 0.18;
            }
            field[y * size + x] = clamp(value, 0, 1);
        }
    }
    return field;
}

/** Reuse each biome's 128px field for both geometry displacement and texture generation. */
export function getBiomeTerrainNoiseField(biomeId: BiomeId): Float32Array {
    let field = fieldCache.get(biomeId);
    if (!field) {
        field = generateBiomeTerrainNoiseField(FIELD_SIZE, biomeId);
        fieldCache.set(biomeId, field);
    }
    return field;
}

export function sampleTerrainNoiseField(
    field: Float32Array, size: number, worldX: number, worldZ: number
): number {
    if (!Number.isInteger(size) || size < 2 || field.length !== size * size) {
        throw new RangeError('Terrain noise field dimensions do not match the requested sample.');
    }
    return sampleField(field, size, worldX / TERRAIN_NOISE_WORLD_REPEAT,
        worldZ / TERRAIN_NOISE_WORLD_REPEAT);
}

function grayscalePixels(field: Float32Array, fieldSize: number, size: number): Uint8ClampedArray {
    const pixels = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const value = Math.round(220 + (sampleField(field, fieldSize, x / size, y / size) - 0.5) * 68);
            const i = (y * size + x) * 4;
            pixels[i] = value;
            pixels[i + 1] = value;
            pixels[i + 2] = value;
            pixels[i + 3] = 255;
        }
    }
    return pixels;
}

export function generateBiomeTerrainNoisePixels(size: number, biomeId: BiomeId): Uint8ClampedArray {
    if (!Number.isInteger(size) || size < 16) {
        throw new RangeError('Terrain texture size must be an integer of at least 16 pixels.');
    }
    return grayscalePixels(generateBiomeTerrainNoiseField(size, biomeId), size, size);
}

/** Repeatable fine asphalt grain with restrained darker tire paths and edge weathering. */
export function generateRoadNoisePixels(size = TEXTURE_SIZE): Uint8ClampedArray {
    if (!Number.isInteger(size) || size < 16) {
        throw new RangeError('Road texture size must be an integer of at least 16 pixels.');
    }
    const pixels = new Uint8ClampedArray(size * size * 4);
    const seed = 0x45ac19d3;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const u = x / size;
            const v = y / size;
            const broad = sampleTileableNoise(u * 32, v * 32, 32, seed);
            const grain = sampleTileableNoise(u * 128, v * 128, 128, seed ^ 0x6c8e9cf5);
            const tireWear = Math.max(
                Math.exp(-Math.pow((u - 0.29) / 0.042, 2)),
                Math.exp(-Math.pow((u - 0.71) / 0.042, 2))
            );
            const edgeWear = Math.max(Math.exp(-Math.pow(u / 0.055, 2)),
                Math.exp(-Math.pow((1 - u) / 0.055, 2)));
            const brightness = clamp(Math.round(
                234 + (broad - 0.5) * 13 + (grain - 0.5) * 22 - tireWear * 13 - edgeWear * 5
            ), 0, 255);
            const i = (y * size + x) * 4;
            pixels[i] = brightness;
            pixels[i + 1] = brightness;
            pixels[i + 2] = brightness;
            pixels[i + 3] = 255;
        }
    }
    return pixels;
}

/** Shared subtle grain for pooled rock, bark, foliage and guardrail materials. */
export function generatePropNoisePixels(size = TEXTURE_SIZE): Uint8ClampedArray {
    if (!Number.isInteger(size) || size < 16) {
        throw new RangeError('Prop texture size must be an integer of at least 16 pixels.');
    }
    const pixels = new Uint8ClampedArray(size * size * 4);
    const seed = 0x2a6e49c1;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const u = x / size;
            const v = y / size;
            const broad = sampleTileableNoise(u * 8, v * 8, 8, seed);
            const fine = sampleTileableNoise(u * 96, v * 96, 96, seed ^ 0x51ed270b);
            const brightness = clamp(Math.round(240 + (broad - 0.5) * 13 + (fine - 0.5) * 15), 0, 255);
            const i = (y * size + x) * 4;
            pixels[i] = brightness;
            pixels[i + 1] = brightness;
            pixels[i + 2] = brightness;
            pixels[i + 3] = 255;
        }
    }
    return pixels;
}

function makeTexture(
    device: pc.GraphicsDevice, name: string, pixels: Uint8ClampedArray, size: number
): pc.Texture {
    const texture = new pc.Texture(device, {
        name, width: size, height: size, format: pc.PIXELFORMAT_R8_G8_B8_A8,
        mipmaps: true, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
        magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_REPEAT,
        addressV: pc.ADDRESS_REPEAT, anisotropy: 4
    });
    const destination = texture.lock() as Uint8Array;
    destination.set(pixels);
    texture.unlock();
    return texture;
}

/** Create the small GPU texture library once, then share it with every pooled tile and prop. */
export function createProceduralNoiseTextures(device: pc.GraphicsDevice): ProceduralNoiseTextures {
    const terrain = {} as Record<BiomeId, pc.Texture>;
    const ids: readonly BiomeId[] = ['desert', 'snow', 'jungle', 'mountain'];
    for (const id of ids) {
        terrain[id] = makeTexture(device, `TerrainNoise-${id}`,
            grayscalePixels(getBiomeTerrainNoiseField(id), FIELD_SIZE, TEXTURE_SIZE), TEXTURE_SIZE);
    }
    return {
        terrain,
        road: makeTexture(device, 'RoadAsphaltNoise', generateRoadNoisePixels(), TEXTURE_SIZE),
        props: makeTexture(device, 'PooledPropNoise', generatePropNoisePixels(), TEXTURE_SIZE)
    };
}
