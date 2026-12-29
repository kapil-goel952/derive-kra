export type SceneryPropKind = 'rock' | 'tree' | 'arch';

export const SCENERY_ROAD_CLEARANCE = 8;

const PROP_WORLD_SIZE: Readonly<Record<SceneryPropKind, number>> = {
    rock: 2.5,
    tree: 5,
    arch: 1.8
};

const PROP_SCREEN_LIMIT: Readonly<Record<SceneryPropKind, number>> = {
    rock: 42,
    tree: 76,
    arch: 34
};

const PROP_HALF_WIDTH_FACTOR: Readonly<Record<SceneryPropKind, number>> = {
    rock: 1.4,
    tree: 0.95,
    arch: 2.47
};

function seedVariation(seed: number): number {
    return 0.94 + (Math.abs(Math.trunc(seed)) % 5) * 0.03;
}

/** Keep roadside props outside the asphalt with a fixed world-space buffer. */
export function getSceneryLateralOffset(roadHalfWidth: number): number {
    if (!Number.isFinite(roadHalfWidth) || roadHalfWidth <= 0) {
        throw new RangeError('Road half-width must be a positive finite number.');
    }

    return roadHalfWidth + SCENERY_ROAD_CLEARANCE;
}

/** Return a perspective-scaled prop size, capped to prevent near-camera blow-ups. */
export function getSceneryPropSize(
    perspective: number,
    kind: SceneryPropKind,
    seed: number
): number {
    if (!Number.isFinite(perspective) || perspective <= 0) return 0;

    const size = perspective * PROP_WORLD_SIZE[kind] * seedVariation(seed);
    return Math.max(1, Math.min(PROP_SCREEN_LIMIT[kind], size));
}

/** Conservative maximum world-space half-width used by the roadside clearance test. */
export function getSceneryMaxHalfWidthWorld(kind: SceneryPropKind, seed: number): number {
    return PROP_WORLD_SIZE[kind] * PROP_HALF_WIDTH_FACTOR[kind] * seedVariation(seed);
}
