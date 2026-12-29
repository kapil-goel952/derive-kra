import type { BiomeDefinition, BiomeId, TrackPieceDefinition } from './types';

const DESERT: readonly TrackPieceDefinition[] = [
    { id: 'desert-canyon-straight', biomeId: 'desert', length: 210, difficulty: 1, weight: 5, curve: 0, exitAngle: 0, sway: 0, roadHalfWidth: 7.8, surface: 'asphalt', scenery: 'canyon' },
    { id: 'desert-dune-sweeper-left', biomeId: 'desert', length: 190, difficulty: 2, weight: 3, curve: -0.28, exitAngle: -0.13, sway: 0.4, roadHalfWidth: 7.6, surface: 'asphalt', scenery: 'dunes' },
    { id: 'desert-sandstone-s-bend', biomeId: 'desert', length: 230, difficulty: 2, weight: 2.5, curve: 0.04, exitAngle: 0.02, sway: -7.2, roadHalfWidth: 7.6, surface: 'asphalt', scenery: 'canyon' },
    { id: 'desert-dry-wash-right', biomeId: 'desert', length: 185, difficulty: 3, weight: 2, curve: 0.42, exitAngle: 0.18, sway: 0, roadHalfWidth: 7.3, surface: 'gravel', scenery: 'dunes' },
    { id: 'desert-rock-arch-bend', biomeId: 'desert', length: 170, difficulty: 4, weight: 1.2, curve: -0.48, exitAngle: -0.25, sway: 0, roadHalfWidth: 7.2, surface: 'asphalt', scenery: 'rock-arch' },
    { id: 'desert-hairpin-left', biomeId: 'desert', length: 205, difficulty: 4, weight: 1.1, curve: -0.9, exitAngle: -0.82, sway: 0, roadHalfWidth: 7.1, surface: 'asphalt', scenery: 'canyon' },
    { id: 'desert-hairpin-right', biomeId: 'desert', length: 205, difficulty: 4, weight: 1.1, curve: 0.9, exitAngle: 0.82, sway: 0, roadHalfWidth: 7.1, surface: 'asphalt', scenery: 'canyon' },
    { id: 'desert-90-left', biomeId: 'desert', length: 185, difficulty: 4, weight: 1.6, curve: -1.35, exitAngle: -1.42, sway: 0, roadHalfWidth: 7, surface: 'asphalt', scenery: 'canyon' },
    { id: 'desert-90-right', biomeId: 'desert', length: 185, difficulty: 4, weight: 1.6, curve: 1.35, exitAngle: 1.42, sway: 0, roadHalfWidth: 7, surface: 'asphalt', scenery: 'canyon' }
];

const SNOW: readonly TrackPieceDefinition[] = [
    { id: 'snow-pine-straight', biomeId: 'snow', length: 220, difficulty: 1, weight: 5, curve: 0, exitAngle: 0, sway: 0, roadHalfWidth: 7.8, surface: 'asphalt', scenery: 'pine-forest' },
    { id: 'snow-frozen-left', biomeId: 'snow', length: 175, difficulty: 3, weight: 2, curve: -0.38, exitAngle: -0.2, sway: 0, roadHalfWidth: 7.3, surface: 'ice', scenery: 'frozen-cliff' },
    { id: 'snow-alpine-s-curve', biomeId: 'snow', length: 230, difficulty: 2, weight: 3, curve: 0.02, exitAngle: 0, sway: 7.6, roadHalfWidth: 7.7, surface: 'asphalt', scenery: 'pine-forest' },
    { id: 'snow-covered-pass', biomeId: 'snow', length: 200, difficulty: 2, weight: 2.5, curve: -0.18, exitAngle: -0.08, sway: 0, roadHalfWidth: 7.7, surface: 'asphalt', scenery: 'alpine-pass' },
    { id: 'snow-downhill-right', biomeId: 'snow', length: 180, difficulty: 4, weight: 1.5, curve: 0.46, exitAngle: 0.24, sway: 0, roadHalfWidth: 7.1, surface: 'gravel', scenery: 'frozen-cliff' },
    { id: 'snow-90-left', biomeId: 'snow', length: 190, difficulty: 4, weight: 1.6, curve: -1.3, exitAngle: -1.4, sway: 0, roadHalfWidth: 7, surface: 'ice', scenery: 'frozen-cliff' },
    { id: 'snow-90-right', biomeId: 'snow', length: 190, difficulty: 4, weight: 1.6, curve: 1.3, exitAngle: 1.4, sway: 0, roadHalfWidth: 7, surface: 'ice', scenery: 'frozen-cliff' }
];

const JUNGLE: readonly TrackPieceDefinition[] = [
    { id: 'jungle-canopy-straight', biomeId: 'jungle', length: 215, difficulty: 1, weight: 5, curve: 0, exitAngle: 0, sway: 0, roadHalfWidth: 7.8, surface: 'asphalt', scenery: 'jungle-canopy' },
    { id: 'jungle-river-bridge', biomeId: 'jungle', length: 190, difficulty: 2, weight: 2.5, curve: 0.12, exitAngle: 0.05, sway: 0, roadHalfWidth: 7.5, surface: 'asphalt', scenery: 'river' },
    { id: 'jungle-vine-sweeper-right', biomeId: 'jungle', length: 185, difficulty: 3, weight: 2.5, curve: 0.38, exitAngle: 0.17, sway: 0, roadHalfWidth: 7.3, surface: 'mud', scenery: 'jungle-canopy' },
    { id: 'jungle-s-bend', biomeId: 'jungle', length: 230, difficulty: 2, weight: 3, curve: -0.02, exitAngle: 0, sway: -7.8, roadHalfWidth: 7.6, surface: 'asphalt', scenery: 'waterfall' },
    { id: 'jungle-waterfall-left', biomeId: 'jungle', length: 175, difficulty: 4, weight: 1.4, curve: -0.45, exitAngle: -0.22, sway: 0, roadHalfWidth: 7.2, surface: 'asphalt', scenery: 'waterfall' },
    { id: 'forest-hairpin-left', biomeId: 'jungle', length: 205, difficulty: 4, weight: 1.2, curve: -0.88, exitAngle: -0.78, sway: 0, roadHalfWidth: 7.1, surface: 'asphalt', scenery: 'jungle-canopy' },
    { id: 'forest-hairpin-right', biomeId: 'jungle', length: 205, difficulty: 4, weight: 1.2, curve: 0.88, exitAngle: 0.78, sway: 0, roadHalfWidth: 7.1, surface: 'asphalt', scenery: 'jungle-canopy' },
    { id: 'forest-90-left', biomeId: 'jungle', length: 190, difficulty: 4, weight: 1.6, curve: -1.35, exitAngle: -1.42, sway: 0, roadHalfWidth: 7, surface: 'mud', scenery: 'jungle-canopy' },
    { id: 'forest-90-right', biomeId: 'jungle', length: 190, difficulty: 4, weight: 1.6, curve: 1.35, exitAngle: 1.42, sway: 0, roadHalfWidth: 7, surface: 'mud', scenery: 'jungle-canopy' }
];

const MOUNTAIN: readonly TrackPieceDefinition[] = [
    { id: 'mountain-cliffside-straight', biomeId: 'mountain', length: 215, difficulty: 1, weight: 4.5, curve: 0.05, exitAngle: 0.02, sway: 0, roadHalfWidth: 7.6, surface: 'asphalt', scenery: 'cliff' },
    { id: 'mountain-cliff-edge-left', biomeId: 'mountain', length: 190, difficulty: 3, weight: 2.5, curve: -0.36, exitAngle: -0.18, sway: 0, roadHalfWidth: 7.2, surface: 'gravel', scenery: 'cliff' },
    { id: 'mountain-switchback-right', biomeId: 'mountain', length: 165, difficulty: 5, weight: 1, curve: 0.58, exitAngle: 0.32, sway: 0, roadHalfWidth: 7, surface: 'gravel', scenery: 'cliff' },
    { id: 'mountain-tunnel-curve', biomeId: 'mountain', length: 205, difficulty: 2, weight: 2.8, curve: 0.18, exitAngle: 0.08, sway: 0, roadHalfWidth: 7.5, surface: 'asphalt', scenery: 'tunnel' },
    { id: 'mountain-viaduct-sweeper', biomeId: 'mountain', length: 225, difficulty: 3, weight: 2.2, curve: -0.32, exitAngle: -0.15, sway: 0, roadHalfWidth: 7.5, surface: 'asphalt', scenery: 'viaduct' },
    { id: 'alpine-hairpin-left', biomeId: 'mountain', length: 195, difficulty: 4, weight: 1.1, curve: -0.9, exitAngle: -0.82, sway: 0, roadHalfWidth: 7.1, surface: 'gravel', scenery: 'cliff' },
    { id: 'alpine-hairpin-right', biomeId: 'mountain', length: 195, difficulty: 4, weight: 1.1, curve: 0.9, exitAngle: 0.82, sway: 0, roadHalfWidth: 7.1, surface: 'gravel', scenery: 'cliff' },
    { id: 'alpine-90-left', biomeId: 'mountain', length: 185, difficulty: 4, weight: 1.6, curve: -1.35, exitAngle: -1.42, sway: 0, roadHalfWidth: 7, surface: 'gravel', scenery: 'cliff' },
    { id: 'alpine-90-right', biomeId: 'mountain', length: 185, difficulty: 4, weight: 1.6, curve: 1.35, exitAngle: 1.42, sway: 0, roadHalfWidth: 7, surface: 'gravel', scenery: 'cliff' }
];

export const BIOMES: Readonly<Record<BiomeId, BiomeDefinition>> = {
    desert: {
        id: 'desert',
        name: 'Desert',
        weather: 'dust',
        regionMinPieces: 8,
        regionMaxPieces: 12,
        palette: {
            skyTop: '#75c5ef',
            skyBottom: '#f2cf9d',
            farTerrain: '#b85b32',
            nearTerrain: '#d87837',
            accent: '#f1b15c',
            road: '#45474a',
            shoulder: '#c98143',
            edge: '#f5ddb2',
            laneMarking: '#eee4ce'
        },
        pieces: DESERT
    },
    snow: {
        id: 'snow',
        name: 'Snow',
        weather: 'snowfall',
        regionMinPieces: 8,
        regionMaxPieces: 11,
        palette: {
            skyTop: '#91c9e8',
            skyBottom: '#e1eff4',
            farTerrain: '#647f98',
            nearTerrain: '#b9d2dc',
            accent: '#f5fbff',
            road: '#48515a',
            shoulder: '#d9e9ed',
            edge: '#f8fcff',
            laneMarking: '#fffdf2'
        },
        pieces: SNOW
    },
    jungle: {
        id: 'jungle',
        name: 'Forest & Grassland',
        weather: 'mist',
        regionMinPieces: 8,
        regionMaxPieces: 12,
        palette: {
            skyTop: '#72a99a',
            skyBottom: '#d1ddad',
            farTerrain: '#315c49',
            nearTerrain: '#527b42',
            accent: '#8eae4d',
            road: '#414b43',
            shoulder: '#587447',
            edge: '#d8d9b8',
            laneMarking: '#e7e6c9'
        },
        pieces: JUNGLE
    },
    mountain: {
        id: 'mountain',
        name: 'Snow & Alpine',
        weather: 'mist',
        regionMinPieces: 8,
        regionMaxPieces: 10,
        palette: {
            skyTop: '#7ab3d5',
            skyBottom: '#dce5e6',
            farTerrain: '#687c83',
            nearTerrain: '#8b8c78',
            accent: '#b6b7a0',
            road: '#3e464c',
            shoulder: '#827d70',
            edge: '#e2dfca',
            laneMarking: '#f1ead4'
        },
        pieces: MOUNTAIN
    }
};

export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[];

export function getBiome(id: BiomeId): BiomeDefinition {
    return BIOMES[id];
}

export function getAllTrackPieces(): readonly TrackPieceDefinition[] {
    return BIOME_IDS.flatMap((id) => BIOMES[id].pieces);
}
