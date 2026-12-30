import { BIOMES } from './biomes.ts';
import { TrackGenerator, createEmptyTrackChunk } from './generator.ts';
import type {
    BiomeDefinition,
    PathSample,
    TrackChunk,
    TrackProjection,
    TrackSurfaceSegment
} from './types.ts';

const INITIAL_LOOK_AHEAD = 1250;
const KEEP_BEHIND_DISTANCE = 260;
const MAX_CHUNK_POOL = 18;
const SPATIAL_CELL_SIZE = 64;
const SPATIAL_INDEX_MARGIN = 46;
const MAX_PREFERRED_DISTANCE_DELTA = 90;
const MAX_UNGUIDED_PROJECTION_DISTANCE = 84;

export interface BiomeBlend {
    current: BiomeDefinition;
    previous: BiomeDefinition | null;
    progress: number;
}

interface IndexedSegment {
    key: string;
    segment: TrackSurfaceSegment;
}

function cellKey(x: number, z: number): string {
    return `${Math.floor(x / SPATIAL_CELL_SIZE)}:${Math.floor(z / SPATIAL_CELL_SIZE)}`;
}

function interpolate(start: number, delta: number, amount: number): number {
    return start + delta * amount;
}

export class TrackWorld {
    private generator: TrackGenerator;
    private readonly activeChunks: TrackChunk[] = [];
    private readonly chunkPool: TrackChunk[] = [];
    private readonly segmentBuckets = new Map<string, Set<TrackSurfaceSegment>>();
    private readonly indexedChunkSegments = new Map<number, IndexedSegment[]>();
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
            this.unindexChunk(chunk);
            this.recycle(chunk);
        }

        this.activeChunks.length = 0;
        this.segmentBuckets.clear();
        this.indexedChunkSegments.clear();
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
            this.indexChunk(chunk);
            this.activeChunks.push(chunk);
        }

        while (
            this.activeChunks.length > 2 &&
            this.activeChunks[0].endDistance < playerDistance - KEEP_BEHIND_DISTANCE
        ) {
            const recycled = this.activeChunks.shift()!;
            this.unindexChunk(recycled);
            this.recycle(recycled);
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
            x: interpolate(start.x, end.x - start.x, ratio),
            z: interpolate(start.z, end.z - start.z, ratio),
            heading: Math.atan2(
                Math.sin(start.heading + headingDelta * ratio),
                Math.cos(start.heading + headingDelta * ratio)
            ),
            y: interpolate(start.y ?? 0, (end.y ?? 0) - (start.y ?? 0), ratio),
            pitch: interpolate(
                start.pitch ?? 0,
                (end.pitch ?? 0) - (start.pitch ?? 0),
                ratio
            ),
            bank: interpolate(
                start.bank ?? 0,
                (end.bank ?? 0) - (start.bank ?? 0),
                ratio
            ),
            launchRamp: start.launchRamp === true || end.launchRamp === true
        };
    }

    /**
     * Projects onto a cached local segment set. Segment geometry, pitch,
     * banking and endpoint normals are baked during chunk generation. The
     * spatial hash limits projection to the cells touched by the query point.
     */
    projectPosition(
        worldX: number,
        worldZ: number,
        preferredDistance?: number
    ): TrackProjection | null {
        const candidates = this.segmentBuckets.get(cellKey(worldX, worldZ));
        if (!candidates || candidates.size === 0) return null;

        let bestDistanceSquared = Number.POSITIVE_INFINITY;
        let bestProjection: TrackProjection | null = null;

        for (const segment of candidates) {
            if (
                preferredDistance !== undefined &&
                (
                    segment.startDistance + segment.distanceSpan <
                        preferredDistance - MAX_PREFERRED_DISTANCE_DELTA ||
                    segment.startDistance >
                        preferredDistance + MAX_PREFERRED_DISTANCE_DELTA
                )
            ) {
                continue;
            }

            const relativeX = worldX - segment.startX;
            const relativeZ = worldZ - segment.startZ;
            const progress = Math.max(
                0,
                Math.min(
                    1,
                    (relativeX * segment.deltaX + relativeZ * segment.deltaZ) *
                        segment.inverseLengthSquared
                )
            );
            const closestX = segment.startX + segment.deltaX * progress;
            const closestZ = segment.startZ + segment.deltaZ * progress;
            const differenceX = worldX - closestX;
            const differenceZ = worldZ - closestZ;
            const candidateDistance = interpolate(
                segment.startDistance,
                segment.distanceSpan,
                progress
            );

            if (
                preferredDistance !== undefined &&
                Math.abs(candidateDistance - preferredDistance) >
                    MAX_PREFERRED_DISTANCE_DELTA
            ) {
                continue;
            }

            const distanceSquared = differenceX * differenceX + differenceZ * differenceZ;
            if (distanceSquared >= bestDistanceSquared) continue;

            const heading = Math.atan2(
                Math.sin(segment.startHeading + segment.headingDelta * progress),
                Math.cos(segment.startHeading + segment.headingDelta * progress)
            );
            const normalX = interpolate(segment.startNormalX, segment.deltaNormalX, progress);
            const normalY = interpolate(segment.startNormalY, segment.deltaNormalY, progress);
            const normalZ = interpolate(segment.startNormalZ, segment.deltaNormalZ, progress);
            const normalLength = Math.hypot(normalX, normalY, normalZ) || 1;
            const rightX = Math.cos(heading);
            const rightZ = -Math.sin(heading);

            bestDistanceSquared = distanceSquared;
            bestProjection = {
                x: closestX,
                z: closestZ,
                heading,
                distance: candidateDistance,
                y: interpolate(segment.startY, segment.deltaY, progress),
                pitch: interpolate(segment.startPitch, segment.deltaPitch, progress),
                bank: interpolate(segment.startBank, segment.deltaBank, progress),
                normalX: normalX / normalLength,
                normalY: normalY / normalLength,
                normalZ: normalZ / normalLength,
                lateralOffset: differenceX * rightX + differenceZ * rightZ,
                roadHalfWidth: segment.roadHalfWidth,
                surface: segment.surface,
                biomeId: segment.biomeId,
                chunkIndex: segment.chunkIndex,
                launchRamp: segment.launchRamp
            };
        }

        if (
            preferredDistance === undefined &&
            bestDistanceSquared > MAX_UNGUIDED_PROJECTION_DISTANCE ** 2
        ) {
            return null;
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

    private indexChunk(chunk: TrackChunk): void {
        const indexed: IndexedSegment[] = [];
        const margin = SPATIAL_INDEX_MARGIN + chunk.roadHalfWidth;

        for (const segment of chunk.surfaceSegments) {
            const minX = Math.min(segment.startX, segment.startX + segment.deltaX) - margin;
            const maxX = Math.max(segment.startX, segment.startX + segment.deltaX) + margin;
            const minZ = Math.min(segment.startZ, segment.startZ + segment.deltaZ) - margin;
            const maxZ = Math.max(segment.startZ, segment.startZ + segment.deltaZ) + margin;
            const minCellX = Math.floor(minX / SPATIAL_CELL_SIZE);
            const maxCellX = Math.floor(maxX / SPATIAL_CELL_SIZE);
            const minCellZ = Math.floor(minZ / SPATIAL_CELL_SIZE);
            const maxCellZ = Math.floor(maxZ / SPATIAL_CELL_SIZE);

            for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
                for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
                    const key = `${cellX}:${cellZ}`;
                    let bucket = this.segmentBuckets.get(key);
                    if (!bucket) {
                        bucket = new Set<TrackSurfaceSegment>();
                        this.segmentBuckets.set(key, bucket);
                    }
                    bucket.add(segment);
                    indexed.push({ key, segment });
                }
            }
        }

        this.indexedChunkSegments.set(chunk.index, indexed);
    }

    private unindexChunk(chunk: TrackChunk): void {
        const indexed = this.indexedChunkSegments.get(chunk.index);
        if (!indexed) return;

        for (const entry of indexed) {
            const bucket = this.segmentBuckets.get(entry.key);
            bucket?.delete(entry.segment);
            if (bucket?.size === 0) this.segmentBuckets.delete(entry.key);
        }

        this.indexedChunkSegments.delete(chunk.index);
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
