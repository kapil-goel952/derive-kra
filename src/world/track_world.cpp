#include "world/track_world.hpp"

#include "world/biomes.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iterator>
#include <limits>

namespace racing::world {
namespace {
constexpr double kInitialLookAhead = 1250.0;
constexpr double kKeepBehindDistance = 260.0;
constexpr std::size_t kMaxChunkPool = 18U;
constexpr double kSpatialCellSize = 64.0;
constexpr double kSpatialIndexMargin = 46.0;
constexpr double kMaxPreferredDistanceDelta = 90.0;
constexpr double kMaxUnguidedProjectionDistance = 84.0;
constexpr double kBiomeBlendLength = 420.0;

[[nodiscard]] double clamp(double value, double minimum, double maximum) noexcept {
    return std::max(minimum, std::min(maximum, value));
}
[[nodiscard]] double lerp(double start, double end, double amount) noexcept {
    return start + (end - start) * amount;
}
[[nodiscard]] double normalizeAngle(double angle) noexcept {
    return std::atan2(std::sin(angle), std::cos(angle));
}
} // namespace

std::size_t TrackWorld::CellHash::operator()(const Cell& cell) const noexcept {
    const auto x = static_cast<std::uint32_t>(cell.x);
    const auto z = static_cast<std::uint32_t>(cell.z);
    const auto packed = (static_cast<std::uint64_t>(x) << 32U) | z;
    return std::hash<std::uint64_t>{}(packed);
}

TrackWorld::Cell TrackWorld::cellFor(double x, double z) noexcept {
    return {
        static_cast<int>(std::floor(x / kSpatialCellSize)),
        static_cast<int>(std::floor(z / kSpatialCellSize))
    };
}

TrackWorld::TrackWorld(std::uint32_t seed) : generator_(seed) {
    activeChunks_.reserve(kMaxChunkPool);
    chunkPool_.reserve(kMaxChunkPool);
    for (std::size_t index = 0; index < kMaxChunkPool; ++index) {
        chunkPool_.push_back(std::make_unique<TrackChunk>());
    }
    update(0.0);
}

std::unique_ptr<TrackChunk> TrackWorld::acquire() {
    if (chunkPool_.empty()) return std::make_unique<TrackChunk>();
    auto chunk = std::move(chunkPool_.back());
    chunkPool_.pop_back();
    return chunk;
}

void TrackWorld::recycle(std::unique_ptr<TrackChunk> chunk) {
    if (chunk && chunkPool_.size() < kMaxChunkPool) chunkPool_.push_back(std::move(chunk));
}

void TrackWorld::reset(std::uint32_t seed) {
    for (auto& chunk : activeChunks_) {
        unindexChunk(*chunk);
        recycle(std::move(chunk));
    }
    activeChunks_.clear();
    segmentBuckets_.clear();
    indexedChunks_.clear();
    generator_ = TrackGenerator(seed);
    update(0.0);
}

void TrackWorld::update(double playerDistance) {
    const double targetDistance = playerDistance + kInitialLookAhead;
    while (activeChunks_.empty() || activeChunks_.back()->endDistance < targetDistance) {
        auto chunk = acquire();
        *chunk = generator_.generateNextChunk();
        indexChunk(*chunk);
        activeChunks_.push_back(std::move(chunk));
    }
    while (activeChunks_.size() > 2U &&
        activeChunks_.front()->endDistance < playerDistance - kKeepBehindDistance) {
        auto retired = std::move(activeChunks_.front());
        activeChunks_.erase(activeChunks_.begin());
        unindexChunk(*retired);
        recycle(std::move(retired));
    }
}

const TrackChunk* TrackWorld::findChunk(double distance) const noexcept {
    for (const auto& chunk : activeChunks_) {
        if (distance >= chunk->startDistance && distance <= chunk->endDistance) return chunk.get();
    }
    return nullptr;
}

bool TrackWorld::sampleAt(double distance, PathSample& output) const noexcept {
    const auto* chunk = findChunk(distance);
    if (chunk == nullptr || chunk->points.empty()) return false;
    const auto& points = chunk->points;
    std::size_t low = 0;
    std::size_t high = points.size() - 1U;
    while (low < high - 1U) {
        const std::size_t middle = (low + high) / 2U;
        if (points[middle].distance <= distance) low = middle;
        else high = middle;
    }
    const auto& start = points[low];
    const auto& end = points[std::min(low + 1U, points.size() - 1U)];
    const double span = end.distance - start.distance;
    const double ratio = span > 0.0 ? (distance - start.distance) / span : 0.0;
    output.distance = distance;
    output.position = glm::mix(start.position, end.position, ratio);
    output.heading = normalizeAngle(start.heading + normalizeAngle(end.heading - start.heading) * ratio);
    output.pitch = lerp(start.pitch, end.pitch, ratio);
    output.bank = lerp(start.bank, end.bank, ratio);
    output.launchRamp = start.launchRamp || end.launchRamp;
    return true;
}

bool TrackWorld::projectPosition(
    double worldX, double worldZ, TrackProjection& output,
    bool hasPreferredDistance, double preferredDistance
) const noexcept {
    const auto bucket = segmentBuckets_.find(cellFor(worldX, worldZ));
    if (bucket == segmentBuckets_.end() || bucket->second.empty()) return false;
    double bestDistanceSquared = std::numeric_limits<double>::infinity();
    bool hasBest = false;

    for (const TrackSurfaceSegment* segment : bucket->second) {
        if (segment == nullptr) continue;
        const glm::dvec2 relative(worldX - segment->startXZ.x, worldZ - segment->startXZ.y);
        const double progress = clamp(
            glm::dot(relative, segment->deltaXZ) * segment->inverseLengthSquared, 0.0, 1.0
        );
        const glm::dvec2 closest = segment->startXZ + segment->deltaXZ * progress;
        const glm::dvec2 difference(worldX - closest.x, worldZ - closest.y);
        const double distanceSquared = glm::dot(difference, difference);
        const double candidateDistance = segment->startDistance + segment->distanceSpan * progress;

        if (hasPreferredDistance &&
            std::abs(candidateDistance - preferredDistance) > kMaxPreferredDistanceDelta) continue;
        if (distanceSquared >= bestDistanceSquared) continue;

        const double heading = normalizeAngle(segment->startHeading + segment->headingDelta * progress);
        glm::dvec3 normal = segment->startNormal + segment->deltaNormal * progress;
        const double normalLength = glm::length(normal);
        if (normalLength > 1.0e-12) normal /= normalLength;
        else normal = glm::dvec3(0.0, 1.0, 0.0);

        output.center = glm::dvec3(
            closest.x, lerp(segment->startY, segment->startY + segment->deltaY, progress), closest.y
        );
        output.heading = heading;
        output.distance = candidateDistance;
        output.pitch = lerp(segment->startPitch, segment->startPitch + segment->deltaPitch, progress);
        output.bank = lerp(segment->startBank, segment->startBank + segment->deltaBank, progress);
        output.normal = normal;
        output.lateralOffset = difference.x * std::cos(heading) - difference.y * std::sin(heading);
        output.roadHalfWidth = segment->roadHalfWidth;
        output.surface = segment->surface;
        output.biome = segment->biome;
        output.chunkIndex = segment->chunkIndex;
        output.launchRamp = segment->launchRamp;
        bestDistanceSquared = distanceSquared;
        hasBest = true;
    }

    if (!hasBest) return false;
    return hasPreferredDistance ||
        bestDistanceSquared <= kMaxUnguidedProjectionDistance * kMaxUnguidedProjectionDistance;
}

BiomeBlend TrackWorld::biomeAt(double distance) const noexcept {
    if (activeChunks_.empty()) return {};
    const TrackChunk* chunk = findChunk(distance);
    if (chunk == nullptr) chunk = activeChunks_.front().get();
    BiomeBlend blend;
    blend.current = chunk->biome;

    const auto found = std::find_if(activeChunks_.begin(), activeChunks_.end(),
        [chunk](const auto& candidate) { return candidate.get() == chunk; });
    const auto index = static_cast<std::ptrdiff_t>(std::distance(activeChunks_.begin(), found));
    const auto lower = std::max<std::ptrdiff_t>(0, index - 2);
    for (auto current = index; current >= lower; --current) {
        const auto& candidate = activeChunks_[static_cast<std::size_t>(current)];
        if (candidate->biome == chunk->biome && candidate->hasTransition) {
            blend.previous = candidate->transitionFrom;
            blend.hasPrevious = true;
            blend.progress = clamp(
                (distance - candidate->startDistance) / kBiomeBlendLength, 0.0, 1.0
            );
            break;
        }
    }
    return blend;
}

void TrackWorld::indexChunk(const TrackChunk& chunk) {
    IndexedChunk indexed;
    const double margin = kSpatialIndexMargin + chunk.roadHalfWidth;
    for (const auto& segment : chunk.surfaceSegments) {
        const double minX = std::min(segment.startXZ.x, segment.startXZ.x + segment.deltaXZ.x) - margin;
        const double maxX = std::max(segment.startXZ.x, segment.startXZ.x + segment.deltaXZ.x) + margin;
        const double minZ = std::min(segment.startXZ.y, segment.startXZ.y + segment.deltaXZ.y) - margin;
        const double maxZ = std::max(segment.startXZ.y, segment.startXZ.y + segment.deltaXZ.y) + margin;
        const Cell minimum = cellFor(minX, minZ);
        const Cell maximum = cellFor(maxX, maxZ);
        const TrackSurfaceSegment* pointer = &segment;
        indexed.segments.push_back(pointer);
        for (int cellX = minimum.x; cellX <= maximum.x; ++cellX) {
            for (int cellZ = minimum.z; cellZ <= maximum.z; ++cellZ) {
                const Cell cell{cellX, cellZ};
                segmentBuckets_[cell].push_back(pointer);
                indexed.cells.push_back(cell);
            }
        }
    }
    indexedChunks_[chunk.index] = std::move(indexed);
}

void TrackWorld::unindexChunk(const TrackChunk& chunk) noexcept {
    const auto indexed = indexedChunks_.find(chunk.index);
    if (indexed == indexedChunks_.end()) return;
    for (const auto& cell : indexed->second.cells) {
        const auto bucket = segmentBuckets_.find(cell);
        if (bucket == segmentBuckets_.end()) continue;
        auto& entries = bucket->second;
        entries.erase(std::remove_if(entries.begin(), entries.end(),
            [&indexed](const TrackSurfaceSegment* segment) {
                return std::find(indexed->second.segments.begin(),
                    indexed->second.segments.end(), segment) != indexed->second.segments.end();
            }), entries.end());
        if (entries.empty()) segmentBuckets_.erase(bucket);
    }
    indexedChunks_.erase(indexed);
}

} // namespace racing::world
