import * as pc from 'playcanvas';

import { CarController, readKeyboardInput } from './car-controller';
import { TrackManager } from './track-manager';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');
const hud = document.querySelector<HTMLElement>('#hud')!;
if (!canvas) throw new Error('Game canvas is missing.');

const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: false, powerPreference: 'high-performance' }
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);

const SEED = 0x51f15e;
// Start well inside the first road tile so the camera never shows the raw
// beginning edge of the generated track behind the car.
const SPAWN_DISTANCE = 42;
const root = app.root;
const track = new TrackManager(app, root, SEED);
const start = track.sampleAt(SPAWN_DISTANCE);
const controller = new CarController(track, start);
const car = controller.state;

function material(color: pc.Color): pc.StandardMaterial {
    const result = new pc.StandardMaterial();
    result.diffuse = color;
    result.update();
    return result;
}

const carMaterial = material(new pc.Color(0.8, 0.12, 0.07));
const glassMaterial = material(new pc.Color(0.12, 0.2, 0.25));

const sun = new pc.Entity('Sun');
sun.addComponent('light', { type: 'directional', intensity: 1 });
sun.setLocalEulerAngles(45, 25, 0);
root.addChild(sun);

const camera = new pc.Entity('Camera');
camera.addComponent('camera', {
    clearColor: new pc.Color(0.52, 0.72, 0.88),
    fov: 65,
    farClip: 650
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

const keys = new Set<string>();

function restart(): void {
    controller.restart(SEED, SPAWN_DISTANCE);
    hud.textContent = '0 MPH · ' + track.getBiomeName(SPAWN_DISTANCE) + ' · W/A/S/D or arrows · R restart';
}

window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    keys.add(key);
    if (key === 'r' && controller.crashed) restart();
});

window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function update(deltaTime: number): void {
    if (controller.crashed) return;

    const dt = Math.min(deltaTime, 0.05);
    track.update(car.distance);
    const result = controller.update(readKeyboardInput(keys), dt);

    if (result.crashed) {
        hud.textContent = 'OFF ROAD — press R to restart';
        return;
    }

    track.update(car.distance);
    vehicle.setPosition(car.x, controller.height, car.z);
    vehicle.setEulerAngles(
        -controller.pitch * pc.math.RAD_TO_DEG,
        car.worldHeading * pc.math.RAD_TO_DEG,
        -controller.bank * pc.math.RAD_TO_DEG
    );

    const forwardX = Math.sin(car.worldHeading);
    const forwardZ = Math.cos(car.worldHeading);
    camera.setPosition(car.x - forwardX * 12, controller.height + 6, car.z - forwardZ * 12);
    camera.lookAt(car.x + forwardX * 7, controller.height + 1, car.z + forwardZ * 7);

    hud.textContent = Math.round(car.speedMph) + ' MPH · ' +
        track.getBiomeName(car.distance) + ' · W/A/S/D or arrows · R restart';
}

track.update(SPAWN_DISTANCE);
vehicle.setPosition(car.x, controller.height, car.z);
camera.setPosition(car.x, controller.height + 6, car.z - 12);
camera.lookAt(car.x, controller.height + 1, car.z + 7);
hud.textContent = '0 MPH · ' + track.getBiomeName(SPAWN_DISTANCE) + ' · W/A/S/D or arrows · R restart';

app.on('update', update);
app.start();
