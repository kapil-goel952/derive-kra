import * as pc from 'playcanvas';
import { BIOMES } from '../world/biomes';
import type { TrackWorld } from '../world/track-world';
import type { BiomeId, TrackChunk } from '../world/types';

export interface BiomePalette {
    ground: pc.Color;
    road: pc.Color;
    rail: pc.Color;
    accent: pc.Color;
}

export interface TileMaterials {
    ground: pc.StandardMaterial;
    road: pc.StandardMaterial;
    rail: pc.StandardMaterial;
}

function color(hex: string): pc.Color {
    const value = hex.replace('#', '');
    return new pc.Color(
        Number.parseInt(value.slice(0, 2), 16) / 255,
        Number.parseInt(value.slice(2, 4), 16) / 255,
        Number.parseInt(value.slice(4, 6), 16) / 255
    );
}

function mix(from: pc.Color, to: pc.Color, amount: number): pc.Color {
    const t = Math.max(0, Math.min(1, amount));
    return new pc.Color(
        from.r + (to.r - from.r) * t,
        from.g + (to.g - from.g) * t,
        from.b + (to.b - from.b) * t
    );
}

function paletteFor(id: BiomeId): BiomePalette {
    const biome = BIOMES[id];
    if (id === 'desert') {
        return {
            ground: color('#c78a4c'),
            road: color('#393b3e'),
            rail: color('#d7a66c'),
            accent: color('#e8b76f')
        };
    }
    if (id === 'jungle') {
        return {
            ground: color('#477447'),
            road: color('#343b35'),
            rail: color('#a7b47b'),
            accent: color('#7eaa55')
        };
    }
    return {
        ground: color(id === 'snow' ? '#dceaf0' : '#9aabb0'),
        road: color('#3f4c55'),
        rail: color('#e9f4f7'),
        accent: color('#9fd5e5')
    };
}

export class BiomeManager {
    getPalette(world: TrackWorld, chunk: TrackChunk): BiomePalette {
        const blend = world.biomeAt((chunk.startDistance + chunk.endDistance) * 0.5);
        const current = paletteFor(blend.current.id);
        if (!blend.previous || blend.progress >= 1) return current;

        const previous = paletteFor(blend.previous.id);
        return {
            ground: mix(previous.ground, current.ground, blend.progress),
            road: mix(previous.road, current.road, blend.progress),
            rail: mix(previous.rail, current.rail, blend.progress),
            accent: mix(previous.accent, current.accent, blend.progress)
        };
    }

    apply(materials: TileMaterials, world: TrackWorld, chunk: TrackChunk): void {
        const palette = this.getPalette(world, chunk);
        materials.ground.diffuse.copy(palette.ground);
        materials.road.diffuse.copy(palette.road);
        materials.rail.diffuse.copy(palette.rail);
        materials.ground.update();
        materials.road.update();
        materials.rail.update();
    }

    getName(world: TrackWorld, distance: number): string {
        return world.biomeAt(distance).current.name;
    }
}
