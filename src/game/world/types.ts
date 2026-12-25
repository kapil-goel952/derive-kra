export type BiomeId = 'desert' | 'snow' | 'jungle' | 'mountain';

export type SurfaceType = 'asphalt' | 'gravel' | 'ice' | 'mud';

export type SceneryStyle =
    | 'canyon'
    | 'dunes'
    | 'rock-arch'
    | 'pine-forest'
    | 'frozen-cliff'
    | 'alpine-pass'
    | 'jungle-canopy'
    | 'river'
    | 'waterfall'
    | 'cliff'
    | 'tunnel'
    | 'viaduct';

export interface BiomePalette {
    skyTop: string;
    skyBottom: string;
    farTerrain: string;
    nearTerrain: string;
    accent: string;
    road: string;
    shoulder: string;
    edge: string;
    laneMarking: string;
}

export interface TrackPieceDefinition {
    readonly id: string;
    readonly biomeId: BiomeId;
    readonly length: number;
    readonly difficulty: number;
    readonly weight: number;
    /** End displacement as a fraction of the road half-width. */
    readonly curve: number;
    /** Exit tangent relative to the piece's entry tangent, in radians. */
    readonly exitAngle: number;
    /** Lateral mid-piece sway in world units, used for S-shaped pieces. */
    readonly sway: number;
    readonly roadHalfWidth: number;
    readonly surface: SurfaceType;
    readonly scenery: SceneryStyle;
}

export interface BiomeDefinition {
    readonly id: BiomeId;
    readonly name: string;
    readonly regionMinPieces: number;
    readonly regionMaxPieces: number;
    readonly palette: BiomePalette;
    readonly pieces: readonly TrackPieceDefinition[];
}

export interface PathSample {
    distance: number;
    x: number;
    z: number;
    heading: number;
}

export interface TrackChunk {
    index: number;
    biomeId: BiomeId;
    transitionFrom: BiomeId | null;
    definitionId: string;
    surface: SurfaceType;
    scenery: SceneryStyle;
    roadHalfWidth: number;
    startDistance: number;
    endDistance: number;
    seed: number;
    points: PathSample[];
}

export interface TrackLocation {
    x: number;
    z: number;
    heading: number;
    distance: number;
}
