export type BiomeId = 'desert' | 'snow' | 'jungle' | 'mountain';

export type SurfaceType = 'asphalt' | 'gravel' | 'ice' | 'mud';

export type WeatherStyle = 'clear' | 'dust' | 'snowfall' | 'mist';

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

export interface ScenerySocket {
    readonly id: string;
    /** Position along the piece as a fraction from 0 to 1. */
    readonly progress: number;
    readonly side: -1 | 1;
    readonly offset: number;
    readonly scale: number;
}

export interface TrafficSocket {
    readonly id: string;
    readonly progress: number;
    /** Normalized lateral lane hint: -1 left, 0 centre, 1 right. */
    readonly lane: -1 | 0 | 1;
    readonly minimumGap: number;
}

export interface ObstacleSocket {
    readonly id: string;
    readonly progress: number;
    readonly lane: -1 | 0 | 1;
    readonly kind: 'rock' | 'barrier' | 'puddle' | 'ice-patch';
    readonly clearance: number;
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
    readonly scenerySockets?: readonly ScenerySocket[];
    readonly trafficSockets?: readonly TrafficSocket[];
    readonly obstacleSockets?: readonly ObstacleSocket[];
}

export interface BiomeDefinition {
    readonly id: BiomeId;
    readonly name: string;
    readonly weather: WeatherStyle;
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
    y?: number;
    pitch?: number;
    bank?: number;
    launchRamp?: boolean;
}

/**
 * Surface data is baked when a track chunk is generated/recycled. Runtime
 * road queries interpolate these immutable values instead of rebuilding
 * segment geometry or recalculating normals in the physics loop.
 */
export interface TrackSurfaceSegment {
    readonly chunkIndex: number;
    readonly biomeId: BiomeId;
    readonly surface: SurfaceType;
    readonly roadHalfWidth: number;
    readonly launchRamp: boolean;
    readonly startDistance: number;
    readonly distanceSpan: number;
    readonly startX: number;
    readonly startZ: number;
    readonly deltaX: number;
    readonly deltaZ: number;
    readonly inverseLengthSquared: number;
    readonly startY: number;
    readonly deltaY: number;
    readonly startHeading: number;
    readonly headingDelta: number;
    readonly startPitch: number;
    readonly deltaPitch: number;
    readonly startBank: number;
    readonly deltaBank: number;
    readonly startNormalX: number;
    readonly startNormalY: number;
    readonly startNormalZ: number;
    readonly deltaNormalX: number;
    readonly deltaNormalY: number;
    readonly deltaNormalZ: number;
}

export interface TrackChunk {
    index: number;
    biomeId: BiomeId;
    transitionFrom: BiomeId | null;
    definitionId: string;
    surface: SurfaceType;
    scenery: SceneryStyle;
    scenerySockets: readonly ScenerySocket[];
    trafficSockets: readonly TrafficSocket[];
    obstacleSockets: readonly ObstacleSocket[];
    roadHalfWidth: number;
    turnAngle?: number;
    startDistance: number;
    endDistance: number;
    seed: number;
    points: PathSample[];
    surfaceSegments: TrackSurfaceSegment[];
}

export interface TrackLocation {
    x: number;
    z: number;
    heading: number;
    distance: number;
    y?: number;
    pitch?: number;
    bank?: number;
}

export interface TrackProjection extends TrackLocation {
    normalX: number;
    normalY: number;
    normalZ: number;
    lateralOffset: number;
    roadHalfWidth: number;
    surface: SurfaceType;
    biomeId: BiomeId;
    chunkIndex: number;
    launchRamp?: boolean;
}
