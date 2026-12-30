#include "world/track_generator.hpp"

#include "world/biomes.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>
#include <vector>

namespace racing::world {
namespace {
constexpr int kSampleCount = 16;
constexpr std::uint32_t kTransitionSalt = 0x6b8b4567U;
constexpr std::uint32_t kPieceSalt = 0x02e5be93U;

[[nodiscard]] double normalizeAngle(double angle) noexcept {
    return std::atan2(std::sin(angle), std::cos(angle));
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
} // namespace

TrackGenerator::TrackGenerator(std::uint32_t seed)
    : worldSeed_(seed), biomeRandom_(deriveSeed(seed, kTransitionSalt)) {
    currentBiome_ = allBiomeIds()[static_cast<std::size_t>(biomeRandom_.integer(0, 3))];
    regionTarget_ = chooseRegionLength();
}

int TrackGenerator::chooseRegionLength() {
    const auto& biome = biomeDefinition(currentBiome_);
    return biomeRandom_.integer(biome.regionMinPieces, biome.regionMaxPieces);
}

bool TrackGenerator::advanceBiomeRegion(BiomeId& previous) {
    if (piecesInRegion_ < regionTarget_) {
        return false;
    }
    std::vector<BiomeId> choices;
    for (const auto id : allBiomeIds()) {
        if (id != currentBiome_) choices.push_back(id);
    }
    previous = currentBiome_;
    currentBiome_ = choices[static_cast<std::size_t>(
        biomeRandom_.integer(0, static_cast<int>(choices.size()) - 1)
    )];
    piecesInRegion_ = 0;
    regionTarget_ = chooseRegionLength();
    return true;
}

double TrackGenerator::adjustedWeight(
    const TrackPieceDefinition& piece, int difficultyLimit
) const {
    const double penalty = 1.0 + static_cast<double>(piece.difficulty - 1) * 0.16;
    return piece.weight * (piece.difficulty <= difficultyLimit ? 1.0 : 0.05) / penalty;
}

TrackChunk TrackGenerator::generateNextChunk() {
    TrackChunk chunk;
    generateNextChunk(chunk);
    return chunk;
}

void TrackGenerator::generateNextChunk(TrackChunk& chunk) {
    BiomeId previous = currentBiome_;
    const bool transitioned = advanceBiomeRegion(previous);
    const auto& biome = biomeDefinition(currentBiome_);
    SeededRandom random(deriveSeed(
        worldSeed_, static_cast<std::uint32_t>(nextChunkIndex_) ^ kPieceSalt
    ));

    const int difficultyLimit = std::min(5, 2 + static_cast<int>(nextChunkIndex_ / 8U));
    std::vector<TrackPieceDefinition> candidates;
    candidates.reserve(biome.pieces.size());
    for (const auto& piece : biome.pieces) {
        if (piece.difficulty > difficultyLimit || piece.id == lastPieceId_) continue;
        const int direction = (piece.exitAngle > 0.0) - (piece.exitAngle < 0.0);
        if (direction != 0 && direction == lastTurnDirection_ && std::abs(piece.exitAngle) > 0.16) {
            continue;
        }
        candidates.push_back(piece);
    }
    if (candidates.empty()) candidates = biome.pieces;

    const auto& piece = random.pickWeighted(candidates, [this, difficultyLimit](const auto& candidate) {
        return adjustedWeight(candidate, difficultyLimit);
    });

    buildChunkPath(chunk, piece);
    chunk.index = nextChunkIndex_;
    chunk.biome = currentBiome_;
    chunk.hasTransition = transitioned;
    chunk.transitionFrom = previous;
    chunk.definitionId = piece.id;
    chunk.surface = piece.surface;
    chunk.roadHalfWidth = piece.roadHalfWidth;
    chunk.turnAngle = piece.exitAngle;
    chunk.seed = deriveSeed(worldSeed_, static_cast<std::uint32_t>(nextChunkIndex_) + 0x1f123bb5U);
    bakeSurfaceSegments(chunk);

    lastPieceId_ = piece.id;
    lastTurnDirection_ = std::abs(piece.exitAngle) > 0.04
        ? ((piece.exitAngle > 0.0) - (piece.exitAngle < 0.0)) : 0;
    ++piecesInRegion_;
    ++nextChunkIndex_;
}

void TrackGenerator::buildChunkPath(
    TrackChunk& chunk, const TrackPieceDefinition& piece
) {
    const double length = piece.length;
    const double endX = piece.curve * piece.roadHalfWidth * 0.78;
    const glm::dvec2 p0(0.0, 0.0);
    const glm::dvec2 p1(0.0, length * 0.34);
    const glm::dvec2 p2(
        endX - std::sin(piece.exitAngle) * length * 0.34,
        length - std::cos(piece.exitAngle) * length * 0.34
    );
    const glm::dvec2 p3(endX, length);
    const double cosHeading = std::cos(heading_);
    const double sinHeading = std::sin(heading_);
    const double startDistance = distance_;
    const double startElevation = elevation_;
    const glm::dvec2 start = anchor_;
    glm::dvec2 previous = start;
    const std::size_t profile = nextChunkIndex_ % 18U;
    const double verticalDelta = profile == 5U ? 26.0
        : profile == 6U ? -26.0
        : profile == 12U ? 20.0
        : profile == 13U ? -20.0 : 0.0;
    const bool launchRamp = profile == 12U;
    double previousHeading = heading_;

    chunk.points.clear();
    chunk.points.reserve(kSampleCount + 1U);
    chunk.points.push_back({
        distance_, glm::dvec3(anchor_.x, startElevation, anchor_.y),
        heading_, 0.0, 0.0, launchRamp
    });

    for (int index = 1; index <= kSampleCount; ++index) {
        const double t = static_cast<double>(index) / kSampleCount;
        const double inverse = 1.0 - t;
        const double inverseSquared = inverse * inverse;
        const double tSquared = t * t;

        const double localX =
            inverseSquared * inverse * p0.x +
            3.0 * inverseSquared * t * p1.x +
            3.0 * inverse * tSquared * p2.x +
            tSquared * t * p3.x +
            piece.sway * std::sin(std::numbers::pi * t) * std::sin(2.0 * std::numbers::pi * t);

        const double localZ =
            inverseSquared * inverse * p0.y +
            3.0 * inverseSquared * t * p1.y +
            3.0 * inverse * tSquared * p2.y +
            tSquared * t * p3.y;

        const glm::dvec2 world(
            start.x + localX * cosHeading + localZ * sinHeading,
            start.y - localX * sinHeading + localZ * cosHeading
        );
        distance_ += glm::length(world - previous);

        const double swayDerivative = piece.sway * (
            std::numbers::pi * std::cos(std::numbers::pi * t) * std::sin(2.0 * std::numbers::pi * t) +
            2.0 * std::numbers::pi * std::sin(std::numbers::pi * t) * std::cos(2.0 * std::numbers::pi * t)
        );
        const double tangentX =
            3.0 * inverseSquared * (p1.x - p0.x) +
            6.0 * inverse * t * (p2.x - p1.x) +
            3.0 * tSquared * (p3.x - p2.x) +
            swayDerivative;
        const double tangentZ =
            3.0 * inverseSquared * (p1.y - p0.y) +
            6.0 * inverse * t * (p2.y - p1.y) +
            3.0 * tSquared * (p3.y - p2.y);

        const double sampleHeading = normalizeAngle(heading_ + std::atan2(tangentX, tangentZ));
        const double headingChange = normalizeAngle(sampleHeading - previousHeading);
        const double bank = std::clamp(
            (piece.exitAngle * 0.55 + headingChange * 5.0) * std::sin(std::numbers::pi * t),
            -0.32, 0.32
        );
        const double smoothHeight = t * t * (3.0 - 2.0 * t);
        const double y = startElevation + verticalDelta * smoothHeight;
        const double pitch = std::atan2(verticalDelta * 6.0 * t * (1.0 - t), length);

        chunk.points.push_back({
            distance_, glm::dvec3(world.x, y, world.y),
            sampleHeading, pitch, bank, launchRamp
        });
        previousHeading = sampleHeading;
        previous = world;
    }

    const double exitAngle = std::atan2(p3.x - p2.x, p3.y - p2.y);
    anchor_ = previous;
    heading_ = normalizeAngle(heading_ + exitAngle);
    elevation_ = startElevation + verticalDelta;
    chunk.startDistance = startDistance;
    chunk.endDistance = distance_;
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
