#include "world/terrain.hpp"

#include "world/noise.hpp"

#include <algorithm>
#include <cmath>

namespace racing::world {
namespace {
[[nodiscard]] double clamp(double value, double minimum, double maximum) noexcept {
    return std::max(minimum, std::min(maximum, value));
}
[[nodiscard]] double smoothstep(double edge0, double edge1, double value) noexcept {
    const double amount = clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0);
    return amount * amount * (3.0 - 2.0 * amount);
}
} // namespace

double terrainBlendAt(double lateralDistance, double roadHalfWidth) noexcept {
    const double start = roadHalfWidth + kShoulderClearance;
    return smoothstep(start, start + kTerrainBlendWidth, std::abs(lateralDistance));
}

double terrainSurfaceHeightAt(
    double worldX, double worldZ, double fallbackGroundY, double amplitude,
    const TrackProjection* projection, BiomeId fallbackBiome, std::uint32_t worldSeed
) noexcept {
    (void)fallbackBiome; // Biomes affect the palette and props, not the shared height field.
    (void)fallbackGroundY; // The seeded height field already returns an absolute world height.
    if (projection == nullptr) {
        return terrainHeightAt(worldX, worldZ, amplitude, worldSeed) - kRoadClearance;
    }
    const double halfWidth = std::max(0.0, projection->roadHalfWidth);
    const double blend = terrainBlendAt(projection->lateralOffset, halfWidth);
    const double edgeOffset = clamp(projection->lateralOffset, -halfWidth, halfWidth);
    const double bankOffset = std::sin(projection->bank) * edgeOffset * (1.0 - blend);
    const double roadY = projection->center.y + bankOffset;
    const double terrainY = terrainHeightAt(worldX, worldZ, amplitude, worldSeed);
    return roadY + (terrainY - roadY) * blend - kRoadClearance;
}

} // namespace racing::world
