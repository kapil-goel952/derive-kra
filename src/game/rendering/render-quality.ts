export const MIN_RENDER_SCALE = 0.65;
export const MAX_RENDER_SCALE = 1;

const SLOW_FRAME_MS = 34;
const FAST_FRAME_MS = 19;

/** Lower internal canvas resolution on slow devices; recover gradually when fast. */
export function nextRenderScale(currentScale: number, averageFrameMs: number): number {
    const scale = Math.max(MIN_RENDER_SCALE, Math.min(MAX_RENDER_SCALE, currentScale));

    if (!Number.isFinite(averageFrameMs) || averageFrameMs < 0) return scale;

    if (averageFrameMs > SLOW_FRAME_MS) {
        return Math.max(MIN_RENDER_SCALE, Math.round(scale * 0.82 * 100) / 100);
    }

    if (averageFrameMs < FAST_FRAME_MS) {
        return Math.min(MAX_RENDER_SCALE, Math.round((scale + 0.05) * 100) / 100);
    }

    return scale;
}
