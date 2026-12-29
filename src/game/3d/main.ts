import * as pc from 'playcanvas';
import { TrackWorld } from '../world/track-world';
import { createCarState, evaluateRoadBoundary, updateCarPhysics } from '../vehicle/arcade-physics';
import type { DrivingInput } from '../vehicle/arcade-physics';
import type { PathSample, TrackChunk } from '../world/types';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');
const hud = document.querySelector<HTMLElement>('#hud');
if (!canvas || !hud) throw new Error('Game canvas or HUD is missing.');

const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: false, powerPreference: 'high-performance' },
    keyboard: new pc.Keyboard(window)
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
app.scene.ambientLight = new pc.Color(0.55, 0.55, 0.55);

const world = new TrackWorld(0x51f15e);
const start = world.sampleAt(0);
const car = createCarState(start?.heading ?? 0, start?.x ?? 0, start?.z ?? 0);
const roadMaterial = new pc.StandardMaterial();
roadMaterial.diffuse = new pc.Color(0.16, 0.17, 0.19);
roadMaterial.update();
const groundMaterial = new pc.StandardMaterial();
groundMaterial.diffuse = new pc.Color(0.25, 0.34, 0.22);
groundMaterial.update();
const carMaterial = new pc.StandardMaterial();
carMaterial.diffuse = new pc.Color(0.8, 0.12, 0.07);
carMaterial.update();
const glassMaterial = new pc.StandardMaterial();
glassMaterial.diffuse = new pc.Color(0.12, 0.2, 0.25);
glassMaterial.update();
const tyreMaterial = new pc.StandardMaterial();
tyreMaterial.diffuse = new pc.Color(0.025, 0.025, 0.025);
tyreMaterial.update();

const root = app.root;
const ground = new pc.Entity('Ground');
ground.addComponent('model', { type: 'plane' });
ground.setLocalScale(2000, 1, 2000);
ground.setLocalPosition(0, -0.3, 500);
ground.model!.material = groundMaterial;
root.addChild(ground);

const sun = new pc.Entity('Sun');
sun.addComponent('light', { type: 'directional', intensity: 1.1 });
sun.setLocalEulerAngles(45, 25, 0);
root.addChild(sun);

const camera = new pc.Entity('Camera');
camera.addComponent('camera', { clearColor: new pc.Color(0.52, 0.72, 0.88), fov: 65, farClip: 500 });
root.addChild(camera);

const vehicle = new pc.Entity('Car');
root.addChild(vehicle);
function box(name: string, scale: pc.Vec3, position: pc.Vec3, material: pc.StandardMaterial): pc.Entity {
    const part = new pc.Entity(name);
    part.addComponent('model', { type: 'box' });
    part.setLocalScale(scale);
    part.setLocalPosition(position);
    part.model!.material = material;
    vehicle.addChild(part);
    return part;
}
box('Body', new pc.Vec3(2, 0.65, 4), new pc.Vec3(0, 0.65, 0), carMaterial);
box('Cabin', new pc.Vec3(1.5, 0.65, 1.8), new pc.Vec3(0, 1.28, -0.25), glassMaterial);

const wheels: pc.Entity[] = [];
for (const z of [-1.35, 1.35]) {
    for (const x of [-1.05, 1.05]) {
        const wheel = new pc.Entity('Wheel');
        wheel.addComponent('model', { type: 'cylinder' });
        wheel.setLocalScale(0.48, 0.28, 0.48);
        wheel.setLocalPosition(x, 0.42, z);
        wheel.setLocalEulerAngles(0, 0, 90);
        wheel.model!.material = tyreMaterial;
        vehicle.addChild(wheel);
        wheels.push(wheel);
    }
}

function roadMesh(points: readonly PathSample[], halfWidth: number): pc.Mesh {
    const mesh = new pc.Mesh(app.graphicsDevice);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const rx = Math.cos(p.heading);
        const rz = -Math.sin(p.heading);
        positions.push(p.x - rx * halfWidth, 0, p.z - rz * halfWidth);
        positions.push(p.x + rx * halfWidth, 0, p.z + rz * halfWidth);
        normals.push(0, 1, 0, 0, 1, 0);
        if (i < points.length - 1) {
            const v = i * 2;
            indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
        }
    }
    mesh.setPositions(positions);
    mesh.setNormals(normals);
    mesh.setIndices(indices);
    mesh.update(pc.PRIMITIVE_TRIANGLES);
    return mesh;
}

const roadChunks = new Map<number, pc.Entity>();
function syncRoad(): void {
    world.update(car.distance);
    for (const chunk of world.chunks) {
        if (roadChunks.has(chunk.index)) continue;
        const entity = new pc.Entity('Road');
        const instance = new pc.MeshInstance(roadMesh(chunk.points, chunk.roadHalfWidth), roadMaterial);
        instance.castShadow = false;
        instance.receiveShadow = false;
        entity.addComponent('render', { meshInstances: [instance] });
        root.addChild(entity);
        roadChunks.set(chunk.index, entity);
    }
    const active = new Set(world.chunks.map((chunk: TrackChunk) => chunk.index));
    for (const [id, entity] of roadChunks) {
        if (active.has(id)) continue;
        entity.destroy();
        roadChunks.delete(id);
    }
}

const keys = new Set<string>();
window.addEventListener('keydown', (event) => {
    keys.add(event.key.toLowerCase());
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(event.key.toLowerCase())) event.preventDefault();
    if (event.key.toLowerCase() === 'r' && crashed) restart();
});
window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));

function input(): DrivingInput {
    return {
        steer: keys.has('a') || keys.has('arrowleft') ? -1 : keys.has('d') || keys.has('arrowright') ? 1 : 0,
        throttle: keys.has('w') || keys.has('arrowup'),
        brake: keys.has('s') || keys.has('arrowdown')
    };
}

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
    crashed = false;
    syncRoad();
}

function update(dt: number): void {
    if (crashed) return;
    const step = Math.min(dt, 0.05);
    const path = world.sampleAt(car.distance);
    if (!path) return;
    updateCarPhysics(car, input(), step, world.chunkAt(car.distance)?.surface ?? 'asphalt', path.heading);
    const projection = world.projectPosition(car.x, car.z);
    if (projection && evaluateRoadBoundary(car, projection.lateralOffset / projection.roadHalfWidth, projection.heading, projection.roadHalfWidth, step).crashed) {
        crashed = true;
        hud.textContent = 'OFF ROAD — press R to restart';
    }
    car.distance += car.speedMph * 0.44704 * step;
    vehicle.setPosition(car.x, 0, car.z);
    vehicle.setEulerAngles(0, car.worldHeading * pc.math.RAD_TO_DEG, 0);
    for (const wheel of wheels) wheel.rotateLocal(car.speedMph * step * 0.09, 0, 0);
    const forwardX = Math.sin(car.worldHeading);
    const forwardZ = Math.cos(car.worldHeading);
    camera.setPosition(car.x - forwardX * 12, 6, car.z - forwardZ * 12);
    camera.lookAt(car.x + forwardX * 7, 1, car.z + forwardZ * 7);
    hud.textContent = `${Math.round(car.speedMph)} MPH  ·  W/A/S/D or arrow keys  ·  R restart`;
    syncRoad();
}

syncRoad();
vehicle.setPosition(car.x, 0, car.z);
app.on('update', update);
app.start();
