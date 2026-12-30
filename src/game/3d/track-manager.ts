import type * as pc from 'playcanvas';

import { TrackWorld } from '../world/track-world';
import type { PathSample, TrackProjection } from '../world/types';
import { createProceduralNoiseTextures } from '../rendering/noise-textures.ts';

import { BiomeManager } from './biome-manager';
import { TerrainBackdrop } from './terrain-backdrop';
import { TilePool } from './tile-pool';
import type { TrackTile } from './tile-pool';

export class TrackManager {
    private readonly world: TrackWorld;
    private readonly biomeManager = new BiomeManager();
    private readonly tilePool: TilePool;
    private readonly terrainBackdrop: TerrainBackdrop;
    private readonly activeTiles = new Map<number, TrackTile>();

    constructor(app: pc.Application, parent: pc.Entity, seed: number) {
        this.world = new TrackWorld(seed);
        // Generate GPU noise once per game instance and share it with every pooled surface.
        const noiseTextures = createProceduralNoiseTextures(app.graphicsDevice);
        this.tilePool = new TilePool(app, parent, noiseTextures);
        this.terrainBackdrop = new TerrainBackdrop(app, parent, noiseTextures);
        this.update(0, 0, 0, 0);
    }

    update(
        playerDistance: number,
        playerX = 0,
        playerZ = 0,
        groundY = 0
    ): void {
        this.world.update(playerDistance);
        const backdropPalette = this.biomeManager.getPaletteAt(this.world, playerDistance);
        this.terrainBackdrop.update(playerX, playerZ, groundY, backdropPalette, this.world);
        const activeIndices = new Set<number>();

        for (const chunk of this.world.chunks) {
            activeIndices.add(chunk.index);
            let tile = this.activeTiles.get(chunk.index);
            if (!tile) {
                tile = this.tilePool.acquire(chunk);
                this.activeTiles.set(chunk.index, tile);
                const palette = this.biomeManager.getPalette(this.world, chunk);
                this.tilePool.updatePalette(tile, palette);
            }
        }

        for (const [index, tile] of this.activeTiles) {
            if (activeIndices.has(index)) continue;
            this.tilePool.release(tile);
            this.activeTiles.delete(index);
        }
    }

    sampleAt(distance: number): PathSample | null {
        return this.world.sampleAt(distance);
    }

    projectPosition(x: number, z: number, preferredDistance?: number): TrackProjection | null {
        return this.world.projectPosition(x, z, preferredDistance);
    }

    getBiomeName(distance: number): string {
        return this.biomeManager.getName(this.world, distance);
    }

    reset(seed: number): void {
        this.world.reset(seed);
        for (const tile of this.activeTiles.values()) this.tilePool.release(tile);
        this.activeTiles.clear();
        this.update(0, 0, 0, 0);
    }
}
