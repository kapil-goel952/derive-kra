import {
    AppBase,
    AppOptions,
    CameraComponentSystem,
    Color,
    ContainerHandler,
    Entity,
    FILLMODE_FILL_WINDOW,
    LightComponentSystem,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    TextureHandler,
    createGraphicsDevice
} from 'playcanvas';

import { createWorld } from './game/world/create-world';
import './starter.css';

const canvas = document.getElementById('application-canvas') as HTMLCanvasElement;

const device = await createGraphicsDevice(canvas);

// Start at a 1x pixel ratio. Increase this only after profiling the target devices.
device.maxPixelRatio = 1;

const createOptions = new AppOptions();
createOptions.graphicsDevice = device;
createOptions.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
createOptions.resourceHandlers = [TextureHandler, ContainerHandler];

const app = new AppBase(canvas);
app.init(createOptions);

// Keep the canvas matched to the window and clean up the resize listener with the app.
app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
app.setCanvasResolution(RESOLUTION_AUTO);

const resize = () => app.resizeCanvas();
window.addEventListener('resize', resize);
app.on('destroy', () => {
    window.removeEventListener('resize', resize);
});

// Give the circuit a simple daylight setup without real-time shadow costs.
app.scene.ambientLight = new Color(0.48, 0.5, 0.46);

const light = new Entity('sunlight');
light.addComponent('light', {
    type: 'directional',
    color: new Color(1, 0.96, 0.88),
    intensity: 1.1
});
light.setEulerAngles(45, 30, 0);
app.root.addChild(light);

// The camera frames the full practice circuit. The car stage will replace this
// overview with a third-person follow camera.
const camera = new Entity('overview-camera');
camera.addComponent('camera', {
    clearColor: new Color(0.52, 0.72, 0.88),
    fov: 50
});
camera.setPosition(0, 48, 62);
camera.lookAt(0, 0, 0);
app.root.addChild(camera);

createWorld(app);
app.start();
