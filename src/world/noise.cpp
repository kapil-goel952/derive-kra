#include "world/noise.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>

namespace racing::world {
namespace {
[[nodiscard]] double fade(double value) noexcept {
    return value * value * value * (value * (value * 6.0 - 15.0) + 10.0);
}
[[nodiscard]] double lerp(double a, double b, double t) noexcept {
    return a + (b - a) * t;
}
[[nodiscard]] std::uint64_t mix64(std::uint64_t value) noexcept {
    value += 0x9e3779b97f4a7c15ULL;
    value = (value ^ (value >> 30U)) * 0xbf58476d1ce4e5b9ULL;
    value = (value ^ (value >> 27U)) * 0x94d049bb133111ebULL;
    return value ^ (value >> 31U);
}
[[nodiscard]] std::uint64_t hashGrid(
    std::int64_t x, std::int64_t y, std::uint32_t seed
) noexcept {
    const auto sx = mix64(static_cast<std::uint64_t>(x) ^
        (static_cast<std::uint64_t>(seed) << 1U));
    return mix64(sx ^ mix64(static_cast<std::uint64_t>(y) + 0x632be59bd9b4e019ULL));
}
[[nodiscard]] std::uint64_t hashLine(std::int64_t x, std::uint32_t seed) noexcept {
    return mix64(static_cast<std::uint64_t>(x) ^
        (static_cast<std::uint64_t>(seed) * 0x9e3779b97f4a7c15ULL));
}
[[nodiscard]] double unitHash(std::uint64_t value) noexcept {
    return static_cast<double>(value >> 11U) * (1.0 / 9007199254740992.0);
}
[[nodiscard]] double smoothstep(double edge0, double edge1, double value) noexcept {
    const double t = std::clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}
[[nodiscard]] double gradientDot(
    std::int64_t ix, std::int64_t iy, double dx, double dy, std::uint32_t seed
) noexcept {
    static constexpr std::array<std::array<double, 2>, 8> gradients{{
        {{1.0, 0.0}}, {{-1.0, 0.0}}, {{0.0, 1.0}}, {{0.0, -1.0}},
        {{0.7071067811865476, 0.7071067811865476}},
        {{-0.7071067811865476, 0.7071067811865476}},
        {{0.7071067811865476, -0.7071067811865476}},
        {{-0.7071067811865476, -0.7071067811865476}}
    }};
    const auto& gradient = gradients[static_cast<std::size_t>(hashGrid(ix, iy, seed) & 7ULL)];
    return gradient[0] * dx + gradient[1] * dy;
}
[[nodiscard]] double gradientNoise1D(
    double coordinate, std::uint32_t seed
) noexcept {
    const double floorValue = std::floor(coordinate);
    const auto x0 = static_cast<std::int64_t>(floorValue);
    const auto x1 = x0 + 1;
    const double t = coordinate - floorValue;
    const double g0 = (hashLine(x0, seed) & 1ULL) == 0ULL ? 1.0 : -1.0;
    const double g1 = (hashLine(x1, seed) & 1ULL) == 0ULL ? 1.0 : -1.0;
    return std::clamp(2.0 * lerp(g0 * t, g1 * (t - 1.0), fade(t)), -1.0, 1.0);
}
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

// A bounded heading profile prevents the road from curling back across its
// own earlier path. Seeded turn events create long, near-switchback S-bends,
// while the smooth noise layers add smaller natural direction changes.
[[nodiscard]] double rawRoadHeadingProfile(double distance, std::uint32_t seed) noexcept {
    double heading =
        sampleFractalNoise1D(distance * 0.00165, seed ^ 0x8da6b343U, 3) * 0.55 +
        sampleFractalNoise1D(distance * 0.00480, seed ^ 0xd8163841U, 2) * 0.25 +
        sampleFractalNoise1D(distance * 0.0105, seed ^ 0xcb1ab31fU, 2) * 0.06;

    constexpr double eventSpacing = 1100.0;
    const auto baseEvent = static_cast<std::int64_t>(std::floor(distance / eventSpacing));
    for (std::int64_t event = baseEvent - 1; event <= baseEvent + 1; ++event) {
        const auto eventHash = hashLine(event, seed ^ 0x165667b1U);
        const double jitter = (unitHash(eventHash) - 0.5) * 60.0;
        const double angle = 2.18 + unitHash(hashLine(event, seed ^ 0x27d4eb2fU)) * 0.32;
        const double direction =
            (hashLine(event, seed ^ 0x85ebca6bU) & 1ULL) == 0ULL ? -1.0 : 1.0;
        const double transitionLength =
            320.0 + unitHash(hashLine(event, seed ^ 0x243f6a88U)) * 30.0;
        const double plateauLength =
            100.0 + unitHash(hashLine(event, seed ^ 0x13198a2eU)) * 90.0;
        const double center = (static_cast<double>(event) + 0.5) * eventSpacing + jitter;
        const double start = center - transitionLength - plateauLength * 0.5;

        const double enter = smoothstep(start, start + transitionLength, distance);
        const double exit = smoothstep(
            start + transitionLength + plateauLength,
            start + transitionLength * 2.0 + plateauLength,
            distance);
        heading += direction * angle * (enter - exit);
    }

    return heading;
}

// Heading must be relative to the actual start orientation. Centering before
// applying the envelope guarantees heading(0) == 0 and keeps the generated
// route inside the forward-progress corridor even when the initial noise
// sample is not zero.
[[nodiscard]] double roadHeadingProfile(double distance, std::uint32_t seed) noexcept {
    constexpr double kHeadingEnvelope = 1.35;
    const double initial = rawRoadHeadingProfile(0.0, seed);
    const double relative = rawRoadHeadingProfile(distance, seed) - initial;
    return kHeadingEnvelope * std::tanh(relative / kHeadingEnvelope);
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
    const double blendX = fade(x - floorX);
    const double blendY = fade(y - floorY);
    const auto hash = [seed](int px, int py) {
        return static_cast<double>(hashGridPoint(px, py, seed)) /
            static_cast<double>(std::numeric_limits<std::uint32_t>::max());
    };
    const double topLeft = hash(x0, y0), topRight = hash(x1, y0);
    const double bottomLeft = hash(x0, y1), bottomRight = hash(x1, y1);
    return lerp(lerp(topLeft, topRight, blendX),
                lerp(bottomLeft, bottomRight, blendX), blendY);
}

double sampleGradientNoise2D(double x, double y, std::uint32_t seed) noexcept {
    const double floorX = std::floor(x);
    const double floorY = std::floor(y);
    const auto x0 = static_cast<std::int64_t>(floorX);
    const auto y0 = static_cast<std::int64_t>(floorY);
    const auto x1 = x0 + 1;
    const auto y1 = y0 + 1;
    const double tx = x - floorX;
    const double ty = y - floorY;
    const double top = lerp(
        gradientDot(x0, y0, tx, ty, seed),
        gradientDot(x1, y0, tx - 1.0, ty, seed),
        fade(tx));
    const double bottom = lerp(
        gradientDot(x0, y1, tx, ty - 1.0, seed),
        gradientDot(x1, y1, tx - 1.0, ty - 1.0, seed),
        fade(tx));
    return std::clamp((lerp(top, bottom, fade(ty)) * 1.4142135623730951), -1.0, 1.0);
}

double sampleFractalNoise1D(double coordinate, std::uint32_t seed, int octaves) noexcept {
    const int count = std::clamp(octaves, 1, 8);
    double total = 0.0;
    double weight = 1.0;
    double weightSum = 0.0;
    double frequency = 1.0;
    for (int octave = 0; octave < count; ++octave) {
        total += gradientNoise1D(
            coordinate * frequency,
            seed + static_cast<std::uint32_t>(octave) * 0x9e3779b9U
        ) * weight;
        weightSum += weight;
        frequency *= 2.0;
        weight *= 0.5;
    }
    return weightSum > 0.0 ? total / weightSum : 0.0;
}

double sampleFractalNoise2D(
    double x, double y, std::uint32_t seed, int octaves
) noexcept {
    const int count = std::clamp(octaves, 1, 8);
    double total = 0.0;
    double weight = 1.0;
    double weightSum = 0.0;
    double frequency = 1.0;
    for (int octave = 0; octave < count; ++octave) {
        const auto octaveSeed = seed + static_cast<std::uint32_t>(octave) * 0x9e3779b9U;
        total += sampleGradientNoise2D(x * frequency, y * frequency, octaveSeed) * weight;
        weightSum += weight;
        frequency *= 2.0;
        weight *= 0.5;
    }
    return weightSum > 0.0 ? total / weightSum : 0.0;
}

BiomeId biomeAtWorldPosition(double worldX, double worldZ, std::uint32_t seed) noexcept {
    const double temperature = sampleFractalNoise2D(
        worldX * 0.00034, worldZ * 0.00034, seed ^ 0x2c9277b5U, 3);
    const double moisture = sampleFractalNoise2D(
        worldX * 0.00049, worldZ * 0.00049, seed ^ 0x68bc21ebU, 3);
    const double landform = sampleFractalNoise2D(
        worldX * 0.00105, worldZ * 0.00105, seed ^ 0x91e10da5U, 3);

    if (landform > 0.27) return BiomeId::Mountain;
    if (temperature < -0.20 || landform < -0.58) return BiomeId::Snow;
    if (moisture > -0.12) return BiomeId::Forest;
    return BiomeId::Desert;
}

double roadCurvatureAt(double distance, std::uint32_t seed) noexcept {
    // Curvature is the derivative of a smooth heading profile. This gives
    // genuinely sharp, but continuous, turns and guarantees identical values
    // at the end of one chunk and the start of the next.
    constexpr double derivativeStep = 2.0;
    constexpr double maximumCurvature = 0.022;
    const double before = roadHeadingProfile(distance - derivativeStep, seed);
    const double after = roadHeadingProfile(distance + derivativeStep, seed);
    return std::clamp(
        (after - before) / (2.0 * derivativeStep),
        -maximumCurvature, maximumCurvature);
}

double terrainHeightAt(
    double worldX, double worldZ, double amplitude, std::uint32_t seed
) noexcept {
    // Domain warping breaks up the regular appearance of unwarped noise.
    const double warpX = sampleFractalNoise2D(
        worldX * 0.00072, worldZ * 0.00072, seed ^ 0x4f1bbcdcU, 2) * 105.0;
    const double warpZ = sampleFractalNoise2D(
        worldX * 0.00072 + 19.7, worldZ * 0.00072 - 11.3,
        seed ^ 0x7f4a7c15U, 2) * 105.0;
    const double x = worldX + warpX;
    const double z = worldZ + warpZ;

    const double continental = sampleFractalNoise2D(
        x * 0.00052, z * 0.00052, seed ^ 0x243f6a88U, 5);
    const double rolling = sampleFractalNoise2D(
        x * 0.00215, z * 0.00215, seed ^ 0x85a308d3U, 4);
    const double ridgeSource = sampleFractalNoise2D(
        x * 0.00118, z * 0.00118, seed ^ 0x13198a2eU, 4);
    const double ridges = 1.0 - 2.0 * std::abs(ridgeSource);
    const double detail = sampleFractalNoise2D(
        x * 0.0105, z * 0.0105, seed ^ 0x03707344U, 3);
    const double landform = sampleFractalNoise2D(
        x * 0.00105, z * 0.00105, seed ^ 0x91e10da5U, 3);
    const double mountainMask = smoothstep(-0.12, 0.50, landform);

    // Broad elevation and rolling hills shape the lowlands. Ridged noise
    // becomes more prominent in rugged regions, producing mountain spines
    // and valleys without placing a hand-authored terrain chunk.
    const double shape = continental * 0.46 + rolling * 0.23 +
        ridges * (0.09 + 0.20 * mountainMask) + detail * 0.04;
    return shape * amplitude;
}

} // namespace racing::world
