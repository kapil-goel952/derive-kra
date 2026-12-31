#pragma once

#include "world/track_world.hpp"
#include "world/types.hpp"

#include <memory>
#include <unordered_map>
#include <vector>

namespace racing::world {

struct CpuMesh {
    std::vector<SurfaceVertex> vertices;
    std::vector<std::uint32_t> indices;
    void clear() { vertices.clear(); indices.clear(); }
};

struct PropCollider {
    double x{},z{},radius{};
    bool crashOnHit{};
};

struct TrackTile {
    std::size_t chunkIndex{};
    std::uint32_t seed{};
    BiomeId biome{BiomeId::Desert};
    double roadHalfWidth{5.45};
    CpuMesh road;
    CpuMesh rails;
    CpuMesh props;
    std::vector<PropCollider> colliders;
};

class TilePool {
public:
    explicit TilePool(std::size_t capacity = 18U) : capacity_(capacity) {}
    void sync(const TrackWorld& world);
    [[nodiscard]] const std::vector<TrackTile*>& activeTiles() const noexcept { return activeView_; }
    [[nodiscard]] std::size_t pooledTileCount() const noexcept { return freeTiles_.size(); }
private:
    [[nodiscard]] std::unique_ptr<TrackTile> acquire();
    void release(std::unique_ptr<TrackTile> tile);
    static void buildTile(TrackTile& tile, const TrackChunk& chunk);
    std::size_t capacity_{18U};
    std::vector<std::unique_ptr<TrackTile>> freeTiles_;
    std::unordered_map<std::size_t, std::unique_ptr<TrackTile>> activeTiles_;
    std::vector<TrackTile*> activeView_;
};

} // namespace racing::world
