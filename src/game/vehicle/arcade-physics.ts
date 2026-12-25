import type { SurfaceType } from '../world/types';

export interface CarState {
    distance: number;
    speedMph: number;
    lateralPosition: number;
    lateralVelocity: number;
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

const SAFE_FOOTPRINT_LIMIT = 0.82;
const HARD_FOOTPRINT_LIMIT = 1.18;
const RECOVERY_GRACE_SECONDS = 0.62;
const CAR_HALF_WIDTH_RATIO = 0.15;
const FRONT_AXLE_RATIO = 0.34;

export function createCarState(): CarState {
    return {
        distance: 0,
        speedMph: 105,
        lateralPosition: 0,
        lateralVelocity: 0,
        headingAngle: 0,
        offRoadTime: 0
    };
}

export function updateCarPhysics(
    car: CarState,
    input: DrivingInput,
    deltaTime: number,
    surface: SurfaceType
): PhysicsResult {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    const grip = SURFACE_GRIP[surface];
    const speedFactor = Math.max(0.55, Math.min(1.45, car.speedMph / 105));

    // Steering creates lateral acceleration; releasing the key lets grip settle the car naturally.
    const steeringAcceleration = input.steer * 3.25 * speedFactor * grip;
    car.lateralVelocity += steeringAcceleration * dt;

    const lateralDamping = 1.7 * grip;
    car.lateralVelocity *= Math.exp(-lateralDamping * dt);
    car.lateralPosition += car.lateralVelocity * dt;

    const speedMetresPerSecond = car.speedMph * 0.44704;
    car.headingAngle = Math.max(
        -0.48,
        Math.min(
            0.48,
            Math.atan2(car.lateralVelocity, Math.max(8, speedMetresPerSecond)) * 2.4 +
                input.steer * 0.045
        )
    );

    // Evaluate the front and rear footprint, not just the centre point.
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
