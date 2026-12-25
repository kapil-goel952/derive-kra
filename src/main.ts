import { drawCockpit, drawPlayerCar } from './game/car';
import {
    CAMERA_MODES,
    getCameraLabel,
    nextCameraMode,
    type CameraMode
} from './game/camera';

import './starter.css';

type SegmentKind = 'straight' | 'left' | 'right' | 'wide-left' | 'wide-right';

interface SegmentTemplate {
    kind: SegmentKind;
    delta: number;
    baseWeight: number;
    minDifficulty: number;
}

interface TrackSegment {
    y: number;
    startOffset: number;
    endOffset: number;
    template: SegmentTemplate;
    seed: number;
}

interface PlayerCar {
    offset: number;
    speed: number;
}

const SEGMENT_TEMPLATES: SegmentTemplate[] = [
    { kind: 'straight', delta: 0, baseWeight: 5, minDifficulty: 0 },
    { kind: 'left', delta: -0.12, baseWeight: 2.4, minDifficulty: 0 },
    { kind: 'right', delta: 0.12, baseWeight: 2.4, minDifficulty: 0 },
    { kind: 'wide-left', delta: -0.2, baseWeight: 1.2, minDifficulty: 1 },
    { kind: 'wide-right', delta: 0.2, baseWeight: 1.2, minDifficulty: 1 }
];

const POOL_SIZE = 8;
const BASE_SPEED = 105;
const MAX_SPEED = 165;
const HORIZON_RATIO = 0.28;
const MAX_PIXEL_RATIO = 1.5;

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');

if (!canvas) {
    throw new Error('Missing #application-canvas element.');
}

// Keep a non-null reference for functions that run after initialization.
const gameCanvas: HTMLCanvasElement = canvas;
const canvasContext = gameCanvas.getContext('2d', { alpha: false });

if (!canvasContext) {
    throw new Error('This browser does not support the Canvas 2D API.');
}

const context: CanvasRenderingContext2D = canvasContext;
const speedValue = document.querySelector<HTMLElement>('#speed-value');
const distanceValue = document.querySelector<HTMLElement>('#distance-value');
const cameraLabel = document.querySelector<HTMLElement>('#camera-label');

if (!speedValue || !distanceValue || !cameraLabel) {
    throw new Error('The game HUD is missing a required display element.');
}

let width = 0;
let height = 0;
let pixelRatio = 1;
let segmentHeight = 240;
let distance = 0;
let elapsed = 0;
let lastFrame = 0;
let animationFrame = 0;
let nextSeed = 1;
let lastKind: SegmentKind | null = null;
let isInitialized = false;
let cameraMode: CameraMode = 'chase';
let keyboardLeft = false;
let keyboardRight = false;
let touchSteering = 0;

const player: PlayerCar = {
    offset: 0,
    speed: BASE_SPEED
};

const segments: TrackSegment[] = [];

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function horizonY(): number {
    return height * HORIZON_RATIO;
}

function resizeCanvas(): void {
    pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    width = window.innerWidth;
    height = window.innerHeight;
    segmentHeight = Math.max(180, height * 0.28);

    gameCanvas.width = Math.round(width * pixelRatio);
    gameCanvas.height = Math.round(height * pixelRatio);
    gameCanvas.style.width = `${width}px`;
    gameCanvas.style.height = `${height}px`;

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    if (isInitialized) {
        initializeTrack();
    }
}

function randomFromSeed(seed: number): number {
    let value = seed | 0;
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    value = value ^ (value >>> 16);
    return (value >>> 0) / 4294967296;
}

function chooseTemplate(currentOffset: number, difficulty: number): SegmentTemplate {
    const candidates = SEGMENT_TEMPLATES.filter((template) => {
        if (difficulty < template.minDifficulty) return false;
        if (template.kind === lastKind && template.kind !== 'straight') return false;

        const nextOffset = currentOffset + template.delta;
        return nextOffset >= -0.34 && nextOffset <= 0.34;
    });

    const totalWeight = candidates.reduce(
        (sum, template) => sum + template.baseWeight,
        0
    );
    let roll = Math.random() * totalWeight;

    for (const template of candidates) {
        roll -= template.baseWeight;
        if (roll <= 0) return template;
    }

    return SEGMENT_TEMPLATES[0];
}

function createSegment(y: number, startOffset: number): TrackSegment {
    const difficulty = Math.min(5, elapsed / 35);
    const template = chooseTemplate(startOffset, difficulty);
    lastKind = template.kind;

    return {
        y,
        startOffset,
        endOffset: startOffset + template.delta,
        template,
        seed: nextSeed++
    };
}

function createPrecedingSegment(y: number, endOffset: number): TrackSegment {
    const difficulty = Math.min(5, elapsed / 35);
    const candidates = SEGMENT_TEMPLATES.filter((template) => {
        if (difficulty < template.minDifficulty) return false;
        if (template.kind === lastKind && template.kind !== 'straight') return false;

        const startOffset = endOffset - template.delta;
        return startOffset >= -0.34 && startOffset <= 0.34;
    });

    const totalWeight = candidates.reduce(
        (sum, template) => sum + template.baseWeight,
        0
    );
    let roll = Math.random() * totalWeight;
    let selected = candidates[0] ?? SEGMENT_TEMPLATES[0];

    for (const template of candidates) {
        roll -= template.baseWeight;
        if (roll <= 0) {
            selected = template;
            break;
        }
    }

    const startOffset = endOffset - selected.delta;
    lastKind = selected.kind;

    return {
        y,
        startOffset,
        endOffset,
        template: selected,
        seed: nextSeed++
    };
}

function initializeTrack(): void {
    segments.length = 0;
    lastKind = null;

    let offset = 0;

    for (let index = 0; index < POOL_SIZE; index += 1) {
        const segment = createSegment((index - 2) * segmentHeight, offset);
        segments.push(segment);
        offset = segment.endOffset;
    }
}

function recycleSegments(): void {
    for (const segment of segments) {
        if (segment.y <= height) continue;

        let farthestSegment = segments[0];

        for (const candidate of segments) {
            if (candidate.y < farthestSegment.y) {
                farthestSegment = candidate;
            }
        }

        const replacement = createPrecedingSegment(
            farthestSegment.y - segmentHeight,
            farthestSegment.startOffset
        );

        segment.y = replacement.y;
        segment.startOffset = replacement.startOffset;
        segment.endOffset = replacement.endOffset;
        segment.template = replacement.template;
        segment.seed = replacement.seed;
    }
}

function perspectiveAt(screenY: number): number {
    return clamp((screenY - horizonY()) / (height - horizonY()), 0, 1);
}

function roadCenter(offset: number, perspective: number): number {
    const availableWidth = width * (0.2 + perspective * 0.28);
    return width * 0.5 + offset * availableWidth;
}

function roadHalfWidth(perspective: number): number {
    return width * (0.14 + perspective * 0.23);
}

function offsetAtScreenY(screenY: number): number {
    for (const segment of segments) {
        const endY = segment.y + segmentHeight;

        if (screenY >= segment.y && screenY <= endY) {
            const progress = clamp((screenY - segment.y) / segmentHeight, 0, 1);
            return segment.startOffset +
                (segment.endOffset - segment.startOffset) * progress;
        }
    }

    return segments.length > 0 ? segments[segments.length - 1].endOffset : 0;
}

function drawDesertRock(x: number, y: number, size: number, shade: string): void {
    context.beginPath();
    context.moveTo(x - size, y + size * 0.25);
    context.lineTo(x - size * 0.62, y - size * 0.52);
    context.lineTo(x - size * 0.12, y - size * 0.83);
    context.lineTo(x + size * 0.58, y - size * 0.55);
    context.lineTo(x + size, y + size * 0.18);
    context.lineTo(x + size * 0.5, y + size * 0.68);
    context.lineTo(x - size * 0.55, y + size * 0.64);
    context.closePath();
    context.fillStyle = shade;
    context.fill();
}

function drawBackground(): void {
    const horizon = horizonY();
    const sky = context.createLinearGradient(0, 0, 0, horizon + 40);
    sky.addColorStop(0, '#8ed3f4');
    sky.addColorStop(1, '#c0e8f4');
    context.fillStyle = sky;
    context.fillRect(0, 0, width, horizon + 45);

    const sunGlow = context.createRadialGradient(
        width * 0.76,
        horizon * 0.3,
        2,
        width * 0.76,
        horizon * 0.3,
        width * 0.34
    );
    sunGlow.addColorStop(0, 'rgba(255, 244, 197, 0.42)');
    sunGlow.addColorStop(1, 'rgba(255, 244, 197, 0)');
    context.fillStyle = sunGlow;
    context.fillRect(0, 0, width, horizon + 30);

    context.fillStyle = '#b94c25';
    context.beginPath();
    context.moveTo(0, horizon + 45);
    context.lineTo(0, horizon * 0.56);
    context.lineTo(width * 0.08, horizon * 0.48);
    context.lineTo(width * 0.18, horizon * 0.2);
    context.lineTo(width * 0.27, horizon * 0.42);
    context.lineTo(width * 0.39, horizon * 0.08);
    context.lineTo(width * 0.49, horizon * 0.37);
    context.lineTo(width * 0.6, horizon * 0.16);
    context.lineTo(width * 0.72, horizon * 0.4);
    context.lineTo(width * 0.84, horizon * 0.12);
    context.lineTo(width, horizon * 0.38);
    context.lineTo(width, horizon + 45);
    context.closePath();
    context.fill();

    context.fillStyle = '#d3652c';
    context.beginPath();
    context.moveTo(0, horizon + 32);
    context.lineTo(0, horizon * 0.72);
    context.lineTo(width * 0.12, horizon * 0.62);
    context.lineTo(width * 0.24, horizon * 0.73);
    context.lineTo(width * 0.37, horizon * 0.48);
    context.lineTo(width * 0.48, horizon * 0.7);
    context.lineTo(width * 0.62, horizon * 0.52);
    context.lineTo(width * 0.73, horizon * 0.73);
    context.lineTo(width * 0.88, horizon * 0.58);
    context.lineTo(width, horizon * 0.7);
    context.lineTo(width, horizon + 32);
    context.closePath();
    context.fill();

    const ground = context.createLinearGradient(0, horizon, 0, height);
    ground.addColorStop(0, '#e97929');
    ground.addColorStop(1, '#f79a31');
    context.fillStyle = ground;
    context.fillRect(0, horizon, width, height - horizon);

    context.fillStyle = 'rgba(255, 185, 88, 0.28)';
    context.beginPath();
    context.moveTo(0, horizon + 55);
    context.quadraticCurveTo(width * 0.28, horizon + 8, width * 0.53, horizon + 65);
    context.quadraticCurveTo(width * 0.77, horizon + 112, width, horizon + 38);
    context.lineTo(width, height);
    context.lineTo(0, height);
    context.closePath();
    context.fill();

    // A small, fixed number of rocks creates movement without spawning scenery objects.
    for (let index = 0; index < 14; index += 1) {
        const progress = (
            index * 79 + distance * (0.45 + (index % 3) * 0.08)
        ) % Math.max(1, height - horizon);
        const y = horizon + progress;
        const depth = perspectiveAt(y);
        const side = index % 2 === 0 ? 1 : -1;
        const x = side === -1
            ? width * (0.035 + (index % 3) * 0.025)
            : width * (0.965 - (index % 3) * 0.025);
        const size = 3 + depth * 15 + (index % 3) * 2;
        drawDesertRock(x, y, size, index % 2 === 0 ? '#c85d2d' : '#df7130');
    }
}

function drawRoadSegment(segment: TrackSegment): void {
    const horizon = horizonY();
    const rawBottom = segment.y + segmentHeight;

    if (rawBottom <= horizon || segment.y >= height + 20) return;

    const topY = Math.max(segment.y, horizon);
    const bottomY = Math.min(rawBottom, height + 20);
    const startProgress = clamp((topY - segment.y) / segmentHeight, 0, 1);
    const endProgress = clamp((bottomY - segment.y) / segmentHeight, 0, 1);
    const startOffset = segment.startOffset +
        (segment.endOffset - segment.startOffset) * startProgress;
    const endOffset = segment.startOffset +
        (segment.endOffset - segment.startOffset) * endProgress;

    const topPerspective = perspectiveAt(topY);
    const bottomPerspective = perspectiveAt(bottomY);
    const topCenter = roadCenter(startOffset, topPerspective);
    const bottomCenter = roadCenter(endOffset, bottomPerspective);
    const topHalf = roadHalfWidth(topPerspective);
    const bottomHalf = roadHalfWidth(bottomPerspective);
    const middleY = (topY + bottomY) * 0.5;
    const controlX = (topCenter + bottomCenter) * 0.5;

    context.save();
    context.beginPath();
    context.rect(0, horizon, width, height - horizon);
    context.clip();

    // Dusty shoulder just outside the asphalt.
    context.beginPath();
    context.moveTo(topCenter - topHalf - 9, topY);
    context.quadraticCurveTo(controlX - bottomHalf - 12, middleY, bottomCenter - bottomHalf - 12, bottomY);
    context.lineTo(bottomCenter + bottomHalf + 12, bottomY);
    context.quadraticCurveTo(controlX + bottomHalf + 12, middleY, topCenter + topHalf + 9, topY);
    context.closePath();
    context.fillStyle = '#d46a2c';
    context.fill();

    // Road surface.
    context.beginPath();
    context.moveTo(topCenter - topHalf, topY);
    context.quadraticCurveTo(controlX - (topHalf + bottomHalf) * 0.5, middleY, bottomCenter - bottomHalf, bottomY);
    context.lineTo(bottomCenter + bottomHalf, bottomY);
    context.quadraticCurveTo(controlX + (topHalf + bottomHalf) * 0.5, middleY, topCenter + topHalf, topY);
    context.closePath();
    context.fillStyle = '#42474a';
    context.fill();

    // Road edge markings.
    context.lineWidth = 2 + bottomPerspective * 3;
    context.strokeStyle = '#f4dfad';
    context.beginPath();
    context.moveTo(topCenter - topHalf, topY);
    context.quadraticCurveTo(controlX - (topHalf + bottomHalf) * 0.5, middleY, bottomCenter - bottomHalf, bottomY);
    context.moveTo(topCenter + topHalf, topY);
    context.quadraticCurveTo(controlX + (topHalf + bottomHalf) * 0.5, middleY, bottomCenter + bottomHalf, bottomY);
    context.stroke();

    // Two lane dividers, scaled with perspective.
    context.strokeStyle = 'rgba(239, 235, 218, 0.78)';
    context.lineWidth = 1 + bottomPerspective * 1.4;
    context.setLineDash([14 + bottomPerspective * 15, 22 + bottomPerspective * 22]);
    context.lineDashOffset = -distance * 0.55;

    for (let lane = 1; lane <= 2; lane += 1) {
        const ratio = -1 + (lane * 2) / 3;
        const laneTopX = topCenter + topHalf * ratio;
        const laneBottomX = bottomCenter + bottomHalf * ratio;

        context.beginPath();
        context.moveTo(laneTopX, topY);
        context.quadraticCurveTo(
            (laneTopX + laneBottomX) * 0.5,
            middleY,
            laneBottomX,
            bottomY
        );
        context.stroke();
    }

    context.setLineDash([]);
    context.restore();
}

function drawRoad(): void {
    for (const segment of segments) {
        drawRoadSegment(segment);
    }
}

function drawVehicle(): void {
    const carScreenY = height * 0.73;
    const perspective = perspectiveAt(carScreenY);
    const trackOffset = offsetAtScreenY(carScreenY);
    const cameraFollowOffset = cameraMode === 'cockpit' ? -player.offset * 0.58 : 0;
    const center = roadCenter(trackOffset + cameraFollowOffset, perspective);
    const halfWidth = roadHalfWidth(perspective);
    const carX = center + player.offset * halfWidth * 0.88;
    const carWidth = Math.min(width * 0.49, 270);

    if (cameraMode === 'cockpit') {
        drawCockpit(context, width, height);
        return;
    }

    drawPlayerCar(
        context,
        carX,
        height * 0.73,
        carWidth,
        cameraMode === 'front' ? 'front' : 'rear'
    );
}

function updateHud(): void {
    const speedText = String(Math.round(player.speed));
    const distanceText = `${Math.floor(distance).toLocaleString()} m`;
    const cameraText = `${getCameraLabel(cameraMode)} camera`;

    if (speedValue.textContent !== speedText) speedValue.textContent = speedText;
    if (distanceValue.textContent !== distanceText) distanceValue.textContent = distanceText;
    if (cameraLabel.textContent !== cameraText) cameraLabel.textContent = cameraText;
}

function render(): void {
    drawBackground();
    drawRoad();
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

function applySteering(deltaTime: number): void {
    const keyboardSteering = Number(keyboardRight) - Number(keyboardLeft);
    const steering = touchSteering !== 0 ? touchSteering : keyboardSteering;

    player.offset = clamp(player.offset + steering * deltaTime * 1.25, -0.82, 0.82);
}

function frame(timestamp: number): void {
    const deltaTime = lastFrame === 0
        ? 0
        : Math.min((timestamp - lastFrame) / 1000, 0.05);

    lastFrame = timestamp;

    if (!document.hidden) {
        elapsed += deltaTime;

        const accelerationProgress = Math.min(1, elapsed / 180);
        const targetSpeed = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * accelerationProgress;
        player.speed += (targetSpeed - player.speed) * Math.min(1, deltaTime * 0.3);

        applySteering(deltaTime);
        distance += player.speed * 0.44704 * deltaTime;

        const trackSpeed = 165 + (player.speed - BASE_SPEED) * 1.05;

        for (const segment of segments) {
            segment.y += trackSpeed * deltaTime;
        }

        recycleSegments();
        render();
    }

    animationFrame = window.requestAnimationFrame(frame);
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
    } else if (!event.repeat && ['1', '2', '3'].includes(key)) {
        const selectedMode = CAMERA_MODES[Number(key) - 1];
        if (selectedMode) setCameraMode(selectedMode);
    }
}

function handleKeyUp(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();

    if (key === 'arrowleft' || key === 'a') keyboardLeft = false;
    if (key === 'arrowright' || key === 'd') keyboardRight = false;
}

function bindControls(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach((button) => {
        button.addEventListener('click', () => {
            const selectedMode = button.dataset.camera;
            if (CAMERA_MODES.includes(selectedMode as CameraMode)) {
                setCameraMode(selectedMode as CameraMode);
            }
        });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-steer]').forEach((button) => {
        const direction = Number(button.dataset.steer);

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

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
}

function resetControls(): void {
    keyboardLeft = false;
    keyboardRight = false;
    touchSteering = 0;
}

function start(): void {
    resizeCanvas();
    isInitialized = true;
    initializeTrack();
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
}

document.addEventListener('visibilitychange', () => {
    lastFrame = 0;
    resetControls();
});

window.addEventListener('pagehide', stop, { once: true });

start();
