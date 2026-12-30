import * as pc from 'playcanvas';

import type { TrackWorld } from '../world/track-world';

import type { BiomePalette } from './biome-manager';
import { terrainSurfaceHeightAt } from './terrain-height';

const GRID_SEGMENTS = 112;
const TERRAIN_RADIUS = 900;
const GRID_DISTRIBUTION_STRENGTH = 3.6;
const RECENTER_DISTANCE = 44;
const ELEVATION_REBUILD_THRESHOLD = 2.5;

function createMaterial(color: pc.Color): pc.StandardMaterial {
    const material = new pc.StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
}

export function terrainBackdropNeedsRebuild(
    lastX: number,
    lastZ: number,
    lastY: number,
    lastAmplitude: number,
    centerX: number,
    centerZ: number,
    groundY: number,
    amplitude: number
): boolean {
    return !Number.isFinite(lastX) ||
        Math.hypot(centerX - lastX, centerZ - lastZ) >= RECENTER_DISTANCE ||
        Math.abs(groundY - lastY) >= ELEVATION_REBUILD_THRESHOLD ||
        Math.abs(amplitude - lastAmplitude) >= 0.12;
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
    private lastX = Number.NaN;
    private lastZ = Number.NaN;
    private lastY = Number.NaN;
    private lastAmplitude = Number.NaN;

    constructor(app: pc.Application, parent: pc.Entity) {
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
        // Rebuilding the full 112x112 horizon mesh for 0.35m height changes
        // caused severe frame spikes on slopes. Rebuild only when the terrain
        // cache has moved, the road elevation has changed materially, or the
        // biome terrain amplitude changed.
        const rebuild = terrainBackdropNeedsRebuild(
            this.lastX,
            this.lastZ,
            this.lastY,
            this.lastAmplitude,
            centerX,
            centerZ,
            groundY,
            palette.terrainAmplitude
        );

        if (rebuild) {
            this.updateGeometry(centerX, centerZ, groundY, palette.terrainAmplitude, world);
            this.root.setPosition(centerX, groundY, centerZ);
            this.lastX = centerX;
            this.lastZ = centerZ;
            this.lastY = groundY;
            this.lastAmplitude = palette.terrainAmplitude;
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
        world: TrackWorld
    ): void {
        const positions: number[] = [];
        const normals: number[] = [];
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
                    projection
                );
                const localY = surfaceY - groundY;

                positions.push(localX, localY, localZ);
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
        this.mesh.setIndices(indices);
        this.mesh.update(pc.PRIMITIVE_TRIANGLES);
    }
}
