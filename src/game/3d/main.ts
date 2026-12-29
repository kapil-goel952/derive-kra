import * as pc from 'playcanvas';
import { TrackWorld } from '../world/track-world';
import { createCarState, evaluateRoadBoundary, updateCarPhysics } from '../vehicle/arcade-physics';
import type { DrivingInput } from '../vehicle/arcade-physics';
import type { PathSample, TrackChunk } from '../world/types';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');
const hud = document.querySelector<HTMLElement>('#hud')!;
if (!canvas) throw new Error('Game canvas is missing.');

const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: false, powerPreference: 'high-performance' }
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);

const world = new TrackWorld(0x51f15e);
const start = world.sampleAt(0);
const car = createCarState(start?.heading ?? 0, start?.x ?? 0, start?.z ?? 0);
const root = app.root;

function material(color: pc.Color): pc.StandardMaterial {
    const result = new pc.StandardMaterial();
    result.diffuse = color;
    result.update();
    return result;
}

const roadMaterial = material(new pc.Color(0.16, 0.17, 0.19));
const groundMaterial = material(new pc.Color(0.25, 0.34, 0.22));
const carMaterial = material(new pc.Color(0.8, 0.12, 0.07));
const glassMaterial = material(new pc.Color(0.12, 0.2, 0.25));

const ground = new pc.Entity('Ground');
ground.addComponent('model', { type: 'plane' });
ground.setLocalScale(2000, 1, 2000);
ground.setLocalPosition(0, -0.3, 500);
ground.model!.material = groundMaterial;
root.addChild(ground);

const sun = new pc.Entity('Sun');
sun.addComponent('light', { type: 'directional', intensity: 1 });
sun.setLocalEulerAngles(45, 25, 0);
root.addChild(sun);

const camera = new pc.Entity('Camera');
camera.addComponent('camera', {
    clearColor: new pc.Color(0.52, 0.72, 0.88),
    fov: 65,
    farClip: 500
});
root.addChild(camera);

const vehicle = new pc.Entity('Car');
root.addChild(vehicle);

function addCarPart(name: string, scale: pc.Vec3, position: pc.Vec3, mat: pc.StandardMaterial): void {
    const part = new pc.Entity(name);
    part.addComponent('model', { type: 'box' });
    part.setLocalScale(scale);
    part.setLocalPosition(position);
    part.model!.material = mat;
    vehicle.addChild(part);
}

addCarPart('Body', new pc.Vec3(2, 0.65, 4), new pc.Vec3(0, 0.65, 0), carMaterial);
addCarPart('Cabin', new pc.Vec3(1.5, 0.65, 1.8), new pc.Vec3(0, 1.28, -0.25), glassMaterial);

function createRoadMesh(points: readonly PathSample[], halfWidth: number): pc.Mesh {
    const mesh = new pc.Mesh(app.graphicsDevice);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        const rightX = Math.cos(point.heading);
        const rightZ = -Math.sin(point.heading);

        positions.push(
            point.x - rightX * halfWidth, 0, point.z - rightZ * halfWidth,
            point.x + rightX * halfWidth, 0, point.z + rightZ * halfWidth
        );
        normals.push(0, 1, 0, 0, 1, 0);

        if (i < points.length - 1) {
            const vertex = i * 2;
            indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
        }
    }

    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    return mesh;
}

const roadEntities = new Map<number, { entity: pc.Entity; mesh: pc.Mesh }>();

function syncRoad(): void {
    world.update(car.distance);

    for (const chunk of world.chunks) {
        if (roadEntities.has(chunk.index)) continue;

        const road = new pc.Entity('Road');
        const mesh = createRoadMesh(chunk.points, chunk.roadHalfWidth);
        const instance = new pc.MeshInstance(mesh, roadMaterial);
        instance.castShadow = false;
        instance.receiveShadow = false;
        road.addComponent('render', { meshInstances: [instance] });
        root.addChild(road);
        roadEntities.set(chunk.index, { entity: road, mesh });
    }

    const activeChunks = new Set(world.chunks.map((chunk: TrackChunk) => chunk.index));
    for (const [index, road] of roadEntities) {
        if (activeChunks.has(index)) continue;
        road.entity.destroy();
        road.mesh.destroy();
        roadEntities.delete(index);
    }
}

const keys = new Set<string>();
let crashed = false;

function restart(): void {
    car.x = start?.x ?? 0;
    car.z = start?.z ?? 0;
    car.distance = 0;
    car.speedMph = 0;
    car.worldHeading = start?.heading ?? 0;
    car.yawRate = 0;
    car.offRoadTime = 0;
    world.reset(0x51f15e);

    for (const road of roadEntities.values()) {
        road.entity.destroy();
        road.mesh.destroy();
    }
    roadEntities.clear();
    crashed = false;
    syncRoad();
}

window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    keys.add(key);
    if (key === 'r' && crashed) restart();
});
window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function getInput(): DrivingInput {
    return {
        steer: keys.has('a') || keys.has('arrowleft') ? -1 : keys.has('d') || keys.has('arrowright') ? 1 : 0,
        throttle: keys.has('w') || keys.has('arrowup'),
        brake: keys.has('s') || keys.has('arrowdown')
    };
}

function update(deltaTime: number): void {
    if (crashed) return;

    const dt = Math.min(deltaTime, 0.05);
    const roadBeforeMove = world.projectPosition(car.x, car.z);
    if (!roadBeforeMove) {
        crashed = true;
        hud.textContent = 'OFF ROAD — press R to restart';
        return;
    }

    updateCarPhysics(car, getInput(), dt, roadBeforeMove.surface, roadBeforeMove.heading);
    const roadAfterMove = world.projectPosition(car.x, car.z);
    if (!roadAfterMove) {
        crashed = true;
        hud.textContent = 'OFF ROAD — press R to restart';
        return;
    }

    car.distance = roadAfterMove.distance;
    const boundary = evaluateRoadBoundary(
        car,
        roadAfterMove.lateralOffset / roadAfterMove.roadHalfWidth,
        roadAfterMove.heading,
        roadAfterMove.roadHalfWidth,
        dt
    );

    if (boundary.crashed) {
        crashed = true;
        hud.textContent = 'OFF ROAD — press R to restart';
        return;
    }

    vehicle.setPosition(car.x, 0, car.z);
    vehicle.setEulerAngles(0, car.worldHeading * pc.math.RAD_TO_DEG, 0);

    const forwardX = Math.sin(car.worldHeading);
    const forwardZ = Math.cos(car.worldHeading);
    camera.setPosition(car.x - forwardX * 12, 6, car.z - forwardZ * 12);
    camera.lookAt(car.x + forwardX * 7, 1, car.z + forwardZ * 7);

    hud.textContent = `${Math.round(car.speedMph)} MPH · W/A/S/D or arrows · R restart`;
    syncRoad();
}

syncRoad();
vehicle.setPosition(car.x, 0, car.z);
app.on('update', update);
app.start();
