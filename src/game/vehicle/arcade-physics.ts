import type { SurfaceType } from '../world/types';

export interface CarState {
    x: number;
    z: number;
    distance: number;
    speedMph: number;
    lateralPosition: number;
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

const MAX_STEERING_ANGLE = 0.5;
const STEERING_RESPONSE = 25;
const STEERING_RETURN = 21;
const MAX_YAW_RATE = 1.15;
const YAW_RESPONSE = 18;
const SAFE_FOOTPRINT_LIMIT = 0.86;
const HARD_FOOTPRINT_LIMIT = 1.14;
const RECOVERY_GRACE_SECONDS = 0.62;

export function normalizeAngle(angle: number): number {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function createCarState(
    initialRoadHeading = 0,
    initialX = 0,
    initialZ = 0
): CarState {
    return {
        x: initialX,
        z: initialZ,
        distance: 0,
        speedMph: 105,
        lateralPosition: 0,
        worldHeading: initialRoadHeading,
        headingAngle: 0,
        steeringAngle: 0,
        yawRate: 0,
        offRoadTime: 0
    };
}

/**
 * Advance the car in world coordinates. The vehicle is not advanced along the
 * centreline: TrackWorld projects its actual position back onto the road after
 * this step. This is what allows the player to miss a bend and leave the track.
 */
export function updateCarPhysics(
    car: CarState,
    input: DrivingInput,
    deltaTime: number,
    surface: SurfaceType
): void {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    const grip = SURFACE_GRIP[surface];
    const speedFactor = Math.max(0.65, Math.min(1.35, Math.sqrt(car.speedMph / 105)));

    // Digital controls smoothly turn the steering wheel, which recentres quickly
    // after release rather than keeping a permanent steering input latched.
    const steeringTarget = input.steer * MAX_STEERING_ANGLE;
    const steeringResponse = input.steer === 0 ? STEERING_RETURN : STEERING_RESPONSE;
    const steeringBlend = 1 - Math.exp(-steeringResponse * dt);
    car.steeringAngle += (steeringTarget - car.steeringAngle) * steeringBlend;

    // The car keeps its heading after a turn, but yaw rate decays as soon as
    // steering is released. It therefore stops rotating instead of turning forever.
    const steeringRatio = car.steeringAngle / MAX_STEERING_ANGLE;
    const targetYawRate = input.steer === 0
        ? 0
        : steeringRatio * MAX_YAW_RATE * speedFactor * grip;
    const yawResponse = input.steer === 0 ? 32 : YAW_RESPONSE;
    const yawBlend = 1 - Math.exp(-yawResponse * dt);
    car.yawRate += (targetYawRate - car.yawRate) * yawBlend;
    car.worldHeading = normalizeAngle(car.worldHeading + car.yawRate * dt);

    const speedMetresPerSecond = car.speedMph * 0.44704;
    car.x += Math.sin(car.worldHeading) * speedMetresPerSecond * dt;
    car.z += Math.cos(car.worldHeading) * speedMetresPerSecond * dt;
}

/**
 * Evaluate the complete car footprint after its world position has been
 * projected onto the nearest track segment.
 */
export function evaluateRoadBoundary(
    car: CarState,
    lateralPosition: number,
    roadHeading: number,
    roadHalfWidth: number,
    deltaTime: number
): PhysicsResult {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    car.lateralPosition = lateralPosition;
    car.headingAngle = normalizeAngle(car.worldHeading - roadHeading);

    const safeRoadHalfWidth = Math.max(1, roadHalfWidth);
    const carHalfWidthRatio = 1.5 / safeRoadHalfWidth;
    const frontAxleRatio = 2.4 / safeRoadHalfWidth;
    const headingOffset = Math.sin(car.headingAngle) * frontAxleRatio;
    const frontExtent = Math.abs(car.lateralPosition + headingOffset) + carHalfWidthRatio;
    const rearExtent = Math.abs(car.lateralPosition - headingOffset) + carHalfWidthRatio;
    const footprintExtent = Math.max(frontExtent, rearExtent);

    let roadCondition: RoadCondition = 'asphalt';

    if (footprintExtent > SAFE_FOOTPRINT_LIMIT) {
        roadCondition = footprintExtent > 1 ? 'outside' : 'shoulder';
        car.offRoadTime += dt;
        car.speedMph = Math.max(25, car.speedMph - dt * (roadCondition === 'outside' ? 34 : 17));
    } else {
        car.offRoadTime = Math.max(0, car.offRoadTime - dt * 2.8);
    }

    return {
        roadCondition,
        footprintExtent,
        crashed:
            footprintExtent >= HARD_FOOTPRINT_LIMIT ||
            car.offRoadTime >= RECOVERY_GRACE_SECONDS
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
