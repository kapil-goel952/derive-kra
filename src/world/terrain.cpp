#include "world/terrain.hpp"

#include "world/noise.hpp"
#include "world/landforms.hpp"

#include <algorithm>
#include <cmath>

namespace racing::world {
namespace {
[[nodiscard]] double clamp(double value, double minimum, double maximum) noexcept {
    return std::max(minimum, std::min(maximum, value));
}
[[nodiscard]] double smoothstep(double edge0, double edge1, double value) noexcept {
    const double amount = clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0);
    return amount * amount * (3.0 - 2.0 * amount);
}
} // namespace

double terrainBlendAt(double lateralDistance, double roadHalfWidth) noexcept {
    const double start = roadHalfWidth + kShoulderClearance;
    return smoothstep(start, start + kTerrainBlendWidth, std::abs(lateralDistance));
}

double terrainSurfaceHeightAt(
    const LandformSample& sample,const TrackProjection* projection
) noexcept {
    if(projection==nullptr)return sample.height-kRoadClearance;
    const double halfWidth=std::max(0.0,projection->roadHalfWidth);
    const double blend=terrainBlendAt(projection->lateralOffset,halfWidth);
    const double edgeOffset=clamp(projection->lateralOffset,-halfWidth,halfWidth);
    const double bankOffset=std::sin(projection->bank)*edgeOffset*(1.0-blend);
    const double roadY=projection->center.y+bankOffset;
    return roadY+(sample.height-roadY)*blend-kRoadClearance;
}

double terrainSurfaceHeightAt(
    double worldX,double worldZ,double fallbackGroundY,double amplitude,
    const TrackProjection* projection,BiomeId fallbackBiome,std::uint32_t worldSeed
) noexcept {
    (void)fallbackBiome;
    (void)fallbackGroundY;
    const auto sample=sampleLandformAt(worldX,worldZ,amplitude,worldSeed);
    return terrainSurfaceHeightAt(sample,projection);
}

} // namespace racing::world
