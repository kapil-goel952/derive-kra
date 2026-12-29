import { nextCameraMode } from './game/camera';
import type { CameraMode } from './game/camera';
import { CameraRig } from './game/camera-rig';
import { drawCockpit, drawPlayerCar } from './game/car';
import { GameState } from './game/core/game-state';
import { initRoughnessLightingLab } from './game/rendering/roughness-lighting-lab';
import { getChaseCarScreenY } from './game/rendering/car-screen-layout';
import { interpolateWorldVehicleState } from './game/rendering/interpolation';
import type { WorldVehicleRenderState } from './game/rendering/interpolation';
import { nextRenderScale } from './game/rendering/render-quality';
import { clipPolygonToDepthRange } from './game/rendering/road-projection';
import type { CameraSpacePoint } from './game/rendering/road-projection';
import { getSceneryLateralOffset, getSceneryPropSize } from './game/rendering/scenery-layout';
import { createTerrainNoisePattern } from './game/rendering/terrain-noise';
import { getTerrainPatternTransform } from './game/rendering/terrain-scroll';
import {
    createCarState,
    evaluateRoadBoundary,
    normalizeAngle,
    updateCarPhysics
} from './game/vehicle/arcade-physics';
import type { RoadCondition } from './game/vehicle/arcade-physics';
import { BIOMES } from './game/world/biomes';
import { TrackWorld } from './game/world/track-world';
import type {
    BiomeId,
    BiomePalette,
    PathSample,
    SurfaceType,
    TrackChunk
} from './game/world/types';

import './starter.css';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');

if (!canvas) {
    throw new Error('Missing #application-canvas element.');
}

const gameCanvas: HTMLCanvasElement = canvas;
const canvasContext = gameCanvas.getContext('2d', { alpha: false });

if (!canvasContext) {
    throw new Error('This browser does not support the Canvas 2D API.');
}

const context: CanvasRenderingContext2D = canvasContext;
const speedValue = document.querySelector<HTMLElement>('#speed-value');
const distanceValue = document.querySelector<HTMLElement>('#distance-value');
const biomeValue = document.querySelector<HTMLElement>('#biome-value');
const cameraLabel = document.querySelector<HTMLElement>('#camera-label');
const roadStatus = document.querySelector<HTMLElement>('#road-status');
const cameraButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-camera]')
);
const gameOverPanel = document.querySelector<HTMLElement>('#game-over');
const gameOverTitle = document.querySelector<HTMLElement>('#game-over-title');
const gameOverMessage = document.querySelector<HTMLElement>('#game-over-message');
const restartButton = document.querySelector<HTMLButtonElement>('#restart-button');

if (
    !speedValue ||
    !distanceValue ||
    !biomeValue ||
    !cameraLabel ||
    !roadStatus ||
    cameraButtons.length !== 2 ||
    !gameOverPanel ||
    !gameOverTitle ||
    !gameOverMessage ||
    !restartButton
) {
    throw new Error('The game page is missing a required HUD or control element.');
}

const hudSpeed = speedValue;
const hudDistance = distanceValue;
const hudBiome = biomeValue;
const hudCamera = cameraLabel;
const hudRoadStatus = roadStatus;
const overlay = gameOverPanel;
const overlayTitle = gameOverTitle;
const overlayMessage = gameOverMessage;
const restartControl = restartButton;

const FIXED_STEP = 1 / 60;
const MAX_FRAME_DELTA = 0.1;
const MAX_STEPS_PER_FRAME = 6;
const MAX_PIXEL_RATIO = 1;
const MIN_PIXEL_RATIO = 0.65;
const MAX_RENDER_DEPTH = 720;
const MIN_RENDER_DEPTH = 2.2;

interface ScreenPoint {
    x: number;
    y: number;
    perspective: number;
}

function createRunSeed(): number {
    const seed = new Uint32Array(1);
    window.crypto.getRandomValues(seed);
    return seed[0] || 1;
}

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(maximum, value));
}

function blendHex(from: string, to: string, amount: number): string {
    const ratio = clamp(amount, 0, 1);
    const fromValue = Number.parseInt(from.slice(1), 16);
    const toValue = Number.parseInt(to.slice(1), 16);

    const fromRed = (fromValue >> 16) & 255;
    const fromGreen = (fromValue >> 8) & 255;
    const fromBlue = fromValue & 255;
    const toRed = (toValue >> 16) & 255;
    const toGreen = (toValue >> 8) & 255;
    const toBlue = toValue & 255;

    const red = Math.round(fromRed + (toRed - fromRed) * ratio);
    const green = Math.round(fromGreen + (toGreen - fromGreen) * ratio);
    const blue = Math.round(fromBlue + (toBlue - fromBlue) * ratio);

    return 'rgb(' + red + ', ' + green + ', ' + blue + ')';
}

function blendPalette(from: BiomePalette, to: BiomePalette, amount: number): BiomePalette {
    return {
        skyTop: blendHex(from.skyTop, to.skyTop, amount),
        skyBottom: blendHex(from.skyBottom, to.skyBottom, amount),
        farTerrain: blendHex(from.farTerrain, to.farTerrain, amount),
        nearTerrain: blendHex(from.nearTerrain, to.nearTerrain, amount),
        accent: blendHex(from.accent, to.accent, amount),
        road: blendHex(from.road, to.road, amount),
        shoulder: blendHex(from.shoulder, to.shoulder, amount),
        edge: blendHex(from.edge, to.edge, amount),
        laneMarking: blendHex(from.laneMarking, to.laneMarking, amount)
    };
}

const worldSeed = createRunSeed();
const world = new TrackWorld(worldSeed);
const gameState = new GameState();
const cameraRig = new CameraRig();

const initialPath = world.sampleAt(0);
const car = createCarState(
    initialPath?.heading ?? 0,
    initialPath?.x ?? 0,
    initialPath?.z ?? 0
);

const previousVehiclePose: WorldVehicleRenderState = {
    x: car.x,
    z: car.z,
    worldHeading: car.worldHeading,
    steeringAngle: car.steeringAngle
};
const renderVehiclePose: WorldVehicleRenderState = { ...previousVehiclePose };
let renderDistance = car.distance;

let cameraMode: CameraMode = 'chase';
let width = 0;
let height = 0;
let pixelRatio = 1;
let renderScale = 1;
let qualityWindowStart = 0;
let qualityFrameTimeTotal = 0;
let qualityFrameCount = 0;
let qualityWindowStarted = false;
let lastFrameTime = 0;
let accumulator = 0;
let animationFrame = 0;
let keyboardLeft = false;
let keyboardRight = false;
let keyboardThrottle = false;
let keyboardBrake = false;
let touchThrottle = false;
let touchBrake = false;
let touchSteering: -1 | 0 | 1 = 0;
let currentRoadCondition: RoadCondition = 'asphalt';
const projectedCar: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const projectedSceneryLeft: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const projectedSceneryRight: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const terrainNoisePatterns = new Map<BiomeId, CanvasPattern>();
let cleanupRoughnessLightingLab: (() => void) | null = null;

function syncVehicleRenderPose(): void {
    previousVehiclePose.x = car.x;
    previousVehiclePose.z = car.z;
    previousVehiclePose.worldHeading = car.worldHeading;
    previousVehiclePose.steeringAngle = car.steeringAngle;

    renderVehiclePose.x = car.x;
    renderVehiclePose.z = car.z;
    renderVehiclePose.worldHeading = car.worldHeading;
    renderVehiclePose.steeringAngle = car.steeringAngle;
    renderDistance = car.distance;
}

function updateVehicleRenderPose(alpha: number): void {
    interpolateWorldVehicleState(previousVehiclePose, car, alpha, renderVehiclePose);
}


function resizeCanvas(): void {
    pixelRatio = clamp(
        Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO) * renderScale,
        MIN_PIXEL_RATIO,
        MAX_PIXEL_RATIO
    );
    width = window.innerWidth;
    height = window.innerHeight;

    gameCanvas.width = Math.round(width * pixelRatio);
    gameCanvas.height = Math.round(height * pixelRatio);
    gameCanvas.style.width = width + 'px';
    gameCanvas.style.height = height + 'px';

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function horizonY(): number {
    return height * 0.23;
}

function focalLength(): number {
    return height * 1.2;
}

function refreshPlayerProjection(): void {
    const projection = world.projectPosition(renderVehiclePose.x, renderVehiclePose.z);
    if (!projection) return;

    renderDistance = projection.distance;
    car.lateralPosition = projection.lateralOffset / Math.max(0.1, projection.roadHalfWidth);
    car.headingAngle = normalizeAngle(renderVehiclePose.worldHeading - projection.heading);
}

function updateCamera(deltaTime: number): void {
    cameraRig.update(
        renderVehiclePose.x,
        renderVehiclePose.z,
        renderVehiclePose.worldHeading,
        car.speedMph,
        cameraMode,
        deltaTime
    );
}

interface PaletteState {
    palette: BiomePalette;
    biomeId: BiomeId;
    previousBiomeId: BiomeId | null;
    targetBiomeId: BiomeId;
    blendProgress: number;
    label: string;
}

function currentPalette(): PaletteState {
    const blend = world.biomeAt(renderDistance);

    if (!blend.previous || blend.progress >= 1) {
        return {
            palette: blend.current.palette,
            biomeId: blend.current.id,
            previousBiomeId: null,
            targetBiomeId: blend.current.id,
            blendProgress: 1,
            label: blend.current.name
        };
    }

    return {
        palette: blendPalette(blend.previous.palette, blend.current.palette, blend.progress),
        biomeId: blend.progress < 0.5 ? blend.previous.id : blend.current.id,
        previousBiomeId: blend.previous.id,
        targetBiomeId: blend.current.id,
        blendProgress: blend.progress,
        label: `${blend.previous.name} → ${blend.current.name}`
    };
}

/**
 * Project absolute world coordinates into the current camera's view.
 * The road, scenery and car all use this same transform, so the scene rotates
 * around the vehicle as the chase camera follows its heading.
 */
function worldToCameraPoint(worldX: number, worldZ: number): CameraSpacePoint {
    const pose = cameraRig.pose;
    const deltaX = worldX - pose.x;
    const deltaZ = worldZ - pose.z;
    const forwardX = Math.sin(pose.heading);
    const forwardZ = Math.cos(pose.heading);
    const rightX = Math.cos(pose.heading);
    const rightZ = -Math.sin(pose.heading);

    return {
        lateral: deltaX * rightX + deltaZ * rightZ,
        depth: deltaX * forwardX + deltaZ * forwardZ
    };
}

function projectCameraPoint(point: CameraSpacePoint, result: ScreenPoint): boolean {
    if (point.depth < MIN_RENDER_DEPTH || point.depth > MAX_RENDER_DEPTH) {
        return false;
    }

    const focal = focalLength();
    result.x = width * 0.5 + point.lateral * focal / point.depth;
    result.y = horizonY() + cameraRig.pose.cameraHeight * focal / point.depth;
    result.perspective = focal / point.depth;
    return true;
}

function projectWorldPoint(worldX: number, worldZ: number, result: ScreenPoint): boolean {
    return projectCameraPoint(worldToCameraPoint(worldX, worldZ), result);
}

function projectPathOffset(
    sample: PathSample,
    lateralOffset: number,
    result: ScreenPoint
): boolean {
    const rightX = Math.cos(sample.heading);
    const rightZ = -Math.sin(sample.heading);
    const worldX = sample.x + rightX * lateralOffset;
    const worldZ = sample.z + rightZ * lateralOffset;

    return projectWorldPoint(worldX, worldZ, result);
}

function drawTerrainPattern(biomeId: BiomeId, alpha: number): void {
    const pattern = terrainNoisePatterns.get(biomeId);
    if (!pattern || alpha <= 0.001) return;

    // CanvasPattern has its own transform. Updating it directly makes the
    // texture scroll in screen space with travelled distance rather than
    // accidentally cancelling the canvas translation used to fill the ground.
    pattern.setTransform(getTerrainPatternTransform(renderDistance, cameraRig.pose.x));

    context.save();
    context.globalAlpha = alpha;
    context.fillStyle = pattern;
    context.fillRect(0, horizonY(), width, height - horizonY());
    context.restore();
}

function drawSkyAndTerrain(environment: PaletteState): void {
    const { palette, biomeId, previousBiomeId, targetBiomeId, blendProgress } = environment;
    const horizon = horizonY();
    const sky = context.createLinearGradient(0, 0, 0, horizon + 50);
    sky.addColorStop(0, palette.skyTop);
    sky.addColorStop(1, palette.skyBottom);
    context.fillStyle = sky;
    context.fillRect(0, 0, width, horizon + 50);

    const farGlow = context.createRadialGradient(
        width * 0.72,
        horizon * 0.28,
        2,
        width * 0.72,
        horizon * 0.28,
        width * 0.42
    );
    farGlow.addColorStop(0, 'rgba(255, 246, 218, 0.2)');
    farGlow.addColorStop(1, 'rgba(255, 246, 218, 0)');
    context.fillStyle = farGlow;
    context.fillRect(0, 0, width, horizon + 30);

    context.fillStyle = palette.farTerrain;
    context.beginPath();
    context.moveTo(0, horizon + 38);

    for (let index = 0; index <= 14; index += 1) {
        const x = (width / 14) * index;
        const wave = Math.sin(index * 1.71) * 0.12 + Math.cos(index * 0.63) * 0.09;
        let y: number;

        if (biomeId === 'snow' || biomeId === 'mountain') {
            y = horizon * (0.18 + Math.abs(Math.sin(index * 1.17)) * 0.55);
        } else if (biomeId === 'jungle') {
            y = horizon * (0.45 + Math.sin(index * 1.37) * 0.08);
        } else {
            y = horizon * (0.35 + Math.abs(Math.sin(index * 0.9)) * 0.26);
        }

        context.lineTo(x, y + wave * horizon * 0.25);
    }

    context.lineTo(width, horizon + 38);
    context.closePath();
    context.fill();

    if (biomeId === 'snow' || biomeId === 'mountain') {
        context.fillStyle = biomeId === 'snow' ? '#eef8fa' : '#c9d0cc';

        for (let index = 0; index < 9; index += 1) {
            const centerX = (width / 8) * index;
            const peakY = horizon * (0.16 + Math.abs(Math.sin(index * 1.23)) * 0.38);
            const peakWidth = width * 0.065;

            context.beginPath();
            context.moveTo(centerX - peakWidth, peakY + horizon * 0.18);
            context.lineTo(centerX, peakY);
            context.lineTo(centerX + peakWidth, peakY + horizon * 0.18);
            context.closePath();
            context.fill();
        }
    }

    if (biomeId === 'jungle') {
        context.fillStyle = palette.nearTerrain;

        for (let index = 0; index < 22; index += 1) {
            const x = (width / 21) * index;
            const radius = 8 + (index % 4) * 3;
            context.beginPath();
            context.arc(x, horizon * 0.61 + Math.sin(index * 2.2) * 8, radius, 0, Math.PI * 2);
            context.fill();
        }
    }

    const ground = context.createLinearGradient(0, horizon, 0, height);
    ground.addColorStop(0, palette.nearTerrain);
    ground.addColorStop(1, palette.shoulder);
    context.fillStyle = ground;
    context.fillRect(0, horizon, width, height - horizon);

    // Blend both biome textures during a region hand-off so the ground
    // material changes gradually instead of switching at a single threshold.
    const textureAlpha = targetBiomeId === 'snow' ? 0.12 : 0.15;
    if (previousBiomeId) {
        drawTerrainPattern(previousBiomeId, textureAlpha * (1 - blendProgress));
        drawTerrainPattern(targetBiomeId, textureAlpha * blendProgress);
    } else {
        drawTerrainPattern(targetBiomeId, textureAlpha);
    }

    context.fillStyle = 'rgba(255, 255, 255, 0.07)';
    context.fillRect(0, horizon, width, 2);
}

function drawDesertRock(x: number, y: number, size: number, color: string): void {
    context.beginPath();
    context.moveTo(x - size, y + size * 0.25);
    context.lineTo(x - size * 0.62, y - size * 0.52);
    context.lineTo(x - size * 0.12, y - size * 0.83);
    context.lineTo(x + size * 0.58, y - size * 0.55);
    context.lineTo(x + size, y + size * 0.18);
    context.lineTo(x + size * 0.5, y + size * 0.68);
    context.lineTo(x - size * 0.55, y + size * 0.64);
    context.closePath();
    context.fillStyle = color;
    context.fill();
}

function drawPine(x: number, y: number, size: number, snowy: boolean): void {
    context.fillStyle = '#4a3025';
    context.fillRect(x - size * 0.07, y - size * 0.12, size * 0.14, size * 0.46);
    context.fillStyle = snowy ? '#315a61' : '#244d3b';

    for (let layer = 0; layer < 3; layer += 1) {
        const top = y - size * (0.92 - layer * 0.2);
        const halfWidth = size * (0.3 + layer * 0.13);

        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x - halfWidth, y - size * (0.12 - layer * 0.12));
        context.lineTo(x + halfWidth, y - size * (0.12 - layer * 0.12));
        context.closePath();
        context.fill();
    }

    if (snowy) {
        context.fillStyle = '#edf7f7';
        context.beginPath();
        context.moveTo(x, y - size * 0.92);
        context.lineTo(x - size * 0.12, y - size * 0.67);
        context.lineTo(x + size * 0.12, y - size * 0.67);
        context.closePath();
        context.fill();
    }
}

function drawJungleTree(x: number, y: number, size: number): void {
    context.strokeStyle = '#5c402b';
    context.lineWidth = Math.max(2, size * 0.11);
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x - size * 0.05, y - size * 0.82);
    context.stroke();

    context.fillStyle = '#285c3f';

    for (let index = 0; index < 5; index += 1) {
        const offsetX = Math.sin(index * 4.2) * size * 0.26;
        const offsetY = Math.cos(index * 2.4) * size * 0.16;

        context.beginPath();
        context.ellipse(
            x + offsetX,
            y - size * 0.77 + offsetY,
            size * 0.34,
            size * 0.2,
            offsetX / Math.max(1, size),
            0,
            Math.PI * 2
        );
        context.fill();
    }
}

function drawTunnelArch(x: number, y: number, size: number): void {
    context.beginPath();
    context.arc(x, y + size * 0.12, size * 1.45, Math.PI, 0);
    context.lineTo(x + size * 1.45, y + size * 0.3);
    context.lineTo(x - size * 1.45, y + size * 0.3);
    context.closePath();
    context.fillStyle = '#555d5d';
    context.fill();

    context.beginPath();
    context.arc(x, y + size * 0.12, size * 1.15, Math.PI, 0);
    context.lineTo(x + size * 1.15, y + size * 0.3);
    context.lineTo(x - size * 1.15, y + size * 0.3);
    context.closePath();
    context.fillStyle = '#1c292b';
    context.fill();
}

function drawSceneryProp(
    style: TrackChunk['scenery'],
    biomeId: BiomeId,
    x: number,
    y: number,
    perspective: number,
    seed: number
): void {
    if (style === 'pine-forest' || style === 'frozen-cliff' || style === 'alpine-pass') {
        const size = getSceneryPropSize(perspective, 'tree', seed);
        drawPine(x, y, size * 1.5, biomeId === 'snow');
    } else if (style === 'jungle-canopy' || style === 'river' || style === 'waterfall') {
        const size = getSceneryPropSize(perspective, 'tree', seed);
        drawJungleTree(x, y, size * 1.55);
    } else if (style === 'tunnel' || style === 'rock-arch') {
        const size = getSceneryPropSize(perspective, 'arch', seed);
        drawTunnelArch(x, y, size * 1.7);
    } else if (biomeId === 'desert') {
        const size = getSceneryPropSize(perspective, 'rock', seed);
        drawDesertRock(x, y, size * 1.25, seed % 2 === 0 ? '#b85b32' : '#d98543');
    } else if (biomeId === 'mountain') {
        const size = getSceneryPropSize(perspective, 'rock', seed);
        drawDesertRock(x, y, size * 1.4, '#717d7c');
    } else {
        const size = getSceneryPropSize(perspective, 'tree', seed);
        drawPine(x, y, size * 1.3, false);
    }
}

function drawSceneryChunk(chunk: TrackChunk): void {
    const sample = chunk.points[8];

    if (!sample) return;

    const sceneryOffset = getSceneryLateralOffset(chunk.roadHalfWidth);
    const hasLeft = projectPathOffset(sample, -sceneryOffset, projectedSceneryLeft);
    const hasRight = projectPathOffset(sample, sceneryOffset, projectedSceneryRight);

    if (
        hasLeft &&
        projectedSceneryLeft.y > horizonY() - 30 &&
        projectedSceneryLeft.y < height + 160 &&
        projectedSceneryLeft.x > -160 &&
        projectedSceneryLeft.x < width + 160
    ) {
        drawSceneryProp(
            chunk.scenery,
            chunk.biomeId,
            projectedSceneryLeft.x,
            projectedSceneryLeft.y,
            projectedSceneryLeft.perspective,
            chunk.seed
        );
    }

    if (
        hasRight &&
        projectedSceneryRight.y > horizonY() - 30 &&
        projectedSceneryRight.y < height + 160 &&
        projectedSceneryRight.x > -160 &&
        projectedSceneryRight.x < width + 160
    ) {
        drawSceneryProp(
            chunk.scenery,
            chunk.biomeId,
            projectedSceneryRight.x,
            projectedSceneryRight.y,
            projectedSceneryRight.perspective,
            chunk.seed + 3
        );
    }
}

function drawRoadRibbon(
    chunk: TrackChunk,
    leftOffset: number,
    rightOffset: number,
    fillStyle: string | CanvasGradient
): void {
    const leftPoints: CameraSpacePoint[] = [];
    const rightPoints: CameraSpacePoint[] = [];

    for (const sample of chunk.points) {
        const rightX = Math.cos(sample.heading);
        const rightZ = -Math.sin(sample.heading);

        leftPoints.push(worldToCameraPoint(
            sample.x + rightX * leftOffset,
            sample.z + rightZ * leftOffset
        ));
        rightPoints.push(worldToCameraPoint(
            sample.x + rightX * rightOffset,
            sample.z + rightZ * rightOffset
        ));
    }

    const polygon = clipPolygonToDepthRange(
        [...leftPoints, ...rightPoints.reverse()],
        MIN_RENDER_DEPTH,
        MAX_RENDER_DEPTH
    );

    if (polygon.length < 3) return;

    const focal = focalLength();
    const cameraHeight = cameraRig.pose.cameraHeight;
    const horizon = horizonY();

    context.beginPath();
    polygon.forEach((point, index) => {
        const x = width * 0.5 + point.lateral * focal / point.depth;
        const y = horizon + cameraHeight * focal / point.depth;

        if (index === 0) {
            context.moveTo(x, y);
        } else {
            context.lineTo(x, y);
        }
    });
    context.closePath();
    context.fillStyle = fillStyle;
    context.fill();
}

function projectRoadColorAnchor(sample: PathSample): ScreenPoint {
    const point = worldToCameraPoint(sample.x, sample.z);
    const depth = clamp(point.depth, MIN_RENDER_DEPTH, MAX_RENDER_DEPTH);
    const focal = focalLength();

    return {
        x: width * 0.5 + point.lateral * focal / depth,
        y: horizonY() + cameraRig.pose.cameraHeight * focal / depth,
        perspective: focal / depth
    };
}

function createRoadColorGradient(
    chunk: TrackChunk,
    nearColor: string,
    farColor: string
): string | CanvasGradient {
    if (nearColor === farColor) return farColor;

    const nearSample = chunk.points[0];
    const farSample = chunk.points[chunk.points.length - 1];
    if (!nearSample || !farSample) return farColor;

    const near = projectRoadColorAnchor(nearSample);
    const far = projectRoadColorAnchor(farSample);
    if (Math.hypot(far.x - near.x, far.y - near.y) < 1) {
        return blendHex(nearColor, farColor, 0.5);
    }

    const gradient = context.createLinearGradient(near.x, near.y, far.x, far.y);
    gradient.addColorStop(0, nearColor);
    gradient.addColorStop(1, farColor);
    return gradient;
}

function getSurfaceRoadColor(palette: BiomePalette, surface: SurfaceType): string {
    if (surface === 'ice') return blendHex(palette.road, '#9db9c5', 0.34);
    if (surface === 'gravel') return blendHex(palette.road, '#877c6a', 0.22);
    if (surface === 'mud') return blendHex(palette.road, '#66543d', 0.24);
    return palette.road;
}

function drawRoadChunk(chunk: TrackChunk, previousChunk: TrackChunk | undefined): void {
    const palette = BIOMES[chunk.biomeId].palette;
    const previousPalette = BIOMES[
        previousChunk?.biomeId ?? chunk.transitionFrom ?? chunk.biomeId
    ].palette;
    const previousSurface = previousChunk?.surface ?? chunk.surface;
    const halfWidth = chunk.roadHalfWidth;

    // Fade from the previous piece's material at the near seam to this piece's
    // material at the far seam. Matching endpoints remove the hard color stripe
    // when either the biome or road surface changes.
    const shoulderPaint = createRoadColorGradient(
        chunk,
        previousPalette.shoulder,
        palette.shoulder
    );
    const roadPaint = createRoadColorGradient(
        chunk,
        getSurfaceRoadColor(previousPalette, previousSurface),
        getSurfaceRoadColor(palette, chunk.surface)
    );
    const edgePaint = createRoadColorGradient(chunk, previousPalette.edge, palette.edge);
    const markingPaint = createRoadColorGradient(
        chunk,
        previousPalette.laneMarking,
        palette.laneMarking
    );

    // Build a continuous shoulder and road ribbon. Clipping the polygon against
    // the camera near plane prevents sparse track samples from leaving a gap.
    drawRoadRibbon(chunk, -(halfWidth + 1.2), halfWidth + 1.2, shoulderPaint);
    drawRoadRibbon(chunk, -halfWidth, halfWidth, roadPaint);

    // The edge bands and centre guide use the same longitudinal blend.
    drawRoadRibbon(chunk, -halfWidth + 0.06, -halfWidth + 0.18, edgePaint);
    drawRoadRibbon(chunk, halfWidth - 0.18, halfWidth - 0.06, edgePaint);
    drawRoadRibbon(chunk, -0.055, 0.055, markingPaint);
}

function drawRoadAndScenery(): void {
    // Chunks are stored nearest-first. Paint in reverse order so distant
    // geometry is laid down first and nearby geometry correctly occludes it.
    // Within each chunk, paint the road before its roadside props: trees and
    // rocks then remain visible instead of being covered by their own road.
    const nearestVisibleDistance = renderDistance - 36;
    const farthestVisibleDistance = renderDistance + MAX_RENDER_DEPTH + 48;

    for (let index = world.chunks.length - 1; index >= 0; index -= 1) {
        const chunk = world.chunks[index];
        if (!chunk) continue;

        // Active chunks include a safety buffer behind the player and a long
        // look-ahead buffer. Skip geometry outside the camera's useful depth.
        if (chunk.endDistance < nearestVisibleDistance) break;
        if (chunk.startDistance > farthestVisibleDistance) continue;

        drawRoadChunk(chunk, world.chunks[index - 1]);
        drawSceneryChunk(chunk);
    }
}

function drawVehicle(): void {
    if (!projectWorldPoint(renderVehiclePose.x, renderVehiclePose.z, projectedCar)) return;

    const cameraRelativeHeading = normalizeAngle(renderVehiclePose.worldHeading - cameraRig.pose.heading);

    if (cameraMode === 'cockpit') {
        drawCockpit(context, width, height, renderVehiclePose.steeringAngle);
        return;
    }

    // Keep the chase car at a stable screen-space height. The road and world
    // move beneath it; camera follow smoothing must not make the car bob.
    projectedCar.y = getChaseCarScreenY(height);
    const carWidth = Math.min(width * 0.29, 188);

    drawPlayerCar(
        context,
        projectedCar.x,
        projectedCar.y,
        carWidth,
        cameraRelativeHeading
    );
}

function updateHud(): void {
    const paletteInfo = currentPalette();
    const speedText = String(Math.round(car.speedMph));
    const distanceText = `${Math.floor(car.distance).toLocaleString()} m`;
    const cameraText = `${cameraMode === 'chase' ? '3rd person' : '1st person'} camera`;
    const roadStatusText = currentRoadCondition === 'asphalt'
        ? 'ROAD · GOOD GRIP'
        : currentRoadCondition === 'shoulder'
            ? 'SHOULDER · LOW GRIP'
            : 'OFF-ROAD · RECOVER';

    if (hudSpeed.textContent !== speedText) hudSpeed.textContent = speedText;
    if (hudDistance.textContent !== distanceText) hudDistance.textContent = distanceText;
    if (hudBiome.textContent !== paletteInfo.label) hudBiome.textContent = paletteInfo.label;
    if (hudCamera.textContent !== cameraText) hudCamera.textContent = cameraText;

    hudRoadStatus.dataset.condition = currentRoadCondition;
    if (hudRoadStatus.textContent !== roadStatusText) {
        hudRoadStatus.textContent = roadStatusText;
    }
}

function render(): void {
    refreshPlayerProjection();
    const environment = currentPalette();

    context.clearRect(0, 0, width, height);
    drawSkyAndTerrain(environment);
    drawRoadAndScenery();
    drawVehicle();
    updateHud();
}

function setCameraMode(mode: CameraMode): void {
    cameraMode = mode;
    for (const button of cameraButtons) {
        button.setAttribute('aria-pressed', String(button.dataset.camera === mode));
    }
    updateHud();
}

function endRun(reason: 'off-road' | 'collision'): void {
    gameState.finish(reason);

    overlayTitle.textContent = reason === 'off-road' ? 'You left the road!' : 'Collision!';
    overlayMessage.textContent = reason === 'off-road'
        ? 'You lost control and crossed the track boundary.'
        : 'Your car hit another vehicle or an obstacle.';

    overlay.hidden = false;
    resetInput();
}

function restartRun(): void {
    gameState.reset();
    currentRoadCondition = 'asphalt';
    world.reset(worldSeed);

    const start = world.sampleAt(0);
    car.x = start?.x ?? 0;
    car.z = start?.z ?? 0;
    car.distance = 0;
    car.speedMph = 0;
    car.lateralPosition = 0;
    car.worldHeading = start?.heading ?? 0;
    car.headingAngle = 0;
    car.steeringAngle = 0;
    car.yawRate = 0;
    car.offRoadTime = 0;

    accumulator = 0;
    lastFrameTime = 0;
    overlay.hidden = true;

    syncVehicleRenderPose();
    refreshPlayerProjection();
    cameraRig.reset(car.x, car.z, car.worldHeading, 'chase');
    setCameraMode('chase');
    render();

    animationFrame = window.requestAnimationFrame(frame);
}

function getSteeringInput(): -1 | 0 | 1 {
    if (touchSteering !== 0) return touchSteering;
    if (keyboardLeft === keyboardRight) return 0;
    return keyboardLeft ? -1 : 1;
}

function simulate(deltaTime: number): void {
    previousVehiclePose.x = car.x;
    previousVehiclePose.z = car.z;
    previousVehiclePose.worldHeading = car.worldHeading;
    previousVehiclePose.steeringAngle = car.steeringAngle;

    const beforeMove = world.projectPosition(car.x, car.z);

    if (!beforeMove) {
        endRun('off-road');
        return;
    }

    updateCarPhysics(
        car,
        { steer: getSteeringInput(), throttle: keyboardThrottle || touchThrottle, brake: keyboardBrake || touchBrake },
        deltaTime,
        beforeMove.surface,
        beforeMove.heading
    );

    const afterMove = world.projectPosition(car.x, car.z);

    if (!afterMove) {
        endRun('off-road');
        return;
    }

    car.distance = afterMove.distance;
    const lateralPosition = afterMove.lateralOffset / Math.max(0.1, afterMove.roadHalfWidth);
    const result = evaluateRoadBoundary(
        car,
        lateralPosition,
        afterMove.heading,
        afterMove.roadHalfWidth,
        deltaTime
    );

    currentRoadCondition = result.roadCondition;

    if (result.crashed) {
        endRun('off-road');
        return;
    }

    world.update(car.distance);
}

function handleKeyDown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();

    if (key === 'arrowleft' || key === 'a') {
        keyboardLeft = true;
        event.preventDefault();
    } else if (key === 'arrowright' || key === 'd') {
        keyboardRight = true;
        event.preventDefault();
    } else if (key === 'arrowup' || key === 'w') {
        keyboardThrottle = true;
        event.preventDefault();
    } else if (key === 'arrowdown' || key === 's') {
        keyboardBrake = true;
        event.preventDefault();
    } else if (!event.repeat && key === 'c') {
        setCameraMode(nextCameraMode(cameraMode));
    } else if (!event.repeat && key === '1') {
        setCameraMode('chase');
    } else if (!event.repeat && key === '2') {
        setCameraMode('cockpit');
    }
}

function handleKeyUp(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();

    if (key === 'arrowleft' || key === 'a') keyboardLeft = false;
    if (key === 'arrowright' || key === 'd') keyboardRight = false;
    if (key === 'arrowup' || key === 'w') keyboardThrottle = false;
    if (key === 'arrowdown' || key === 's') keyboardBrake = false;
}

function resetInput(): void {
    keyboardLeft = false;
    keyboardRight = false;
    keyboardThrottle = false;
    keyboardBrake = false;
    touchSteering = 0;
    touchThrottle = false;
    touchBrake = false;
}

function bindControls(): void {
    for (const button of cameraButtons) {
        button.addEventListener('click', () => {
            const value = button.dataset.camera;
            if (value === 'chase' || value === 'cockpit') setCameraMode(value);
        });
    }

    document.querySelectorAll<HTMLButtonElement>('[data-steer]').forEach((button) => {
        const direction = Number(button.dataset.steer) as -1 | 1;

        button.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            touchSteering = direction;
            button.setPointerCapture(event.pointerId);
        });

        const stopSteering = () => {
            if (touchSteering === direction) {
                touchSteering = 0;
            }
        };

        button.addEventListener('pointerup', stopSteering);
        button.addEventListener('pointercancel', stopSteering);
        button.addEventListener('lostpointercapture', stopSteering);
    });

    document.querySelectorAll<HTMLButtonElement>('[data-pedal]').forEach((button) => {
        const pedal = button.dataset.pedal;
        const setPedal = (pressed: boolean) => {
            if (pedal === 'throttle') touchThrottle = pressed;
            if (pedal === 'brake') touchBrake = pressed;
        };
        button.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            setPedal(true);
            button.setPointerCapture(event.pointerId);
        });
        const releasePedal = () => setPedal(false);
        button.addEventListener('pointerup', releasePedal);
        button.addEventListener('pointercancel', releasePedal);
        button.addEventListener('lostpointercapture', releasePedal);
    });

    restartControl.addEventListener('click', restartRun);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', resetInput);
}


function updateRenderQuality(timestamp: number, frameTimeMs: number): void {
    qualityFrameTimeTotal += clamp(frameTimeMs, 0, 250);
    qualityFrameCount += 1;

    if (!qualityWindowStarted) {
        qualityWindowStarted = true;
        qualityWindowStart = timestamp;
        return;
    }

    if (timestamp - qualityWindowStart < 1500) return;

    const averageFrameTime = qualityFrameCount > 0
        ? qualityFrameTimeTotal / qualityFrameCount
        : 1000 / 60;
    const nextScale = nextRenderScale(renderScale, averageFrameTime);

    qualityWindowStart = timestamp;
    qualityFrameTimeTotal = 0;
    qualityFrameCount = 0;

    if (nextScale === renderScale) return;

    renderScale = nextScale;
    resizeCanvas();
    console.info(
        `[render] Adaptive resolution: ${pixelRatio.toFixed(2)}x (average frame ${averageFrameTime.toFixed(1)} ms)`
    );
}

function frame(timestamp: number): void {
    const elapsedMs = lastFrameTime === 0 ? 1000 / 60 : timestamp - lastFrameTime;
    const frameDelta = lastFrameTime === 0
        ? 0
        : Math.min(elapsedMs / 1000, MAX_FRAME_DELTA);

    lastFrameTime = timestamp;

    if (!document.hidden && gameState.isRunning) {
        updateRenderQuality(timestamp, elapsedMs);
        accumulator += frameDelta;
        let steps = 0;

        while (accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
            simulate(FIXED_STEP);
            accumulator -= FIXED_STEP;
            steps += 1;

            if (!gameState.isRunning) break;
        }

        if (steps >= MAX_STEPS_PER_FRAME) accumulator = 0;
        updateVehicleRenderPose(steps >= MAX_STEPS_PER_FRAME ? 1 : accumulator / FIXED_STEP);
        updateCamera(frameDelta);
        render();
    }

    if (gameState.isRunning) {
        animationFrame = window.requestAnimationFrame(frame);
    }
}

function start(): void {
    resizeCanvas();

    // Generate one deterministic repeating texture per biome at startup.
    // Patterns are cached for the lifetime of the game.
    for (const biomeId of Object.keys(BIOMES) as BiomeId[]) {
        const pattern = createTerrainNoisePattern(context, biomeId);
        if (pattern) terrainNoisePatterns.set(biomeId, pattern);
    }

    syncVehicleRenderPose();
    refreshPlayerProjection();
    cameraRig.reset(car.x, car.z, car.worldHeading, 'chase');
    bindControls();
    cleanupRoughnessLightingLab = initRoughnessLightingLab();
    setCameraMode('chase');
    window.addEventListener('resize', resizeCanvas);
    animationFrame = window.requestAnimationFrame(frame);
}

function stop(): void {
    window.cancelAnimationFrame(animationFrame);
    cleanupRoughnessLightingLab?.();
    cleanupRoughnessLightingLab = null;
    window.removeEventListener('resize', resizeCanvas);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', resetInput);
}

document.addEventListener('visibilitychange', () => {
    lastFrameTime = 0;
    accumulator = 0;
    resetInput();
    syncVehicleRenderPose();

    if (!document.hidden && gameState.isRunning) {
        updateCamera(1 / 60);
        render();
    }
});

window.addEventListener('pagehide', stop, { once: true });

start();
