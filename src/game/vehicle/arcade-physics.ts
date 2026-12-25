import type { SurfaceType } from '../world/types';

export interface CarState {
    distance: number;
    speedMph: number;
    lateralPosition: number;
    lateralVelocity: number;
    worldHeading: number;
    headingAngle: number;
    offRoadTime: number;
}

export interface DrivingInput {
    steer: -1 | 0 | 1;
}

export type RoadCondition = 'asphalt' | 'shoulder' | 'outside';

export interface PhysicsResult {
    roadCondition: RoadCondition;
    footprintExtent: number;
    crashed: boolean;
}

const SURFACE_GRIP: Readonly<Record<SurfaceType, number>> = {
    asphalt: 1,
    gravel: 0.78,
    ice: 0.38,
    mud: 0.62
};

const STEERING_YAW_RATE = 0.68;
const LATERAL_RESPONSE = 4.2;
const SAFE_FOOTPRINT_LIMIT = 0.82;
const HARD_FOOTPRINT_LIMIT = 1.18;
const RECOVERY_GRACE_SECONDS = 0.62;
const CAR_HALF_WIDTH_RATIO = 0.15;
const FRONT_AXLE_RATIO = 0.34;

function normalizeAngle(angle: number): number {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
}

export function createCarState(initialRoadHeading = 0): CarState {
    return {
        distance: 0,
        speedMph: 105,
        lateralPosition: 0,
        lateralVelocity: 0,
        worldHeading: initialRoadHeading,
        headingAngle: 0,
        offRoadTime: 0
    };
}

export function updateCarPhysics(
    car: CarState,
    input: DrivingInput,
    deltaTime: number,
    surface: SurfaceType,
    roadHeading: number,
    roadHalfWidth: number
): PhysicsResult {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    const grip = SURFACE_GRIP[surface];
    const speedMetresPerSecond = car.speedMph * 0.44704;

    // The car has its own world heading. It does not rotate automatically with a bend.
    // The player must steer to keep the vehicle aligned with the changing road tangent.
    car.worldHeading = normalizeAngle(\n        car.worldHeading + input.steer * STEERING_YAW_RATE * grip * dt\n    );
    car.headingAngle = normalizeAngle(car.worldHeading - roadHeading);

    const safeRoadHalfWidth = Math.max(1, roadHalfWidth);
    const targetLateralVelocity =
        (Math.sin(car.headingAngle) * speedMetresPerSecond) / safeRoadHalfWidth;
    const lateralResponse = 1 - Math.exp(-LATERAL_RESPONSE * grip * dt);

    car.lateralVelocity +=
        (targetLateralVelocity - car.lateralVelocity) * lateralResponse;
    car.lateralPosition += car.lateralVelocity * dt;

    // Include the front/rear body footprint so a pointed-out car can cross the boundary.
    const headingOffset = Math.sin(car.headingAngle) * FRONT_AXLE_RATIO;
    const frontExtent = Math.abs(car.lateralPosition + headingOffset) + CAR_HALF_WIDTH_RATIO;
    const rearExtent = Math.abs(car.lateralPosition - headingOffset) + CAR_HALF_WIDTH_RATIO;
    const footprintExtent = Math.max(frontExtent, rearExtent);

    let roadCondition: RoadCondition = 'asphalt';

    if (footprintExtent > SAFE_FOOTPRINT_LIMIT) {
        roadCondition = footprintExtent > 1 ? 'outside' : 'shoulder';
        car.offRoadTime += dt;
        car.speedMph = Math.max(25, car.speedMph - dt * (roadCondition === 'outside' ? 34 : 17));
    } else {
        car.offRoadTime = Math.max(0, car.offRoadTime - dt * 2.8);
    }

    const hardBoundaryReached = footprintExtent >= HARD_FOOTPRINT_LIMIT;
    const unrecoverableExcursion = car.offRoadTime >= RECOVERY_GRACE_SECONDS;

    return {
        roadCondition,
        footprintExtent,
        crashed: hardBoundaryReached || unrecoverableExcursion
    };
}

export function accelerateTowards(
    car: CarState,
    targetSpeedMph: number,
    deltaTime: number
): void {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    const acceleration = car.speedMph < targetSpeedMph ? 3.2 : 0.8;
    car.speedMph += (targetSpeedMph - car.speedMph) * Math.min(1, acceleration * dt);
}
