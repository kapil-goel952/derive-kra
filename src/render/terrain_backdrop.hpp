#pragma once

#include "world/tile_pool.hpp"
#include "world/landforms.hpp"
#include "world/track_world.hpp"

#include <cstdint>

namespace racing::render {
class TerrainBackdrop {
public:
    void update(double centerX,double centerZ,double groundY,double amplitude,
                world::BiomeId biome,std::uint32_t worldSeed,
                const world::TrackWorld& track);
    [[nodiscard]] const world::CpuMesh& mesh() const noexcept { return mesh_; }
    [[nodiscard]] const world::CpuMesh& waterMesh() const noexcept { return waterMesh_; }
    [[nodiscard]] const world::CpuMesh& horizonMesh() const noexcept { return horizonMesh_; }
    [[nodiscard]] std::uint64_t revision() const noexcept { return revision_; }
private:
    world::CpuMesh mesh_;
    world::CpuMesh waterMesh_;
    world::CpuMesh horizonMesh_;
    double lastX_{},lastZ_{},lastAmplitude_{};
    world::BiomeId lastBiome_{world::BiomeId::Desert};
    std::uint32_t lastSeed_{};
    std::uint64_t revision_{};
    bool initialized_{};
};
} // namespace racing::render
