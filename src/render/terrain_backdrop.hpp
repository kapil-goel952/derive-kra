#pragma once

#include "world/tile_pool.hpp"
#include "world/track_world.hpp"

#include <cstdint>

namespace racing::render {
class TerrainBackdrop {
public:
    void update(double centerX,double centerZ,double groundY,double amplitude,
                world::BiomeId biome,const world::TrackWorld& track);
    [[nodiscard]] const world::CpuMesh& mesh() const noexcept { return mesh_; }
    [[nodiscard]] std::uint64_t revision() const noexcept { return revision_; }
private:
    world::CpuMesh mesh_;
    double lastX_{},lastZ_{},lastAmplitude_{};
    world::BiomeId lastBiome_{world::BiomeId::Desert};
    std::uint64_t revision_{};
    bool initialized_{};
};
} // namespace racing::render
