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
    if (sample && Math.abs(sample.pitch ?? 0) > 0.08) sawElevationChange = true;
    if (sample?.launchRamp) sawLaunchRamp = true;
    world.update(distance);
    assert.ok(world.activeChunkCount <= 18, 'active chunk count must remain bounded');
    assert.ok(world.sampleAt(distance), 'the active world must cover the player distance');
}

assert.ok(sawElevationChange, 'the endless track should generate hills and slopes');
assert.ok(sawLaunchRamp, 'the endless track should generate launch ramps');

console.log('Procedural world tests passed: deterministic seed, four biomes, 34 patterns, sharp left/right corners, 3D elevation, ramps, smooth seams and bounded chunk streaming.');
