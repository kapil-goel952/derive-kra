#pragma once

#include <cstdint>

namespace racing::world {

struct ConnectedRiverSample {
    double channelWeight{};
    double watershedWeight{};
    double bankWeight{};
    double sourceWeight{};
    double outletWeight{};
    double basinWeight{};
    double lakeMask{};
    double lakeRimWeight{};
    double lakeFillLevel{};
    double lakeDepth{};
    double lakeFloorProfile{};
    double lakeOutletWeight{};
    double lakeOutletProgress{};
    double lakeOutletFillLevel{};
    double lakeBankWeight{};
    double lakeOutletElevation{};
};

// Evaluates the seeded directed drainage graph and its filled lake basins in
// absolute world space. Every river edge descends through shared nodes;
// identified basin outlets reuse the downstream edge from that same graph.
[[nodiscard]] ConnectedRiverSample sampleConnectedRiverNetwork(
    double worldX,double worldZ,std::uint32_t seed
) noexcept;

} // namespace racing::world
