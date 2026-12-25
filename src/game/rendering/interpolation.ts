export interface VehicleRenderState {
    distance: number;
    lateralPosition: number;
    headingAngle: number;
}

export function normalizeRenderAngle(angle: number): number {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function interpolateVehicleRenderState(
    previous: VehicleRenderState,
    current: VehicleRenderState,
    alpha: number,
    target: VehicleRenderState
): void {
    const blend = Math.max(0, Math.min(1, alpha));
    const headingDelta = normalizeRenderAngle(
        current.headingAngle - previous.headingAngle
    );

    target.distance = previous.distance +
        (current.distance - previous.distance) * blend;
    target.lateralPosition = previous.lateralPosition +
        (current.lateralPosition - previous.lateralPosition) * blend;
    target.headingAngle = normalizeRenderAngle(
        previous.headingAngle + headingDelta * blend
    );
}


export interface WorldVehicleRenderState {
    x: number;
    z: number;
    worldHeading: number;
    steeringAngle: number;
}

export function interpolateWorldVehicleState(
    previous: WorldVehicleRenderState,
    current: WorldVehicleRenderState,
    alpha: number,
    target: WorldVehicleRenderState
): void {
    const blend = Math.max(0, Math.min(1, alpha));
    const headingDelta = normalizeRenderAngle(current.worldHeading - previous.worldHeading);

    target.x = previous.x + (current.x - previous.x) * blend;
    target.z = previous.z + (current.z - previous.z) * blend;
    target.worldHeading = normalizeRenderAngle(previous.worldHeading + headingDelta * blend);
    target.steeringAngle = previous.steeringAngle +
        (current.steeringAngle - previous.steeringAngle) * blend;
}
