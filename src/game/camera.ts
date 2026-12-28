export const CAMERA_MODES = ['chase', 'cockpit'] as const;

export type CameraMode = (typeof CAMERA_MODES)[number];

const CAMERA_LABELS: Record<CameraMode, string> = {
    chase: '3rd person',
    cockpit: '1st person'
};

export function getCameraLabel(mode: CameraMode): string {
    return CAMERA_LABELS[mode];
}

export function nextCameraMode(current: CameraMode): CameraMode {
    return current === 'chase' ? 'cockpit' : 'chase';
}
