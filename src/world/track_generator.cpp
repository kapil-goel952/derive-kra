#include "world/track_generator.hpp"

#include "world/noise.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>

namespace racing::world {
namespace {
constexpr int kSamplesPerChunk = 40;
constexpr double kChunkLength = 160.0;
constexpr double kSampleSpacing = kChunkLength / kSamplesPerChunk;
constexpr double kMaximumRoadGrade = 0.19;
constexpr std::uint32_t kChunkSalt = 0x1f123bb5U;
constexpr std::uint32_t kWidthSalt = 0x02e5be93U;
constexpr std::uint32_t kSurfaceSalt = 0x6b8b4567U;

[[nodiscard]] double normalizeAngle(double angle) noexcept {
    return std::atan2(std::sin(angle), std::cos(angle));
}

[[nodiscard]] double clamp(double value, double minimum, double maximum) noexcept {
    return std::max(minimum, std::min(maximum, value));
}

[[nodiscard]] glm::dvec3 surfaceNormal(double heading, double pitch, double bank) {
    const double sh = std::sin(heading), ch = std::cos(heading);
    const double sp = std::sin(pitch), cp = std::cos(pitch);
    const double sb = std::sin(bank), cb = std::cos(bank);
    return glm::normalize(glm::dvec3(
        -sh * sp * cb - ch * sb,
        cp * cb,
        -ch * sp * cb + sh * sb
    ));
}

[[nodiscard]] SurfaceType surfaceFor(BiomeId biome, double variation) noexcept {
    switch (biome) {
        case BiomeId::Desert:
            return variation > 0.30 ? SurfaceType::Gravel : SurfaceType::Asphalt;
        case BiomeId::Snow:
            return variation > -0.20 ? SurfaceType::Ice : SurfaceType::Asphalt;
        case BiomeId::Forest:
            return variation > 0.48 ? SurfaceType::Mud : SurfaceType::Asphalt;
        case BiomeId::Grassland:
            return variation > 0.12 ? SurfaceType::Gravel : SurfaceType::Asphalt;
        case BiomeId::Mountain:
            return variation > -0.05 ? SurfaceType::Gravel : SurfaceType::Asphalt;
    }
    return SurfaceType::Asphalt;
}
} // namespace

TrackGenerator::TrackGenerator(std::uint32_t seed)
    : worldSeed_(seed) {
    previousBiome_ = biomeAtWorldPosition(anchor_.x, anchor_.y, worldSeed_);
    elevation_ = terrainHeightAt(
        anchor_.x, anchor_.y, kWorldTerrainAmplitude, worldSeed_);
}

TrackChunk TrackGenerator::generateNextChunk() {
    TrackChunk chunk;
    generateNextChunk(chunk);
    return chunk;
}

void TrackGenerator::generateNextChunk(TrackChunk& chunk) {
    const double startDistance = distance_;
    const double startHeading = heading_;
    const glm::dvec2 startPosition = anchor_;

    chunk.points.clear();
    chunk.surfaceSegments.clear();
    chunk.points.reserve(static_cast<std::size_t>(kSamplesPerChunk + 1));
    chunk.index = nextChunkIndex_;
    chunk.definitionId = "continuous-noise-road";
    chunk.seed = deriveSeed(worldSeed_, static_cast<std::uint32_t>(nextChunkIndex_) + kChunkSalt);
    chunk.worldSeed = worldSeed_;
    chunk.startDistance = startDistance;
    chunk.roadHalfWidth = clamp(
        5.45 + sampleFractalNoise1D(startDistance * 0.006, worldSeed_ ^ kWidthSalt, 2) * 0.45,
        5.0, 5.9);

    chunk.points.push_back({
        distance_, glm::dvec3(anchor_.x, elevation_, anchor_.y),
        heading_, 0.0, 0.0, false
    });

    for (int sample = 1; sample <= kSamplesPerChunk; ++sample) {
        const double midpointDistance = distance_ + kSampleSpacing * 0.5;
        const double curvature = roadCurvatureAt(midpointDistance, worldSeed_);
        const double midpointHeading = heading_ + curvature * (kSampleSpacing * 0.5);

        anchor_.x += std::sin(midpointHeading) * kSampleSpacing;
        anchor_.y += std::cos(midpointHeading) * kSampleSpacing;
        heading_ = normalizeAngle(heading_ + curvature * kSampleSpacing);
        distance_ += kSampleSpacing;

        const double previousElevation = elevation_;
        const double targetElevation = terrainHeightAt(
            anchor_.x, anchor_.y, kWorldTerrainAmplitude, worldSeed_);
        const double maximumRise = kSampleSpacing * kMaximumRoadGrade;
        elevation_ += clamp(targetElevation - elevation_, -maximumRise, maximumRise);
        const double pitch = std::atan2(elevation_ - previousElevation, kSampleSpacing);
        const double bank = clamp(std::atan(curvature * 18.0), -0.30, 0.30);

        chunk.points.push_back({
            distance_, glm::dvec3(anchor_.x, elevation_, anchor_.y),
            heading_, pitch, bank, false
        });
    }

    chunk.endDistance = distance_;
    chunk.turnAngle = normalizeAngle(heading_ - startHeading);

    const auto& middle = chunk.points[chunk.points.size() / 2U];
    chunk.biome = biomeAtWorldPosition(middle.position.x, middle.position.z, worldSeed_);
    chunk.transitionFrom = previousBiome_;
    chunk.hasTransition = chunk.biome != previousBiome_;
    previousBiome_ = chunk.biome;

    const double surfaceVariation = sampleFractalNoise1D(
        startDistance * 0.0075, worldSeed_ ^ kSurfaceSalt, 2);
    chunk.surface = surfaceFor(chunk.biome, surfaceVariation);

    bakeSurfaceSegments(chunk);
    ++nextChunkIndex_;

    (void)startPosition;
}

void TrackGenerator::bakeSurfaceSegments(TrackChunk& chunk) {
    chunk.surfaceSegments.clear();
    chunk.surfaceSegments.reserve(chunk.points.size() - 1U);
    for (std::size_t index = 0; index + 1U < chunk.points.size(); ++index) {
        const auto& start = chunk.points[index];
        const auto& end = chunk.points[index + 1U];
        const glm::dvec2 delta(
            end.position.x - start.position.x,
            end.position.z - start.position.z
        );
        const double lengthSquared = glm::dot(delta, delta);
        if (lengthSquared <= 0.0001) continue;
        const auto startNormal = surfaceNormal(start.heading, start.pitch, start.bank);
        const auto endNormal = surfaceNormal(end.heading, end.pitch, end.bank);
        chunk.surfaceSegments.push_back({
            chunk.index, chunk.biome, chunk.surface, chunk.roadHalfWidth,
            start.launchRamp || end.launchRamp,
            start.distance, end.distance - start.distance,
            glm::dvec2(start.position.x, start.position.z), delta, 1.0 / lengthSquared,
            start.position.y, end.position.y - start.position.y,
            start.heading, normalizeAngle(end.heading - start.heading),
            start.pitch, end.pitch - start.pitch, start.bank, end.bank - start.bank,
            startNormal, endNormal - startNormal
        });
    }
}

} // namespace racing::world
