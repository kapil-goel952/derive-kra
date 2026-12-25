export const CAMERA_MODES = ['chase', 'cockpit', 'front'] as const;

export type CameraMode = (typeof CAMERA_MODES)[number];

const CAMERA_LABELS: Record<CameraMode, string> = {
    chase: '3rd person',
    cockpit: '1st person',
    front: '2nd person'
};

export function getCameraLabel(mode: CameraMode): string {
    return CAMERA_LABELS[mode];
}

export function nextCameraMode(current: CameraMode): CameraMode {
    const currentIndex = CAMERA_MODES.indexOf(current);
    return CAMERA_MODES[(currentIndex + 1) % CAMERA_MODES.length];
}
