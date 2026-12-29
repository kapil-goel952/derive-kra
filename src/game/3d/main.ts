import * as pc from 'playcanvas';

import { GameState } from '../core/game-state';
import { TrackWorld } from '../world/track-world';
import { createCarState, evaluateRoadBoundary, updateCarPhysics } from '../vehicle/arcade-physics';
import type { DrivingInput } from '../vehicle/arcade-physics';
import { createMapReadyMaterial } from './pbr-materials';
import type { PathSample, TrackChunk } from '../world/types';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');
if (!canvas) throw new Error('Missing game canvas.');
const speedHud = document.querySelector<HTMLElement>('#speed-value');
const distanceHud = document.querySelector<HTMLElement>('#distance-value');
const biomeHud = document.querySelector<HTMLElement>('#biome-value');
const cameraHud = document.querySelector<HTMLElement>('#camera-label');
const roadHud = document.querySelector<HTMLElement>('#road-status');
const gameOver = document.querySelector<HTMLElement>('#game-over');
const gameOverTitle = document.querySelector<HTMLElement>('#game-over-title');
const gameOverMessage = document.querySelector<HTMLElement>('#game-over-message');
const restartButton = document.querySelector<HTMLButtonElement>('#restart-button');
if (!speedHud || !distanceHud || !biomeHud || !cameraHud || !roadHud || !gameOver || !gameOverTitle || !gameOverMessage || !restartButton) {
    throw new Error('The game HUD is incomplete.');
}

const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: true, powerPreference: 'high-performance' },
    mouse: new pc.Mouse(canvas),
    keyboard: new pc.Keyboard(window)
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
app.scene.ambientLight = new pc.Color(0.48, 0.52, 0.58);
Reflect.set(app.scene, 'fog', pc.FOG_EXP);
app.scene.fogDensity = 0.0018;
app.scene.fogColor = new pc.Color(0.62, 0.72, 0.78);


const world = new TrackWorld(0x51f15e);
const initial = world.sampleAt(0);
const car = createCarState(initial?.heading ?? 0, initial?.x ?? 0, initial?.z ?? 0);
const state = new GameState();
const root = app.root;

const cameraEntity = new pc.Entity('Perspective follow camera');
cameraEntity.addComponent('camera', {
    clearColor: new pc.Color(0.48, 0.7, 0.86),
    fov: 66,
    nearClip: 0.1,
    farClip: 650,
    frustumCulling: true
});
root.addChild(cameraEntity);

const sun = new pc.Entity('Directional sun');
sun.addComponent('light', {
    type: 'directional',
    color: new pc.Color(1, 0.94, 0.82),
    intensity: 1.65,
    castShadows: true,
    shadowResolution: 1024,
    shadowDistance: 180,
    normalOffsetBias: 0.04,
    shadowType: pc.SHADOW_PCF3
});
sun.setLocalEulerAngles(48, -32, 0);
root.addChild(sun);

const fill = new pc.Entity('Sky fill');
fill.addComponent('light', {
    type: 'omni',
    color: new pc.Color(0.52, 0.67, 0.9),
    intensity: 0.28,
    range: 180
});
fill.setLocalPosition(0, 35, 0);
root.addChild(fill);

function material(color: pc.Color, roughness = 0.85, metalness = 0): pc.StandardMaterial {
    return createMapReadyMaterial(color, roughness, metalness);
}

const asphalt = material(new pc.Color(0.105, 0.12, 0.14), 0.92);
const roadEdge = material(new pc.Color(0.84, 0.82, 0.72), 0.8);
const lanePaint = material(new pc.Color(0.95, 0.91, 0.72), 0.65);
const grass = material(new pc.Color(0.19, 0.31, 0.16), 1);
const carPaint = material(new pc.Color(0.82, 0.12, 0.055), 0.26, 0.62);
const glass = material(new pc.Color(0.08, 0.17, 0.23), 0.18, 0.28);
const rubber = material(new pc.Color(0.025, 0.03, 0.035), 0.98);
const bark = material(new pc.Color(0.22, 0.12, 0.065), 1);
const foliage = material(new pc.Color(0.12, 0.3, 0.13), 0.96);
const rockMaterial = material(new pc.Color(0.35, 0.36, 0.34), 1);

type PrimitiveType = 'box' | 'capsule' | 'cone' | 'cylinder' | 'sphere' | 'plane' | 'torus';

function addPrimitive(parent: pc.Entity, name: string, type: PrimitiveType, scale: pc.Vec3, mat: pc.StandardMaterial, position = new pc.Vec3()): pc.Entity {
    const entity = new pc.Entity(name);
    entity.addComponent('model', { type });
    entity.model!.material = mat;
    entity.setLocalScale(scale);
    entity.setLocalPosition(position);
    entity.model!.castShadows = true;
    entity.model!.receiveShadows = true;
    parent.addChild(entity);
    return entity;
}

const terrain = new pc.Entity('Biome terrain');
terrain.addComponent('model', { type: 'plane' });
terrain.setLocalScale(1400, 1, 1400);
terrain.setLocalPosition(0, -0.42, 450);
terrain.model!.material = grass;
terrain.model!.receiveShadows = true;
root.addChild(terrain);

const vehicle = new pc.Entity('Player vehicle');
root.addChild(vehicle);
addPrimitive(vehicle, 'Chassis', 'box', new pc.Vec3(2.25, 0.62, 4.35), carPaint, new pc.Vec3(0, 0.72, 0));
addPrimitive(vehicle, 'Cabin', 'box', new pc.Vec3(1.62, 0.68, 1.9), glass, new pc.Vec3(0, 1.32, -0.25));
addPrimitive(vehicle, 'Front bumper', 'box', new pc.Vec3(2.18, 0.2, 0.25), carPaint, new pc.Vec3(0, 0.53, 2.15));
const wheels: { pivot: pc.Entity; spin: pc.Entity; front: boolean }[] = [];
for (const z of [-1.38, 1.42]) {
    for (const x of [-1.12, 1.12]) {
        const pivot = new pc.Entity(z > 0 ? 'Front wheel steering pivot' : 'Rear wheel pivot');
        pivot.setLocalPosition(x, 0.48, z);
        vehicle.addChild(pivot);
        const wheel = addPrimitive(pivot, 'Tyre', 'cylinder', new pc.Vec3(0.48, 0.28, 0.48), rubber);
        wheel.setLocalEulerAngles(0, 0, 90);
        wheels.push({ pivot, spin: wheel, front: z > 0 });
    }
}

const roadEntities = new Map<number, pc.Entity[]>();
const sceneryEntities = new Map<number, pc.Entity[]>();
const builtChunkIds = new Set<number>();
const obstacleColliders: { x: number; z: number; radius: number }[] = [];

function sampleAtChunk(chunk: TrackChunk, progress: number): PathSample | null {
    const distance = chunk.startDistance + (chunk.endDistance - chunk.startDistance) * progress;
    return world.sampleAt(distance);
}

function createRibbonMesh(points: readonly PathSample[], halfWidth: number): pc.Mesh {
    const mesh = new pc.Mesh(app.graphicsDevice);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < points.length; i += 1) {
        const point = points[i];
        if (!point) continue;
        const rightX = Math.cos(point.heading);
        const rightZ = -Math.sin(point.heading);
        positions.push(
            point.x - rightX * halfWidth, 0, point.z - rightZ * halfWidth,
            point.x + rightX * halfWidth, 0, point.z + rightZ * halfWidth
        );
        normals.push(0, 1, 0, 0, 1, 0);
        const v = point.distance * 0.08;
        uvs.push(0, v, 1, v);

        if (i < points.length - 1) {
            const vertex = i * 2;
            indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
        }
    }

    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, uvs);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    return mesh;
}

function createMarkingsMesh(points: readonly PathSample[], roadHalfWidth: number): pc.Mesh {
    const mesh = new pc.Mesh(app.graphicsDevice);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertex = 0;

    const addStrip = (a: PathSample, b: PathSample, offset: number, width: number): void => {
        const rightAX = Math.cos(a.heading);
        const rightAZ = -Math.sin(a.heading);
        const rightBX = Math.cos(b.heading);
        const rightBZ = -Math.sin(b.heading);
        const half = width * 0.5;
        const centerAX = a.x + rightAX * offset;
        const centerAZ = a.z + rightAZ * offset;
        const centerBX = b.x + rightBX * offset;
        const centerBZ = b.z + rightBZ * offset;
        positions.push(
            centerAX - rightAX * half, 0.045, centerAZ - rightAZ * half,
            centerAX + rightAX * half, 0.045, centerAZ + rightAZ * half,
            centerBX - rightBX * half, 0.045, centerBZ - rightBZ * half,
            centerBX + rightBX * half, 0.045, centerBZ + rightBZ * half
        );
        for (let n = 0; n < 4; n += 1) normals.push(0, 1, 0);
        uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
        indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
        vertex += 4;
    };

    for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i];
        const b = points[i + 1];
        if (!a || !b) continue;
        addStrip(a, b, -roadHalfWidth * 0.94, 0.16);
        addStrip(a, b, roadHalfWidth * 0.94, 0.16);
        if (i % 3 === 0) addStrip(a, b, 0, 0.13);
    }

    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setUvs(0, uvs);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    return mesh;
}

function addRoadChunk(chunk: TrackChunk): void {
    if (builtChunkIds.has(chunk.index)) return;
    const entities: pc.Entity[] = [];

    const roadEntity = new pc.Entity('Batched low-poly road ribbon');
    const roadInstance = new pc.MeshInstance(createRibbonMesh(chunk.points, chunk.roadHalfWidth), asphalt);
    roadInstance.castShadow = false;
    roadInstance.receiveShadow = true;
    roadEntity.addComponent('render', { meshInstances: [roadInstance] });
    root.addChild(roadEntity);
    entities.push(roadEntity);

    const markingsEntity = new pc.Entity('Batched road markings');
    const markingsInstance = new pc.MeshInstance(createMarkingsMesh(chunk.points, chunk.roadHalfWidth), roadEdge);
    markingsInstance.castShadow = false;
    markingsInstance.receiveShadow = false;
    markingsEntity.addComponent('render', { meshInstances: [markingsInstance] });
    root.addChild(markingsEntity);
    entities.push(markingsEntity);

    roadEntities.set(chunk.index, entities);
    builtChunkIds.add(chunk.index);
}

function addSceneryChunk(chunk: TrackChunk): void {
    if (sceneryEntities.has(chunk.index)) return;
    const entities: pc.Entity[] = [];
    for (const socket of chunk.scenerySockets) {
        const sample = sampleAtChunk(chunk, socket.progress);
        if (!sample) continue;
        const side = socket.side;
        const offset = chunk.roadHalfWidth + socket.offset + 5.2;
        const x = sample.x + Math.cos(sample.heading) * offset * side;
        const z = sample.z - Math.sin(sample.heading) * offset * side;
        const tree = socket.scale > 0.95 && (chunk.biomeId === 'snow' || chunk.biomeId === 'jungle' || chunk.biomeId === 'mountain');
        const group = new pc.Entity(tree ? 'Procedural tree' : 'Roadside rock');
        group.setLocalPosition(x, 0, z);
        group.setLocalEulerAngles(0, (socket.id.length * 31 % 360), 0);
        root.addChild(group);
        if (tree) {
            addPrimitive(group, 'Tree trunk', 'cylinder', new pc.Vec3(0.48 * socket.scale, 3.2 * socket.scale, 0.48 * socket.scale), bark, new pc.Vec3(0, 1.6 * socket.scale, 0));
            addPrimitive(group, 'Tree crown lower', 'cone', new pc.Vec3(3.2 * socket.scale, 4.0 * socket.scale, 3.2 * socket.scale), foliage, new pc.Vec3(0, 4.1 * socket.scale, 0));
            addPrimitive(group, 'Tree crown upper', 'cone', new pc.Vec3(2.4 * socket.scale, 3.0 * socket.scale, 2.4 * socket.scale), foliage, new pc.Vec3(0, 6.0 * socket.scale, 0));
        } else {
            const rock = addPrimitive(group, 'Low-poly boulder', 'sphere', new pc.Vec3(2.4 * socket.scale, 1.5 * socket.scale, 2.1 * socket.scale), rockMaterial, new pc.Vec3(0, 0.7 * socket.scale, 0));
            rock.setLocalEulerAngles(socket.scale * 13, socket.scale * 29, socket.scale * 7);
        }
        obstacleColliders.push({ x, z, radius: tree ? 1.55 * socket.scale : 1.8 * socket.scale });
        entities.push(group);
    }
    sceneryEntities.set(chunk.index, entities);
}

function syncTrackGeometry(): void {
    world.update(car.distance);
    for (const chunk of world.chunks) {
        addRoadChunk(chunk);
        addSceneryChunk(chunk);
    }
    const live = new Set(world.chunks.map((chunk) => chunk.index));
    for (const [id, entities] of roadEntities) {
        if (live.has(id)) continue;
        for (const entity of entities) entity.destroy();
        roadEntities.delete(id);
        builtChunkIds.delete(id);
    }
    for (const [id, entities] of sceneryEntities) {
        if (live.has(id)) continue;
        for (const entity of entities) entity.destroy();
        sceneryEntities.delete(id);
    }
}

let chaseCamera = true;
let steering: -1 | 0 | 1 = 0;
let throttle = false;
let brake = false;
let keyboardLeft = false;
let keyboardRight = false;
let keyboardThrottle = false;
let keyboardBrake = false;

function input(): DrivingInput {
    const steer = keyboardLeft || steering === -1 ? -1 : keyboardRight || steering === 1 ? 1 : 0;
    return { steer, throttle: throttle || keyboardThrottle, brake: brake || keyboardBrake };
}

function setPedal(button: HTMLButtonElement, active: boolean): void {
    const kind = button.dataset.pedal;
    if (kind === 'throttle') throttle = active;
    if (kind === 'brake') brake = active;
    button.classList.toggle('is-active', active);
}
document.querySelectorAll<HTMLButtonElement>('[data-pedal]').forEach((button) => {
    button.addEventListener('pointerdown', (event) => { event.preventDefault(); button.setPointerCapture(event.pointerId); setPedal(button, true); });
    const release = () => setPedal(button, false);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
});
document.querySelectorAll<HTMLButtonElement>('[data-steer]').forEach((button) => {
    button.addEventListener('pointerdown', (event) => { event.preventDefault(); steering = Number(button.dataset.steer) as -1 | 1; });
    const release = () => { steering = 0; };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('pointerleave', release);
});
window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) event.preventDefault();
    if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') keyboardLeft = true;
    if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') keyboardRight = true;
    if (event.key === 'ArrowUp' || event.key.toLowerCase() === 'w') keyboardThrottle = true;
    if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') keyboardBrake = true;
    if (event.key.toLowerCase() === 'c') chaseCamera = !chaseCamera;
});
window.addEventListener('keyup', (event) => {
    if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') keyboardLeft = false;
    if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') keyboardRight = false;
    if (event.key === 'ArrowUp' || event.key.toLowerCase() === 'w') keyboardThrottle = false;
    if (event.key === 'ArrowDown' || event.key.toLowerCase() === 's') keyboardBrake = false;
});
document.querySelectorAll<HTMLButtonElement>('[data-camera]').forEach((button) => {
    button.addEventListener('click', () => { chaseCamera = button.dataset.camera === 'chase'; });
});
restartButton.addEventListener('click', () => {
    state.reset();
    car.x = initial?.x ?? 0; car.z = initial?.z ?? 0; car.distance = 0; car.speedMph = 0;
    car.worldHeading = initial?.heading ?? 0; car.yawRate = 0; car.offRoadTime = 0;
    gameOver.hidden = true;
    syncTrackGeometry();
});

let cameraPosition = new pc.Vec3(0, 8, -15);
let cameraTarget = new pc.Vec3(0, 1, 8);
let fpsAccumulator = 0;
let fpsFrames = 0;

function updateCamera(dt: number): void {
    const forwardX = Math.sin(car.worldHeading);
    const forwardZ = Math.cos(car.worldHeading);
    const distance = chaseCamera ? 13.5 : 0.2;
    const height = chaseCamera ? 6.2 : 2.25;
    const desired = new pc.Vec3(car.x - forwardX * distance, height, car.z - forwardZ * distance);
    const target = new pc.Vec3(car.x + forwardX * (chaseCamera ? 8 : 10), chaseCamera ? 1.3 : 2.1, car.z + forwardZ * (chaseCamera ? 8 : 10));
    const damping = 1 - Math.exp(-5.5 * dt);
    cameraPosition.lerp(cameraPosition, desired, damping);
    cameraTarget.lerp(cameraTarget, target, damping);
    cameraEntity.setPosition(cameraPosition);
    cameraEntity.lookAt(cameraTarget);
    const camera = cameraEntity.camera!;
    camera.fov = 64 + Math.min(9, car.speedMph * 0.055);
}

function updateHud(): void {
    speedHud!.textContent = Math.round(car.speedMph).toString();
    distanceHud!.textContent = Math.floor(car.distance).toLocaleString() + ' m';
    biomeHud!.textContent = world.biomeAt(car.distance).current.name;
    cameraHud!.textContent = chaseCamera ? '3rd person camera · 3D' : '1st person camera · 3D';
    roadHud!.textContent = 'ROAD · ' + (car.lateralPosition < 0.9 && car.lateralPosition > -0.9 ? 'GOOD GRIP' : 'LOW GRIP');
}

function update(delta: number): void {
    if (!state.isRunning) return;
    const dt = Math.min(delta, 0.05);
    const path = world.sampleAt(car.distance);
    if (!path) return;
    updateCarPhysics(car, input(), dt, world.chunkAt(car.distance)?.surface ?? 'asphalt', path.heading);
    const projection = world.projectPosition(car.x, car.z);
    if (projection) {
        const result = evaluateRoadBoundary(car, projection.lateralOffset / Math.max(0.1, projection.roadHalfWidth), projection.heading, projection.roadHalfWidth, dt);
        if (result.crashed) {
            state.finish('off-road');
            gameOverTitle!.textContent = 'You left the road!';
            gameOverMessage!.textContent = 'You crossed the track boundary. Try braking before the next corner.';
            gameOver!.hidden = false;
        }
    }
    car.distance += (car.speedMph * 0.44704) * dt;
    vehicle.setPosition(car.x, 0, car.z);
    vehicle.setEulerAngles(0, car.worldHeading * pc.math.RAD_TO_DEG, 0);
    const wheelSpeed = car.speedMph * 0.09;
    for (const wheel of wheels) {
        if (wheel.front) wheel.pivot.setLocalEulerAngles(0, car.steeringAngle * pc.math.RAD_TO_DEG, 0);
        wheel.spin.rotateLocal(wheelSpeed * dt * 60, 0, 0);
    }
    syncTrackGeometry();
    updateCamera(dt);
    updateHud();
}

app.on('update', (dt: number) => {
    update(dt);
    fpsAccumulator += dt;
    fpsFrames += 1;
    if (fpsAccumulator >= 1) {
        canvas.dataset.fps = Math.round(fpsFrames / fpsAccumulator).toString();
        fpsAccumulator = 0;
        fpsFrames = 0;
    }
});

const sky = new pc.Entity('Sky atmosphere anchor');
sky.setLocalPosition(0, 0, 0);
root.addChild(sky);
syncTrackGeometry();
updateCamera(1 / 60);
updateHud();
app.start();

window.addEventListener('resize', () => app.resizeCanvas());
