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

// Evaluates a deterministic directed drainage graph in absolute world space.
// Every graph node drains to a strictly lower neighbouring node, so tributary
// segments share endpoints and cannot form disconnected decorative splines.
[[nodiscard]] ConnectedRiverSample sampleConnectedRiverNetwork(
    double worldX,double worldZ,std::uint32_t seed
) noexcept;

} // namespace racing::world
