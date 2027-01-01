#pragma once

#include "world/types.hpp"

#include <cstdint>

namespace racing::world {

// Large-scale geographic identity sampled from the same seeded world field.
// Biome describes climate/cover; landform describes the shape of the ground.
enum class LandformKind : std::uint8_t {
    Plains,
    RollingHills,
    MountainRange,
    Valley,
    Plateau,
    Mesa,
    Canyon,
    Cliff,
    Dunes,
    Basin,
    MountainPass
};

struct LandformSample {
    double height{};
    // Slow regional envelope used to distinguish broad uplands from lowlands.
    // The weights are continuous masks, not hard biome/landform boundaries.
    double regionalElevation{};
    double uplandWeight{};
    double lowlandWeight{};
    double waterSurfaceHeight{};
    double mountainWeight{};
    // Connected mountain crest network and its wider, lower foothill apron.
    double ridgeWeight{};
    double foothillWeight{};
    // Connected low corridors and the narrow saddles where they cross ridges.
    double valleyCorridorWeight{};
    double mountainPassWeight{};
    double valleyWeight{};
    // Broad plateau cap/rim and isolated mesa cap/rim/bench masks.
    double plateauWeight{};
    double plateauRimWeight{};
    double mesaWeight{};
    double mesaRimWeight{};
    double mesaBenchWeight{};
    // Incised canyon floor and steep paired cliff-wall masks.
    double canyonWeight{};
    double cliffWeight{};
    // Connected drainage basin influence and the softer river-bank shoulder.
    double watershedWeight{};
    double riverBankWeight{};
    double riverSourceWeight{};
    double riverOutletWeight{};
    double riverMask{};
    double lakeBasinWeight{};
    double lakeMask{};
    double lakeRimWeight{};
    double lakeOutletWeight{};
    double lakeFillLevel{};
    double lakeOutletFillLevel{};
    double lakeOutletElevation{};
    BiomeId biome{BiomeId::Desert};
    LandformKind landform{LandformKind::Plains};
};

// Deterministic absolute-world sampling: neighbouring terrain tiles and the
// road generator receive exactly the same answer for a given coordinate/seed.
[[nodiscard]] LandformSample sampleLandformAt(
    double worldX, double worldZ, double amplitude, std::uint32_t seed
) noexcept;

} // namespace racing::world
