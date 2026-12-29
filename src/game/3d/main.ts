import * as pc from 'playcanvas';

import { CarController, readKeyboardInput } from './car-controller';
import { TrackManager } from './track-manager';

const canvas = document.querySelector<HTMLCanvasElement>('#application-canvas');
const hud = document.querySelector<HTMLElement>('#hud')!;
const restartButton = document.querySelector<HTMLButtonElement>('#restart-button')!;
if (!canvas) throw new Error('The game canvas is missing.');

const controlButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-control]')
);

const app = new pc.Application(canvas, {
    graphicsDeviceOptions: { antialias: false, powerPreference: 'high-performance' }
});
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);

function createRunSeed(): number {
    const value = new Uint32Array(1);
    try {
        window.crypto.getRandomValues(value);
    } catch {
        value[0] = Math.floor(Math.random() * 0x1_0000_0000);
    }
    return value[0] || 1;
}

let runSeed = createRunSeed();
const SPAWN_DISTANCE = 42;
const root = app.root;
const track = new TrackManager(app, root, runSeed);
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

function addCarPart(
    name: string,
    scale: pc.Vec3,
    position: pc.Vec3,
    mat: pc.StandardMaterial
): void {
    const part = new pc.Entity(name);
    part.addComponent('model', { type: 'box' });
    part.setLocalScale(scale);
    part.setLocalPosition(position);
    part.model!.material = mat;
    vehicle.addChild(part);
}

addCarPart('Body', new pc.Vec3(2, 0.65, 4), new pc.Vec3(0, 0.65, 0), carMaterial);
addCarPart('Cabin', new pc.Vec3(1.5, 0.65, 1.8), new pc.Vec3(0, 1.28, -0.25), glassMaterial);

const keyboardKeys = new Set<string>();
const touchKeys = new Set<string>();

const controlKeyMap: Record<string, readonly string[]> = {
    left: ['a', 'arrowleft'],
    right: ['d', 'arrowright'],
    brake: ['s', 'arrowdown'],
    throttle: ['w', 'arrowup']
};

const touchKeyMap: Record<string, string> = {
    left: 'a',
    right: 'd',
    brake: 's',
    throttle: 'w'
};

function getCombinedKeys(): Set<string> {
    return new Set([...keyboardKeys, ...touchKeys]);
}

function updateControlButtons(): void {
    for (const button of controlButtons) {
        const control = button.dataset.control ?? '';
        const aliases = controlKeyMap[control] ?? [];
        const touchKey = touchKeyMap[control];
        const active = aliases.some((key) =>
            keyboardKeys.has(key) || (touchKey !== undefined && touchKeys.has(touchKey))
        );

        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
    }
}

for (const button of controlButtons) {
    const control = button.dataset.control ?? '';
    const touchKey = touchKeyMap[control];
    if (!touchKey) continue;

    button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        touchKeys.add(touchKey);
        button.setPointerCapture(event.pointerId);
        updateControlButtons();
    });

    const releaseTouchInput = (event: PointerEvent): void => {
        event.preventDefault();
        touchKeys.delete(touchKey);
        updateControlButtons();
    };

    button.addEventListener('pointerup', releaseTouchInput);
    button.addEventListener('pointercancel', releaseTouchInput);
    button.addEventListener('lostpointercapture', () => {
        touchKeys.delete(touchKey);
        updateControlButtons();
    });
}

function syncTrackAndTerrain(): void {
    const groundSample = track.sampleAt(car.distance);
    track.update(
        car.distance,
        car.x,
        car.z,
        groundSample?.y ?? controller.height
    );
}

function restart(): void {
    runSeed = createRunSeed();
    controller.restart(runSeed, SPAWN_DISTANCE);
    touchKeys.clear();
    syncTrackAndTerrain();
    vehicle.setPosition(car.x, controller.height, car.z);
    vehicle.setEulerAngles(0, car.worldHeading * pc.math.RAD_TO_DEG, 0);
    hud.textContent = '0 MPH · ' + track.getBiomeName(SPAWN_DISTANCE) +
        ' · W/A/S/D or arrows · R restart';
    updateControlButtons();
}

restartButton.addEventListener('click', restart);

window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        event.preventDefault();
    }
    keyboardKeys.add(key);
    if (key === 'r' && controller.crashed) restart();
    updateControlButtons();
});

window.addEventListener('keyup', (event) => {
    keyboardKeys.delete(event.key.toLowerCase());
    updateControlButtons();
});

window.addEventListener('blur', () => {
    keyboardKeys.clear();
    touchKeys.clear();
    updateControlButtons();
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        keyboardKeys.clear();
        touchKeys.clear();
        updateControlButtons();
    }
});

function update(deltaTime: number): void {
    if (controller.crashed) return;

    const dt = Math.min(deltaTime, 0.05);
    syncTrackAndTerrain();
    const result = controller.update(readKeyboardInput(getCombinedKeys()), dt);

    if (result.crashed) {
        hud.textContent = 'OFF ROAD — press R or Restart';
        return;
    }

    syncTrackAndTerrain();
    vehicle.setPosition(car.x, controller.height, car.z);
    vehicle.setEulerAngles(
        -controller.pitch * pc.math.RAD_TO_DEG,
        car.worldHeading * pc.math.RAD_TO_DEG,
        -controller.bank * pc.math.RAD_TO_DEG
    );

    const forwardX = Math.sin(car.worldHeading);
    const forwardZ = Math.cos(car.worldHeading);
    camera.setPosition(
        car.x - forwardX * 12,
        controller.height + 6,
        car.z - forwardZ * 12
    );
    camera.lookAt(
        car.x + forwardX * 7,
        controller.height + 1,
        car.z + forwardZ * 7
    );

    hud.textContent = Math.round(car.speedMph) + ' MPH · ' +
        track.getBiomeName(car.distance) + ' · W/A/S/D or arrows · R restart';
}

syncTrackAndTerrain();
vehicle.setPosition(car.x, controller.height, car.z);
camera.setPosition(car.x, controller.height + 6, car.z - 12);
camera.lookAt(car.x, controller.height + 1, car.z + 7);
hud.textContent = '0 MPH · ' + track.getBiomeName(SPAWN_DISTANCE) +
    ' · W/A/S/D or arrows · R restart';
updateControlButtons();

app.on('update', update);
app.start();
