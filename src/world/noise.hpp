#pragma once

#include "world/types.hpp"

#include <array>
#include <cstdint>

namespace racing::world {

inline constexpr double kTerrainNoiseWorldRepeat = 96.0;
[[nodiscard]] double sampleTileableNoise(double x, double y, int period, std::uint32_t seed) noexcept;

class NoiseField {
public:
    static constexpr int kSize = 128;
    NoiseField();
    [[nodiscard]] double sample(BiomeId biome, double worldX, double worldZ) const noexcept;
private:
    using Field = std::array<float, static_cast<std::size_t>(kSize * kSize)>;
    std::array<Field, 4> fields_{};
    static void generate(Field& field, BiomeId biome, std::uint32_t seed);
};

[[nodiscard]] const NoiseField& sharedNoiseField() noexcept;
[[nodiscard]] double terrainHeightAt(double x, double z, double amplitude, BiomeId biome) noexcept;

} // namespace racing::world
