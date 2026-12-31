#pragma once

#include "world/types.hpp"

#include <cstdint>

namespace racing::world {

// One seed drives the route, terrain, climate fields and roadside placement.
// Keeping this value in one place makes the current map fully reproducible.
inline constexpr std::uint32_t kDefaultWorldSeed = 0x5eed1234U;
inline constexpr double kWorldTerrainAmplitude = 34.0;
inline constexpr double kTerrainNoiseWorldRepeat = 96.0;

[[nodiscard]] double sampleTileableNoise(
    double x, double y, int period, std::uint32_t seed
) noexcept;

// Non-periodic coherent noise. Sampling uses absolute world coordinates, so
// adjacent streamed chunks always agree at their shared edges.
[[nodiscard]] double sampleGradientNoise2D(
    double x, double y, std::uint32_t seed
) noexcept;
[[nodiscard]] double sampleFractalNoise1D(
    double coordinate, std::uint32_t seed, int octaves = 4
) noexcept;
[[nodiscard]] double sampleFractalNoise2D(
    double x, double y, std::uint32_t seed, int octaves = 5
) noexcept;

// Continuous world fields: no authored sequence of biome or road chunks.
[[nodiscard]] BiomeId biomeAtWorldPosition(
    double worldX, double worldZ, std::uint32_t seed
) noexcept;
[[nodiscard]] double roadCurvatureAt(
    double distance, std::uint32_t seed
) noexcept;
[[nodiscard]] double terrainHeightAt(
    double worldX, double worldZ, double amplitude, std::uint32_t seed
) noexcept;

} // namespace racing::world
