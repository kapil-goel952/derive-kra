import { getCameraLabel, nextCameraMode } from './game/camera';
import type { CameraMode } from './game/camera';
import { drawCockpit, drawPlayerCar } from './game/car';
import { GameState } from './game/core/game-state';
import { interpolateVehicleRenderState } from './game/rendering/interpolation';
import type { VehicleRenderState } from './game/rendering/interpolation';
import {
    accelerateTowards,
    createCarState,
    updateCarPhysics
} from './game/vehicle/arcade-physics';
import type { RoadCondition } from './game/vehicle/arcade-physics';
import { BIOMES } from './game/world/biomes';
import { TrackWorld } from './game/world/track-world';
import type { BiomeId, BiomePalette, PathSample, TrackChunk } from './game/world/types';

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
const MAX_PIXEL_RATIO = 1.5;
const LOOK_AHEAD_DISTANCE = 1000;
const ROAD_HALF_WIDTH_REFERENCE = 7.6;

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

    return `rgb(${red}, ${green}, ${blue})`;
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
let car = createCarState(world.sampleAt(0)?.heading ?? 0);
let cameraMode: CameraMode = 'chase';

const previousVehicleState: VehicleRenderState = {
    distance: car.distance,
    lateralPosition: car.lateralPosition,
    headingAngle: car.headingAngle
};
const interpolatedVehicleState: VehicleRenderState = {
    distance: car.distance,
    lateralPosition: car.lateralPosition,
    headingAngle: car.headingAngle
};
let renderDistance = car.distance;

let width = 0;
let height = 0;
let pixelRatio = 1;
let lastFrameTime = 0;
let accumulator = 0;
let animationFrame = 0;
let elapsedSeconds = 0;

let keyboardLeft = false;
let keyboardRight = false;
let touchSteering: -1 | 0 | 1 = 0;
let currentRoadCondition: RoadCondition = 'asphalt';

function resizeCanvas(): void {
    pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = window.innerWidth;
    height = window.innerHeight;

    gameCanvas.width = Math.round(width * pixelRatio);
    gameCanvas.height = Math.round(height * pixelRatio);
    gameCanvas.style.width = `${width}px`;
    gameCanvas.style.height = `${height}px`;

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function horizonY(): number {
    return height * 0.25;
}

function carScreenY(): number {
    return height * 0.77;
}

const renderAnchor: PathSample = {
    distance: 0,
    x: 0,
    z: 0,
    heading: 0
};
let renderChunk: TrackChunk | null = null;

function currentChunk(): TrackChunk | null {
    return world.chunkAt(car.distance);
}

function syncVehicleRenderState(): void {
    previousVehicleState.distance = car.distance;
    previousVehicleState.lateralPosition = car.lateralPosition;
    previousVehicleState.headingAngle = car.headingAngle;

    interpolatedVehicleState.distance = car.distance;
    interpolatedVehicleState.lateralPosition = car.lateralPosition;
    interpolatedVehicleState.headingAngle = car.headingAngle;
    renderDistance = car.distance;
}

function updateVehicleRenderState(alpha: number): void {
    interpolateVehicleRenderState(
        previousVehicleState,
        car,
        alpha,
        interpolatedVehicleState
    );
    renderDistance = interpolatedVehicleState.distance;
}

function prepareRenderState(): void {
    const anchor = world.sampleAt(renderDistance);

    if (anchor) {
        renderAnchor.distance = anchor.distance;
        renderAnchor.x = anchor.x;
        renderAnchor.z = anchor.z;
        renderAnchor.heading = anchor.heading;
    }

    renderChunk = world.chunkAt(renderDistance);
}

function currentPalette(): { palette: BiomePalette; biomeId: BiomeId; label: string } {
    const blend = world.biomeAt(renderDistance);

    if (!blend.previous || blend.progress >= 1) {
        return {
            palette: blend.current.palette,
            biomeId: blend.current.id,
            label: blend.current.name
        };
    }

    return {
        palette: blendPalette(
            blend.previous.palette,
            blend.current.palette,
            blend.progress
        ),
        biomeId: blend.progress < 0.5 ? blend.previous.id : blend.current.id,
        label: `${blend.previous.name} → ${blend.current.name}`
    };
}

const projectedStart: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const projectedEnd: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const projectedLeft: ScreenPoint = { x: 0, y: 0, perspective: 1 };
const projectedRight: ScreenPoint = { x: 0, y: 0, perspective: 1 };

function projectPoint(
    sample: PathSample,
    lateralOffset: number,
    result: ScreenPoint
): boolean {
    const relativeDistance = sample.distance - renderDistance;

    // Road points behind the player must never be projected. The previous
    // negative-distance perspective expanded the road past the bottom edge.
    if (relativeDistance < -0.01 || relativeDistance > LOOK_AHEAD_DISTANCE) {
        return false;
    }

    const perspective = 1 / (1 + relativeDistance / 260);

    const referenceWidth = renderChunk?.roadHalfWidth ?? ROAD_HALF_WIDTH_REFERENCE;
    const pixelsPerWorldUnit = (width * 0.31) / referenceWidth;

    result.x = width * 0.5 +
        (sample.x + lateralOffset - renderAnchor.x) * pixelsPerWorldUnit * perspective;
    result.y = horizonY() + (carScreenY() - horizonY()) * perspective;
    result.perspective = perspective;

    return true;
}

function drawSkyAndTerrain(palette: BiomePalette, biomeId: BiomeId): void {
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
        let y = horizon * (0.45 + wave);

        if (biomeId === 'snow' || biomeId === 'mountain') {
            y = horizon * (0.18 + Math.abs(Math.sin(index * 1.17)) * 0.55);
        } else if (biomeId === 'jungle') {
            y = horizon * (0.45 + Math.sin(index * 1.37) * 0.08);
        } else {
            y = horizon * (0.35 + Math.abs(Math.sin(index * 0.9)) * 0.26);
        }

        context.lineTo(x, y);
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
    const size = Math.max(3, (5 + perspective * 17) * (0.84 + (seed % 5) * 0.07));

    if (style === 'pine-forest' || style === 'frozen-cliff' || style === 'alpine-pass') {
        drawPine(x, y, size * 1.7, biomeId === 'snow');
        return;
    }

    if (style === 'jungle-canopy' || style === 'river' || style === 'waterfall') {
        drawJungleTree(x, y, size * 1.7);
        return;
    }

    if (style === 'tunnel' || style === 'rock-arch') {
        drawTunnelArch(x, y, size * 1.8);
        return;
    }

    if (biomeId === 'desert') {
        drawDesertRock(x, y, size * 1.25, seed % 2 === 0 ? '#b85b32' : '#d98543');
        return;
    }

    if (biomeId === 'mountain') {
        drawDesertRock(x, y, size * 1.4, '#717d7c');
        return;
    }

    drawPine(x, y, size * 1.3, false);
}

function drawScenery(): void {
    for (const chunk of world.chunks) {
        const sample = chunk.points[8];

        if (!sample) continue;

        const hasLeft = projectPoint(sample, -(chunk.roadHalfWidth + 5.5), projectedLeft);
        const hasRight = projectPoint(sample, chunk.roadHalfWidth + 5.5, projectedRight);

        if (hasLeft && projectedLeft.y > horizonY() - 30) {
            drawSceneryProp(
                chunk.scenery,
                chunk.biomeId,
                projectedLeft.x,
                projectedLeft.y,
                projectedLeft.perspective,
                chunk.seed
            );
        }

        if (hasRight && projectedRight.y > horizonY() - 30) {
            drawSceneryProp(
                chunk.scenery,
                chunk.biomeId,
                projectedRight.x,
                projectedRight.y,
                projectedRight.perspective,
                chunk.seed + 3
            );
        }
    }
}

function drawRoadSlice(
    start: PathSample,
    end: PathSample,
    startHalfWidth: number,
    endHalfWidth: number,
    palette: BiomePalette,
    surface: TrackChunk['surface']
): void {
    const hasStart = projectPoint(start, 0, projectedStart);
    const hasEnd = projectPoint(end, 0, projectedEnd);

    if (!hasStart || !hasEnd) return;
    if (projectedStart.y < horizonY() - 10 && projectedEnd.y < horizonY() - 10) return;

    const pixelsPerWorldUnit = (width * 0.31) / ROAD_HALF_WIDTH_REFERENCE;
    const startHalf = startHalfWidth * pixelsPerWorldUnit * projectedStart.perspective;
    const endHalf = endHalfWidth * pixelsPerWorldUnit * projectedEnd.perspective;
    const shoulderExtra = 1.35 * pixelsPerWorldUnit;
    const middleX = (projectedStart.x + projectedEnd.x) * 0.5;

    context.beginPath();
    context.moveTo(projectedStart.x - startHalf - shoulderExtra, projectedStart.y);
    context.lineTo(projectedEnd.x - endHalf - shoulderExtra, projectedEnd.y);
    context.lineTo(projectedEnd.x + endHalf + shoulderExtra, projectedEnd.y);
    context.lineTo(projectedStart.x + startHalf + shoulderExtra, projectedStart.y);
    context.closePath();
    context.fillStyle = palette.shoulder;
    context.fill();

    context.beginPath();
    context.moveTo(projectedStart.x - startHalf, projectedStart.y);
    context.lineTo(projectedEnd.x - endHalf, projectedEnd.y);
    context.lineTo(projectedEnd.x + endHalf, projectedEnd.y);
    context.lineTo(projectedStart.x + startHalf, projectedStart.y);
    context.closePath();

    if (surface === 'ice') {
        context.fillStyle = blendHex(palette.road, '#9db9c5', 0.55);
    } else if (surface === 'gravel') {
        context.fillStyle = blendHex(palette.road, '#877c6a', 0.35);
    } else if (surface === 'mud') {
        context.fillStyle = blendHex(palette.road, '#66543d', 0.35);
    } else {
        context.fillStyle = palette.road;
    }

    context.fill();

    context.strokeStyle = palette.edge;
    context.lineWidth = 1.4 + projectedEnd.perspective * 2.4;
    context.beginPath();
    context.moveTo(projectedStart.x - startHalf, projectedStart.y);
    context.lineTo(projectedEnd.x - endHalf, projectedEnd.y);
    context.moveTo(projectedStart.x + startHalf, projectedStart.y);
    context.lineTo(projectedEnd.x + endHalf, projectedEnd.y);
    context.stroke();

    const dashIndex = Math.floor(((start.distance + end.distance) * 0.5) / 23);
    if (dashIndex % 2 !== 0) return;

    context.strokeStyle = palette.laneMarking;
    context.lineWidth = 0.8 + projectedEnd.perspective * 1.4;

    for (let lane = 1; lane <= 2; lane += 1) {
        const ratio = -1 + (lane * 2) / 3;
        const startX = projectedStart.x + startHalf * ratio;
        const endX = projectedEnd.x + endHalf * ratio;

        context.beginPath();
        context.moveTo(startX, projectedStart.y);
        context.lineTo(endX, projectedEnd.y);
        context.stroke();
    }

    // Small surface highlights add texture without a per-frame particle system.
    if (surface === 'ice') {
        context.strokeStyle = 'rgba(225, 246, 255, 0.24)';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(middleX - 6, (projectedStart.y + projectedEnd.y) * 0.5);
        context.lineTo(middleX + 6, (projectedStart.y + projectedEnd.y) * 0.5);
        context.stroke();
    }
}

function drawRoad(): void {
    const firstPoint = world.sampleAt(renderDistance);
    const firstChunk = world.chunkAt(renderDistance);

    if (!firstPoint || !firstChunk) return;

    // Clip all road fills and markings to the visible driving surface.
    // This also prevents near-camera geometry from painting outside the canvas.
    context.save();
    context.beginPath();
    context.rect(0, horizonY(), width, height - horizonY());
    context.clip();

    let previousPoint: PathSample = firstPoint;
    let previousChunk: TrackChunk = firstChunk;
    const farDistance = renderDistance + LOOK_AHEAD_DISTANCE;

    for (const chunk of world.chunks) {
        if (chunk.startDistance > farDistance) break;

        for (const point of chunk.points) {
            if (point.distance <= renderDistance + 0.01) continue;
            if (point.distance > farDistance) break;

            if (point.distance > previousPoint.distance + 0.01) {
                drawRoadSlice(
                    previousPoint,
                    point,
                    previousChunk.roadHalfWidth,
                    chunk.roadHalfWidth,
                    BIOMES[chunk.biomeId].palette,
                    chunk.surface
                );
            }

            previousPoint = point;
            previousChunk = chunk;
        }
    }

    context.restore();
}

function drawRoadDust(): void {
    const chunk = renderChunk;

    if (
        !chunk ||
        interpolatedVehicleState.lateralPosition < 0.8 &&
        interpolatedVehicleState.lateralPosition > -0.8
    ) {
        return;
    }

    const screenX = width * 0.5 +
        interpolatedVehicleState.lateralPosition * width * 0.31;
    const baseY = carScreenY() + 24;

    context.fillStyle = chunk.biomeId === 'snow'
        ? 'rgba(238, 248, 255, 0.36)'
        : 'rgba(211, 174, 128, 0.3)';

    for (let index = 0; index < 4; index += 1) {
        const offsetX = (index - 1.5) * 13;
        const offsetY = (index % 2) * 7;
        const radius = 4 + (index % 3) * 2;

        context.beginPath();
        context.arc(screenX + offsetX, baseY + offsetY, radius, 0, Math.PI * 2);
        context.fill();
    }
}

function drawVehicle(): void {
    const chunk = renderChunk;
    const roadHalfWidth = chunk?.roadHalfWidth ?? ROAD_HALF_WIDTH_REFERENCE;
    const roadHalfPixels = width * 0.31 * (roadHalfWidth / ROAD_HALF_WIDTH_REFERENCE);
    const carX = width * 0.5 + interpolatedVehicleState.lateralPosition * roadHalfPixels;

    if (cameraMode === 'cockpit') {
        drawCockpit(context, width, height, interpolatedVehicleState.headingAngle);
        return;
    }

    const carWidth = Math.min(width * 0.36, 218);
    drawPlayerCar(
        context,
        carX,
        carScreenY(),
        carWidth,
        interpolatedVehicleState.headingAngle
    );
}

function updateHud(): void {
    const paletteInfo = currentPalette();
    const speedText = String(Math.round(car.speedMph));
    const distanceText = `${Math.floor(car.distance).toLocaleString()} m`;
    const cameraText = `${getCameraLabel(cameraMode)} camera`;

    if (hudSpeed.textContent !== speedText) hudSpeed.textContent = speedText;
    if (hudDistance.textContent !== distanceText) hudDistance.textContent = distanceText;
    if (hudBiome.textContent !== paletteInfo.label) hudBiome.textContent = paletteInfo.label;
    if (hudCamera.textContent !== cameraText) hudCamera.textContent = cameraText;

    const roadStatusText = currentRoadCondition === 'asphalt'
        ? 'ROAD · GOOD GRIP'
        : currentRoadCondition === 'shoulder'
            ? 'SHOULDER · LOW GRIP'
            : 'OFF-ROAD · RECOVER';
    hudRoadStatus.dataset.condition = currentRoadCondition;
    if (hudRoadStatus.textContent !== roadStatusText) {
        hudRoadStatus.textContent = roadStatusText;
    }
}

function render(): void {
    prepareRenderState();
    const environment = currentPalette();

    context.clearRect(0, 0, width, height);
    drawSkyAndTerrain(environment.palette, environment.biomeId);
    drawScenery();
    drawRoad();
    drawRoadDust();
    drawVehicle();
    updateHud();
}

function setCameraMode(mode: CameraMode): void {
    cameraMode = mode;

    document.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.camera === mode));
    });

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
    car = createCarState(world.sampleAt(0)?.heading ?? 0);
    syncVehicleRenderState();
    elapsedSeconds = 0;
    accumulator = 0;
    lastFrameTime = 0;
    overlay.hidden = true;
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
    previousVehicleState.distance = car.distance;
    previousVehicleState.lateralPosition = car.lateralPosition;
    previousVehicleState.headingAngle = car.headingAngle;

    const chunk = currentChunk();
    const road = world.sampleAt(car.distance);

    if (!chunk || !road) return;

    const result = updateCarPhysics(
        car,
        { steer: getSteeringInput() },
        deltaTime,
        chunk.surface,
        road.heading,
        chunk.roadHalfWidth
    );

    currentRoadCondition = result.roadCondition;

    if (result.crashed) {
        endRun('off-road');
        return;
    }

    elapsedSeconds += deltaTime;

    if (result.roadCondition === 'asphalt') {
        const targetSpeed = 105 + Math.min(48, elapsedSeconds * 0.15);
        accelerateTowards(car, targetSpeed, deltaTime);
    }

    car.distance += car.speedMph * 0.44704 * deltaTime;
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
}

function resetInput(): void {
    keyboardLeft = false;
    keyboardRight = false;
    touchSteering = 0;
}

function bindControls(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach((button) => {
        button.addEventListener('click', () => {
            const value = button.dataset.camera;
            if (value === 'chase' || value === 'cockpit') setCameraMode(value);
        });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-steer]').forEach((button) => {
        const direction = Number(button.dataset.steer) as -1 | 1;

        button.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            touchSteering = direction;
            button.setPointerCapture(event.pointerId);
        });

        const stopSteering = () => {
            if (touchSteering === direction) touchSteering = 0;
        };

        button.addEventListener('pointerup', stopSteering);
        button.addEventListener('pointercancel', stopSteering);
        button.addEventListener('lostpointercapture', stopSteering);
    });

    restartControl.addEventListener('click', restartRun);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', resetInput);
}

function frame(timestamp: number): void {
    const frameDelta = lastFrameTime === 0
        ? 0
        : Math.min((timestamp - lastFrameTime) / 1000, MAX_FRAME_DELTA);

    lastFrameTime = timestamp;

    if (!document.hidden && gameState.isRunning) {
        accumulator += frameDelta;
        let steps = 0;

        while (accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
            simulate(FIXED_STEP);
            accumulator -= FIXED_STEP;
            steps += 1;

            if (!gameState.isRunning) break;
        }

        if (steps >= MAX_STEPS_PER_FRAME) accumulator = 0;

        // Render between the previous and current fixed-step states. This
        // removes visible stepping on 90/120/144 Hz displays without changing physics.
        updateVehicleRenderState(accumulator / FIXED_STEP);
        render();
    }

    if (gameState.isRunning) {
        animationFrame = window.requestAnimationFrame(frame);
    }
}

function start(): void {
    resizeCanvas();
    bindControls();
    setCameraMode('chase');
    window.addEventListener('resize', resizeCanvas);
    animationFrame = window.requestAnimationFrame(frame);
}

function stop(): void {
    window.cancelAnimationFrame(animationFrame);
    window.removeEventListener('resize', resizeCanvas);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', resetInput);
}

document.addEventListener('visibilitychange', () => {
    lastFrameTime = 0;
    accumulator = 0;
    resetInput();
    syncVehicleRenderState();

    if (!document.hidden && gameState.isRunning) {
        render();
    }
});

window.addEventListener('pagehide', stop, { once: true });

start();
