#include "world/noise.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>

namespace racing::world {
namespace {
constexpr std::array<std::uint32_t, 4> kSeeds{{
    0x02f6e2b1U, 0x05a17c3dU, 0x073b9a41U, 0x01d4e6f7U
}};
constexpr std::array<double, 4> kUndulation{{0.72, 0.46, 0.38, 0.58}};
[[nodiscard]] double smooth(double value) noexcept { return value * value * (3.0 - 2.0 * value); }
[[nodiscard]] int positiveModulo(int value, int modulus) noexcept {
    const int result = value % modulus;
    return result < 0 ? result + modulus : result;
}
[[nodiscard]] std::uint32_t hashGridPoint(int x, int y, std::uint32_t seed) noexcept {
    std::uint32_t value = static_cast<std::uint32_t>(x) ^ seed;
    value *= 0x045d9f3bU;
    value = (value ^ static_cast<std::uint32_t>(y)) * 0x045d9f3bU;
    value ^= value >> 16U;
    return value;
}
} // namespace

double sampleTileableNoise(double x, double y, int period, std::uint32_t seed) noexcept {
    if (period < 1) return 0.5;
    const double floorX = std::floor(x);
    const double floorY = std::floor(y);
    const int x0 = positiveModulo(static_cast<int>(floorX), period);
    const int y0 = positiveModulo(static_cast<int>(floorY), period);
    const int x1 = (x0 + 1) % period;
    const int y1 = (y0 + 1) % period;
    const double blendX = smooth(x - floorX);
    const double blendY = smooth(y - floorY);
    const auto hash = [seed](int px, int py) {
        return static_cast<double>(hashGridPoint(px, py, seed)) /
            static_cast<double>(std::numeric_limits<std::uint32_t>::max());
    };
    const double topLeft = hash(x0, y0), topRight = hash(x1, y0);
    const double bottomLeft = hash(x0, y1), bottomRight = hash(x1, y1);
    const double top = topLeft + (topRight - topLeft) * blendX;
    const double bottom = bottomLeft + (bottomRight - bottomLeft) * blendX;
    return top + (bottom - top) * blendY;
}

NoiseField::NoiseField() {
    for (std::size_t index = 0; index < fields_.size(); ++index) {
        generate(fields_[index], static_cast<BiomeId>(index), kSeeds[index]);
    }
}

void NoiseField::generate(Field& field, BiomeId biome, std::uint32_t seed) {
    const bool elongated = biome == BiomeId::Desert || biome == BiomeId::Mountain;
    const int periodX = biome == BiomeId::Mountain ? 24 : 16;
    const int periodY = elongated ? 64 : 16;
    const int period = elongated ? 8 : 16;

    for (int y = 0; y < kSize; ++y) {
        for (int x = 0; x < kSize; ++x) {
            const double u = static_cast<double>(x) / kSize;
            const double v = static_cast<double>(y) / kSize;
            const double broad = sampleTileableNoise(u * 4.0, v * 4.0, 4, seed);
            const double medium = sampleTileableNoise(
                u * periodX, v * periodY, period, seed ^ 0x9e3779b9U
            );
            const double fine = sampleTileableNoise(
                u * 64.0, v * 64.0, 64, seed ^ 0xa511e9b3U
            );
            double value = 0.5;
            if (biome == BiomeId::Desert) {
                const double ridges = 1.0 - std::abs(medium * 2.0 - 1.0);
                value = broad * 0.28 + medium * 0.28 + ridges * 0.26 + fine * 0.18;
            } else if (biome == BiomeId::Snow) {
                const double patch = std::clamp((broad * 0.65 + medium * 0.35 - 0.34) / 0.38, 0.0, 1.0);
                const double drift = smooth(patch);
                value = broad * 0.32 + drift * 0.46 + fine * 0.22;
            } else if (biome == BiomeId::Forest) {
                const double patch = std::clamp((medium * 0.72 + broad * 0.28 - 0.22) / 0.56, 0.0, 1.0);
                value = broad * 0.28 + smooth(patch) * 0.48 + fine * 0.24;
            } else {
                const double bands = 1.0 - std::abs(medium * 2.0 - 1.0);
                value = broad * 0.30 + medium * 0.34 + bands * 0.18 + fine * 0.18;
            }
            field[static_cast<std::size_t>(y * kSize + x)] =
                static_cast<float>(std::clamp(value, 0.0, 1.0));
        }
    }
}

double NoiseField::sample(BiomeId biome, double worldX, double worldZ) const noexcept {
    const auto index = std::min(static_cast<std::size_t>(biome), fields_.size() - 1U);
    const auto& field = fields_[index];
    const double u = (worldX / kTerrainNoiseWorldRepeat -
        std::floor(worldX / kTerrainNoiseWorldRepeat)) * kSize;
    const double v = (worldZ / kTerrainNoiseWorldRepeat -
        std::floor(worldZ / kTerrainNoiseWorldRepeat)) * kSize;
    const int x0 = static_cast<int>(u), y0 = static_cast<int>(v);
    const int x1 = (x0 + 1) % kSize, y1 = (y0 + 1) % kSize;
    const double tx = u - x0, ty = v - y0;
    const double a = field[static_cast<std::size_t>(y0 * kSize + x0)];
    const double b = field[static_cast<std::size_t>(y0 * kSize + x1)];
    const double c = field[static_cast<std::size_t>(y1 * kSize + x0)];
    const double d = field[static_cast<std::size_t>(y1 * kSize + x1)];
    const double top = a + (b - a) * tx;
    const double bottom = c + (d - c) * tx;
    return top + (bottom - top) * ty;
}

const NoiseField& sharedNoiseField() noexcept {
    static const NoiseField field;
    return field;
}

double terrainHeightAt(double x, double z, double amplitude, BiomeId biome) noexcept {
    const double broad = std::sin(x * 0.006 + z * 0.004) *
        std::cos(z * 0.005 - x * 0.0025);
    const double rolling = std::sin(x * 0.014 - z * 0.011) *
        std::cos(z * 0.013 + x * 0.008);
    const double micro = (sharedNoiseField().sample(biome, x, z) - 0.5) *
        kUndulation[static_cast<std::size_t>(biome)];
    return (broad * 0.78 + rolling * 0.22) * amplitude + micro;
}

} // namespace racing::world
