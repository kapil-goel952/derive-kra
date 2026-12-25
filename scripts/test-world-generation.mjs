import assert from 'node:assert/strict';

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
        assert.ok(chunk.endDistance > chunk.startDistance, `chunk ${index} has no length`);

        for (let pointIndex = 0; pointIndex < chunk.points.length; pointIndex += 1) {
            const point = chunk.points[pointIndex];

            assert.ok(Number.isFinite(point.x));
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
        }

        previousEnd = chunk.points[chunk.points.length - 1];
        chunks.push({
            index: chunk.index,
            biomeId: chunk.biomeId,
            definitionId: chunk.definitionId,
            startDistance: chunk.startDistance,
            endDistance: chunk.endDistance,
            points: chunk.points.map((point) => ({
                distance: point.distance,
                x: point.x,
                z: point.z,
                heading: point.heading
            }))
        });
    }

    return chunks;
}

const seed = 0x00c0ffee;
const firstRun = generateSequence(seed, 120);
const secondRun = generateSequence(seed, 120);

assert.deepEqual(firstRun, secondRun, 'same seed must reproduce the same track');
assert.deepEqual(
    [...new Set(firstRun.map((chunk) => chunk.biomeId))].sort(),
    [...BIOME_IDS].sort(),
    'a long run should visit all four biomes'
);

const trackPieces = getAllTrackPieces();
assert.equal(trackPieces.length, 20, 'initial library should contain 20 patterns');

for (const biomeId of BIOME_IDS) {
    assert.equal(
        trackPieces.filter((piece) => piece.biomeId === biomeId).length,
        5,
        `${biomeId} should contain five track patterns`
    );
}

const world = new TrackWorld(seed);
const probe = world.sampleAt(520);

assert.ok(probe, 'the world should provide a path sample for projection testing');

const probeOffset = 2.5;
const projectedProbe = world.projectPosition(
    probe.x + Math.cos(probe.heading) * probeOffset,
    probe.z - Math.sin(probe.heading) * probeOffset
);

assert.ok(projectedProbe, 'world positions should project onto the track');
assert.ok(
    Math.abs(projectedProbe.lateralOffset - probeOffset) < 1.2,
    'track projection should recover the signed lateral offset'
);
assert.ok(
    Math.abs(projectedProbe.distance - probe.distance) < 12,
    'track projection should recover nearby path distance'
);

for (let distance = 0; distance <= 50000; distance += 70) {
    world.update(distance);
    assert.ok(world.activeChunkCount <= 18, 'active chunk count must remain bounded');
    assert.ok(world.sampleAt(distance), 'the active world must cover the player distance');
}

console.log('Procedural world tests passed: deterministic seed, four biomes, 20 patterns, smooth seams and bounded chunk streaming.');
