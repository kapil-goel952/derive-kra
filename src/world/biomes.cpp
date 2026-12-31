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

[[nodiscard]] const std::array<BiomeDefinition, 5>& definitions() {
    static const std::array<BiomeDefinition, 4> data{{
        {BiomeId::Desert, "Desert",
         {rgb(117,197,239),rgb(242,207,157),rgb(184,91,50),rgb(216,120,55),rgb(241,177,92),rgb(69,71,74),rgb(201,129,67),rgb(245,221,178),rgb(238,228,206)}},
        {BiomeId::Snow, "Snow",
         {rgb(145,201,232),rgb(225,239,244),rgb(100,127,152),rgb(185,210,220),rgb(245,251,255),rgb(72,81,90),rgb(217,233,237),rgb(248,252,255),rgb(255,253,242)}},
        {BiomeId::Forest, "Forest",
         {rgb(114,169,154),rgb(209,221,173),rgb(37,76,58),rgb(68,112,61),rgb(105,151,71),rgb(65,75,67),rgb(88,116,71),rgb(216,217,184),rgb(231,230,201)}},
        {BiomeId::Grassland, "Grassland",
         {rgb(142,190,216),rgb(232,218,158),rgb(119,139,69),rgb(158,167,79),rgb(205,190,102),rgb(71,74,65),rgb(163,149,83),rgb(232,216,169),rgb(242,232,193)}},
        {BiomeId::Mountain, "Mountain",
         {rgb(122,179,213),rgb(220,229,230),rgb(104,124,131),rgb(139,140,120),rgb(182,183,160),rgb(62,70,76),rgb(130,125,112),rgb(226,223,202),rgb(241,234,212)}}
    }};
    return data;
}

const std::array<BiomeId, 5> ids{{
    BiomeId::Desert, BiomeId::Snow, BiomeId::Forest, BiomeId::Grassland, BiomeId::Mountain
}};

} // namespace

const BiomeDefinition& biomeDefinition(BiomeId id) {
    const auto index = static_cast<std::size_t>(id);
    if (index >= definitions().size()) {
        throw std::out_of_range("Invalid biome id.");
    }
    return definitions()[index];
}

const std::array<BiomeId, 5>& allBiomeIds() noexcept { return ids; }

} // namespace racing::world
