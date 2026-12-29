import * as pc from 'playcanvas';
import type { TrackChunk, PathSample } from '../world/types';
import type { TileMaterials } from './biome-manager';

type PropKind = 'pine' | 'deciduous' | 'boulder' | 'cactus' | 'mesa' | 'snow-pine' | 'snow-rock';

export interface TrackTile {
    readonly root: pc.Entity;
    readonly roadMesh: pc.Mesh;
    readonly terrainMesh: pc.Mesh;
    readonly railMesh: pc.Mesh;
    readonly materials: TileMaterials;
    readonly props: Array<{ entity: pc.Entity; kind: PropKind }>;
    chunkIndex: number;
}

const MAX_TILES = 18;
const MAX_PROPS_PER_TILE = 8;
const TERRAIN_HALF_WIDTH = 76;
const TERRAIN_SEGMENTS = 8;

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

function kindHeight(kind: PropKind): number {
    if (kind === 'pine' || kind === 'snow-pine') return 2.6;
    if (kind === 'deciduous' || kind === 'cactus') return 1.5;
    if (kind === 'mesa') return 1.8;
    return 0.65;
}

export class TilePool {
    private readonly app: pc.Application;
    private readonly parent: pc.Entity;
    private readonly capacity: number;
    private readonly freeTiles: TrackTile[] = [];
    private readonly freeProps = new Map<PropKind, pc.Entity[]>();
    private readonly propMaterials = new Map<PropKind, pc.StandardMaterial>();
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

            const terrainAmplitude = chunk.biomeId === 'desert' ? 3.2
                : chunk.biomeId === 'jungle' ? 1.35 : 2.1;
            for (let section = 0; section <= TERRAIN_SEGMENTS; section += 1) {
                const offset = ((section / TERRAIN_SEGMENTS) * 2 - 1) * TERRAIN_HALF_WIDTH;
                const blend = Math.max(0, Math.min(1, (Math.abs(offset) - halfWidth - 3) / 18));
                const wave = Math.sin(point.x * 0.035 + point.z * 0.018 + offset * 0.09) *
                    Math.cos(point.z * 0.025 - offset * 0.12);
                const terrainHeight = wave * terrainAmplitude * blend;
                terrainPositions.push(
                    point.x + rightX * offset,
                    centerY + Math.sin(localBank) * offset - 0.15 + terrainHeight,
                    point.z + rightZ * offset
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

        const count = Math.min(MAX_PROPS_PER_TILE, Math.max(4, Math.floor(chunk.points.length / 2)));
        for (let index = 0; index < count; index += 1) {
            const pointIndex = Math.min(
                chunk.points.length - 1,
                Math.max(0, Math.floor(((index + 0.5) / count) * (chunk.points.length - 1)))
            );
            const point = chunk.points[pointIndex];
            const side: -1 | 1 = index % 2 === 0 ? -1 : 1;
            const offset = chunk.roadHalfWidth + 9 + random() * 17;
            const entity = this.acquireProp(kinds[Math.floor(random() * kinds.length)]);
            const rightX = Math.cos(point.heading);
            const rightZ = -Math.sin(point.heading);
            const scale = 0.75 + random() * 0.9;
            const propKind = this.getPropKind(entity, kinds);
            const propHeight = kindHeight(propKind);
            const lateralOffset = offset * side;
            const terrainAmplitude = chunk.biomeId === 'desert' ? 3.2
                : chunk.biomeId === 'jungle' ? 1.35 : 2.1;
            const terrainBlend = Math.max(0, Math.min(1, (Math.abs(offset) - chunk.roadHalfWidth - 3) / 18));
            const wave = Math.sin(point.x * 0.035 + point.z * 0.018 + lateralOffset * 0.09) *
                Math.cos(point.z * 0.025 - lateralOffset * 0.12);
            const terrainHeight = wave * terrainAmplitude * terrainBlend;
            entity.setLocalScale(scale, scale, scale);
            entity.setPosition(
                point.x + rightX * lateralOffset,
                height(point) + Math.sin(bank(point)) * lateralOffset - 0.15 +
                    terrainHeight + propHeight * scale,
                point.z + rightZ * lateralOffset
            );
            entity.setLocalEulerAngles(0, random() * 360, 0);
            entity.enabled = true;
            tile.props.push({ entity, kind: propKind });
        }
    }

    private getPropKind(entity: pc.Entity, fallback: readonly PropKind[]): PropKind {
        const kind = (entity as pc.Entity & { __propKind?: PropKind }).__propKind;
        return kind ?? fallback[0];
    }

    private acquireProp(kind: PropKind): pc.Entity {
        const pool = this.freeProps.get(kind);
        const entity = pool?.pop() ?? this.createProp(kind);
        entity.enabled = true;
        return entity;
    }

    private createProp(kind: PropKind): pc.Entity {
        const entity = new pc.Entity('PooledEnvironmentProp');
        const type = kind === 'pine' || kind === 'snow-pine' || kind === 'cactus'
            ? 'cone'
            : kind === 'deciduous' || kind === 'boulder' || kind === 'snow-rock'
                ? 'sphere'
                : 'box';
        entity.addComponent('model', { type });
        const colors: Record<PropKind, string> = {
            pine: '#285b39',
            deciduous: '#4f8a43',
            boulder: '#77756e',
            cactus: '#3d7845',
            mesa: '#a94e2e',
            'snow-pine': '#d9edf0',
            'snow-rock': '#e8f1f4'
        };
        let material = this.propMaterials.get(kind);
        if (!material) {
            const hex = colors[kind].slice(1);
            material = createMaterial(new pc.Color(
                Number.parseInt(hex.slice(0, 2), 16) / 255,
                Number.parseInt(hex.slice(2, 4), 16) / 255,
                Number.parseInt(hex.slice(4, 6), 16) / 255
            ));
            this.propMaterials.set(kind, material);
        }
        entity.model!.material = material;
        (entity as pc.Entity & { __propKind?: PropKind }).__propKind = kind;
        this.parent.addChild(entity);
        entity.enabled = false;
        return entity;
    }
}
