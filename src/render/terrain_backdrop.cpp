#include "render/terrain_backdrop.hpp"

#include "world/terrain.hpp"
#include "world/biomes.hpp"
#include "world/noise.hpp"

#include <algorithm>
#include <cmath>
#include <vector>

namespace racing::render {
namespace {
constexpr int kGridSegments=64;
constexpr double kRadius=900.0;
constexpr double kDistribution=3.6;
constexpr double kRecenterDistance=44.0;
constexpr double kAmplitudeThreshold=0.8;

[[nodiscard]] double gridCoordinate(int index) {
    const double normalized=(static_cast<double>(index)/kGridSegments)*2.0-1.0;
    return kRadius*std::sinh(normalized*kDistribution)/std::sinh(kDistribution);
}
}

void TerrainBackdrop::update(double centerX,double centerZ,double groundY,double amplitude,
                             world::BiomeId biome,std::uint32_t worldSeed,
                             const world::TrackWorld& track) {
    const bool rebuild=!initialized_||
        std::hypot(centerX-lastX_,centerZ-lastZ_)>=kRecenterDistance||
        std::abs(amplitude-lastAmplitude_)>=kAmplitudeThreshold||
        biome!=lastBiome_||worldSeed!=lastSeed_;
    if(!rebuild)return;

    mesh_.clear();
    const int stride=kGridSegments+1;
    const auto count=static_cast<std::size_t>(stride*stride);
    std::vector<double> heights(count);
    std::vector<double> coordinates(static_cast<std::size_t>(stride));
    for(int i=0;i<=kGridSegments;++i)coordinates[static_cast<std::size_t>(i)]=gridCoordinate(i);

    for(int row=0;row<=kGridSegments;++row) {
        for(int column=0;column<=kGridSegments;++column) {
            const double worldX=centerX+coordinates[static_cast<std::size_t>(column)];
            const double worldZ=centerZ+coordinates[static_cast<std::size_t>(row)];
            world::TrackProjection projection{};
            const bool hasProjection=track.projectPosition(worldX,worldZ,projection);
            heights[static_cast<std::size_t>(row*stride+column)]=world::terrainSurfaceHeightAt(
                worldX,worldZ,groundY,amplitude,hasProjection?&projection:nullptr,biome,worldSeed);
        }
    }

    mesh_.vertices.reserve(count);
    for(int row=0;row<=kGridSegments;++row) {
        for(int column=0;column<=kGridSegments;++column) {
            const int left=std::max(0,column-1),right=std::min(kGridSegments,column+1);
            const int back=std::max(0,row-1),front=std::min(kGridSegments,row+1);
            const double dx=coordinates[static_cast<std::size_t>(right)]-
                coordinates[static_cast<std::size_t>(left)];
            const double dz=coordinates[static_cast<std::size_t>(front)]-
                coordinates[static_cast<std::size_t>(back)];
            const double slopeX=(heights[static_cast<std::size_t>(row*stride+right)]-
                heights[static_cast<std::size_t>(row*stride+left)])/(dx==0.0?1.0:dx);
            const double slopeZ=(heights[static_cast<std::size_t>(front*stride+column)]-
                heights[static_cast<std::size_t>(back*stride+column)])/(dz==0.0?1.0:dz);
            const glm::vec3 normal=glm::normalize(glm::vec3(
                -static_cast<float>(slopeX),1.0F,-static_cast<float>(slopeZ)));

            const double worldX=centerX+coordinates[static_cast<std::size_t>(column)];
            const double worldZ=centerZ+coordinates[static_cast<std::size_t>(row)];
            const double height=heights[static_cast<std::size_t>(row*stride+column)];
            const world::BiomeId localBiome=
                world::biomeAtWorldPosition(worldX,worldZ,worldSeed);
            const auto& palette=world::biomeDefinition(localBiome).palette;

            // Flat, exposed slopes read as rocky faces; gentler areas retain
            // the local biome's ground colour. Per-vertex colours keep this
            // inexpensive and naturally blend across the low-poly grid.
            const double slopeMagnitude=std::sqrt(slopeX*slopeX+slopeZ*slopeZ);
            const float exposedRock=static_cast<float>(
                std::clamp((slopeMagnitude-0.24)*0.85,0.0,0.58));
            const glm::vec3 color=glm::mix(
                palette.nearTerrain,palette.farTerrain,exposedRock);

            const float u=static_cast<float>(worldX/world::kTerrainNoiseWorldRepeat);
            const float v=static_cast<float>(worldZ/world::kTerrainNoiseWorldRepeat);
            mesh_.vertices.push_back({
                {static_cast<float>(worldX),static_cast<float>(height),static_cast<float>(worldZ)},
                normal,{u,v},color
            });
        }
    }

    mesh_.indices.reserve(static_cast<std::size_t>(kGridSegments*kGridSegments*6));
    for(int row=0;row<kGridSegments;++row) {
        for(int column=0;column<kGridSegments;++column) {
            const auto topLeft=static_cast<std::uint32_t>(row*stride+column);
            const auto bottomLeft=topLeft+static_cast<std::uint32_t>(stride);
            mesh_.indices.insert(mesh_.indices.end(),{
                topLeft,bottomLeft,topLeft+1U,topLeft+1U,bottomLeft,bottomLeft+1U
            });
        }
    }
    lastX_=centerX;lastZ_=centerZ;lastAmplitude_=amplitude;lastBiome_=biome;lastSeed_=worldSeed;
    initialized_=true;++revision_;
}
} // namespace racing::render
