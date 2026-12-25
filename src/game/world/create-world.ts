import { AppBase, Color, Entity, StandardMaterial } from 'playcanvas';

type Vec3Tuple = readonly [number, number, number];
type PrimitiveShape = 'box' | 'plane';

/**
 * Centre-line waypoints for the practice circuit, ordered in driving direction.
 * The car and AI systems will use this same route in later stages.
 */
export const PRACTICE_TRACK_WAYPOINTS = [
    [-12, 0, -18],
    [0, 0, -18],
    [12, 0, -18],
    [22, 0, -18],
    [24.5, 0, -12],
    [24.5, 0, 0],
    [24.5, 0, 12],
    [22, 0, 18],
    [12, 0, 18],
    [0, 0, 18],
    [-12, 0, 18],
    [-22, 0, 18],
    [-24.5, 0, 12],
    [-24.5, 0, 0],
    [-24.5, 0, -12],
    [-22, 0, -18]
] as const;

function createMaterial(color: Color): StandardMaterial {
    const material = new StandardMaterial();
    material.diffuse = color;
    material.update();
    return material;
}

function addPrimitive(
    app: AppBase,
    name: string,
    shape: PrimitiveShape,
    position: Vec3Tuple,
    scale: Vec3Tuple,
    material: StandardMaterial
): Entity {
    const entity = new Entity(name);
    entity.addComponent('render', { type: shape });
    entity.setLocalPosition(position[0], position[1], position[2]);
    entity.setLocalScale(scale[0], scale[1], scale[2]);

    const render = entity.render;
    if (render) {
        render.material = material;
        render.isStatic = true;
        render.castShadows = false;
        render.receiveShadows = false;
    }

    app.root.addChild(entity);
    return entity;
}

/**
 * Creates a lightweight rectangular practice circuit.
 * Static scenery uses primitive meshes and shared materials to keep setup simple.
 */
export function createWorld(app: AppBase): void {
    const grassMaterial = createMaterial(new Color(0.17, 0.34, 0.19));
    const roadMaterial = createMaterial(new Color(0.12, 0.14, 0.17));
    const laneMaterial = createMaterial(new Color(0.96, 0.76, 0.2));
    const finishMaterial = createMaterial(new Color(0.94, 0.95, 0.96));

    // One large ground plane avoids a collection of small terrain meshes.
    addPrimitive(
        app,
        'practice-ground',
        'plane',
        [0, -0.11, 0],
        [120, 1, 120],
        grassMaterial
    );

    // Four static road sections form a closed circuit with a grassy infield.
    addPrimitive(app, 'track-north', 'box', [0, 0, -18], [52, 0.2, 7], roadMaterial);
    addPrimitive(app, 'track-south', 'box', [0, 0, 18], [52, 0.2, 7], roadMaterial);
    addPrimitive(app, 'track-east', 'box', [24.5, 0, 0], [7, 0.2, 36], roadMaterial);
    addPrimitive(app, 'track-west', 'box', [-24.5, 0, 0], [7, 0.2, 36], roadMaterial);

    // Dashed centre markings are simple, static boxes with one shared material.
    const straightMarkers = [-16, -8, 0, 8, 16];
    for (const [index, x] of straightMarkers.entries()) {
        addPrimitive(
            app,
            `lane-marker-north-${index}`,
            'box',
            [x, 0.112, -18],
            [2.6, 0.025, 0.16],
            laneMaterial
        );
        addPrimitive(
            app,
            `lane-marker-south-${index}`,
            'box',
            [x, 0.112, 18],
            [2.6, 0.025, 0.16],
            laneMaterial
        );
    }

    const sideMarkers = [-8, 0, 8];
    for (const [index, z] of sideMarkers.entries()) {
        addPrimitive(
            app,
            `lane-marker-east-${index}`,
            'box',
            [24.5, 0.112, z],
            [0.16, 0.025, 2.6],
            laneMaterial
        );
        addPrimitive(
            app,
            `lane-marker-west-${index}`,
            'box',
            [-24.5, 0.112, z],
            [0.16, 0.025, 2.6],
            laneMaterial
        );
    }

    // Start/finish stripe on the north straight.
    addPrimitive(
        app,
        'track-start-finish-line',
        'box',
        [0, 0.112, -18],
        [0.24, 0.025, 6.6],
        finishMaterial
    );
}
