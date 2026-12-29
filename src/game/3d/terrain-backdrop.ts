import * as pc from 'playcanvas';

import type { TrackWorld } from '../world/track-world';

import type { BiomePalette } from './biome-manager';
import { terrainHeightAt } from './terrain-height';

const GRID_SEGMENTS = 32;
const TERRAIN_RADIUS = 900;
const RECENTER_DISTANCE = 72;

function createMaterial(color: pc.Color): pc.StandardMaterial {
    const material = new pc.StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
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
        this.updateGeometry(0, 0, 7);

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
        const recenter =
            !Number.isFinite(this.lastX) ||
            Math.hypot(centerX - this.lastX, centerZ - this.lastZ) >= RECENTER_DISTANCE ||
            Math.abs(groundY - this.lastY) >= 3 ||
            Math.abs(palette.terrainAmplitude - this.lastAmplitude) >= 0.2;

        if (recenter) {
            this.updateGeometry(centerX, centerZ, groundY, palette.terrainAmplitude, world);
            this.root.setPosition(centerX, groundY - 0.15, centerZ);
            this.lastX = centerX;
            this.lastZ = centerZ;
            this.lastY = groundY;
            this.lastAmplitude = palette.terrainAmplitude;
        } else if (
            Math.abs(groundY - this.lastY) > 0.01
        ) {
            this.root.setPosition(this.lastX, groundY - 0.15, this.lastZ);
            this.lastY = groundY;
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
        const indices: number[] = [];
        const spacing = (TERRAIN_RADIUS * 2) / GRID_SEGMENTS;

        for (let row = 0; row <= GRID_SEGMENTS; row += 1) {
            const localZ = -TERRAIN_RADIUS + row * spacing;
            for (let column = 0; column <= GRID_SEGMENTS; column += 1) {
                const localX = -TERRAIN_RADIUS + column * spacing;
                const worldX = centerX + localX;
                const worldZ = centerZ + localZ;
                const projection = world.projectPosition(worldX, worldZ);
                const roadHeight = projection?.y ?? groundY;
                const lateralDistance = Math.abs(projection?.lateralOffset ?? TERRAIN_RADIUS);
                const roadHalfWidth = projection?.roadHalfWidth ?? 0;
                const terrainBlend = Math.max(
                    0,
                    Math.min(1, (lateralDistance - roadHalfWidth - 3) / 18)
                );
                const heightAt = (x: number, z: number): number => {
                    const nearby = world.projectPosition(x, z);
                    const nearbyHeight = nearby?.y ?? groundY;
                    const nearbyOffset = Math.abs(nearby?.lateralOffset ?? TERRAIN_RADIUS);
                    const nearbyWidth = nearby?.roadHalfWidth ?? 0;
                    const blend = Math.max(
                        0,
                        Math.min(1, (nearbyOffset - nearbyWidth - 3) / 18)
                    );
                    return nearbyHeight + terrainHeightAt(x, z, amplitude) * blend - groundY;
                };
                const y = roadHeight - groundY +
                    terrainHeightAt(worldX, worldZ, amplitude) * terrainBlend;
                const slopeX = (heightAt(worldX + 1, worldZ) - heightAt(worldX - 1, worldZ)) / 2;
                const slopeZ = (heightAt(worldX, worldZ + 1) - heightAt(worldX, worldZ - 1)) / 2;
                const normal = new pc.Vec3(-slopeX, 1, -slopeZ).normalize();

                positions.push(localX, y, localZ);
                normals.push(normal.x, normal.y, normal.z);
            }
        }

        const stride = GRID_SEGMENTS + 1;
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
