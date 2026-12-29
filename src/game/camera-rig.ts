import type { CameraMode } from './camera.ts';

function normalizeAngle(angle: number): number {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export interface CameraPose {
    x: number;
    z: number;
    heading: number;
    followDistance: number;
    cameraHeight: number;
}

export class CameraRig {
    readonly pose: CameraPose = {
        x: 0,
        z: -18,
        heading: 0,
        followDistance: 18,
        cameraHeight: 7.8
    };

    private initialized = false;

    reset(carX: number, carZ: number, carHeading: number, mode: CameraMode): void {
        this.pose.heading = normalizeAngle(carHeading);
        this.pose.followDistance = mode === 'chase' ? 18 : 5.2;
        this.pose.cameraHeight = mode === 'chase' ? 7.8 : 2.6;

        const forwardX = Math.sin(this.pose.heading);
        const forwardZ = Math.cos(this.pose.heading);

        this.pose.x = carX - forwardX * this.pose.followDistance;
        this.pose.z = carZ - forwardZ * this.pose.followDistance;
        this.initialized = true;
    }

    update(
        carX: number,
        carZ: number,
        carHeading: number,
        speedMph: number,
        mode: CameraMode,
        deltaTime: number
    ): void {
        const dt = Math.max(0, Math.min(deltaTime, 0.05));

        if (!this.initialized) {
            this.reset(carX, carZ, carHeading, mode);
            return;
        }

        const speedFactor = Math.max(0.65, Math.min(1.4, speedMph / 105));
        const headingResponse = mode === 'chase'
            ? 3 + speedFactor * 0.35
            : 11;
        const positionResponse = mode === 'chase'
            ? 18 + speedFactor * 2.2
            : 25;
        const viewResponse = 7;

        const headingDelta = normalizeAngle(carHeading - this.pose.heading);
        this.pose.heading = normalizeAngle(
            this.pose.heading + headingDelta * (1 - Math.exp(-headingResponse * dt))
        );

        const desiredDistance = mode === 'chase' ? 18 : 5.2;
        const desiredHeight = mode === 'chase' ? 7.8 : 2.6;
        const viewBlend = 1 - Math.exp(-viewResponse * dt);

        this.pose.followDistance += (desiredDistance - this.pose.followDistance) * viewBlend;
        this.pose.cameraHeight += (desiredHeight - this.pose.cameraHeight) * viewBlend;

        // The camera remains behind its own smoothed heading. This keeps the
        // vehicle near the screen centre while the scenery turns naturally around it.
        const forwardX = Math.sin(this.pose.heading);
        const forwardZ = Math.cos(this.pose.heading);
        // Keep chase distance constant. The previous speed-based distance
        // compression changed the car's projected height as it accelerated,
        // which looked like suspension bounce/vertical bob.
        const cameraTargetDistance = this.pose.followDistance;
        const targetX = carX - forwardX * cameraTargetDistance;
        const targetZ = carZ - forwardZ * cameraTargetDistance;
        const positionBlend = 1 - Math.exp(-positionResponse * dt);

        this.pose.x += (targetX - this.pose.x) * positionBlend;
        this.pose.z += (targetZ - this.pose.z) * positionBlend;
    }
}
