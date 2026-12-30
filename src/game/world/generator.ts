import { BIOMES, BIOME_IDS } from './biomes.ts';
import { deriveSeed, SeededRandom } from './random.ts';
import type {
    BiomeId,
    PathSample,
    TrackChunk,
    TrackPieceDefinition,
    TrackSurfaceSegment
} from './types.ts';

const SAMPLE_COUNT = 16;
const TRANSITION_REGION_SALT = 0x6b8b4567;
const PIECE_STREAM_SALT = 0x02e5be93;

function normalizeAngle(angle: number): number {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function surfaceNormal(heading: number, pitch: number, bank: number): [number, number, number] {
    const sinHeading = Math.sin(heading);
    const cosHeading = Math.cos(heading);
    const sinPitch = Math.sin(pitch);
    const cosPitch = Math.cos(pitch);
    const sinBank = Math.sin(bank);
    const cosBank = Math.cos(bank);

    const x = -sinHeading * sinPitch * cosBank - cosHeading * sinBank;
    const y = cosPitch * cosBank;
    const z = -cosHeading * sinPitch * cosBank + sinHeading * sinBank;
    const length = Math.hypot(x, y, z) || 1;

    return [x / length, y / length, z / length];
}

function buildSurfaceSegments(chunk: TrackChunk): void {
    chunk.surfaceSegments.length = 0;

    for (let index = 0; index < chunk.points.length - 1; index += 1) {
        const start = chunk.points[index];
        const end = chunk.points[index + 1];
        const deltaX = end.x - start.x;
        const deltaZ = end.z - start.z;
        const lengthSquared = deltaX * deltaX + deltaZ * deltaZ;
        if (lengthSquared <= 0.0001) continue;

        const startPitch = start.pitch ?? 0;
        const endPitch = end.pitch ?? startPitch;
        const startBank = start.bank ?? 0;
        const endBank = end.bank ?? startBank;
        const startNormal = surfaceNormal(start.heading, startPitch, startBank);
        const endNormal = surfaceNormal(end.heading, endPitch, endBank);

        const segment: TrackSurfaceSegment = {
            chunkIndex: chunk.index,
            biomeId: chunk.biomeId,
            surface: chunk.surface,
            roadHalfWidth: chunk.roadHalfWidth,
            launchRamp: start.launchRamp === true || end.launchRamp === true,
            startDistance: start.distance,
            distanceSpan: end.distance - start.distance,
            startX: start.x,
            startZ: start.z,
            deltaX,
            deltaZ,
            inverseLengthSquared: 1 / lengthSquared,
            startY: start.y ?? 0,
            deltaY: (end.y ?? 0) - (start.y ?? 0),
            startHeading: start.heading,
            headingDelta: normalizeAngle(end.heading - start.heading),
            startPitch,
            deltaPitch: endPitch - startPitch,
            startBank,
            deltaBank: endBank - startBank,
            startNormalX: startNormal[0],
            startNormalY: startNormal[1],
            startNormalZ: startNormal[2],
            deltaNormalX: endNormal[0] - startNormal[0],
            deltaNormalY: endNormal[1] - startNormal[1],
            deltaNormalZ: endNormal[2] - startNormal[2]
        };
        chunk.surfaceSegments.push(segment);
    }
}

function emptyChunk(): TrackChunk {
    return {
        index: -1,
        biomeId: 'desert',
        transitionFrom: null,
        definitionId: '',
        surface: 'asphalt',
        scenery: 'canyon',
        scenerySockets: [],
        trafficSockets: [],
        obstacleSockets: [],
        roadHalfWidth: 7.6,
        startDistance: 0,
        endDistance: 0,
        seed: 0,
        points: [],
        surfaceSegments: []
    };
}

function writePoint(points: PathSample[], index: number, point: PathSample): void {
    const existing = points[index];

    if (existing) {
        existing.distance = point.distance;
        existing.x = point.x;
        existing.z = point.z;
        existing.heading = point.heading;
        existing.y = point.y ?? 0;
        existing.pitch = point.pitch ?? 0;
        existing.bank = point.bank ?? 0;
        existing.launchRamp = point.launchRamp ?? false;
    } else {
        points.push(point);
    }
}

export class TrackGenerator {
    private readonly worldSeed: number;
    private readonly biomeRandom: SeededRandom;
    private currentBiome: BiomeId;
    private previousBiome: BiomeId | null = null;
    private piecesInRegion = 0;
    private regionTarget = 0;
    private nextChunkIndex = 0;
    private lastPieceId = '';
    private lastTurnDirection = 0;
    private anchorX = 0;
    private anchorZ = 0;
    private heading = 0;
    private distance = 0;
    private elevation = 0;

    constructor(seed: number) {
        this.worldSeed = seed >>> 0;
        this.biomeRandom = new SeededRandom(deriveSeed(this.worldSeed, TRANSITION_REGION_SALT));
        this.currentBiome = BIOME_IDS[this.biomeRandom.int(0, BIOME_IDS.length - 1)];
        this.regionTarget = this.chooseRegionLength();
    }

    get seed(): number {
        return this.worldSeed;
    }

    generateNextChunk(chunk: TrackChunk): TrackChunk {
        const transitionFrom = this.advanceBiomeRegion();
        const biome = BIOMES[this.currentBiome];
        const random = new SeededRandom(
            deriveSeed(this.worldSeed, this.nextChunkIndex ^ PIECE_STREAM_SALT)
        );

        const difficultyLimit = Math.min(5, 2 + Math.floor(this.nextChunkIndex / 8));
        const candidates = biome.pieces.filter((piece) => {
            if (piece.difficulty > difficultyLimit) return false;
            if (piece.id === this.lastPieceId) return false;

            const turnDirection = Math.sign(piece.exitAngle);
            if (
                turnDirection !== 0 &&
                turnDirection === this.lastTurnDirection &&
                Math.abs(piece.exitAngle) > 0.16
            ) {
                return false;
            }

            return true;
        });

        const available = candidates.length > 0 ? candidates : biome.pieces;
        const piece = random.pickWeighted(
            available,
            (candidate) => this.getAdjustedWeight(candidate, difficultyLimit)
        );

        this.buildChunkPath(chunk, piece);

        chunk.index = this.nextChunkIndex;
        chunk.biomeId = this.currentBiome;
        chunk.transitionFrom = transitionFrom;
        chunk.definitionId = piece.id;
        chunk.surface = piece.surface;
        chunk.scenery = piece.scenery;
        chunk.scenerySockets = piece.scenerySockets ?? [];
        chunk.trafficSockets = piece.trafficSockets ?? [];
        chunk.obstacleSockets = piece.obstacleSockets ?? [];
        chunk.roadHalfWidth = piece.roadHalfWidth;
        chunk.turnAngle = piece.exitAngle;
        chunk.seed = deriveSeed(this.worldSeed, this.nextChunkIndex + 0x1f123bb5);
        buildSurfaceSegments(chunk);

        this.lastPieceId = piece.id;
        if (Math.abs(piece.exitAngle) > 0.04) {
            this.lastTurnDirection = Math.sign(piece.exitAngle);
        } else {
            this.lastTurnDirection = 0;
        }

        this.piecesInRegion += 1;
        this.nextChunkIndex += 1;

        return chunk;
    }

    private chooseRegionLength(): number {
        const biome = BIOMES[this.currentBiome];
        return this.biomeRandom.int(biome.regionMinPieces, biome.regionMaxPieces);
    }

    private advanceBiomeRegion(): BiomeId | null {
        if (this.piecesInRegion < this.regionTarget) return null;

        const choices = BIOME_IDS.filter((id) => id !== this.currentBiome);
        this.previousBiome = this.currentBiome;
        this.currentBiome = choices[this.biomeRandom.int(0, choices.length - 1)];
        this.piecesInRegion = 0;
        this.regionTarget = this.chooseRegionLength();

        return this.previousBiome;
    }

    private getAdjustedWeight(piece: TrackPieceDefinition, difficultyLimit: number): number {
        const difficultyPenalty = 1 + Math.max(0, piece.difficulty - 1) * 0.16;
        const difficultyBonus = piece.difficulty <= difficultyLimit ? 1 : 0.05;
        return (piece.weight * difficultyBonus) / difficultyPenalty;
    }

    private buildChunkPath(chunk: TrackChunk, piece: TrackPieceDefinition): void {
        const points = chunk.points;

        const length = piece.length;
        const endX = piece.curve * piece.roadHalfWidth * 0.78;
        const p0x = 0;
        const p0z = 0;
        const p1x = 0;
        const p1z = length * 0.34;
        const p2x = endX - Math.sin(piece.exitAngle) * length * 0.34;
        const p2z = length - Math.cos(piece.exitAngle) * length * 0.34;
        const p3x = endX;
        const p3z = length;
        const cosHeading = Math.cos(this.heading);
        const sinHeading = Math.sin(this.heading);

        const startDistance = this.distance;
        const startX = this.anchorX;
        const startZ = this.anchorZ;
        let previousWorldX = startX;
        let previousWorldZ = startZ;
        let localX = p0x;
        let localZ = p0z;

        const profileIndex = this.nextChunkIndex % 18;
        const verticalDelta = profileIndex === 5 ? 26
            : profileIndex === 6 ? -26
                : profileIndex === 12 ? 20
                    : profileIndex === 13 ? -20
                        : 0;
        const launchRamp = profileIndex === 12;
        const startElevation = this.elevation;
        let previousSampleHeading = this.heading;

        writePoint(points, 0, {
            distance: this.distance,
            x: this.anchorX,
            z: this.anchorZ,
            heading: this.heading,
            y: startElevation,
            pitch: 0,
            bank: 0,
            launchRamp
        });

        for (let index = 1; index <= SAMPLE_COUNT; index += 1) {
            const t = index / SAMPLE_COUNT;
            const inverse = 1 - t;
            const inverseSquared = inverse * inverse;
            const tSquared = t * t;

            localX =
                inverseSquared * inverse * p0x +
                3 * inverseSquared * t * p1x +
                3 * inverse * tSquared * p2x +
                tSquared * t * p3x;

            localZ =
                inverseSquared * inverse * p0z +
                3 * inverseSquared * t * p1z +
                3 * inverse * tSquared * p2z +
                tSquared * t * p3z;

            localX += piece.sway * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * t);

            const worldX = startX + localX * cosHeading + localZ * sinHeading;
            const worldZ = startZ - localX * sinHeading + localZ * cosHeading;
            this.distance += Math.hypot(worldX - previousWorldX, worldZ - previousWorldZ);

            const swayDerivative = piece.sway * (
                Math.PI * Math.cos(Math.PI * t) * Math.sin(2 * Math.PI * t) +
                2 * Math.PI * Math.sin(Math.PI * t) * Math.cos(2 * Math.PI * t)
            );
            const tangentX =
                3 * inverseSquared * (p1x - p0x) +
                6 * inverse * t * (p2x - p1x) +
                3 * tSquared * (p3x - p2x) +
                swayDerivative;

            const tangentZ =
                3 * inverseSquared * (p1z - p0z) +
                6 * inverse * t * (p2z - p1z) +
                3 * tSquared * (p3z - p2z);

            const sampleHeading = normalizeAngle(this.heading + Math.atan2(tangentX, tangentZ));
            const headingChange = normalizeAngle(sampleHeading - previousSampleHeading);
            const bank = Math.max(
                -0.32,
                Math.min(
                    0.32,
                    (piece.exitAngle * 0.55 + headingChange * 5) * Math.sin(Math.PI * t)
                )
            );
            const smoothHeight = t * t * (3 - 2 * t);
            const y = startElevation + verticalDelta * smoothHeight;
            const pitch = Math.atan2(verticalDelta * 6 * t * (1 - t), length);

            writePoint(points, index, {
                distance: this.distance,
                x: worldX,
                z: worldZ,
                heading: sampleHeading,
                y,
                pitch,
                bank,
                launchRamp
            });
            previousSampleHeading = sampleHeading;

            previousWorldX = worldX;
            previousWorldZ = worldZ;
        }

        const exitAngle = Math.atan2(p3x - p2x, p3z - p2z);
        this.anchorX = previousWorldX;
        this.anchorZ = previousWorldZ;
        this.heading = normalizeAngle(this.heading + exitAngle);

        this.elevation = startElevation + verticalDelta;
        chunk.startDistance = startDistance;
        chunk.endDistance = this.distance;
    }
}

export function createEmptyTrackChunk(): TrackChunk {
    return emptyChunk();
}
