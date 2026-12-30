#include "world/biomes.hpp"

#include <stdexcept>

namespace racing::world {
namespace {

[[nodiscard]] glm::vec3 rgb(int red, int green, int blue) {
    return {
        static_cast<float>(red) / 255.0F,
        static_cast<float>(green) / 255.0F,
        static_cast<float>(blue) / 255.0F
    };
}

using Piece = TrackPieceDefinition;

[[nodiscard]] std::vector<Piece> makeDesert() {
    return {
        {"desert-canyon-straight", BiomeId::Desert, 210, 1, 5, 0, 0, 0, 7.8, SurfaceType::Asphalt},
        {"desert-dune-sweeper-left", BiomeId::Desert, 190, 2, 3, -0.28, -0.13, 0.4, 7.6, SurfaceType::Asphalt},
        {"desert-sandstone-s-bend", BiomeId::Desert, 230, 2, 2.5, 0.04, 0.02, -7.2, 7.6, SurfaceType::Asphalt},
        {"desert-dry-wash-right", BiomeId::Desert, 185, 3, 2, 0.42, 0.18, 0, 7.3, SurfaceType::Gravel},
        {"desert-rock-arch-bend", BiomeId::Desert, 170, 4, 1.2, -0.48, -0.25, 0, 7.2, SurfaceType::Asphalt},
        {"desert-hairpin-left", BiomeId::Desert, 205, 4, 1.1, -0.9, -0.82, 0, 7.1, SurfaceType::Asphalt},
        {"desert-hairpin-right", BiomeId::Desert, 205, 4, 1.1, 0.9, 0.82, 0, 7.1, SurfaceType::Asphalt},
        {"desert-90-left", BiomeId::Desert, 185, 4, 1.6, -1.35, -1.42, 0, 7, SurfaceType::Asphalt},
        {"desert-90-right", BiomeId::Desert, 185, 4, 1.6, 1.35, 1.42, 0, 7, SurfaceType::Asphalt}
    };
}

[[nodiscard]] std::vector<Piece> makeSnow() {
    return {
        {"snow-pine-straight", BiomeId::Snow, 220, 1, 5, 0, 0, 0, 7.8, SurfaceType::Asphalt},
        {"snow-frozen-left", BiomeId::Snow, 175, 3, 2, -0.38, -0.2, 0, 7.3, SurfaceType::Ice},
        {"snow-alpine-s-curve", BiomeId::Snow, 230, 2, 3, 0.02, 0, 7.6, 7.7, SurfaceType::Asphalt},
        {"snow-covered-pass", BiomeId::Snow, 200, 2, 2.5, -0.18, -0.08, 0, 7.7, SurfaceType::Asphalt},
        {"snow-downhill-right", BiomeId::Snow, 180, 4, 1.5, 0.46, 0.24, 0, 7.1, SurfaceType::Gravel},
        {"snow-90-left", BiomeId::Snow, 190, 4, 1.6, -1.3, -1.4, 0, 7, SurfaceType::Ice},
        {"snow-90-right", BiomeId::Snow, 190, 4, 1.6, 1.3, 1.4, 0, 7, SurfaceType::Ice}
    };
}

[[nodiscard]] std::vector<Piece> makeForest() {
    return {
        {"jungle-canopy-straight", BiomeId::Forest, 215, 1, 5, 0, 0, 0, 7.8, SurfaceType::Asphalt},
        {"jungle-river-bridge", BiomeId::Forest, 190, 2, 2.5, 0.12, 0.05, 0, 7.5, SurfaceType::Asphalt},
        {"jungle-vine-sweeper-right", BiomeId::Forest, 185, 3, 2.5, 0.38, 0.17, 0, 7.3, SurfaceType::Mud},
        {"jungle-s-bend", BiomeId::Forest, 230, 2, 3, -0.02, 0, -7.8, 7.6, SurfaceType::Asphalt},
        {"jungle-waterfall-left", BiomeId::Forest, 175, 4, 1.4, -0.45, -0.22, 0, 7.2, SurfaceType::Asphalt},
        {"forest-hairpin-left", BiomeId::Forest, 205, 4, 1.2, -0.88, -0.78, 0, 7.1, SurfaceType::Asphalt},
        {"forest-hairpin-right", BiomeId::Forest, 205, 4, 1.2, 0.88, 0.78, 0, 7.1, SurfaceType::Asphalt},
        {"forest-90-left", BiomeId::Forest, 190, 4, 1.6, -1.35, -1.42, 0, 7, SurfaceType::Mud},
        {"forest-90-right", BiomeId::Forest, 190, 4, 1.6, 1.35, 1.42, 0, 7, SurfaceType::Mud}
    };
}

[[nodiscard]] std::vector<Piece> makeMountain() {
    return {
        {"mountain-cliffside-straight", BiomeId::Mountain, 215, 1, 4.5, 0.05, 0.02, 0, 7.6, SurfaceType::Asphalt},
        {"mountain-cliff-edge-left", BiomeId::Mountain, 190, 3, 2.5, -0.36, -0.18, 0, 7.2, SurfaceType::Gravel},
        {"mountain-switchback-right", BiomeId::Mountain, 165, 5, 1, 0.58, 0.32, 0, 7, SurfaceType::Gravel},
        {"mountain-tunnel-curve", BiomeId::Mountain, 205, 2, 2.8, 0.18, 0.08, 0, 7.5, SurfaceType::Asphalt},
        {"mountain-viaduct-sweeper", BiomeId::Mountain, 225, 3, 2.2, -0.32, -0.15, 0, 7.5, SurfaceType::Asphalt},
        {"alpine-hairpin-left", BiomeId::Mountain, 195, 4, 1.1, -0.9, -0.82, 0, 7.1, SurfaceType::Gravel},
        {"alpine-hairpin-right", BiomeId::Mountain, 195, 4, 1.1, 0.9, 0.82, 0, 7.1, SurfaceType::Gravel},
        {"alpine-90-left", BiomeId::Mountain, 185, 4, 1.6, -1.35, -1.42, 0, 7, SurfaceType::Gravel},
        {"alpine-90-right", BiomeId::Mountain, 185, 4, 1.6, 1.35, 1.42, 0, 7, SurfaceType::Gravel}
    };
}

[[nodiscard]] const std::array<BiomeDefinition, 4>& definitions() {
    static const std::array<BiomeDefinition, 4> data{{
        {BiomeId::Desert, "Desert", 8, 12,
         {rgb(117,197,239),rgb(242,207,157),rgb(184,91,50),rgb(216,120,55),rgb(241,177,92),rgb(69,71,74),rgb(201,129,67),rgb(245,221,178),rgb(238,228,206)},
         makeDesert()},
        {BiomeId::Snow, "Snow", 8, 11,
         {rgb(145,201,232),rgb(225,239,244),rgb(100,127,152),rgb(185,210,220),rgb(245,251,255),rgb(72,81,90),rgb(217,233,237),rgb(248,252,255),rgb(255,253,242)},
         makeSnow()},
        {BiomeId::Forest, "Forest & Grassland", 8, 12,
         {rgb(114,169,154),rgb(209,221,173),rgb(49,92,73),rgb(82,123,66),rgb(142,174,77),rgb(65,75,67),rgb(88,116,71),rgb(216,217,184),rgb(231,230,201)},
         makeForest()},
        {BiomeId::Mountain, "Mountain", 8, 10,
         {rgb(122,179,213),rgb(220,229,230),rgb(104,124,131),rgb(139,140,120),rgb(182,183,160),rgb(62,70,76),rgb(130,125,112),rgb(226,223,202),rgb(241,234,212)},
         makeMountain()}
    }};
    return data;
}

const std::array<BiomeId, 4> ids{{
    BiomeId::Desert, BiomeId::Snow, BiomeId::Forest, BiomeId::Mountain
}};

} // namespace

const BiomeDefinition& biomeDefinition(BiomeId id) {
    const auto index = static_cast<std::size_t>(id);
    if (index >= definitions().size()) {
        throw std::out_of_range("Invalid biome id.");
    }
    return definitions()[index];
}

const std::array<BiomeId, 4>& allBiomeIds() noexcept { return ids; }

const std::vector<TrackPieceDefinition>& allTrackPieces() {
    static const std::vector<TrackPieceDefinition> all = [] {
        std::vector<TrackPieceDefinition> result;
        for (const auto& biome : definitions()) {
            result.insert(result.end(), biome.pieces.begin(), biome.pieces.end());
        }
        return result;
    }();
    return all;
}

} // namespace racing::world
