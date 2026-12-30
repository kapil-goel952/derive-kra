import * as pc from 'playcanvas';

import type { TrackWorld } from '../world/track-world';
import type { BiomeId } from '../world/types';
import {
    TERRAIN_NOISE_WORLD_REPEAT,
    type ProceduralNoiseTextures
} from '../rendering/noise-textures.ts';

import type { BiomePalette } from './biome-manager';
import { terrainSurfaceHeightAt } from './terrain-height';

const GRID_SEGMENTS = 112;
const TERRAIN_RADIUS = 900;
const GRID_DISTRIBUTION_STRENGTH = 3.6;
const RECENTER_DISTANCE = 44;
const AMPLITUDE_REBUILD_THRESHOLD = 0.8;

function createMaterial(color: pc.Color): pc.StandardMaterial {
    const material = new pc.StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
}

export function terrainBackdropNeedsRebuild(
    lastX: number,
    lastZ: number,
    lastAmplitude: number,
    centerX: number,
    centerZ: number,
    amplitude: number
): boolean {
    // Road elevations are sampled across the whole terrain mesh when it is
    // built, so a player Y change alone must never invalidate this cache.
    return !Number.isFinite(lastX) ||
        Math.hypot(centerX - lastX, centerZ - lastZ) >= RECENTER_DISTANCE ||
        Math.abs(amplitude - lastAmplitude) >= AMPLITUDE_REBUILD_THRESHOLD;
}

function gridCoordinate(index: number): number {
    const normalized = (index / GRID_SEGMENTS) * 2 - 1;
    return TERRAIN_RADIUS *
        Math.sinh(normalized * GRID_DISTRIBUTION_STRENGTH) /
        Math.sinh(GRID_DISTRIBUTION_STRENGTH);
}

export class TerrainBackdrop {
    private readonly root: pc.Entity;
    private readonly mesh: pc.Mesh;
    private readonly material: pc.StandardMaterial;
    private readonly noiseTextures: ProceduralNoiseTextures;
    private noiseBiomeId: BiomeId | null = null;
    private lastX = Number.NaN;
    private lastZ = Number.NaN;
    private lastAmplitude = Number.NaN;

    constructor(
        app: pc.Application,
        parent: pc.Entity,
        noiseTextures: ProceduralNoiseTextures
    ) {
        this.noiseTextures = noiseTextures;
        this.root = new pc.Entity('FollowTerrainBackdrop');
        this.mesh = new pc.Mesh(app.graphicsDevice);
        this.material = createMaterial(new pc.Color(0.35, 0.45, 0.32));

        const surface = new pc.Entity('HorizonTerrainSurface');
        surface.addComponent('render', {
            meshInstances: [new pc.MeshInstance(this.mesh, this.material)]
        });
        this.root.addChild(surface);
        parent.addChild(this.root);
    }

    update(
        centerX: number,
        centerZ: number,
        groundY: number,
        palette: BiomePalette,
        world: TrackWorld
    ): void {
        // Road elevation across this complete mesh was sampled from the
        // active track when it was built. A climbing or descending car does
        // not invalidate that world-space data; only recentering or a large
        // biome terrain-amplitude change requires another mesh build.
        const rebuild = this.noiseBiomeId !== palette.noiseBiomeId ||
            terrainBackdropNeedsRebuild(
                this.lastX,
                this.lastZ,
                this.lastAmplitude,
                centerX,
                centerZ,
                palette.terrainAmplitude
            );

        if (rebuild) {
            this.updateGeometry(
                centerX,
                centerZ,
                groundY,
                palette.terrainAmplitude,
                palette.noiseBiomeId,
                world
            );
            this.root.setPosition(centerX, groundY, centerZ);
            this.lastX = centerX;
            this.lastZ = centerZ;
            this.lastAmplitude = palette.terrainAmplitude;
        }

        if (this.noiseBiomeId !== palette.noiseBiomeId) {
            this.material.diffuseMap = this.noiseTextures.terrain[palette.noiseBiomeId];
            this.material.update();
            this.noiseBiomeId = palette.noiseBiomeId;
        }

        const old = this.material.diffuse;
        if (
            Math.abs(old.r - palette.ground.r) > 0.002 ||
            Math.abs(old.g - palette.ground.g) > 0.002 ||
            Math.abs(old.b - palette.ground.b) > 0.002
        ) {
            this.material.diffuse.copy(palette.ground);
            this.material.update();
        }
    }

    private updateGeometry(
        centerX: number,
        centerZ: number,
        groundY: number,
        amplitude: number,
        noiseBiomeId: BiomeId,
        world: TrackWorld
    ): void {
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const heights: number[] = [];
        const indices: number[] = [];
        const coordinates = Array.from(
            { length: GRID_SEGMENTS + 1 },
            (_, index) => gridCoordinate(index)
        );

        for (let row = 0; row <= GRID_SEGMENTS; row += 1) {
            const localZ = coordinates[row];
            for (let column = 0; column <= GRID_SEGMENTS; column += 1) {
                const localX = coordinates[column];
                const worldX = centerX + localX;
                const worldZ = centerZ + localZ;
                const projection = world.projectPosition(worldX, worldZ);
                const surfaceY = terrainSurfaceHeightAt(
                    worldX,
                    worldZ,
                    groundY,
                    amplitude,
                    projection,
                    noiseBiomeId
                );
                const localY = surfaceY - groundY;

                positions.push(localX, localY, localZ);
                // Absolute UVs keep the noise stationary when this mesh recenters.
                uvs.push(worldX / TERRAIN_NOISE_WORLD_REPEAT, worldZ / TERRAIN_NOISE_WORLD_REPEAT);
                heights.push(localY);
            }
        }

        const stride = GRID_SEGMENTS + 1;
        for (let row = 0; row <= GRID_SEGMENTS; row += 1) {
            for (let column = 0; column <= GRID_SEGMENTS; column += 1) {
                const left = Math.max(0, column - 1);
                const right = Math.min(GRID_SEGMENTS, column + 1);
                const back = Math.max(0, row - 1);
                const front = Math.min(GRID_SEGMENTS, row + 1);
                const slopeX = (
                    heights[row * stride + right] - heights[row * stride + left]
                ) / (coordinates[right] - coordinates[left] || 1);
                const slopeZ = (
                    heights[front * stride + column] - heights[back * stride + column]
                ) / (coordinates[front] - coordinates[back] || 1);
                const normal = new pc.Vec3(-slopeX, 1, -slopeZ).normalize();
                normals.push(normal.x, normal.y, normal.z);
            }
        }

        for (let row = 0; row < GRID_SEGMENTS; row += 1) {
            for (let column = 0; column < GRID_SEGMENTS; column += 1) {
                const topLeft = row * stride + column;
                const bottomLeft = topLeft + stride;
                indices.push(
                    topLeft, bottomLeft, topLeft + 1,
                    topLeft + 1, bottomLeft, bottomLeft + 1
                );
            }
        }

        this.mesh.setPositions(positions);
        this.mesh.setNormals(normals);
        this.mesh.setUvs(0, uvs);
        this.mesh.setIndices(indices);
        this.mesh.update(pc.PRIMITIVE_TRIANGLES);
    }
}
