#include "render/terrain_backdrop.hpp"

#include "world/noise.hpp"
#include "world/terrain.hpp"

#include <algorithm>
#include <cmath>
#include <vector>

namespace racing::render {
namespace {
constexpr int kGridSegments=80;
constexpr double kRadius=900.0;
constexpr double kDistribution=3.6;
constexpr double kRecenterDistance=44.0;
constexpr double kAmplitudeThreshold=0.8;
[[nodiscard]] double coordinate(int index) {
    const double normalized=(static_cast<double>(index)/kGridSegments)*2.0-1.0;
    return kRadius*std::sinh(normalized*kDistribution)/std::sinh(kDistribution);
}
[[nodiscard]] double amplitudeFor(world::BiomeId biome) {
    switch(biome){case world::BiomeId::Desert:return 9;case world::BiomeId::Forest:return 6;
        case world::BiomeId::Mountain:return 8;case world::BiomeId::Snow:return 7;}return 7;
}
}
void TerrainBackdrop::update(double centerX,double centerZ,double groundY,double amplitude,
                             world::BiomeId biome,const world::TrackWorld& track) {
    const bool rebuild=!initialized_||
        std::hypot(centerX-lastX_,centerZ-lastZ_)>=kRecenterDistance||
        std::abs(amplitude-lastAmplitude_)>=kAmplitudeThreshold||biome!=lastBiome_;
    if(!rebuild)return;

    mesh_.clear();
    const int stride=kGridSegments+1;
    const auto count=static_cast<std::size_t>(stride*stride);
    std::vector<double> heights(count);
    std::vector<double> xs(static_cast<std::size_t>(stride));
    for(int i=0;i<=kGridSegments;++i)xs[static_cast<std::size_t>(i)]=coordinate(i);

    for(int row=0;row<=kGridSegments;++row) {
        for(int column=0;column<=kGridSegments;++column) {
            const double worldX=centerX+xs[static_cast<std::size_t>(column)];
            const double worldZ=centerZ+xs[static_cast<std::size_t>(row)];
            world::TrackProjection projection{};
            const bool hasProjection=track.projectPosition(worldX,worldZ,projection);
            const double y=world::terrainSurfaceHeightAt(worldX,worldZ,groundY,amplitude,
                hasProjection?&projection:nullptr,biome);
            heights[static_cast<std::size_t>(row*stride+column)]=y;
        }
    }

    const glm::vec3 baseColor=world::biomeDefinition(biome).palette.nearTerrain;
    mesh_.vertices.reserve(count);
    for(int row=0;row<=kGridSegments;++row) {
        for(int column=0;column<=kGridSegments;++column) {
            const int left=std::max(0,column-1),right=std::min(kGridSegments,column+1);
            const int back=std::max(0,row-1),front=std::min(kGridSegments,row+1);
            const double dx=xs[static_cast<std::size_t>(right)]-xs[static_cast<std::size_t>(left)];
            const double dz=xs[static_cast<std::size_t>(front)]-xs[static_cast<std::size_t>(back)];
            const double slopeX=(heights[static_cast<std::size_t>(row*stride+right)]-
                heights[static_cast<std::size_t>(row*stride+left)])/(dx==0?1:dx);
            const double slopeZ=(heights[static_cast<std::size_t>(front*stride+column)]-
                heights[static_cast<std::size_t>(back*stride+column)])/(dz==0?1:dz);
            const glm::vec3 normal=glm::normalize(glm::vec3(-static_cast<float>(slopeX),1.0F,-static_cast<float>(slopeZ)));
            const float u=static_cast<float>((centerX+xs[static_cast<std::size_t>(column)])/world::kTerrainNoiseWorldRepeat);
            const float v=static_cast<float>((centerZ+xs[static_cast<std::size_t>(row)])/world::kTerrainNoiseWorldRepeat);
            mesh_.vertices.push_back({
                {static_cast<float>(centerX+xs[static_cast<std::size_t>(column)]),
                 static_cast<float>(heights[static_cast<std::size_t>(row*stride+column)]),
                 static_cast<float>(centerZ+xs[static_cast<std::size_t>(row)])},
                normal,{u,v},baseColor
            });
        }
    }
    mesh_.indices.reserve(static_cast<std::size_t>(kGridSegments*kGridSegments*6));
    for(int row=0;row<kGridSegments;++row) {
        for(int column=0;column<kGridSegments;++column) {
            const auto tl=static_cast<std::uint32_t>(row*stride+column);
            const auto bl=tl+static_cast<std::uint32_t>(stride);
            mesh_.indices.insert(mesh_.indices.end(),{tl,bl,tl+1U,tl+1U,bl,bl+1U});
        }
    }
    lastX_=centerX;lastZ_=centerZ;lastAmplitude_=amplitude;lastBiome_=biome;initialized_=true;
}
} // namespace racing::render
