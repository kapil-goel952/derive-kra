#include "physics/car.hpp"
#include "world/noise.hpp"
#include "world/terrain.hpp"
#include "world/track_generator.hpp"
#include "world/track_world.hpp"

#include <cassert>
#include <cmath>
#include <iostream>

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
    for(int index=0;index<120;++index) {
        const auto a=first.generateNextChunk();
        const auto b=second.generateNextChunk();
        assert(a.definitionId=="continuous-noise-road");
        assert(a.worldSeed==seed&&b.worldSeed==seed);
        assert(a.points.size()==41U);
        assert(a.surfaceSegments.size()==40U);
        assert(a.biome==b.biome);
        assert(a.surface==b.surface);
        assert(a.roadHalfWidth==b.roadHalfWidth);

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
        }
        if(index>0) {
            assert(glm::length(a.points.front().position-b.points.front().position)<1.0e-9);
        }
        if(index<119) {
            const auto nextA=first.generateNextChunk();
            const auto nextB=second.generateNextChunk();
            assert(glm::length(nextA.points.front().position-nextB.points.front().position)<1.0e-9);
            assert(glm::length(a.points.back().position-nextA.points.front().position)<1.0e-8);
            assert(std::abs(angleDelta(a.points.back().heading,nextA.points.front().heading))<1.0e-8);
            assert(glm::length(nextA.points.back().position-nextB.points.back().position)<1.0e-9);
            ++index;
            minimumHeight=std::min(minimumHeight,nextA.points.back().position.y);
            maximumHeight=std::max(maximumHeight,nextA.points.back().position.y);
        }
    }
    assert(turnedLeft&&turnedRight);
    assert(maximumCurvature>0.004&&maximumCurvature<=0.018);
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
    assert(std::abs(terrainA-terrainB)<1.0e-12);
    assert(std::abs(terrainA-terrainOtherSeed)>1.0e-5);

    assert(world::biomeAtWorldPosition(400,-700,seed)==
        world::biomeAtWorldPosition(400,-700,seed));
    bool positiveCurvature=false,negativeCurvature=false;
    for(double distance=0.0;distance<12000.0;distance+=4.0) {
        const double curvature=world::roadCurvatureAt(distance,seed);
        positiveCurvature=positiveCurvature||curvature>0.003;
        negativeCurvature=negativeCurvature||curvature< -0.003;
        assert(std::abs(curvature)<=0.017);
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

    physics::CarState car{};
    const physics::DrivingInput throttle{0,true,false};
    for(int i=0;i<120;++i)physics::updateCarPhysics(car,throttle,1.0/120.0,world::SurfaceType::Asphalt);
    assert(car.speedMph>20.0&&car.speedMph<30.0);
    const physics::DrivingInput steer{1,false,false};
    for(int i=0;i<120;++i)physics::updateCarPhysics(car,steer,1.0/120.0,world::SurfaceType::Asphalt);
    assert(std::abs(car.worldHeading)>0.01);

    physics::CarState boundaryCar{};
    const auto safe=physics::evaluateRoadBoundary(boundaryCar,0,0,7.6,1.0/60.0);
    assert(!safe.crashed);
    const auto outside=physics::evaluateRoadBoundary(boundaryCar,1.3,0,7.6,1.0/60.0);
    assert(outside.crashed);
    assert(boundaryCar.speedMph==0.0);

    physics::CarState slowOffRoad{};
    slowOffRoad.speedMph=5.0;
    (void)physics::evaluateRoadBoundary(slowOffRoad,1.3,0,7.6,1.0/60.0);
    assert(slowOffRoad.speedMph>=0.0&&slowOffRoad.speedMph<5.0);

    physics::CarState reversingOffRoad{};
    reversingOffRoad.speedMph=-5.0;
    (void)physics::evaluateRoadBoundary(reversingOffRoad,1.3,0,7.6,1.0/60.0);
    assert(reversingOffRoad.speedMph<=0.0&&reversingOffRoad.speedMph>-5.0);

    std::cout<<"Native core tests passed: seeded continuous road, terrain, chunk continuity, streaming and physics.\n";
    return 0;
}
