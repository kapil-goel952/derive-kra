export interface CameraSpacePoint {
    lateral: number;
    depth: number;
}

/**
 * Clips a camera-space polygon against the near and far perspective planes.
 * Doing this before projection preserves the road segment that crosses the
 * near plane instead of dropping an entire sparse track sample.
 */
export function clipPolygonToDepthRange(
    points: readonly CameraSpacePoint[],
    minimumDepth: number,
    maximumDepth: number
): CameraSpacePoint[] {
    if (
        points.length < 3 ||
        !Number.isFinite(minimumDepth) ||
        !Number.isFinite(maximumDepth) ||
        minimumDepth <= 0 ||
        maximumDepth <= minimumDepth
    ) {
        return [];
    }

    const clipAtDepth = (
        polygon: readonly CameraSpacePoint[],
        boundary: number,
        keepGreater: boolean
    ): CameraSpacePoint[] => {
        if (polygon.length === 0) return [];

        const result: CameraSpacePoint[] = [];
        let previous = polygon[polygon.length - 1];
        let previousInside = keepGreater
            ? previous.depth >= boundary
            : previous.depth <= boundary;

        for (const current of polygon) {
            const currentInside = keepGreater
                ? current.depth >= boundary
                : current.depth <= boundary;

            if (currentInside !== previousInside) {
                const depthSpan = current.depth - previous.depth;
                if (Math.abs(depthSpan) > 1e-9) {
                    const ratio = (boundary - previous.depth) / depthSpan;
                    result.push({
                        lateral: previous.lateral +
                            (current.lateral - previous.lateral) * ratio,
                        depth: boundary
                    });
                }
            }

            if (currentInside) {
                result.push({ lateral: current.lateral, depth: current.depth });
            }

            previous = current;
            previousInside = currentInside;
        }

        return result;
    };

    const nearClipped = clipAtDepth(points, minimumDepth, true);
    return clipAtDepth(nearClipped, maximumDepth, false);
}
