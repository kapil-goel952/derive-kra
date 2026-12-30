#pragma once

#include "world/types.hpp"

#include <array>
#include <vector>

namespace racing::world {

[[nodiscard]] const BiomeDefinition& biomeDefinition(BiomeId id);
[[nodiscard]] const std::array<BiomeId, 4>& allBiomeIds() noexcept;
[[nodiscard]] const std::vector<TrackPieceDefinition>& allTrackPieces();

} // namespace racing::world
