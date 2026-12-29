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
    throttle: boolean;
    brake: boolean;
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

const MAX_STEERING_ANGLE = 0.46;
const STEERING_RESPONSE = 19;
const STEERING_RETURN = 9;
const MAX_YAW_RATE = 0.48;
const YAW_RESPONSE = 14;
const RELEASE_YAW_RESPONSE = 18;
const REVERSE_ACCELERATION = 16;
const MAX_REVERSE_MPH = 24;
const SAFE_FOOTPRINT_LIMIT = 0.86;
const HARD_FOOTPRINT_LIMIT = 1.14;
const RECOVERY_GRACE_SECONDS = 0.62;
const MAX_SPEED_MPH = 145;
const ENGINE_ACCELERATION = 28;
const SERVICE_BRAKING = 72;
const COAST_DECELERATION = 5.5;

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
        speedMph: 0,
        lateralPosition: 0,
        worldHeading: initialRoadHeading,
        headingAngle: 0,
        steeringAngle: 0,
        yawRate: 0,
        offRoadTime: 0
    };
}

/**
 * Move the vehicle in world coordinates. Steering creates yaw, the wheel
 * recentres after release. Vehicle yaw is independent of the road tangent:
 * the car only changes heading when steering input produces yaw.
 */
export function updateCarPhysics(
    car: CarState,
    input: DrivingInput,
    deltaTime: number,
    surface: SurfaceType,
    _roadHeading: number
): void {
    const dt = Math.max(0, Math.min(deltaTime, 0.05));
    const grip = SURFACE_GRIP[surface];
    const speedFactor = Math.max(
        0.25,
        Math.min(1.35, Math.sqrt(Math.max(Math.abs(car.speedMph), 1) / 105))
    );

    let speedChange = 0;
    if (input.brake) {
        speedChange = (car.speedMph > 0.5 ? -SERVICE_BRAKING : -REVERSE_ACCELERATION) * dt;
    } else if (input.throttle) {
        speedChange = ENGINE_ACCELERATION * dt;
    } else if (car.speedMph > 0) {
        speedChange = -COAST_DECELERATION * dt;
    } else if (car.speedMph < 0) {
        speedChange = COAST_DECELERATION * dt;
    }

    car.speedMph = Math.max(
        -MAX_REVERSE_MPH,
        Math.min(MAX_SPEED_MPH, car.speedMph + speedChange)
    );

    const steeringTarget = -input.steer * MAX_STEERING_ANGLE;
    const steeringResponse = input.steer === 0 ? STEERING_RETURN : STEERING_RESPONSE;
    const steeringBlend = 1 - Math.exp(-steeringResponse * dt);
    car.steeringAngle += (steeringTarget - car.steeringAngle) * steeringBlend;

    const steeringRatio = car.steeringAngle / MAX_STEERING_ANGLE;
    const travelDirection = car.speedMph < 0 ? -1 : 1;
    const targetYawRate = input.steer === 0
        ? 0
        : steeringRatio * MAX_YAW_RATE * speedFactor * grip * travelDirection;
    const yawResponse = input.steer === 0 ? RELEASE_YAW_RESPONSE : YAW_RESPONSE;
    const yawBlend = 1 - Math.exp(-yawResponse * dt);

    car.yawRate += (targetYawRate - car.yawRate) * yawBlend;
    car.worldHeading = normalizeAngle(car.worldHeading + car.yawRate * dt);

    const speedMetresPerSecond = car.speedMph * 0.44704;
    car.x += Math.sin(car.worldHeading) * speedMetresPerSecond * dt;
    car.z += Math.cos(car.worldHeading) * speedMetresPerSecond * dt;
}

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
        const offRoadDeceleration = dt * (roadCondition === 'outside' ? 34 : 17);
        car.speedMph = car.speedMph >= 0
            ? Math.max(25, car.speedMph - offRoadDeceleration)
            : Math.min(-8, car.speedMph + offRoadDeceleration);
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

