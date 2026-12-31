#pragma once

#include "world/track_generator.hpp"
#include "world/types.hpp"

#include <memory>
#include <unordered_map>
#include <vector>

namespace racing::world {

class TrackWorld {
public:
    explicit TrackWorld(std::uint32_t seed);
    void reset(std::uint32_t seed);
    void update(double playerDistance);

    [[nodiscard]] std::uint32_t seed() const noexcept { return generator_.seed(); }
    [[nodiscard]] const std::vector<std::unique_ptr<TrackChunk>>& chunks() const noexcept {
        return activeChunks_;
    }
    [[nodiscard]] std::size_t activeChunkCount() const noexcept { return activeChunks_.size(); }
    [[nodiscard]] bool sampleAt(double distance, PathSample& output) const noexcept;
    [[nodiscard]] bool projectPosition(
        double worldX, double worldZ, TrackProjection& output,
        bool hasPreferredDistance = false, double preferredDistance = 0.0
    ) const noexcept;
    [[nodiscard]] BiomeBlend biomeAt(double distance) const noexcept;

private:
    struct Cell {
        int x{};
        int z{};
        friend bool operator==(const Cell&, const Cell&) = default;
    };
    struct CellHash {
        [[nodiscard]] std::size_t operator()(const Cell& cell) const noexcept;
    };
    struct IndexedChunk {
        std::vector<Cell> cells;
        std::vector<const TrackSurfaceSegment*> segments;
    };

    [[nodiscard]] static Cell cellFor(double x, double z) noexcept;
    [[nodiscard]] const TrackChunk* findChunk(double distance) const noexcept;
    [[nodiscard]] std::unique_ptr<TrackChunk> acquire();
    void recycle(std::unique_ptr<TrackChunk> chunk);
    void indexChunk(const TrackChunk& chunk);
    void unindexChunk(const TrackChunk& chunk) noexcept;

    TrackGenerator generator_;
    std::vector<std::unique_ptr<TrackChunk>> activeChunks_;
    std::vector<std::unique_ptr<TrackChunk>> chunkPool_;
    std::unordered_map<Cell, std::vector<const TrackSurfaceSegment*>, CellHash> segmentBuckets_;
    std::unordered_map<std::size_t, IndexedChunk> indexedChunks_;
};

} // namespace racing::world
