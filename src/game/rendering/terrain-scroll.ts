export interface TerrainPatternTransform {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
}

const DEFAULT_TILE_SIZE = 256;
const DEFAULT_SCALE = 0.76;
const FORWARD_SCROLL_RATE = 1.25;
const LATERAL_SCROLL_RATE = 1.1;

function positiveModulo(value: number, modulus: number): number {
    return ((value % modulus) + modulus) % modulus;
}

/**
 * Pattern-space transform for the roadside ground tile.
 * Forward distance advances the texture down the screen; camera lateral
 * movement shifts it sideways. Modulo keeps the pattern seamlessly repeating.
 */
export function getTerrainPatternTransform(
    travelledDistance: number,
    cameraX: number,
    tileSize = DEFAULT_TILE_SIZE,
    scale = DEFAULT_SCALE
): TerrainPatternTransform {
    if (
        !Number.isFinite(travelledDistance) ||
        !Number.isFinite(cameraX) ||
        !Number.isFinite(tileSize) ||
        !Number.isFinite(scale) ||
        tileSize <= 0 ||
        scale <= 0
    ) {
        throw new RangeError('Terrain texture transform inputs must be finite and positive where required.');
    }

    const period = tileSize * scale;

    return {
        a: scale,
        b: 0,
        c: 0,
        d: scale,
        e: positiveModulo(-cameraX * LATERAL_SCROLL_RATE, period),
        f: positiveModulo(travelledDistance * FORWARD_SCROLL_RATE, period)
    };
}
