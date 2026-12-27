const DEFAULT_NORMAL_STRENGTH = 96;
const LIGHT_DIRECTION = normalizeVector(-0.48, -0.56, 0.68);

export interface TerrainNormal {
    x: number;
    y: number;
    z: number;
}

function normalizeVector(x: number, y: number, z: number): TerrainNormal {
    const length = Math.hypot(x, y, z) || 1;
    return { x: x / length, y: y / length, z: z / length };
}

function wrap(value: number, size: number): number {
    return ((value % size) + size) % size;
}

/**
 * Build a tangent-space normal from a tileable height field.
 * Wrapped central differences keep the normal field seamless at texture edges.
 */
export function sampleTerrainNormal(
    heightField: Float32Array,
    size: number,
    x: number,
    y: number,
    strength = DEFAULT_NORMAL_STRENGTH
): TerrainNormal {
    if (!Number.isInteger(size) || size < 2 || heightField.length !== size * size) {
        throw new RangeError('Height field dimensions do not match the requested normal map.');
    }

    const left = heightField[wrap(y, size) * size + wrap(x - 1, size)] ?? 0.5;
    const right = heightField[wrap(y, size) * size + wrap(x + 1, size)] ?? 0.5;
    const top = heightField[wrap(y - 1, size) * size + wrap(x, size)] ?? 0.5;
    const bottom = heightField[wrap(y + 1, size) * size + wrap(x, size)] ?? 0.5;

    return normalizeVector(
        -(right - left) * strength,
        -(bottom - top) * strength,
        1
    );
}

/** Generate a compact XYZ tangent-space normal map from a height field. */
export function generateTerrainNormalMap(
    heightField: Float32Array,
    size: number,
    strength = DEFAULT_NORMAL_STRENGTH
): Float32Array {
    if (!Number.isInteger(size) || size < 2 || heightField.length !== size * size) {
        throw new RangeError('Height field dimensions do not match the requested normal map.');
    }

    const normals = new Float32Array(size * size * 3);

    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const normal = sampleTerrainNormal(heightField, size, x, y, strength);
            const offset = (y * size + x) * 3;
            normals[offset] = normal.x;
            normals[offset + 1] = normal.y;
            normals[offset + 2] = normal.z;
        }
    }

    return normals;
}

/** Lambert-style directional shading with an ambient floor to retain detail. */
export function shadeTerrainNormal(
    normalX: number,
    normalY: number,
    normalZ: number,
    ambient = 0.62
): number {
    const diffuse = Math.max(
        0,
        normalX * LIGHT_DIRECTION.x +
        normalY * LIGHT_DIRECTION.y +
        normalZ * LIGHT_DIRECTION.z
    );

    return Math.max(0, Math.min(1, ambient + (1 - ambient) * diffuse));
}
