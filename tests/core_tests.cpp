#include "physics/car.hpp"
#include "world/noise.hpp"
#include "world/landforms.hpp"
#include "world/terrain.hpp"
#include "world/track_generator.hpp"
#include "world/track_world.hpp"
#include "world/tile_pool.hpp"

#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <iostream>
#include <queue>
#include <utility>
#include <vector>

using namespace racing;

namespace {
[[nodiscard]] double angleDelta(double a,double b) {
    return std::atan2(std::sin(b-a),std::cos(b-a));
}
}

int main() {
    constexpr std::uint32_t seed=world::kDefaultWorldSeed;
    world::TrackGenerator first(seed),second(seed);
    assert(first.seed()==seed&&second.seed()==seed);

    double minimumHeight=1.0e9,maximumHeight=-1.0e9;
    double maximumCurvature=0.0;
    bool turnedLeft=false,turnedRight=false;
    bool hasPrevious=false;
    glm::dvec3 previousEnd{};
    double previousHeading=0.0;
    for(int index=0;index<300;++index) {
        const auto a=first.generateNextChunk();
        const auto b=second.generateNextChunk();
        assert(a.definitionId=="continuous-noise-road");
        assert(a.worldSeed==seed&&b.worldSeed==seed);
        assert(a.points.size()==41U);
        assert(a.surfaceSegments.size()==40U);
        assert(a.biome==b.biome);
        assert(a.surface==b.surface);
        assert(a.roadHalfWidth==b.roadHalfWidth);
        assert(a.roadHalfWidth>=5.0&&a.roadHalfWidth<=5.9);
        if(hasPrevious) {
            assert(glm::length(previousEnd-a.points.front().position)<1.0e-8);
            assert(std::abs(angleDelta(previousHeading,a.points.front().heading))<1.0e-8);
        }

        for(std::size_t i=0;i<a.points.size();++i) {
            assert(glm::length(a.points[i].position-b.points[i].position)<1.0e-9);
            minimumHeight=std::min(minimumHeight,a.points[i].position.y);
            maximumHeight=std::max(maximumHeight,a.points[i].position.y);
            if(i==0U)continue;

            const auto& previous=a.points[i-1U];
            const auto& current=a.points[i];
            const double span=current.distance-previous.distance;
            assert(std::abs(span-4.0)<1.0e-9);
            const double grade=std::abs(current.position.y-previous.position.y)/span;
            assert(grade<=0.191);
            const double curvature=angleDelta(previous.heading,current.heading)/span;
            maximumCurvature=std::max(maximumCurvature,std::abs(curvature));
            turnedLeft=turnedLeft||curvature>0.001;
            turnedRight=turnedRight||curvature< -0.001;
            // Even the deliberately tight switchback transitions remain
            // continuous enough for the car and road mesh.
            assert(std::abs(angleDelta(previous.heading,current.heading))<0.10);
            // The route remains forward-progressing in its initial axis, so
            // seeded sharp bends cannot fold back over an earlier section.
            assert(current.position.z>previous.position.z);
            assert(std::abs(current.heading)<1.40);
        }
        assert(glm::length(a.points.back().position-b.points.back().position)<1.0e-9);
        previousEnd=a.points.back().position;
        previousHeading=a.points.back().heading;
        hasPrevious=true;
    }
    assert(turnedLeft&&turnedRight);
    assert(maximumCurvature>0.012&&maximumCurvature<=0.0221);
    assert(maximumHeight-minimumHeight>12.0);

    world::TrackGenerator poolGenerator(0x12345678U);
    world::TrackChunk reusableChunk;
    poolGenerator.generateNextChunk(reusableChunk);
    const auto pointCapacity=reusableChunk.points.capacity();
    const auto segmentCapacity=reusableChunk.surfaceSegments.capacity();
    for(int index=0;index<24;++index) {
        poolGenerator.generateNextChunk(reusableChunk);
        assert(reusableChunk.points.capacity()==pointCapacity);
        assert(reusableChunk.surfaceSegments.capacity()==segmentCapacity);
    }

    const double tileableA=world::sampleTileableNoise(0.0,3.25,16,7U);
    const double tileableB=world::sampleTileableNoise(16.0,3.25,16,7U);
    assert(std::abs(tileableA-tileableB)<1.0e-12);

    world::TrackGenerator alternateSeed(seed+1U);
    const auto alternateChunk=alternateSeed.generateNextChunk();
    const auto baselineChunk=world::TrackGenerator(seed).generateNextChunk();
    assert(alternateChunk.worldSeed!=baselineChunk.worldSeed);
    bool differentSeedRoute=false;
    for(std::size_t i=0;i<alternateChunk.points.size();++i) {
        if(glm::length(alternateChunk.points[i].position-baselineChunk.points[i].position)>1.0e-5) {
            differentSeedRoute=true;
            break;
        }
    }
    assert(differentSeedRoute);

    const double noiseA=world::sampleGradientNoise2D(123.5,-47.25,seed);
    const double noiseB=world::sampleGradientNoise2D(123.5,-47.25,seed);
    const double noiseOtherSeed=world::sampleGradientNoise2D(123.5,-47.25,seed+1U);
    assert(std::abs(noiseA-noiseB)<1.0e-12);
    assert(std::abs(noiseA-noiseOtherSeed)>1.0e-5);

    const double terrainA=world::terrainHeightAt(123.5,-47.25,
        world::kWorldTerrainAmplitude,seed);
    const double terrainB=world::terrainHeightAt(123.5,-47.25,
        world::kWorldTerrainAmplitude,seed);
    const double terrainOtherSeed=world::terrainHeightAt(123.5,-47.25,
        world::kWorldTerrainAmplitude,seed+1U);
    const double terrainOffset=world::terrainHeightAt(219.5,-47.25,
        world::kWorldTerrainAmplitude,seed);
    assert(std::abs(terrainA-terrainB)<1.0e-12);
    assert(std::abs(terrainA-terrainOtherSeed)>1.0e-5);
    assert(std::abs(terrainA-terrainOffset)>1.0e-5);

    // The richer terrain field must remain continuous at arbitrary world
    // coordinates and deterministic regardless of streaming/rebuild order.
    const double terrainNearby=world::terrainHeightAt(
        123.75,-47.25,world::kWorldTerrainAmplitude,seed);
    const double terrainNearbyRepeat=world::terrainHeightAt(
        123.75,-47.25,world::kWorldTerrainAmplitude,seed);
    assert(std::isfinite(terrainNearby));
    assert(std::abs(terrainNearby-terrainNearbyRepeat)<1.0e-12);
    assert(std::abs(terrainNearby-terrainA)<1.0);
    const double doubledTerrain=world::terrainHeightAt(
        123.5,-47.25,world::kWorldTerrainAmplitude*2.0,seed);
    assert(std::abs(doubledTerrain-terrainA*2.0)<1.0e-9);

    double terrainMinimum=1.0e9,terrainMaximum=-1.0e9;
    for(double z=-1800.0;z<=1800.0;z+=90.0) {
        for(double x=-1800.0;x<=1800.0;x+=90.0) {
            const double height=world::terrainHeightAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            assert(std::isfinite(height));
            terrainMinimum=std::min(terrainMinimum,height);
            terrainMaximum=std::max(terrainMaximum,height);
        }
    }
    assert(terrainMaximum-terrainMinimum>12.0);
    assert(terrainMaximum<world::kWorldTerrainAmplitude*3.5);
    assert(terrainMinimum>-world::kWorldTerrainAmplitude*1.5);


    // The seeded geographic sampler must expose distinct large-scale
    // formations and hydrology fields, not just a gently varying height.
    int mountainRegions=0,plateaus=0,valleys=0,rivers=0,lakes=0;
    int regionalUplands=0,regionalLowlands=0;
    int ridgeSamples=0,foothillSamples=0;
    int valleyCorridorSamples=0,mountainPassSamples=0,mountainPassKinds=0;
    int mesaSamples=0,mesaRimSamples=0,mesaBenchSamples=0,plateauRimSamples=0;
    int mesaKinds=0,canyonSamples=0,cliffSamples=0;
    int canyonKinds=0,cliffKinds=0;
    int watershedSamples=0,riverBankSamples=0;
    double regionalMinimum=1.0e9,regionalMaximum=-1.0e9;
    double macroMinimum=1.0e9,macroMaximum=-1.0e9;
    for(double z=-12000.0;z<=12000.0;z+=180.0) {
        for(double x=-12000.0;x<=12000.0;x+=180.0) {
            const auto sample=world::sampleLandformAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            assert(std::isfinite(sample.height));
            assert(std::isfinite(sample.waterSurfaceHeight));
            assert(std::isfinite(sample.regionalElevation));
            assert(sample.uplandWeight>=0.0&&sample.uplandWeight<=1.0);
            assert(sample.lowlandWeight>=0.0&&sample.lowlandWeight<=1.0);
            assert(sample.mountainWeight>=0.0&&sample.mountainWeight<=1.0);
            assert(sample.ridgeWeight>=0.0&&sample.ridgeWeight<=1.0);
            assert(sample.foothillWeight>=0.0&&sample.foothillWeight<=1.0);
            assert(sample.foothillWeight+1.0e-9>=sample.ridgeWeight);
            ridgeSamples+=sample.ridgeWeight>0.30?1:0;
            foothillSamples+=sample.foothillWeight>0.30?1:0;
            assert(sample.valleyCorridorWeight>=0.0&&sample.valleyCorridorWeight<=1.0);
            assert(sample.mountainPassWeight>=0.0&&sample.mountainPassWeight<=1.0);
            mountainPassSamples+=sample.mountainPassWeight>0.20?1:0;
            mountainPassKinds+=sample.landform==world::LandformKind::MountainPass?1:0;
            valleyCorridorSamples+=sample.valleyCorridorWeight>0.30?1:0;
            assert(sample.valleyWeight>=0.0&&sample.valleyWeight<=1.0);
            assert(sample.plateauWeight>=0.0&&sample.plateauWeight<=1.0);
            assert(sample.plateauRimWeight>=0.0&&sample.plateauRimWeight<=1.0);
            assert(sample.mesaWeight>=0.0&&sample.mesaWeight<=1.0);
            assert(sample.mesaRimWeight>=0.0&&sample.mesaRimWeight<=1.0);
            assert(sample.mesaBenchWeight>=0.0&&sample.mesaBenchWeight<=1.0);
            assert(sample.canyonWeight>=0.0&&sample.canyonWeight<=1.0);
            assert(sample.cliffWeight>=0.0&&sample.cliffWeight<=1.0);
            canyonSamples+=sample.canyonWeight>0.30?1:0;
            cliffSamples+=sample.cliffWeight>0.30?1:0;
            canyonKinds+=sample.landform==world::LandformKind::Canyon?1:0;
            cliffKinds+=sample.landform==world::LandformKind::Cliff?1:0;
            mesaSamples+=sample.mesaWeight>0.30?1:0;
            mesaRimSamples+=sample.mesaRimWeight>0.24?1:0;
            mesaBenchSamples+=sample.mesaBenchWeight>0.24?1:0;
            plateauRimSamples+=sample.plateauRimWeight>0.24?1:0;
            mesaKinds+=sample.landform==world::LandformKind::Mesa?1:0;
            assert(sample.watershedWeight>=0.0&&sample.watershedWeight<=1.0);
            assert(sample.riverBankWeight>=0.0&&sample.riverBankWeight<=1.0);
            assert(sample.riverMask>=0.0&&sample.riverMask<=1.0);
            assert(sample.lakeMask>=0.0&&sample.lakeMask<=1.0);
            assert(sample.lakeRimWeight>=0.0&&sample.lakeRimWeight<=1.0);
            assert(sample.lakeBasinWeight>=0.0&&sample.lakeBasinWeight<=1.0);
            assert(sample.lakeOutletWeight>=0.0&&sample.lakeOutletWeight<=1.0);
            assert(std::isfinite(sample.lakeFillLevel));
            assert(std::isfinite(sample.lakeOutletFillLevel));
            assert(std::isfinite(sample.lakeOutletElevation));
            if(sample.lakeMask>0.55) {
                assert(sample.waterSurfaceHeight>sample.height);
                if(sample.lakeOutletWeight<0.05)
                    assert(std::abs(sample.waterSurfaceHeight-
                                    sample.lakeFillLevel)<1.0e-6);
            }
            if(sample.lakeOutletWeight>0.50) {
                assert(sample.lakeOutletFillLevel>sample.lakeOutletElevation);
                assert(sample.riverMask>0.10);
            }
            watershedSamples+=sample.watershedWeight>0.35?1:0;
            riverBankSamples+=sample.riverBankWeight>0.30?1:0;
            if(sample.riverMask>0.12||sample.lakeMask>0.12)
                assert(sample.waterSurfaceHeight>sample.height);
            regionalUplands+=sample.uplandWeight>0.25?1:0;
            regionalLowlands+=sample.lowlandWeight>0.25?1:0;
            regionalMinimum=std::min(regionalMinimum,sample.regionalElevation);
            regionalMaximum=std::max(regionalMaximum,sample.regionalElevation);
            mountainRegions+=sample.mountainWeight>0.30?1:0;
            plateaus+=sample.plateauWeight>0.58?1:0;
            valleys+=sample.valleyWeight>0.48?1:0;
            rivers+=sample.riverMask>0.45?1:0;
            lakes+=sample.lakeMask>0.52?1:0;
            macroMinimum=std::min(macroMinimum,sample.height);
            macroMaximum=std::max(macroMaximum,sample.height);
        }
    }
    assert(mountainRegions>0&&plateaus>0&&valleys>0);
    assert(rivers>0&&lakes>0);
    assert(watershedSamples>0&&riverBankSamples>0);
    assert(mesaSamples>0&&mesaRimSamples>0&&mesaBenchSamples>0);
    assert(plateauRimSamples>0&&mesaKinds>0);
    assert(canyonSamples>0&&cliffSamples>0);
    assert(canyonKinds>0&&cliffKinds>0);
    assert(ridgeSamples>0&&foothillSamples>ridgeSamples);
    assert(valleyCorridorSamples>0&&mountainPassSamples>0&&mountainPassKinds>0);
    // The regional envelope must contain both broad lowlands and uplands
    // across the sampled 24 km world window, independently of hill detail.
    assert(regionalUplands>0&&regionalLowlands>0);
    assert(regionalMaximum-regionalMinimum>0.45);
    assert(macroMaximum-macroMinimum>70.0);

    // A denser deterministic sample verifies the ridge field forms extended
    // connected spine segments rather than only isolated high points.
    constexpr int ridgeGridSize=81;
    constexpr double ridgeGridSpacing=300.0;
    const auto gridCellCount=static_cast<std::size_t>(ridgeGridSize*ridgeGridSize);
    std::vector<std::uint8_t> ridgeGrid(gridCellCount,0U);
    std::vector<std::uint8_t> valleyGrid(gridCellCount,0U);
    int totalRidgeCells=0;
    int totalValleyCells=0;
    for(int row=0;row<ridgeGridSize;++row) {
        for(int column=0;column<ridgeGridSize;++column) {
            const double x=-12000.0+static_cast<double>(column)*ridgeGridSpacing;
            const double z=-12000.0+static_cast<double>(row)*ridgeGridSpacing;
            const auto sample=world::sampleLandformAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            const auto index=static_cast<std::size_t>(row*ridgeGridSize+column);
            if(sample.ridgeWeight>0.22) {
                ridgeGrid[index]=1U;
                ++totalRidgeCells;
            }
            if(sample.valleyCorridorWeight>0.22) {
                valleyGrid[index]=1U;
                ++totalValleyCells;
            }
        }
    }
    assert(totalRidgeCells>0&&totalValleyCells>0);

    const auto largestConnectedComponent=[&](const std::vector<std::uint8_t>& grid) {
        std::vector<std::uint8_t> visited(grid.size(),0U);
        std::size_t largest=0U;
        for(int row=0;row<ridgeGridSize;++row) {
            for(int column=0;column<ridgeGridSize;++column) {
                const auto startIndex=static_cast<std::size_t>(
                    row*ridgeGridSize+column);
                if(grid[startIndex]==0U||visited[startIndex]!=0U)continue;
                std::queue<std::pair<int,int>> pending;
                pending.push({column,row});
                visited[startIndex]=1U;
                std::size_t componentSize=0U;
                while(!pending.empty()) {
                    const auto [currentX,currentZ]=pending.front();
                    pending.pop();
                    ++componentSize;
                    for(int dz=-1;dz<=1;++dz) {
                        for(int dx=-1;dx<=1;++dx) {
                            if(dx==0&&dz==0)continue;
                            const int nextX=currentX+dx;
                            const int nextZ=currentZ+dz;
                            if(nextX<0||nextX>=ridgeGridSize||
                               nextZ<0||nextZ>=ridgeGridSize)continue;
                            const auto next=static_cast<std::size_t>(
                                nextZ*ridgeGridSize+nextX);
                            if(grid[next]==0U||visited[next]!=0U)continue;
                            visited[next]=1U;
                            pending.push({nextX,nextZ});
                        }
                    }
                }
                largest=std::max(largest,componentSize);
            }
        }
        return largest;
    };
    const std::size_t largestRidgeComponent=largestConnectedComponent(ridgeGrid);
    const std::size_t largestValleyComponent=largestConnectedComponent(valleyGrid);
    assert(largestRidgeComponent>=12U);
    // The seeded corridor graph must form connected low routes over many
    // terrain samples, rather than isolated depressions around individual sites.
    assert(largestValleyComponent>=12U);

    // A corridor should have a cross-sectional falloff: at least one nearby
    // perpendicular sample is lower-weighted than its centreline sample.
    bool foundValleyCrossSection=false;
    constexpr std::array<std::pair<double,double>,4> crossSectionOffsets{{
        {1600.0,0.0},{-1600.0,0.0},{0.0,1600.0},{0.0,-1600.0}
    }};
    for(int row=0;row<ridgeGridSize&&!foundValleyCrossSection;++row) {
        for(int column=0;column<ridgeGridSize&&!foundValleyCrossSection;++column) {
            const double x=-12000.0+static_cast<double>(column)*ridgeGridSpacing;
            const double z=-12000.0+static_cast<double>(row)*ridgeGridSpacing;
            const auto centre=world::sampleLandformAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            if(centre.valleyCorridorWeight<0.72)continue;
            for(const auto& offset:crossSectionOffsets) {
                const auto shoulder=world::sampleLandformAt(
                    x+offset.first,z+offset.second,world::kWorldTerrainAmplitude,seed);
                if(shoulder.valleyCorridorWeight<
                       centre.valleyCorridorWeight-0.24 &&
                   shoulder.height>centre.height+
                       world::kWorldTerrainAmplitude*0.04) {
                    foundValleyCrossSection=true;
                    break;
                }
            }
        }
    }
    assert(foundValleyCrossSection);

    // Broad plateau caps should be locally level, while their rim transitions
    // to lower terrain over a short, continuous escarpment.
    bool foundFlatPlateauCap=false;
    constexpr std::array<std::pair<double,double>,4> plateauTopOffsets{{
        {180.0,0.0},{-180.0,0.0},{0.0,180.0},{0.0,-180.0}
    }};
    for(int row=0;row<ridgeGridSize&&!foundFlatPlateauCap;++row) {
        for(int column=0;column<ridgeGridSize&&!foundFlatPlateauCap;++column) {
            const double x=-12000.0+static_cast<double>(column)*ridgeGridSpacing;
            const double z=-12000.0+static_cast<double>(row)*ridgeGridSpacing;
            const auto centre=world::sampleLandformAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            if(centre.plateauWeight<0.86)continue;
            double localMinimum=centre.height;
            double localMaximum=centre.height;
            bool remainsOnCap=true;
            for(const auto& offset:plateauTopOffsets) {
                const auto nearby=world::sampleLandformAt(
                    x+offset.first,z+offset.second,
                    world::kWorldTerrainAmplitude,seed);
                remainsOnCap=remainsOnCap&&nearby.plateauWeight>0.78;
                localMinimum=std::min(localMinimum,nearby.height);
                localMaximum=std::max(localMaximum,nearby.height);
            }
            if(remainsOnCap&&localMaximum-localMinimum<
                   world::kWorldTerrainAmplitude*0.06) {
                foundFlatPlateauCap=true;
            }
        }
    }
    assert(foundFlatPlateauCap);

    // A mesa cap must stand above its nearby apron, with a measurable drop
    // across the escarpment rather than behaving like an ordinary rounded hill.
    bool foundMesaEscarpment=false;
    constexpr std::array<std::pair<double,double>,4> mesaEdgeOffsets{{
        {3600.0,0.0},{-3600.0,0.0},{0.0,3600.0},{0.0,-3600.0}
    }};
    for(int row=0;row<ridgeGridSize&&!foundMesaEscarpment;++row) {
        for(int column=0;column<ridgeGridSize&&!foundMesaEscarpment;++column) {
            const double x=-12000.0+static_cast<double>(column)*ridgeGridSpacing;
            const double z=-12000.0+static_cast<double>(row)*ridgeGridSpacing;
            const auto centre=world::sampleLandformAt(
                x,z,world::kWorldTerrainAmplitude,seed);
            if(centre.mesaWeight<0.78)continue;
            for(const auto& offset:mesaEdgeOffsets) {
                const auto shoulder=world::sampleLandformAt(
                    x+offset.first,z+offset.second,
                    world::kWorldTerrainAmplitude,seed);
                if(shoulder.mesaWeight<centre.mesaWeight-0.35 &&
                   centre.height>shoulder.height+
                       world::kWorldTerrainAmplitude*0.06) {
                    foundMesaEscarpment=true;
                    break;
                }
            }
        }
    }
    assert(foundMesaEscarpment);

    const auto featureA=world::sampleLandformAt(1234.5,-6789.0,48.0,seed);
    const auto featureB=world::sampleLandformAt(1234.5,-6789.0,48.0,seed);
    assert(std::abs(featureA.height-featureB.height)<1.0e-12);
    assert(std::abs(featureA.ridgeWeight-featureB.ridgeWeight)<1.0e-12);
    assert(std::abs(featureA.foothillWeight-featureB.foothillWeight)<1.0e-12);
    assert(std::abs(featureA.valleyCorridorWeight-featureB.valleyCorridorWeight)<1.0e-12);
    assert(std::abs(featureA.mountainPassWeight-featureB.mountainPassWeight)<1.0e-12);
    assert(std::abs(featureA.plateauWeight-featureB.plateauWeight)<1.0e-12);
    assert(std::abs(featureA.plateauRimWeight-featureB.plateauRimWeight)<1.0e-12);
    assert(std::abs(featureA.mesaWeight-featureB.mesaWeight)<1.0e-12);
    assert(std::abs(featureA.mesaRimWeight-featureB.mesaRimWeight)<1.0e-12);
    assert(std::abs(featureA.mesaBenchWeight-featureB.mesaBenchWeight)<1.0e-12);
    assert(std::abs(featureA.canyonWeight-featureB.canyonWeight)<1.0e-12);
    assert(std::abs(featureA.cliffWeight-featureB.cliffWeight)<1.0e-12);
    assert(std::abs(featureA.watershedWeight-featureB.watershedWeight)<1.0e-12);
    assert(std::abs(featureA.riverBankWeight-featureB.riverBankWeight)<1.0e-12);
    assert(std::abs(featureA.lakeRimWeight-featureB.lakeRimWeight)<1.0e-12);
    const auto alternateRidgeSeed=world::sampleLandformAt(
        1234.5,-6789.0,48.0,seed+1U);
    assert(std::abs(featureA.ridgeWeight-alternateRidgeSeed.ridgeWeight)>1.0e-5||
           std::abs(featureA.foothillWeight-alternateRidgeSeed.foothillWeight)>1.0e-5);
    assert(std::abs(featureA.valleyCorridorWeight-
                    alternateRidgeSeed.valleyCorridorWeight)>1.0e-5||
           std::abs(featureA.mountainPassWeight-
                    alternateRidgeSeed.mountainPassWeight)>1.0e-5);
    assert(std::abs(featureA.mesaWeight-alternateRidgeSeed.mesaWeight)>1.0e-5||
           std::abs(featureA.mesaRimWeight-alternateRidgeSeed.mesaRimWeight)>1.0e-5);
    assert(std::abs(featureA.canyonWeight-alternateRidgeSeed.canyonWeight)>1.0e-5||
           std::abs(featureA.cliffWeight-alternateRidgeSeed.cliffWeight)>1.0e-5);
    assert(std::abs(featureA.watershedWeight-alternateRidgeSeed.watershedWeight)>1.0e-5||
           std::abs(featureA.riverMask-alternateRidgeSeed.riverMask)>1.0e-5);
    // Lake features are sparse: a fixed arbitrary coordinate may lie outside
    // lakes for both seeds. Alternate-seed lake variation is covered by the
    // basin-wide hydrology tests rather than asserting a local change here.

    // Seeded mesa site selection stays continuous as a query crosses a cell
    // boundary; no tile-local or query-order state is used.
    const auto mesaBeforeBoundary=world::sampleLandformAt(
        9800.0-0.01,1234.5,48.0,seed);
    const auto mesaAfterBoundary=world::sampleLandformAt(
        9800.0+0.01,1234.5,48.0,seed);
    assert(std::abs(mesaBeforeBoundary.mesaWeight-
                    mesaAfterBoundary.mesaWeight)<0.002);
    assert(std::abs(mesaBeforeBoundary.mesaRimWeight-
                    mesaAfterBoundary.mesaRimWeight)<0.002);
    assert(std::abs(mesaBeforeBoundary.height-
                    mesaAfterBoundary.height)<0.02);

    // Canyon and cliff fields must remain continuous across world-space
    // sample boundaries and produce a measurable canyon-to-wall relief.
    const auto canyonBeforeBoundary=world::sampleLandformAt(
        9800.0-0.01,-4321.0,world::kWorldTerrainAmplitude,seed);
    const auto canyonAfterBoundary=world::sampleLandformAt(
        9800.0+0.01,-4321.0,world::kWorldTerrainAmplitude,seed);
    assert(std::abs(canyonBeforeBoundary.canyonWeight-
                    canyonAfterBoundary.canyonWeight)<0.002);
    assert(std::abs(canyonBeforeBoundary.cliffWeight-
                    canyonAfterBoundary.cliffWeight)<0.002);
    assert(std::abs(canyonBeforeBoundary.height-
                    canyonAfterBoundary.height)<0.02);

    const auto waterBeforeBoundary=world::sampleLandformAt(
        12400.0-0.01,7654.0,world::kWorldTerrainAmplitude,seed);
    const auto waterAfterBoundary=world::sampleLandformAt(
        12400.0+0.01,7654.0,world::kWorldTerrainAmplitude,seed);
    assert(std::abs(waterBeforeBoundary.watershedWeight-
                    waterAfterBoundary.watershedWeight)<0.002);
    assert(std::abs(waterBeforeBoundary.riverMask-
                    waterAfterBoundary.riverMask)<0.002);
    assert(std::abs(waterBeforeBoundary.waterSurfaceHeight-
                    waterAfterBoundary.waterSurfaceHeight)<0.02);

    // The nearest-site pair must remain continuous when moving through a
    // lattice-cell boundary in either coordinate direction.
    const auto ridgeBeforeBoundary=world::sampleLandformAt(
        6800.0-0.01,1234.5,48.0,seed);
    const auto ridgeAfterBoundary=world::sampleLandformAt(
        6800.0+0.01,1234.5,48.0,seed);
    assert(std::abs(ridgeBeforeBoundary.ridgeWeight-
                    ridgeAfterBoundary.ridgeWeight)<0.002);
    assert(std::abs(ridgeBeforeBoundary.height-
                    ridgeAfterBoundary.height)<0.02);
    assert(std::abs(ridgeBeforeBoundary.valleyCorridorWeight-
                    ridgeAfterBoundary.valleyCorridorWeight)<0.002);
    assert(std::abs(ridgeBeforeBoundary.mountainPassWeight-
                    ridgeAfterBoundary.mountainPassWeight)<0.002);
    assert(featureA.landform==featureB.landform);

    const auto biomeA=world::biomeAtWorldPosition(400,-700,seed);
    const auto biomeB=world::biomeAtWorldPosition(400,-700,seed);
    assert(biomeA==biomeB);
    bool seenBiomes[5]{};
    for(double worldZ=0.0;worldZ<=50000.0;worldZ+=500.0) {
        const auto biome=world::biomeAtWorldPosition(0.0,worldZ,seed);
        seenBiomes[static_cast<std::size_t>(biome)]=true;
    }
    assert(seenBiomes[0]&&seenBiomes[1]&&seenBiomes[2]&&seenBiomes[3]&&seenBiomes[4]);
    bool positiveCurvature=false,negativeCurvature=false;
    for(double distance=0.0;distance<12000.0;distance+=4.0) {
        const double curvature=world::roadCurvatureAt(distance,seed);
        positiveCurvature=positiveCurvature||curvature>0.003;
        negativeCurvature=negativeCurvature||curvature< -0.003;
        assert(std::abs(curvature)<=0.0221);
    }
    assert(positiveCurvature&&negativeCurvature);

    world::TrackProjection road{};
    road.center={0.0,18.0,0.0};
    road.roadHalfWidth=7.6;
    road.bank=0.24;
    road.biome=world::BiomeId::Desert;
    for(double lateral:{0.0,7.6,9.85}) {
        road.lateralOffset=lateral;
        const double terrainY=world::terrainSurfaceHeightAt(
            5,7,18,world::kWorldTerrainAmplitude,&road,road.biome,seed);
        const double bankedEdge=18.0+std::sin(0.24)*std::min(lateral,7.6);
        assert(terrainY<=bankedEdge-world::kRoadClearance+1.0e-9);
    }

    world::TrackWorld track(seed);
    assert(track.seed()==seed);
    assert(track.activeChunkCount()<=18U);
    world::PathSample sample{};
    world::TrackProjection projection{};
    for(double distance=0.0;distance<50000.0;distance+=73.0) {
        track.update(distance);
        assert(track.activeChunkCount()<=18U);
        assert(track.sampleAt(distance,sample));
        assert(track.projectPosition(sample.position.x,sample.position.z,projection,true,distance));
        assert(std::isfinite(projection.normal.y));
    }
    track.reset(seed);
    assert(track.seed()==seed);
    assert(track.sampleAt(42.0,sample));

    // Each streamed visual prop receives a matching lightweight collider.
    world::TilePool propTiles(18U);
    propTiles.sync(track);
    std::size_t colliderCount=0U;
    for(const auto* tile:propTiles.activeTiles())colliderCount+=tile->colliders.size();
    assert(colliderCount>0U);

    // Small props deflect the vehicle and reduce speed without ending the run.
    physics::CarController impactCar(track);
    impactCar.state.speedMph=60.0;
    const world::PropCollider smallProp{impactCar.state.x,impactCar.state.z,0.45,false};
    const std::array<world::PropCollider,1> smallProps{smallProp};
    assert(!impactCar.update(track,physics::DrivingInput{0,true,false},1.0/120.0,smallProps));
    assert(impactCar.state.speedMph<60.0);

    // A large prop causes the controller to report a crash.
    physics::CarController crashCar(track);
    const world::PropCollider largeProp{crashCar.state.x,crashCar.state.z,2.0,true};
    const std::array<world::PropCollider,1> largeProps{largeProp};
    assert(crashCar.update(track,physics::DrivingInput{},1.0/120.0,largeProps));
    assert(crashCar.crashed);

    physics::CarState car{};
    const physics::DrivingInput throttle{0,true,false};
    for(int i=0;i<120;++i)physics::updateCarPhysics(car,throttle,1.0/120.0,world::SurfaceType::Asphalt);
    assert(car.speedMph>20.0&&car.speedMph<30.0);
    assert(car.totalDistanceMeters>0.0);
    const physics::DrivingInput steer{1,false,false};
    for(int i=0;i<120;++i)physics::updateCarPhysics(car,steer,1.0/120.0,world::SurfaceType::Asphalt);
    assert(std::abs(car.worldHeading)>0.01);

    physics::CarState roadDriving{},offRoadDriving{};
    roadDriving.speedMph=offRoadDriving.speedMph=100.0;
    const physics::DrivingInput acceleratingTurn{1,true,false};
    physics::updateCarPhysics(roadDriving,acceleratingTurn,1.0/60.0,world::SurfaceType::Asphalt,1.0,1.0);
    physics::updateCarPhysics(offRoadDriving,acceleratingTurn,1.0/60.0,world::SurfaceType::Gravel,0.35,0.42);
    assert(std::abs(offRoadDriving.speedMph-roadDriving.speedMph)<1.0e-12);
    assert(std::abs(offRoadDriving.yawRate-roadDriving.yawRate)<1.0e-12);

    // Leaving the generated road must not disable engine input or steering.
    physics::CarController freeDriving(track);
    freeDriving.state.x+=500.0;
    freeDriving.state.speedMph=20.0;
    const double startX=freeDriving.state.x;
    const double startZ=freeDriving.state.z;
    for(int i=0;i<30;++i)
        assert(!freeDriving.update(track,physics::DrivingInput{1,true,false},1.0/60.0));
    assert(!freeDriving.crashed);
    assert(freeDriving.state.speedMph>20.0);
    assert(std::abs(freeDriving.state.x-startX)+std::abs(freeDriving.state.z-startZ)>0.1);
    const double beforeReverse=freeDriving.state.totalDistanceMeters;
    for(int i=0;i<30;++i)
        assert(!freeDriving.update(track,physics::DrivingInput{0,false,true},1.0/60.0));
    assert(freeDriving.state.speedMph<0.0);
    assert(freeDriving.state.totalDistanceMeters>=beforeReverse);

    physics::CarState boundaryCar{};
    const auto safe=physics::evaluateRoadBoundary(boundaryCar,0,0,7.6,1.0/60.0);
    assert(!safe.crashed);
    const auto outside=physics::evaluateRoadBoundary(boundaryCar,1.3,0,7.6,1.0/60.0);
    assert(!outside.crashed);
    assert(boundaryCar.speedMph==0.0);

    physics::CarState slowOffRoad{};
    slowOffRoad.speedMph=5.0;
    (void)physics::evaluateRoadBoundary(slowOffRoad,1.3,0,7.6,1.0/60.0);
    // Boundary classification is separate from collision response; leaving
    // the road alone does not apply an artificial speed penalty.
    assert(slowOffRoad.speedMph==5.0);

    physics::CarState reversingOffRoad{};
    reversingOffRoad.speedMph=-5.0;
    (void)physics::evaluateRoadBoundary(reversingOffRoad,1.3,0,7.6,1.0/60.0);
    assert(reversingOffRoad.speedMph==-5.0);

    std::cout<<"Native core tests passed: seeded switchback road, non-repeating terrain, chunk continuity, streaming and physics.\n";
    return 0;
}
