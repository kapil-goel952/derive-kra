#pragma once

#include "world/random.hpp"
#include "world/types.hpp"

namespace racing::world {

class TrackGenerator {
public:
    explicit TrackGenerator(std::uint32_t seed);
    [[nodiscard]] std::uint32_t seed() const noexcept { return worldSeed_; }
    [[nodiscard]] TrackChunk generateNextChunk();
    void generateNextChunk(TrackChunk& output);

private:
    void buildChunkPath(TrackChunk& chunk);
    static void bakeSurfaceSegments(TrackChunk& chunk);

    std::uint32_t worldSeed_{};
    BiomeId previousBiome_{BiomeId::Desert};
    std::size_t nextChunkIndex_{};
    glm::dvec2 anchor_{0.0};
    double heading_{};
    double distance_{};
    double elevation_{};
};

} // namespace racing::world
