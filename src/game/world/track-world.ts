import { BIOMES } from './biomes.ts';
import { TrackGenerator, createEmptyTrackChunk } from './generator.ts';
import type { BiomeDefinition, PathSample, TrackChunk, TrackProjection } from './types.ts';

const INITIAL_LOOK_AHEAD = 1250;
const KEEP_BEHIND_DISTANCE = 260;
const MAX_CHUNK_POOL = 18;

export interface BiomeBlend {
    current: BiomeDefinition;
    previous: BiomeDefinition | null;
    progress: number;
}

export class TrackWorld {
    private generator: TrackGenerator;
    private readonly activeChunks: TrackChunk[] = [];
    private readonly chunkPool: TrackChunk[] = [];
    private currentSeed: number;

    constructor(seed: number) {
        this.currentSeed = seed >>> 0;
        this.generator = new TrackGenerator(this.currentSeed);

        for (let index = 0; index < MAX_CHUNK_POOL; index += 1) {
            this.chunkPool.push(createEmptyTrackChunk());
        }

        this.update(0);
    }

    get seed(): number {
        return this.currentSeed;
    }

    get chunks(): readonly TrackChunk[] {
        return this.activeChunks;
    }

    get activeChunkCount(): number {
        return this.activeChunks.length;
    }

    chunkAt(distance: number): TrackChunk | null {
        return this.findChunk(distance) ?? null;
    }

    reset(seed: number): void {
        for (const chunk of this.activeChunks) {
            this.recycle(chunk);
        }

        this.activeChunks.length = 0;
        this.currentSeed = seed >>> 0;
        this.generator = new TrackGenerator(this.currentSeed);
        this.update(0);
    }

    update(playerDistance: number): void {
        const targetDistance = playerDistance + INITIAL_LOOK_AHEAD;

        while (
            this.activeChunks.length === 0 ||
            this.activeChunks[this.activeChunks.length - 1].endDistance < targetDistance
        ) {
            const chunk = this.acquire();
            this.generator.generateNextChunk(chunk);
            this.activeChunks.push(chunk);
        }

        while (
            this.activeChunks.length > 2 &&
            this.activeChunks[0].endDistance < playerDistance - KEEP_BEHIND_DISTANCE
        ) {
            this.recycle(this.activeChunks.shift()!);
        }
    }

    sampleAt(distance: number): PathSample | null {
        const chunk = this.findChunk(distance);
        if (!chunk || chunk.points.length === 0) return null;

        const points = chunk.points;
        let low = 0;
        let high = points.length - 1;

        while (low < high - 1) {
            const middle = Math.floor((low + high) / 2);

            if (points[middle].distance <= distance) {
                low = middle;
            } else {
                high = middle;
            }
        }

        const start = points[low];
        const end = points[Math.min(low + 1, points.length - 1)];
        const span = end.distance - start.distance;
        const ratio = span > 0 ? (distance - start.distance) / span : 0;

        const headingDelta = Math.atan2(
            Math.sin(end.heading - start.heading),
            Math.cos(end.heading - start.heading)
        );

        return {
            distance,
            x: start.x + (end.x - start.x) * ratio,
            z: start.z + (end.z - start.z) * ratio,
            heading: Math.atan2(
                Math.sin(start.heading + headingDelta * ratio),
                Math.cos(start.heading + headingDelta * ratio)
            ),
            y: (start.y ?? 0) + ((end.y ?? 0) - (start.y ?? 0)) * ratio,
            pitch: (start.pitch ?? 0) + ((end.pitch ?? 0) - (start.pitch ?? 0)) * ratio,
            bank: (start.bank ?? 0) + ((end.bank ?? 0) - (start.bank ?? 0)) * ratio,
            launchRamp: start.launchRamp === true || end.launchRamp === true
        };
    }


    projectPosition(
        worldX: number,
        worldZ: number,
        preferredDistance?: number
    ): TrackProjection | null {
        let bestDistanceSquared = Number.POSITIVE_INFINITY;
        let bestProjection: TrackProjection | null = null;

        for (const chunk of this.activeChunks) {
            const points = chunk.points;

            for (let index = 0; index < points.length - 1; index += 1) {
                const start = points[index];
                const end = points[index + 1];
                const segmentX = end.x - start.x;
                const segmentZ = end.z - start.z;
                const segmentLengthSquared = segmentX * segmentX + segmentZ * segmentZ;

                if (segmentLengthSquared <= 0.0001) continue;

                const relativeX = worldX - start.x;
                const relativeZ = worldZ - start.z;
                const progress = Math.max(
                    0,
                    Math.min(
                        1,
                        (relativeX * segmentX + relativeZ * segmentZ) / segmentLengthSquared
                    )
                );
                const closestX = start.x + segmentX * progress;
                const closestZ = start.z + segmentZ * progress;
                const differenceX = worldX - closestX;
                const differenceZ = worldZ - closestZ;
                const candidateDistance =
                    start.distance + (end.distance - start.distance) * progress;
                if (
                    preferredDistance !== undefined &&
                    Math.abs(candidateDistance - preferredDistance) > 90
                ) {
                    continue;
                }

                const distanceSquared =
                    differenceX * differenceX + differenceZ * differenceZ;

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
                    x: closestX,
                    z: closestZ,
                    heading,
                    distance: candidateDistance,
                    lateralOffset: differenceX * rightX + differenceZ * rightZ,
                    roadHalfWidth: chunk.roadHalfWidth,
                    surface: chunk.surface,
                    biomeId: chunk.biomeId,
                    chunkIndex: chunk.index,
                    y: (start.y ?? 0) + ((end.y ?? 0) - (start.y ?? 0)) * progress,
                    pitch: (start.pitch ?? 0) + ((end.pitch ?? 0) - (start.pitch ?? 0)) * progress,
                    bank: (start.bank ?? 0) + ((end.bank ?? 0) - (start.bank ?? 0)) * progress,
                    launchRamp: start.launchRamp === true || end.launchRamp === true
                };
            }
        }

        return bestProjection;
    }

    biomeAt(distance: number): BiomeBlend {
        const chunk = this.findChunk(distance) ?? this.activeChunks[0];
        const current = BIOMES[chunk.biomeId];
        const chunkIndex = this.activeChunks.indexOf(chunk);
        let transitionChunk: TrackChunk | undefined;

        for (let index = chunkIndex; index >= Math.max(0, chunkIndex - 2); index -= 1) {
            const candidate = this.activeChunks[index];
            if (
                candidate.biomeId === chunk.biomeId &&
                candidate.transitionFrom !== null
            ) {
                transitionChunk = candidate;
                break;
            }
        }

        if (!transitionChunk?.transitionFrom) {
            return { current, previous: null, progress: 1 };
        }

        // Blend over roughly two full tile lengths. Each recycled tile receives
        // the palette at its midpoint, giving a gradual visual hand-off.
        const blendLength = 420;
        const progress = Math.max(
            0,
            Math.min(1, (distance - transitionChunk.startDistance) / blendLength)
        );

        return {
            current,
            previous: BIOMES[transitionChunk.transitionFrom],
            progress
        };
    }

    private findChunk(distance: number): TrackChunk | undefined {
        return this.activeChunks.find(
            (chunk) => distance >= chunk.startDistance && distance <= chunk.endDistance
        );
    }

    private acquire(): TrackChunk {
        return this.chunkPool.pop() ?? createEmptyTrackChunk();
    }

    private recycle(chunk: TrackChunk): void {
        if (this.chunkPool.length < MAX_CHUNK_POOL) {
            this.chunkPool.push(chunk);
        }
    }
}
