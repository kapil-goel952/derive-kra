#pragma once

#include "world/types.hpp"

#include <cstdint>

namespace racing::world {
inline constexpr double kRoadClearance = 0.28;
inline constexpr double kShoulderClearance = 2.25;
inline constexpr double kTerrainBlendWidth = 26.0;
[[nodiscard]] double terrainBlendAt(double lateralDistance, double roadHalfWidth) noexcept;
[[nodiscard]] double terrainSurfaceHeightAt(
    double worldX, double worldZ, double fallbackGroundY, double amplitude,
    const TrackProjection* projection, BiomeId fallbackBiome, std::uint32_t worldSeed
) noexcept;
} // namespace racing::world
