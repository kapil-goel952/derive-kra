import * as pc from 'playcanvas';

import type { PathSample, TrackChunk } from '../world/types';

import { terrainHeightAt } from './terrain-height';
import type { TileMaterials } from './biome-manager';

type PropKind =
    | 'pine'
    | 'deciduous'
    | 'boulder'
    | 'cactus'
    | 'mesa'
    | 'snow-pine'
    | 'snow-rock'
    | 'chevron-left'
    | 'chevron-right';

export interface TrackTile {
    readonly root: pc.Entity;
    readonly roadMesh: pc.Mesh;
    readonly terrainMesh: pc.Mesh;
    readonly railMesh: pc.Mesh;
    readonly materials: TileMaterials;
    readonly props: { entity: pc.Entity; kind: PropKind }[];
    chunkIndex: number;
}

const MAX_TILES = 18;
const MAX_PROPS_PER_TILE = 12;
const TERRAIN_HALF_WIDTH = 150;
const TERRAIN_SEGMENTS = 18;

function createMaterial(diffuse: pc.Color): pc.StandardMaterial {
    const material = new pc.StandardMaterial();
    material.diffuse = diffuse;
    material.update();
    return material;
}

function createMesh(device: pc.GraphicsDevice): pc.Mesh {
    const mesh = new pc.Mesh(device);
    mesh.setPositions([0, 0, 0, 1, 0, 0, 0, 0, 1]);
    mesh.setNormals([0, 1, 0, 0, 1, 0, 0, 1, 0]);
    mesh.setIndices([0, 1, 2]);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    return mesh;
}

function writeMesh(mesh: pc.Mesh, positions: number[], normals: number[], indices: number[]): void {
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
}

function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function height(point: PathSample): number {
    return point.y ?? 0;
}

function bank(point: PathSample): number {
    return point.bank ?? 0;
}

export class TilePool {
    private readonly app: pc.Application;
    private readonly parent: pc.Entity;
    private readonly capacity: number;
    private readonly freeTiles: TrackTile[] = [];
    private readonly freeProps = new Map<PropKind, pc.Entity[]>();
    private readonly propMaterials = new Map<string, pc.StandardMaterial>();
    private readonly activeTiles = new Set<TrackTile>();

    constructor(app: pc.Application, parent: pc.Entity, capacity = MAX_TILES) {
        this.app = app;
        this.parent = parent;
        this.capacity = capacity;
    }

    acquire(chunk: TrackChunk): TrackTile {
        const tile = this.freeTiles.pop() ?? this.createTile();
        tile.chunkIndex = chunk.index;
        tile.root.enabled = true;
        this.activeTiles.add(tile);
        this.updateGeometry(tile, chunk);
        this.assignProps(tile, chunk);
        return tile;
    }

    release(tile: TrackTile): void {
        for (const prop of tile.props.splice(0)) {
            prop.entity.enabled = false;
            const pool = this.freeProps.get(prop.kind) ?? [];
            pool.push(prop.entity);
            this.freeProps.set(prop.kind, pool);
        }
        tile.root.enabled = false;
        tile.chunkIndex = -1;
        this.activeTiles.delete(tile);
        if (this.freeTiles.length < this.capacity) this.freeTiles.push(tile);
    }

    updatePalette(tile: TrackTile, palette: { ground: pc.Color; road: pc.Color; rail: pc.Color }): void {
        tile.materials.ground.diffuse.copy(palette.ground);
        tile.materials.road.diffuse.copy(palette.road);
        tile.materials.rail.diffuse.copy(palette.rail);
        tile.materials.ground.update();
        tile.materials.road.update();
        tile.materials.rail.update();
    }

    private createTile(): TrackTile {
        const root = new pc.Entity('PooledTrackTile');
        const materials: TileMaterials = {
            ground: createMaterial(new pc.Color(0.25, 0.34, 0.22)),
            road: createMaterial(new pc.Color(0.16, 0.17, 0.19)),
            rail: createMaterial(new pc.Color(0.7, 0.7, 0.7))
        };
        const roadMesh = createMesh(this.app.graphicsDevice);
        const terrainMesh = createMesh(this.app.graphicsDevice);
        const railMesh = createMesh(this.app.graphicsDevice);

        const terrain = new pc.Entity('BiomeTerrain');
        terrain.addComponent('render', {
            meshInstances: [new pc.MeshInstance(terrainMesh, materials.ground)]
        });
        root.addChild(terrain);

        const road = new pc.Entity('RoadSurface');
        road.addComponent('render', {
            meshInstances: [new pc.MeshInstance(roadMesh, materials.road)]
        });
        root.addChild(road);

        const rails = new pc.Entity('RoadGuardrails');
        rails.addComponent('render', {
            meshInstances: [new pc.MeshInstance(railMesh, materials.rail)]
        });
        root.addChild(rails);

        this.parent.addChild(root);
        root.enabled = false;

        return {
            root,
            roadMesh,
            terrainMesh,
            railMesh,
            materials,
            props: [],
            chunkIndex: -1
        };
    }

    private updateGeometry(tile: TrackTile, chunk: TrackChunk): void {
        const points = chunk.points;
        const roadPositions: number[] = [];
        const roadNormals: number[] = [];
        const terrainPositions: number[] = [];
        const terrainNormals: number[] = [];
        const railPositions: number[] = [];
        const railNormals: number[] = [];
        const roadIndices: number[] = [];
        const terrainIndices: number[] = [];
        const railIndices: number[] = [];
        const halfWidth = chunk.roadHalfWidth;

        for (let index = 0; index < points.length; index += 1) {
            const point = points[index];
            const rightX = Math.cos(point.heading);
            const rightZ = -Math.sin(point.heading);
            const localBank = bank(point);
            const centerY = height(point);

            for (const side of [-1, 1] as const) {
                const offsetX = rightX * halfWidth * side;
                const offsetZ = rightZ * halfWidth * side;
                const edgeY = centerY + Math.sin(localBank) * halfWidth * side;
                roadPositions.push(point.x + offsetX, edgeY, point.z + offsetZ);
                roadNormals.push(
                    -Math.sin(point.pitch ?? 0) * Math.sin(point.heading),
                    Math.cos(point.pitch ?? 0),
                    -Math.sin(point.pitch ?? 0) * Math.cos(point.heading)
                );

            }

            const terrainAmplitude = chunk.biomeId === 'desert' ? 9
                : chunk.biomeId === 'jungle' ? 6 : chunk.biomeId === 'mountain' ? 8 : 7;
            for (let section = 0; section <= TERRAIN_SEGMENTS; section += 1) {
                const offset = ((section / TERRAIN_SEGMENTS) * 2 - 1) * TERRAIN_HALF_WIDTH;
                const blend = Math.max(0, Math.min(1, (Math.abs(offset) - halfWidth - 3) / 18));
                const worldX = point.x + rightX * offset;
                const worldZ = point.z + rightZ * offset;
                const bankBlend = Math.max(
                    0,
                    Math.min(1, (halfWidth + 18 - Math.abs(offset)) / 18)
                );
                const bankHeight = Math.sin(localBank) * offset * bankBlend;
                const rollingHeight = terrainHeightAt(worldX, worldZ, terrainAmplitude) * blend;
                terrainPositions.push(
                    worldX,
                    centerY + bankHeight - 0.15 + rollingHeight,
                    worldZ
                );
                terrainNormals.push(0, 1, 0);
            }

            const railOffset = halfWidth + 0.35;
            for (const side of [-1, 1] as const) {
                const x = point.x + rightX * railOffset * side;
                const z = point.z + rightZ * railOffset * side;
                const y = centerY + Math.sin(localBank) * railOffset * side;
                railPositions.push(
                    x, y, z,
                    x, y + 0.62, z
                );
                railNormals.push(0, 0, 1, 0, 0, 1);
            }

            if (index === 0) continue;
            const previous = index - 1;
            const roadBase = index * 2;
            roadIndices.push(
                (previous * 2), roadBase, (previous * 2) + 1,
                (previous * 2) + 1, roadBase, roadBase + 1
            );
            const previousTerrainBase = previous * (TERRAIN_SEGMENTS + 1);
            const terrainBase = index * (TERRAIN_SEGMENTS + 1);
            for (let section = 0; section < TERRAIN_SEGMENTS; section += 1) {
                const before = previousTerrainBase + section;
                const current = terrainBase + section;
                terrainIndices.push(
                    before, current, before + 1,
                    before + 1, current, current + 1
                );
            }

            const railBase = index * 4;
            const previousRail = previous * 4;
            railIndices.push(
                previousRail, railBase, previousRail + 1,
                previousRail + 1, railBase, railBase + 1,
                previousRail + 2, previousRail + 3, railBase + 2,
                previousRail + 3, railBase + 3, railBase + 2
            );
        }

        writeMesh(tile.roadMesh, roadPositions, roadNormals, roadIndices);
        writeMesh(tile.terrainMesh, terrainPositions, terrainNormals, terrainIndices);
        writeMesh(tile.railMesh, railPositions, railNormals, railIndices);
    }

    private assignProps(tile: TrackTile, chunk: TrackChunk): void {
        for (const prop of tile.props.splice(0)) {
            prop.entity.enabled = false;
            const pool = this.freeProps.get(prop.kind) ?? [];
            pool.push(prop.entity);
            this.freeProps.set(prop.kind, pool);
        }

        const random = seeded(chunk.seed);
        const kinds: readonly PropKind[] = chunk.biomeId === 'desert'
            ? ['cactus', 'boulder', 'mesa']
            : chunk.biomeId === 'jungle'
                ? ['pine', 'deciduous', 'boulder']
                : ['snow-pine', 'snow-rock'];

        const count = MAX_PROPS_PER_TILE;
        const minimumOffset = chunk.roadHalfWidth + 18;
        const maximumOffset = TERRAIN_HALF_WIDTH - 12;
        const terrainAmplitude = chunk.biomeId === 'desert' ? 9
            : chunk.biomeId === 'jungle' ? 6 : chunk.biomeId === 'mountain' ? 8 : 7;
        for (let index = 0; index < count; index += 1) {
            const pointIndex = Math.min(
                chunk.points.length - 1,
                Math.max(0, Math.floor(((index + 0.5) / count) * (chunk.points.length - 1)))
            );
            const point = chunk.points[pointIndex];
            const side: -1 | 1 = index % 2 === 0 ? -1 : 1;
            const offset = minimumOffset + Math.pow(random(), 0.78) *
                (maximumOffset - minimumOffset);
            const selectedKind = kinds[Math.floor(random() * kinds.length)];
            const entity = this.acquireProp(selectedKind);
            const rightX = Math.cos(point.heading);
            const rightZ = -Math.sin(point.heading);
            const propKind = selectedKind;
            const scale = propKind === 'pine' || propKind === 'snow-pine' ||
                propKind === 'deciduous'
                ? 1.25 + random() * 0.9
                : propKind === 'boulder' || propKind === 'snow-rock'
                    ? 1.35 + random() * 1.15
                    : 1.05 + random() * 0.8;
            const lateralOffset = offset * side;
            const terrainBlend = Math.max(
                0,
                Math.min(1, (Math.abs(offset) - chunk.roadHalfWidth - 3) / 18)
            );
            const propX = point.x + rightX * lateralOffset;
            const propZ = point.z + rightZ * lateralOffset;
            const terrainHeight = terrainHeightAt(propX, propZ, terrainAmplitude) * terrainBlend;
            entity.setLocalScale(scale, scale, scale);
            const bankBlend = Math.max(
                0,
                Math.min(1, (chunk.roadHalfWidth + 18 - Math.abs(offset)) / 18)
            );
            entity.setPosition(
                propX,
                height(point) + Math.sin(bank(point)) * lateralOffset * bankBlend -
                    0.15 + terrainHeight,
                propZ
            );
            entity.setLocalEulerAngles(0, random() * 360, 0);
            entity.enabled = true;
            tile.props.push({ entity, kind: propKind });
        }

        if (Math.abs(chunk.turnAngle ?? 0) >= 1.05) {
            const warningKind: PropKind = (chunk.turnAngle ?? 0) < 0
                ? 'chevron-left'
                : 'chevron-right';
            const warningSide: -1 | 1 = warningKind === 'chevron-left' ? 1 : -1;
            for (const sampleIndex of [1, 3, 5]) {
                const point = chunk.points[sampleIndex];
                if (!point) continue;
                const offset = chunk.roadHalfWidth + 12;
                const entity = this.acquireProp(warningKind);
                const rightX = Math.cos(point.heading);
                const rightZ = -Math.sin(point.heading);
                const lateralOffset = offset * warningSide;
                entity.setLocalScale(1.15, 1.15, 1.15);
                entity.setPosition(
                    point.x + rightX * lateralOffset,
                    height(point) + Math.sin(bank(point)) * lateralOffset *
                        Math.max(0, Math.min(1, (chunk.roadHalfWidth + 18 - offset) / 18)) - 0.15,
                    point.z + rightZ * lateralOffset
                );
                entity.setEulerAngles(0, point.heading * pc.math.RAD_TO_DEG, 0);
                entity.enabled = true;
                tile.props.push({ entity, kind: warningKind });
            }
        }
    }


    private acquireProp(kind: PropKind): pc.Entity {
        const pool = this.freeProps.get(kind);
        const entity = pool?.pop() ?? this.createProp(kind);
        entity.enabled = true;
        return entity;
    }

    private getPropMaterial(key: string, hexColor: string): pc.StandardMaterial {
        let material = this.propMaterials.get(key);
        if (material) return material;

        const hex = hexColor.replace('#', '');
        material = createMaterial(new pc.Color(
            Number.parseInt(hex.slice(0, 2), 16) / 255,
            Number.parseInt(hex.slice(2, 4), 16) / 255,
            Number.parseInt(hex.slice(4, 6), 16) / 255
        ));
        this.propMaterials.set(key, material);
        return material;
    }

    private addPropPart(
        parent: pc.Entity,
        name: string,
        type: 'box' | 'cone' | 'cylinder' | 'sphere',
        position: pc.Vec3,
        scale: pc.Vec3,
        material: pc.StandardMaterial,
        rotation?: pc.Vec3
    ): void {
        const part = new pc.Entity(name);
        part.addComponent('model', { type });
        part.setLocalPosition(position);
        part.setLocalScale(scale);
        if (rotation) part.setLocalEulerAngles(rotation);
        part.model!.material = material;
        parent.addChild(part);
    }

    private createProp(kind: PropKind): pc.Entity {
        const entity = new pc.Entity('PooledEnvironmentProp');
        const colors: Record<PropKind, string> = {
            pine: '#2c6840',
            deciduous: '#5b9146',
            boulder: '#77756e',
            cactus: '#3d7845',
            mesa: '#a94e2e',
            'snow-pine': '#d9edf0',
            'snow-rock': '#e8f1f4',
            'chevron-left': '#d94337',
            'chevron-right': '#d94337'
        };
        const foliage = this.getPropMaterial(kind, colors[kind]);
        const bark = this.getPropMaterial('tree-bark', '#6c4a32');

        if (kind === 'chevron-left' || kind === 'chevron-right') {
            const signWhite = this.getPropMaterial('chevron-white', '#fff8e8');
            const signPole = this.getPropMaterial('chevron-pole', '#45484a');
            this.addPropPart(
                entity, 'WarningPost', 'cylinder',
                new pc.Vec3(0, 0.95, 0), new pc.Vec3(0.12, 1.9, 0.12), signPole
            );
            this.addPropPart(
                entity, 'RedWarningBoard', 'box',
                new pc.Vec3(0, 2.05, 0), new pc.Vec3(1.75, 0.92, 0.16), foliage
            );
            const slash = kind === 'chevron-left' ? -32 : 32;
            for (const x of [-0.48, 0, 0.48]) {
                this.addPropPart(
                    entity, 'WhiteChevronStripe', 'box',
                    new pc.Vec3(x, 2.05, 0.1),
                    new pc.Vec3(0.13, 0.74, 0.08),
                    signWhite,
                    new pc.Vec3(0, 0, slash)
                );
            }
        } else if (kind === 'pine' || kind === 'snow-pine') {
            this.addPropPart(
                entity, 'TreeTrunk', 'cylinder',
                new pc.Vec3(0, 0.8, 0), new pc.Vec3(0.25, 1.6, 0.25), bark
            );
            this.addPropPart(
                entity, 'LowerPineCanopy', 'cone',
                new pc.Vec3(0, 1.65, 0), new pc.Vec3(1.45, 1.7, 1.45), foliage
            );
            this.addPropPart(
                entity, 'UpperPineCanopy', 'cone',
                new pc.Vec3(0, 2.45, 0), new pc.Vec3(1.02, 1.35, 1.02), foliage
            );
        } else if (kind === 'deciduous') {
            this.addPropPart(
                entity, 'TreeTrunk', 'cylinder',
                new pc.Vec3(0, 0.85, 0), new pc.Vec3(0.28, 1.7, 0.28), bark
            );
            this.addPropPart(
                entity, 'LeafCanopy', 'sphere',
                new pc.Vec3(0, 2.15, 0), new pc.Vec3(1.55, 1.65, 1.55), foliage
            );
        } else if (kind === 'cactus') {
            this.addPropPart(
                entity, 'CactusStem', 'cylinder',
                new pc.Vec3(0, 1.05, 0), new pc.Vec3(0.34, 2.1, 0.34), foliage
            );
            this.addPropPart(
                entity, 'CactusLeftArm', 'box',
                new pc.Vec3(-0.42, 1.1, 0), new pc.Vec3(0.2, 0.9, 0.2), foliage
            );
            this.addPropPart(
                entity, 'CactusLeftBend', 'box',
                new pc.Vec3(-0.27, 1.45, 0), new pc.Vec3(0.52, 0.18, 0.2), foliage
            );
            this.addPropPart(
                entity, 'CactusRightArm', 'box',
                new pc.Vec3(0.44, 1.55, 0), new pc.Vec3(0.2, 0.85, 0.2), foliage
            );
            this.addPropPart(
                entity, 'CactusRightBend', 'box',
                new pc.Vec3(0.29, 1.9, 0), new pc.Vec3(0.52, 0.18, 0.2), foliage
            );
        } else if (kind === 'mesa') {
            this.addPropPart(
                entity, 'MesaBase', 'box',
                new pc.Vec3(0, 1, 0), new pc.Vec3(2.4, 2, 2.4), foliage
            );
            this.addPropPart(
                entity, 'MesaTop', 'box',
                new pc.Vec3(0, 2.15, 0), new pc.Vec3(3, 0.3, 2.8), foliage
            );
        } else {
            this.addPropPart(
                entity, 'LowPolyRock', 'sphere',
                new pc.Vec3(0, 0.55, 0), new pc.Vec3(1.3, 1.05, 1.45), foliage
            );
        }

        (entity as pc.Entity & { __propKind?: PropKind }).__propKind = kind;
        this.parent.addChild(entity);
        entity.enabled = false;
        return entity;
    }
}
