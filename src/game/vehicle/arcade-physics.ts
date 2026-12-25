import type { SurfaceType } from '../world/types';

export interface CarState {
    distance: number;
    speedMph: number;
    lateralPosition: number;
    lateralVelocity: number;
    worldHeading: number;
    headingAngle: number;
    steeringAngle: number;
    yawRate: number;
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
    gravel: 0.82,
    ice: 0.46,
    mud: 0.68
};

const MAX_STEERING_ANGLE = 0.42;
const STEERING_RESPONSE = 11;
const STEERING_RETURN = 15;
const MAX_YAW_RATE = 0.92;
const YAW_RESPONSE = 9;
const LATERAL_ACCELERATION = 3.1;
const LATERAL_DAMPING: Readonly<Record<SurfaceType, number>> = {
    asphalt: 5.8,
    gravel: 4.1,
    ice: 1.55,
    mud: 2.9
};
const SAFE_FOOTPRINT_LIMIT = 0.86;
const HARD_FOOTPRINT_LIMIT = 1.14;
const RECOVERY_GRACE_SECONDS = 0.62;
const CAR_HALF_WIDTH_RATIO = 0.2;
const FRONT_AXLE_RATIO = 0.34;

export function normalizeAngle(angle: number): number {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function createCarState(initialRoadHeading = 0): CarState {
    return {
        distance: 0,
        speedMph: 105,
        lateralPosition: 0,
        lateralVelocity: 0,
        worldHeading: initialRoadHeading,
        headingAngle: 0,
        steeringAngle: 0,
        yawRate: 0,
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
    const speedFactor = Math.max(0.65, Math.min(1.35, Math.sqrt(car.speedMph / 105)));

    // The steering wheel moves toward the input, then actively returns to centre
    // when the player releases the control.
    const steeringTarget = input.steer * MAX_STEERING_ANGLE;
    const steeringResponse = input.steer === 0 ? STEERING_RETURN : STEERING_RESPONSE;
    const steeringBlend = 1 - Math.exp(-steeringResponse * dt);

    car.steeringAngle += (steeringTarget - car.steeringAngle) * steeringBlend;

    // Yaw has its own inertia. Releasing the input makes the turn rate decay
    // smoothly instead of leaving a permanent lateral acceleration behind.
    const steeringRatio = car.steeringAngle / MAX_STEERING_ANGLE;
    const targetYawRate = steeringRatio * MAX_YAW_RATE * speedFactor * grip;
    const yawBlend = 1 - Math.exp(-YAW_RESPONSE * dt);

    car.yawRate += (targetYawRate - car.yawRate) * yawBlend;
    car.worldHeading = normalizeAngle(car.worldHeading + car.yawRate * dt);
    car.headingAngle = normalizeAngle(car.worldHeading - roadHeading);

    // Lateral movement is driven by steering force and damped by the surface.
    // A short tap creates a short, controllable slide instead of endless drift.
    const lateralAcceleration = steeringRatio * LATERAL_ACCELERATION * speedFactor * grip;
    car.lateralVelocity += lateralAcceleration * dt;
    car.lateralVelocity *= Math.exp(-LATERAL_DAMPING[surface] * dt);
    car.lateralPosition += car.lateralVelocity * dt;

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
