import {
    createCarState,
    evaluateRoadBoundary,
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

export function readKeyboardInput(keys: ReadonlySet<string>): DrivingInput {
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    return {
        // The current 3D vehicle/view convention is opposite the raw key axis.
        // Map left keys to -1 so the car visibly turns left on screen.
        steer: left ? -1 : right ? 1 : 0,
        throttle: keys.has('w') || keys.has('arrowup'),
        brake: keys.has('s') || keys.has('arrowdown')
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
        this.height = start?.y ?? 0;
    }

    update(input: DrivingInput, deltaTime: number): CarUpdateResult {
        if (this.crashed) return { crashed: true, projection: null };
        const dt = Math.max(0, Math.min(deltaTime, 0.05));
        const before = this.track.projectPosition(
            this.state.x,
            this.state.z,
            this.state.distance
        );
        if (!before) {
            this.crashed = true;
            return { crashed: true, projection: null };
        }

        updateCarPhysics(this.state, input, dt, before.surface, before.heading);
        const projection = this.track.projectPosition(
            this.state.x,
            this.state.z,
            this.state.distance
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
            dt
        );
        if (boundary.crashed) {
            this.crashed = true;
            return { crashed: true, projection };
        }

        const groundHeight = projection.y ?? 0;
        const roadPitch = projection.pitch ?? 0;
        this.pitch = roadPitch;
        this.bank = projection.bank ?? 0;

        if (
            !this.airborne &&
            projection.launchRamp === true &&
            roadPitch > 0.12 &&
            this.state.speedMph > 38
        ) {
            const speed = this.state.speedMph * 0.44704;
            this.verticalVelocity = Math.max(10, speed * Math.sin(roadPitch) + 10);
            this.airborne = true;
        }

        if (this.airborne) {
            this.verticalVelocity -= 22 * dt;
            this.height += this.verticalVelocity * dt;
            if (this.height <= groundHeight) {
                this.height = groundHeight;
                this.verticalVelocity = 0;
                this.airborne = false;
            }
        } else {
            this.height = groundHeight;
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
        this.height = start?.y ?? 0;
        this.verticalVelocity = 0;
        this.pitch = 0;
        this.bank = 0;
        this.airborne = false;
        this.crashed = false;
    }
}
