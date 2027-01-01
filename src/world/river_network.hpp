#pragma once

#include <cstdint>

namespace racing::world {

struct ConnectedRiverSample {
    double channelWeight{};
    double watershedWeight{};
    double bankWeight{};
    double sourceWeight{};
    double outletWeight{};
};

struct LakeBasinSample {
    double basinWeight{};
    double lakeMask{};
    double rimWeight{};
    double fillLevel{};
    double depth{};
    double floorProfile{};
    double outletWeight{};
    double outletProgress{};
    double bankWeight{};
    double outletElevation{};
};

// Evaluates a deterministic directed drainage graph in absolute world space.
// Every graph node drains to a strictly lower neighbouring node, so tributary
// segments share endpoints and cannot form disconnected decorative splines.
[[nodiscard]] ConnectedRiverSample sampleConnectedRiverNetwork(
    double worldX,double worldZ,std::uint32_t seed
) noexcept;

// Finds a seeded local depression, computes its lowest viable spill saddle,
// and traces an outlet through the same downstream graph used by rivers.
[[nodiscard]] LakeBasinSample sampleLakeBasinAt(
    double worldX,double worldZ,std::uint32_t seed
) noexcept;

} // namespace racing::world
