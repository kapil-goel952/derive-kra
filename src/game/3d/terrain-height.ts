import type { BiomeId, TrackChunk } from '../world/types';
import {
    getBiomeTerrainNoiseField,
    sampleTerrainNoiseField
} from '../rendering/noise-textures.ts';

export const ROAD_CLEARANCE = 0.28;

const SHOULDER_CLEARANCE = 2.25;
const TERRAIN_BLEND_WIDTH = 26;

export interface TerrainRoadProjection {
    readonly biomeId?: BiomeId;
    readonly y?: number;
    readonly lateralOffset: number;
    readonly roadHalfWidth: number;
    readonly bank?: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
    const amount = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return amount * amount * (3 - 2 * amount);
}

export function terrainBlendAt(
    lateralDistance: number,
    roadHalfWidth: number
): number {
    const start = roadHalfWidth + SHOULDER_CLEARANCE;
    return smoothstep(start, start + TERRAIN_BLEND_WIDTH, Math.abs(lateralDistance));
}

const BIOME_UNDULATION: Readonly<Record<BiomeId, number>> = {
    desert: 0.72,
    snow: 0.46,
    jungle: 0.38,
    mountain: 0.58
};

export function terrainHeightAt(
    x: number, z: number, amplitude: number, biomeId: BiomeId = 'jungle'
): number {
    const broad = Math.sin(x * 0.006 + z * 0.004) *
        Math.cos(z * 0.005 - x * 0.0025);
    const rolling = Math.sin(x * 0.014 - z * 0.011) *
        Math.cos(z * 0.013 + x * 0.008);
    const field = getBiomeTerrainNoiseField(biomeId);
    const microDetail = (sampleTerrainNoiseField(field, 128, x, z) - 0.5) *
        BIOME_UNDULATION[biomeId];
    return (broad * 0.78 + rolling * 0.22) * amplitude + microDetail;
}

/**
 * Returns the terrain bed height in world space. The terrain stays below the
 * banked road edge and only blends into rolling ground beyond the shoulder.
 */
export function terrainSurfaceHeightAt(
    x: number,
    z: number,
    fallbackGroundY: number,
    amplitude: number,
    projection: TerrainRoadProjection | null,
    fallbackBiomeId?: BiomeId
): number {
    if (!projection) {
        return fallbackGroundY +
            terrainHeightAt(x, z, amplitude, fallbackBiomeId ?? 'jungle') -
            ROAD_CLEARANCE;
    }

    const halfWidth = Math.max(0, projection.roadHalfWidth);
    const blend = terrainBlendAt(projection.lateralOffset, halfWidth);
    const edgeOffset = clamp(projection.lateralOffset, -halfWidth, halfWidth);
    const bankOffset = Math.sin(projection.bank ?? 0) * edgeOffset * (1 - blend);
    const roadY = projection.y ?? fallbackGroundY;

    // The road and shoulder protection band stays exact and noise-free.
    if (blend <= 0) return roadY + bankOffset - ROAD_CLEARANCE;

    return roadY + bankOffset +
        terrainHeightAt(
            x,
            z,
            amplitude,
            fallbackBiomeId ?? projection.biomeId ?? 'jungle'
        ) * blend -
        ROAD_CLEARANCE;
}

/**
 * Projects a roadside point onto one generated chunk. This mirrors the
 * world-space road projection used by the terrain backdrop, but keeps props
 * associated with the chunk that owns them (important beside hairpins).
 */
export function projectChunkPosition(
    chunk: TrackChunk,
    worldX: number,
    worldZ: number
): TerrainRoadProjection | null {
    let bestDistanceSquared = Number.POSITIVE_INFINITY;
    let bestProjection: TerrainRoadProjection | null = null;

    for (let index = 0; index < chunk.points.length - 1; index += 1) {
        const start = chunk.points[index];
        const end = chunk.points[index + 1];
        const segmentX = end.x - start.x;
        const segmentZ = end.z - start.z;
        const lengthSquared = segmentX * segmentX + segmentZ * segmentZ;

        if (lengthSquared <= 0.0001) continue;

        const relativeX = worldX - start.x;
        const relativeZ = worldZ - start.z;
        const progress = clamp(
            (relativeX * segmentX + relativeZ * segmentZ) / lengthSquared,
            0,
            1
        );
        const closestX = start.x + segmentX * progress;
        const closestZ = start.z + segmentZ * progress;
        const differenceX = worldX - closestX;
        const differenceZ = worldZ - closestZ;
        const distanceSquared = differenceX * differenceX + differenceZ * differenceZ;

        if (distanceSquared >= bestDistanceSquared) continue;

        const headingDelta = Math.atan2(
            Math.sin(end.heading - start.heading),
            Math.cos(end.heading - start.heading)
        );
        const heading = Math.atan2(
            Math.sin(start.heading + headingDelta * progress),
            Math.cos(start.heading + headingDelta * progress)
        );
        const rightX = Math.cos(heading);
        const rightZ = -Math.sin(heading);

        bestDistanceSquared = distanceSquared;
        bestProjection = {
            biomeId: chunk.biomeId,
            y: (start.y ?? 0) + ((end.y ?? 0) - (start.y ?? 0)) * progress,
            lateralOffset: differenceX * rightX + differenceZ * rightZ,
            roadHalfWidth: chunk.roadHalfWidth,
            bank: (start.bank ?? 0) + ((end.bank ?? 0) - (start.bank ?? 0)) * progress
        };
    }

    return bestProjection;
}
