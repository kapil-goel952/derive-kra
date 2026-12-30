import * as pc from 'playcanvas';

import type { TrackWorld } from '../world/track-world';
import type { BiomeId, TrackChunk } from '../world/types';

export interface BiomePalette {
    noiseBiomeId: BiomeId;
    ground: pc.Color;
    road: pc.Color;
    rail: pc.Color;
    accent: pc.Color;
    terrainAmplitude: number;
}

export interface TileMaterials {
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

export function easeBiomeProgress(progress: number): number {
    const t = Math.max(0, Math.min(1, progress));
    return t * t * (3 - 2 * t);
}

function paletteFor(id: BiomeId): BiomePalette {
    if (id === 'desert') {
        return {
            noiseBiomeId: id,
            ground: color('#c78a4c'),
            road: color('#393b3e'),
            rail: color('#d7a66c'),
            accent: color('#e8b76f'),
            terrainAmplitude: 9
        };
    }
    if (id === 'jungle') {
        return {
            noiseBiomeId: id,
            ground: color('#477447'),
            road: color('#343b35'),
            rail: color('#a7b47b'),
            accent: color('#7eaa55'),
            terrainAmplitude: 6
        };
    }
    return {
        noiseBiomeId: id,
        ground: color('#dceaf0'),
        road: color('#3f4c55'),
        rail: color('#e9f4f7'),
        accent: color('#9fd5e5'),
        terrainAmplitude: id === 'mountain' ? 8 : 7
    };
}

export class BiomeManager {
    getPalette(world: TrackWorld, chunk: TrackChunk): BiomePalette {
        return this.getPaletteAt(world, (chunk.startDistance + chunk.endDistance) * 0.5);
    }

    getPaletteAt(world: TrackWorld, distance: number): BiomePalette {
        const blend = world.biomeAt(distance);
        const current = paletteFor(blend.current.id);
        if (!blend.previous || blend.progress >= 1) return current;

        const previous = paletteFor(blend.previous.id);
        const progress = easeBiomeProgress(blend.progress);
        return {
            noiseBiomeId: progress < 0.5 ? previous.noiseBiomeId : current.noiseBiomeId,
            ground: mix(previous.ground, current.ground, progress),
            road: mix(previous.road, current.road, progress),
            rail: mix(previous.rail, current.rail, progress),
            accent: mix(previous.accent, current.accent, progress),
            terrainAmplitude: previous.terrainAmplitude +
                (current.terrainAmplitude - previous.terrainAmplitude) * progress
        };
    }

    apply(materials: TileMaterials, world: TrackWorld, chunk: TrackChunk): void {
        const palette = this.getPalette(world, chunk);
        materials.road.diffuse.copy(palette.road);
        materials.rail.diffuse.copy(palette.rail);
        materials.road.update();
        materials.rail.update();
    }

    getName(world: TrackWorld, distance: number): string {
        return world.biomeAt(distance).current.name;
    }
}
