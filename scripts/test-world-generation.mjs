import assert from 'node:assert/strict';

import { easeBiomeProgress } from '../src/game/3d/biome-manager.ts';
import { terrainBackdropNeedsRebuild } from '../src/game/3d/terrain-backdrop.ts';
import {
    projectChunkPosition,
    ROAD_CLEARANCE,
    terrainBlendAt,
    terrainHeightAt,
    terrainSurfaceHeightAt
} from '../src/game/3d/terrain-height.ts';
import { BIOME_IDS, getAllTrackPieces } from '../src/game/world/biomes.ts';
import {
    createEmptyTrackChunk,
    TrackGenerator
} from '../src/game/world/generator.ts';
import { TrackWorld } from '../src/game/world/track-world.ts';

function generateSequence(seed, count) {
    const generator = new TrackGenerator(seed);
    const chunks = [];
    let previousEnd = null;

    for (let index = 0; index < count; index += 1) {
        const chunk = createEmptyTrackChunk();
        generator.generateNextChunk(chunk);

        assert.ok(chunk.points.length >= 8, `chunk ${index} has too few path samples`);
        assert.ok(chunk.surfaceSegments.length >= 7, `chunk ${index} has no baked road surface cache`);
        assert.ok(chunk.endDistance > chunk.startDistance, `chunk ${index} has no length`);

        for (const segment of chunk.surfaceSegments) {
            assert.ok(Number.isFinite(segment.startY));
            assert.ok(Number.isFinite(segment.deltaY));
            assert.ok(Number.isFinite(segment.startPitch));
            assert.ok(Number.isFinite(segment.startBank));
            const normalLength = Math.hypot(
                segment.startNormalX,
                segment.startNormalY,
                segment.startNormalZ
            );
            assert.ok(Math.abs(normalLength - 1) < 1e-6, 'baked road normals should be normalized');
        }

        for (let pointIndex = 0; pointIndex < chunk.points.length; pointIndex += 1) {
            const point = chunk.points[pointIndex];

            assert.ok(Number.isFinite(point.x));
            assert.ok(Number.isFinite(point.y), '3D sample elevation should be finite');
            assert.ok(Number.isFinite(point.pitch), '3D sample pitch should be finite');
            assert.ok(Number.isFinite(point.bank), '3D sample banking should be finite');
            assert.ok(Number.isFinite(point.z));
            assert.ok(Number.isFinite(point.distance));
            assert.ok(Number.isFinite(point.heading));

            if (pointIndex > 0) {
                assert.ok(
                    point.distance > chunk.points[pointIndex - 1].distance,
                    `chunk ${index} has non-increasing sample distance`
                );
            }
        }

        if (previousEnd) {
            const entry = chunk.points[0];
            assert.ok(Math.abs(entry.x - previousEnd.x) < 1e-7, 'chunk position seam has a gap');
            assert.ok(Math.abs(entry.z - previousEnd.z) < 1e-7, 'chunk position seam has a gap');
            assert.ok(
                Math.abs(entry.heading - previousEnd.heading) < 1e-7,
                'chunk heading seam is discontinuous'
            );
            assert.ok(
                Math.abs(entry.distance - previousEnd.distance) < 1e-7,
                'chunk distance seam is discontinuous'
            );
            assert.ok(
                Math.abs((entry.y ?? 0) - (previousEnd.y ?? 0)) < 1e-7,
                'chunk elevation seam is discontinuous'
            );
            assert.ok(
                Math.abs((entry.pitch ?? 0) - (previousEnd.pitch ?? 0)) < 1e-7,
                'chunk slope seam is discontinuous'
            );
            assert.ok(
                Math.abs((entry.bank ?? 0) - (previousEnd.bank ?? 0)) < 1e-7,
                'chunk banking seam is discontinuous'
            );
        }

        previousEnd = chunk.points[chunk.points.length - 1];
        chunks.push({
            index: chunk.index,
            biomeId: chunk.biomeId,
            definitionId: chunk.definitionId,
            turnAngle: chunk.turnAngle,
            startDistance: chunk.startDistance,
            endDistance: chunk.endDistance,
            points: chunk.points.map((point) => ({
                distance: point.distance,
                x: point.x,
                z: point.z,
                heading: point.heading,
                y: point.y,
                pitch: point.pitch,
                bank: point.bank,
                launchRamp: point.launchRamp
            }))
        });
    }

    return chunks;
}

assert.equal(
    terrainBackdropNeedsRebuild(0, 0, 6, 10, 0, 6.12),
    false,
    'small biome-amplitude and slope-height changes must not rebuild the full horizon terrain mesh'
);
assert.equal(
    terrainBackdropNeedsRebuild(0, 0, 6, 10, 0, 7),
    true,
    'a substantial biome terrain-amplitude change should refresh cached terrain geometry'
);
assert.equal(
    terrainBackdropNeedsRebuild(0, 0, 6, 45, 0, 6),
    true,
    'terrain geometry should recenter after the player moves beyond its cache radius'
);

const seed = 0x00c0ffee;
const firstRun = generateSequence(seed, 120);
const secondRun = generateSequence(seed, 120);

assert.deepEqual(firstRun, secondRun, 'same seed must reproduce the same track');

// Each game start and R restart receives a fresh random seed. Check that the
// generator's seeded opening-biome selection covers every available biome.
const openingBiomes = new Set();
for (let runSeed = 1; runSeed <= 128; runSeed += 1) {
    const generator = new TrackGenerator(runSeed);
    const firstChunk = createEmptyTrackChunk();
    generator.generateNextChunk(firstChunk);
    openingBiomes.add(firstChunk.biomeId);
}
assert.deepEqual(
    [...openingBiomes].sort(),
    [...BIOME_IDS].sort(),
    'different run seeds should make every biome eligible as the starting biome'
);

// The terrain bed follows the banked road surface and remains below it.
const roadProjection = {
    y: 18,
    lateralOffset: 0,
    roadHalfWidth: 7.6,
    bank: 0.24
};
const roadCenterTerrain = terrainSurfaceHeightAt(123, -47, 18, 9, roadProjection);
assert.ok(
    Math.abs(roadCenterTerrain - (18 - ROAD_CLEARANCE)) < 1e-9,
    'terrain beneath the road centre should remain below the road surface'
);

for (const biomeId of BIOME_IDS) {
    for (const lateralOffset of [0, 7.6, 9.85]) {
        const projection = { ...roadProjection, biomeId, lateralOffset };
        const terrainY = terrainSurfaceHeightAt(123, -47, 18, 9, projection);
        const bankedRoadY = 18 + Math.sin(0.24) * Math.min(lateralOffset, 7.6);
        assert.ok(
            terrainY <= bankedRoadY - ROAD_CLEARANCE + 1e-9,
            `${biomeId} procedural terrain must preserve road/shoulder clearance`
        );
    }
}
const biomeHeights = BIOME_IDS.map((biomeId) => terrainHeightAt(123, -47, 9, biomeId));
assert.ok(biomeHeights.every(Number.isFinite));
assert.ok(new Set(biomeHeights).size > 1, 'biomes should have distinct terrain micro-detail');

const bankedEdgeProjection = { ...roadProjection, lateralOffset: 7.6 };
const bankedEdge = terrainSurfaceHeightAt(123, -47, 18, 9, bankedEdgeProjection);
const expectedBankedEdge = 18 + Math.sin(0.24) * 7.6 - ROAD_CLEARANCE;
assert.ok(
    Math.abs(bankedEdge - expectedBankedEdge) < 1e-9,
    'terrain clearance should follow the banked road edge height'
);

assert.equal(
    terrainBlendAt(7.6 + 2, 7.6),
    0,
    'terrain should stay clamped below the road and shoulder'
);
assert.equal(
    terrainBlendAt(7.6 + 28.25, 7.6),
    1,
    'rolling hills should reach full height beyond the shoulder transition'
);

let previousTerrainY = bankedEdge;
for (let lateralOffset = 7.6; lateralOffset <= 48; lateralOffset += 0.5) {
    const sampleY = terrainSurfaceHeightAt(
        123 + lateralOffset - 7.6,
        -47,
        18,
        9,
        { ...roadProjection, lateralOffset }
    );
    assert.ok(Number.isFinite(sampleY), 'blended terrain height must be finite');
    assert.ok(
        Math.abs(sampleY - previousTerrainY) < 0.6,
        'terrain should not form a visible vertical step along the road shoulder'
    );
    previousTerrainY = sampleY;
}

const offRoadHeight = terrainSurfaceHeightAt(123, -47, 18, 9, null);
assert.ok(
    Math.abs(offRoadHeight - (18 + terrainHeightAt(123, -47, 9) - ROAD_CLEARANCE)) < 1e-9,
    'terrain outside the generated road area should use the rolling ground height'
);

const projectionChunk = createEmptyTrackChunk();
new TrackGenerator(seed).generateNextChunk(projectionChunk);
const projectionPoint = projectionChunk.points[5];
const rightX = Math.cos(projectionPoint.heading);
const rightZ = -Math.sin(projectionPoint.heading);
const projectedProp = projectChunkPosition(
    projectionChunk,
    projectionPoint.x + rightX * 4,
    projectionPoint.z + rightZ * 4
);
assert.ok(projectedProp, 'roadside prop positions should project onto their owning track tile');
assert.ok(
    Math.abs((projectedProp?.lateralOffset ?? 0) - 4) < 1,
    'roadside terrain projection should preserve the correct bank/lateral offset'
);

assert.equal(easeBiomeProgress(0), 0);
assert.equal(easeBiomeProgress(1), 1);
assert.ok(
    easeBiomeProgress(0.25) < 0.25 && easeBiomeProgress(0.75) > 0.75,
    'biome colors should ease smoothly instead of changing at a constant linear rate'
);
assert.deepEqual(
    [...new Set(firstRun.map((chunk) => chunk.biomeId))].sort(),
    [...BIOME_IDS].sort(),
    'a long run should visit all four biomes'
);

const trackPieces = getAllTrackPieces();
assert.equal(trackPieces.length, 34, 'track library should contain 34 patterns including sharp corners');

for (const biomeId of BIOME_IDS) {
    const biomePieces = trackPieces.filter((piece) => piece.biomeId === biomeId);
    assert.equal(
        biomePieces.length,
        biomeId === 'snow' ? 7 : 9,
        `${biomeId} should have the expected number of track patterns`
    );
    assert.ok(
        biomePieces.some((piece) => piece.exitAngle <= -1.4),
        `${biomeId} should include a sharp left corner`
    );
    assert.ok(
        biomePieces.some((piece) => piece.exitAngle >= 1.4),
        `${biomeId} should include a sharp right corner`
    );
}

const world = new TrackWorld(seed);
let sawElevationChange = false;
let sawLaunchRamp = false;

for (let distance = 0; distance <= 50000; distance += 70) {
    const sample = world.sampleAt(distance);
    if (sample) {
        const cachedProjection = world.projectPosition(sample.x, sample.z, distance);
        assert.ok(cachedProjection, 'spatially indexed road projection should find the active segment');
        assert.ok(Number.isFinite(cachedProjection.normalY));
        assert.ok(
            Math.abs((cachedProjection.y ?? 0) - (sample.y ?? 0)) < 0.8,
            'cached projection should preserve interpolated road elevation'
        );
    }
    if (sample && Math.abs(sample.pitch ?? 0) > 0.08) sawElevationChange = true;
    if (sample?.launchRamp) sawLaunchRamp = true;
    world.update(distance);
    assert.ok(world.activeChunkCount <= 18, 'active chunk count must remain bounded');
    assert.ok(world.sampleAt(distance), 'the active world must cover the player distance');
}

assert.ok(sawElevationChange, 'the endless track should generate hills and slopes');
assert.ok(sawLaunchRamp, 'the endless track should generate launch ramps');

console.log('Procedural world tests passed: deterministic seed, cached slope/normal data, spatial road projection, debounced terrain rebuilds, four biomes, sharp turns, elevation, ramps, smooth seams and bounded chunk streaming.');
