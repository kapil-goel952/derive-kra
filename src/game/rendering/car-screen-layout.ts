export const CHASE_CAR_SCREEN_Y_RATIO = 0.765;

/** A stable chase-camera screen anchor, independent of camera follow lag or speed. */
export function getChaseCarScreenY(viewportHeight: number): number {
    if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
        throw new RangeError('Viewport height must be a positive finite number.');
    }

    return viewportHeight * CHASE_CAR_SCREEN_Y_RATIO;
}
