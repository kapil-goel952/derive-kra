import {
    createCarState,
    evaluateRoadBoundary,
    normalizeAngle,
    updateCarPhysics
} from '../vehicle/arcade-physics.ts';

import type { TrackManager } from './track-manager';

type CarState = ReturnType<typeof createCarState>;
type DrivingInput = Parameters<typeof updateCarPhysics>[1];
type PathSample = ReturnType<TrackManager['sampleAt']>;
type TrackProjection = NonNullable<ReturnType<TrackManager['projectPosition']>>;

export interface CarUpdateResult {
    crashed: boolean;
    projection: TrackProjection | null;
}

const MAX_PHYSICS_STEP = 1 / 120;
const MAX_PHYSICS_SUBSTEPS = 8;
const CAR_BODY_BOTTOM_OFFSET = 0.325;
const ORIENTATION_RESPONSE = 16;
const ROAD_CONTACT_EPSILON = 0.025;

export function readKeyboardInput(keys: ReadonlySet<string>): DrivingInput {
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    return {
        steer: left ? -1 : right ? 1 : 0,
        throttle: keys.has('w') || keys.has('arrowup'),
        brake: keys.has('s') || keys.has('arrowdown')
    };
}

function roadHeightUnderCar(projection: TrackProjection): number {
    return (projection.y ?? 0) +
        Math.sin(projection.bank ?? 0) * projection.lateralOffset;
}

function orientationFromSurfaceNormal(
    projection: TrackProjection
): { pitch: number; bank: number } {
    const forwardX = Math.sin(projection.heading);
    const forwardZ = Math.cos(projection.heading);
    const rightX = Math.cos(projection.heading);
    const rightZ = -Math.sin(projection.heading);
    const forwardNormal =
        projection.normalX * forwardX + projection.normalZ * forwardZ;
    const rightNormal =
        projection.normalX * rightX + projection.normalZ * rightZ;

    return {
        pitch: Math.atan2(-forwardNormal, projection.normalY),
        bank: Math.asin(Math.max(-1, Math.min(1, -rightNormal)))
    };
}

export class CarController {
    readonly state: CarState;
    private readonly track: TrackManager;
    height = 0;
    verticalVelocity = 0;
    pitch = 0;
    bank = 0;
    airborne = false;
    crashed = false;

    constructor(track: TrackManager, start: PathSample | null) {
        this.track = track;
        this.state = createCarState(start?.heading ?? 0, start?.x ?? 0, start?.z ?? 0);
        this.state.distance = start?.distance ?? 0;
        this.height = (start?.y ?? 0) - CAR_BODY_BOTTOM_OFFSET;
        this.pitch = start?.pitch ?? 0;
        this.bank = start?.bank ?? 0;
    }

    update(input: DrivingInput, deltaTime: number): CarUpdateResult {
        if (this.crashed) return { crashed: true, projection: null };

        const dt = Math.max(0, Math.min(deltaTime, 0.05));
        if (dt <= 0) return { crashed: false, projection: null };

        // At maximum road speed a 120Hz step moves the car by roughly 0.54m.
        // This keeps vertical ground sampling continuous over steep crests,
        // descents and ramp landings without triangle-mesh collision checks.
        const substeps = Math.min(
            MAX_PHYSICS_SUBSTEPS,
            Math.max(1, Math.ceil(dt / MAX_PHYSICS_STEP))
        );
        const stepTime = dt / substeps;
        let projection: TrackProjection | null = null;

        for (let step = 0; step < substeps; step += 1) {
            const before = this.track.projectPosition(
                this.state.x,
                this.state.z,
                this.state.distance
            );

            if (!before) {
                this.crashed = true;
                return { crashed: true, projection: null };
            }

            updateCarPhysics(this.state, input, stepTime, before.surface, before.heading);

            projection = this.track.projectPosition(
                this.state.x,
                this.state.z,
                before.distance
            );
            if (!projection) {
                this.crashed = true;
                return { crashed: true, projection: null };
            }

            this.state.distance = projection.distance;
            const boundary = evaluateRoadBoundary(
                this.state,
                projection.lateralOffset / projection.roadHalfWidth,
                projection.heading,
                projection.roadHalfWidth,
                stepTime
            );

            if (boundary.crashed) {
                this.crashed = true;
                return { crashed: true, projection };
            }

            const roadY = roadHeightUnderCar(projection);
            const groundedRootY = roadY - CAR_BODY_BOTTOM_OFFSET;
            const roadOrientation = orientationFromSurfaceNormal(projection);
            const orientationBlend = 1 - Math.exp(-ORIENTATION_RESPONSE * stepTime);

            this.pitch += normalizeAngle(roadOrientation.pitch - this.pitch) * orientationBlend;
            this.bank += normalizeAngle(roadOrientation.bank - this.bank) * orientationBlend;

            const crossedLaunchRamp =
                !this.airborne &&
                (before.launchRamp === true || projection.launchRamp === true) &&
                roadOrientation.pitch > 0.12 &&
                this.state.speedMph > 38;

            if (crossedLaunchRamp) {
                const speed = this.state.speedMph * 0.44704;
                this.verticalVelocity = Math.max(
                    10,
                    speed * Math.sin(roadOrientation.pitch) + 10
                );
                this.airborne = true;
            }

            if (this.airborne) {
                this.verticalVelocity -= 22 * stepTime;
                const nextHeight = this.height + this.verticalVelocity * stepTime;

                // Swept/sub-stepped contact: every small movement segment is
                // checked against the analytical road surface beneath the car.
                if (
                    nextHeight + CAR_BODY_BOTTOM_OFFSET <=
                    roadY + ROAD_CONTACT_EPSILON
                ) {
                    this.height = groundedRootY;
                    this.verticalVelocity = 0;
                    this.airborne = false;
                } else {
                    this.height = nextHeight;
                }
            } else {
                this.height = groundedRootY;
                this.verticalVelocity = 0;
            }

            // Vertical contact is deliberately separate from lateral boundary
            // evaluation; dropping onto a slope can never cause an off-road crash.
            if (
                !this.airborne &&
                this.height + CAR_BODY_BOTTOM_OFFSET < roadY - ROAD_CONTACT_EPSILON
            ) {
                this.height = groundedRootY;
                this.verticalVelocity = 0;
            }
        }

        return { crashed: false, projection };
    }

    restart(seed: number, startDistance = 0): void {
        this.track.reset(seed);
        const start = this.track.sampleAt(startDistance);
        this.state.x = start?.x ?? 0;
        this.state.z = start?.z ?? 0;
        this.state.distance = start?.distance ?? startDistance;
        this.state.speedMph = 0;
        this.state.worldHeading = start?.heading ?? 0;
        this.state.yawRate = 0;
        this.state.steeringAngle = 0;
        this.state.headingAngle = 0;
        this.state.lateralPosition = 0;
        this.state.offRoadTime = 0;
        this.height = (start?.y ?? 0) - CAR_BODY_BOTTOM_OFFSET;
        this.verticalVelocity = 0;
        this.pitch = start?.pitch ?? 0;
        this.bank = start?.bank ?? 0;
        this.airborne = false;
        this.crashed = false;
    }
}
