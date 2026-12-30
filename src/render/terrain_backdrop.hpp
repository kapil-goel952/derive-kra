#pragma once

#include "world/track_world.hpp"
#include "world/types.hpp"

namespace racing::render {
class TerrainBackdrop {
public:
    void update(double centerX,double centerZ,double groundY,double amplitude,
                world::BiomeId biome,const world::TrackWorld& track);
    [[nodiscard]] const world::CpuMesh& mesh() const noexcept { return mesh_; }
private:
    world::CpuMesh mesh_;
    double lastX_{},lastZ_{},lastAmplitude_{};
    world::BiomeId lastBiome_{world::BiomeId::Desert};
    bool initialized_{};
};
} // namespace racing::render
