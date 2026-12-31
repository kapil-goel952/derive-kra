#pragma once

#include "world/types.hpp"

#include <array>

namespace racing::world {

[[nodiscard]] const BiomeDefinition& biomeDefinition(BiomeId id);
[[nodiscard]] const std::array<BiomeId, 5>& allBiomeIds() noexcept;

} // namespace racing::world
