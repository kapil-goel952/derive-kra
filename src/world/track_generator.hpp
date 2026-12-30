#pragma once

#include "world/random.hpp"
#include "world/types.hpp"

namespace racing::world {

class TrackGenerator {
public:
    explicit TrackGenerator(std::uint32_t seed);
    [[nodiscard]] TrackChunk generateNextChunk();
    void generateNextChunk(TrackChunk& output);

private:
    [[nodiscard]] int chooseRegionLength();
    [[nodiscard]] bool advanceBiomeRegion(BiomeId& previous);
    [[nodiscard]] double adjustedWeight(const TrackPieceDefinition& piece, int difficultyLimit) const;
    void buildChunkPath(TrackChunk& chunk, const TrackPieceDefinition& piece);
    static void bakeSurfaceSegments(TrackChunk& chunk);

    std::uint32_t worldSeed_{};
    SeededRandom biomeRandom_{0};
    BiomeId currentBiome_{BiomeId::Desert};
    int piecesInRegion_{};
    int regionTarget_{};
    std::size_t nextChunkIndex_{};
    std::string lastPieceId_;
    int lastTurnDirection_{};
    glm::dvec2 anchor_{0.0};
    double heading_{};
    double distance_{};
    double elevation_{};
};

} // namespace racing::world
