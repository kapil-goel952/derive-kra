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

const SEGMENT_TEMPLATES: SegmentTemplate[] = [
    { kind: 'straight', delta: 0, baseWeight: 5, minDifficulty: 0 },
    { kind: 'left', delta: -0.12, baseWeight: 2.4, minDifficulty: 0 },
    { kind: 'right', delta: 0.12, baseWeight: 2.4, minDifficulty: 0 },
    { kind: 'wide-left', delta: -0.2, baseWeight: 1.2, minDifficulty: 1 },
    { kind: 'wide-right', delta: 0.2, baseWeight: 1.2, minDifficulty: 1 }
];

const POOL_SIZE = 7;
const BASE_SPEED = 190;
const MAX_SPEED = 430;
const SEGMENT_HEIGHT_RATIO = 0.72;

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');

if (!canvas) {
    throw new Error('Missing #application-canvas element.');
}

const context = canvas.getContext('2d', { alpha: false });

if (!context) {
    throw new Error('This browser does not support the Canvas 2D API.');
}

let width = 0;
let height = 0;
let pixelRatio = 1;
let segmentHeight = 420;
let distance = 0;
let elapsed = 0;
let lastFrame = 0;
let animationFrame = 0;
let nextSeed = 1;
let lastKind: SegmentKind | null = null;

const segments: TrackSegment[] = [];

function resizeCanvas(): void {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    segmentHeight = Math.max(260, height * SEGMENT_HEIGHT_RATIO);

    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    if (segments.length > 0) initializeTrack();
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
        if (template.kind === 'left' && lastKind === 'right') return true;
        if (template.kind === 'right' && lastKind === 'left') return true;
        if (template.kind === lastKind && template.kind !== 'straight') return false;

        const nextOffset = currentOffset + template.delta;
        return nextOffset >= -0.34 && nextOffset <= 0.34;
    });

    const weighted = candidates.map((template) => ({
        template,
        weight: template.baseWeight * (template.kind === 'straight' ? 1 : 1 + difficulty * 0.08)
    }));

    const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = Math.random() * totalWeight;

    for (const entry of weighted) {
        roll -= entry.weight;
        if (roll <= 0) return entry.template;
    }

    return SEGMENT_TEMPLATES[0];
}

function createSegment(y: number, startOffset: number): TrackSegment {
    const difficulty = Math.min(5, elapsed / 24);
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
    const difficulty = Math.min(5, elapsed / 24);
    const candidates = SEGMENT_TEMPLATES.filter((template) => {
        const startOffset = endOffset - template.delta;
        return startOffset >= -0.34 && startOffset <= 0.34 &&
            !(template.kind === lastKind && template.kind !== 'straight');
    });
    const weightFor = (template: SegmentTemplate) => template.baseWeight * (1 + difficulty * 0.04);
    const totalWeight = candidates.reduce((sum, template) => sum + weightFor(template), 0);
    let roll = Math.random() * totalWeight;
    let selected = candidates[0] ?? SEGMENT_TEMPLATES[0];

    for (const template of candidates) {
        roll -= weightFor(template);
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

        let frontMost = segments[0];
        for (const candidate of segments) {
            if (candidate.y < frontMost.y) frontMost = candidate;
        }

        const replacement = createPrecedingSegment(
            frontMost.y - segmentHeight,
            frontMost.startOffset
        );
        segment.y = replacement.y;
        segment.startOffset = replacement.startOffset;
        segment.endOffset = replacement.endOffset;
        segment.template = replacement.template;
        segment.seed = replacement.seed;
    }
}

function roadCenter(offset: number): number {
    return width * 0.5 + offset * Math.min(width * 0.58, 520);
}

function drawBackground(): void {
    const sky = context!.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#101d2a');
    sky.addColorStop(1, '#182c35');
    context!.fillStyle = sky;
    context!.fillRect(0, 0, width, height);

    context!.fillStyle = '#203b35';
    context!.fillRect(0, 0, width * 0.13, height);
    context!.fillRect(width * 0.87, 0, width * 0.13, height);

    context!.fillStyle = '#2b4a3d';
    for (let index = 0; index < 18; index += 1) {
        const y = (index * 97 + (distance * 0.35) % 97) % (height + 40) - 20;
        const leftX = width * 0.055 + Math.sin(index * 12.7) * width * 0.025;
        const rightX = width - leftX;
        drawTree(leftX, y, 0.75 + (index % 3) * 0.12);
        drawTree(rightX, y + 35, 0.75 + (index % 3) * 0.12);
    }
}

function drawTree(x: number, y: number, scale: number): void {
    context!.fillStyle = '#152b27';
    context!.beginPath();
    context!.arc(x + 2 * scale, y + 3 * scale, 13 * scale, 0, Math.PI * 2);
    context!.fill();
    context!.fillStyle = '#47765a';
    context!.beginPath();
    context!.arc(x, y, 13 * scale, 0, Math.PI * 2);
    context!.fill();
}

function drawSegment(segment: TrackSegment): void {
    const topY = segment.y;
    const bottomY = segment.y + segmentHeight;
    const centerTop = roadCenter(segment.startOffset);
    const centerBottom = roadCenter(segment.endOffset);
    const roadWidth = Math.min(width * 0.68, 620);
    const halfRoad = roadWidth * 0.5;
    const bend = (centerBottom - centerTop) * 0.22;
    const controlX = (centerTop + centerBottom) * 0.5 - bend;

    context!.beginPath();
    context!.moveTo(centerTop - halfRoad, topY);
    context!.quadraticCurveTo(controlX - halfRoad, (topY + bottomY) * 0.5, centerBottom - halfRoad, bottomY);
    context!.lineTo(centerBottom + halfRoad, bottomY);
    context!.quadraticCurveTo(controlX + halfRoad, (topY + bottomY) * 0.5, centerTop + halfRoad, topY);
    context!.closePath();
    context!.fillStyle = '#343a40';
    context!.fill();

    context!.lineWidth = 5;
    context!.strokeStyle = '#d7d0b7';
    context!.beginPath();
    context!.moveTo(centerTop - halfRoad, topY);
    context!.quadraticCurveTo(controlX - halfRoad, (topY + bottomY) * 0.5, centerBottom - halfRoad, bottomY);
    context!.moveTo(centerTop + halfRoad, topY);
    context!.quadraticCurveTo(controlX + halfRoad, (topY + bottomY) * 0.5, centerBottom + halfRoad, bottomY);
    context!.stroke();

    context!.lineWidth = 2;
    context!.strokeStyle = '#b5b9b6';
    context!.setLineDash([22, 20]);
    for (let lane = 1; lane <= 2; lane += 1) {
        const laneOffset = -halfRoad + (roadWidth / 3) * lane;
        context!.beginPath();
        context!.moveTo(centerTop + laneOffset, topY);
        context!.quadraticCurveTo(controlX + laneOffset, (topY + bottomY) * 0.5, centerBottom + laneOffset, bottomY);
        context!.stroke();
    }
    context!.setLineDash([]);

    const markerOffset = (randomFromSeed(segment.seed) - 0.5) * 12;
    context!.fillStyle = '#e6e0c8';
    context!.fillRect(centerTop - halfRoad - 15 + markerOffset, topY + 28, 7, 20);
    context!.fillRect(centerTop + halfRoad + 8 - markerOffset, topY + 28, 7, 20);
}

function drawHud(speed: number): void {
    const panelWidth = Math.min(290, width - 32);
    context!.fillStyle = '#07111ddd';
    context!.beginPath();
    context!.roundRect(18, 18, panelWidth, 100, 14);
    context!.fill();

    context!.fillStyle = '#8fe3bd';
    context!.font = '700 11px system-ui, sans-serif';
    context!.fillText('MAP GENERATOR  /  PHASE 01', 34, 42);

    context!.fillStyle = '#f4f7f5';
    context!.font = '700 22px system-ui, sans-serif';
    context!.fillText('ENDLESS ROAD', 34, 70);

    context!.fillStyle = '#b4c4c4';
    context!.font = '12px system-ui, sans-serif';
    context!.fillText(`${Math.floor(distance)} m  ·  ${Math.round(speed)} km/h`, 34, 96);
}

function render(speed: number): void {
    drawBackground();

    for (const segment of segments) drawSegment(segment);

    drawHud(speed);
}

function frame(timestamp: number): void {
    const deltaTime = lastFrame === 0 ? 0 : Math.min((timestamp - lastFrame) / 1000, 0.05);
    lastFrame = timestamp;

    if (!document.hidden) {
        elapsed += deltaTime;
        const difficulty = Math.min(1, elapsed / 150);
        const speed = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * difficulty;
        distance += (speed * deltaTime) / 10;

        for (const segment of segments) segment.y += speed * deltaTime;
        recycleSegments();
        render(speed);
    }

    animationFrame = window.requestAnimationFrame(frame);
}

function start(): void {
    resizeCanvas();
    initializeTrack();
    window.addEventListener('resize', resizeCanvas);
    animationFrame = window.requestAnimationFrame(frame);
}

function stop(): void {
    window.cancelAnimationFrame(animationFrame);
    window.removeEventListener('resize', resizeCanvas);
}

document.addEventListener('visibilitychange', () => {
    lastFrame = 0;
});

window.addEventListener('pagehide', stop, { once: true });

start();
