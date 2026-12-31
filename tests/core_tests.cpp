#include "physics/car.hpp"
#include "world/biomes.hpp"
#include "world/noise.hpp"
#include "world/terrain.hpp"
#include "world/track_generator.hpp"
#include "world/track_world.hpp"

#include <cassert>
#include <cmath>
#include <iostream>
#include <set>

using namespace racing;

int main() {
    world::TrackGenerator first(0x00c0ffeeU),second(0x00c0ffeeU);
    std::set<world::BiomeId> visited;
    for(int index=0;index<120;++index) {
        const auto a=first.generateNextChunk();
        const auto b=second.generateNextChunk();
        assert(a.definitionId==b.definitionId);
        assert(a.biome==b.biome);
        assert(a.points.size()==17U);
        assert(a.surfaceSegments.size()==16U);
        visited.insert(a.biome);
        for(std::size_t i=0;i<a.points.size();++i) {
            assert(glm::length(a.points[i].position-b.points[i].position)<1.0e-9);
        }
    }
    assert(visited.size()==4U);
    assert(world::allTrackPieces().size()==34U);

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

    world::TrackGenerator seamGenerator(12345U);
    const auto firstChunk=seamGenerator.generateNextChunk();
    const auto secondChunk=seamGenerator.generateNextChunk();
    assert(glm::length(firstChunk.points.back().position-secondChunk.points.front().position)<1.0e-8);
    assert(std::abs(firstChunk.points.back().heading-secondChunk.points.front().heading)<1.0e-8);

    world::TrackWorld track(0x5eed1234U);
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

    const double noiseA=world::sampleTileableNoise(0.0,3.25,16,7U);
    const double noiseB=world::sampleTileableNoise(16.0,3.25,16,7U);
    assert(std::abs(noiseA-noiseB)<1.0e-12);
    const auto& noise=world::sharedNoiseField();
    assert(std::abs(noise.sample(world::BiomeId::Desert,0,0)-
        noise.sample(world::BiomeId::Desert,96,0))<1.0e-5);

    world::TrackProjection road{};
    road.center={0.0,18.0,0.0};road.roadHalfWidth=7.6;road.bank=0.24;road.biome=world::BiomeId::Desert;
    for(double lateral:{0.0,7.6,9.85}) {
        road.lateralOffset=lateral;
        const double terrainY=world::terrainSurfaceHeightAt(5,7,18,9,&road,road.biome);
        const double bankedEdge=18.0+std::sin(0.24)*std::min(lateral,7.6);
        assert(terrainY<=bankedEdge-world::kRoadClearance+1.0e-9);
    }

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
    assert(boundaryCar.speedMph==0.0); // off-road drag must not accelerate a stopped car

    physics::CarState slowOffRoad{};
    slowOffRoad.speedMph=5.0;
    (void)physics::evaluateRoadBoundary(slowOffRoad,1.3,0,7.6,1.0/60.0);
    assert(slowOffRoad.speedMph>=0.0&&slowOffRoad.speedMph<5.0);

    physics::CarState reversingOffRoad{};
    reversingOffRoad.speedMph=-5.0;
    (void)physics::evaluateRoadBoundary(reversingOffRoad,1.3,0,7.6,1.0/60.0);
    assert(reversingOffRoad.speedMph<=0.0&&reversingOffRoad.speedMph>-5.0);

    std::cout<<"Native core tests passed: track generation, biome transitions, chunk seams, projection, pooling bounds, terrain clearance, noise and physics.\n";
    return 0;
}
