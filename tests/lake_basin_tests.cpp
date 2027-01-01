#include "world/landforms.hpp"
#include "world/noise.hpp"
#include "world/river_network.hpp"

#include <cassert>
#include <cstddef>
#include <cmath>
#include <cstdint>
#include <iostream>

int main() {
    constexpr std::uint32_t seed=0x5eed1234U;
    bool foundLake=false;
    bool foundOutlet=false;
    bool checkedFlatFill=false;
    std::size_t lakeSamples=0U;
    std::size_t outletSamples=0U;

    // Sample a broad world window at a spacing finer than the generated lake
    // diameter. This checks real seeded basin coverage rather than one chosen
    // coordinate that may not contain a lake for another seed.
    for(double z=-12000.0;z<=12000.0;z+=160.0) {
        for(double x=-12000.0;x<=12000.0;x+=160.0) {
            const auto hydro=racing::world::sampleConnectedRiverNetwork(x,z,seed);
            assert(hydro.basinWeight>=0.0&&hydro.basinWeight<=1.0);
            assert(hydro.lakeMask>=0.0&&hydro.lakeMask<=1.0);
            assert(hydro.lakeRimWeight>=0.0&&hydro.lakeRimWeight<=1.0);
            assert(hydro.lakeOutletWeight>=0.0&&hydro.lakeOutletWeight<=1.0);
            assert(hydro.lakeOutletProgress>=0.0&&hydro.lakeOutletProgress<=1.0);

            if(hydro.lakeMask>0.55) {
                foundLake=true;
                ++lakeSamples;
                assert(std::isfinite(hydro.lakeFillLevel));
                assert(std::isfinite(hydro.lakeDepth));
                assert(hydro.lakeDepth>=0.025&&hydro.lakeDepth<=0.085);
            }

            if(hydro.lakeOutletWeight>0.50) {
                foundOutlet=true;
                ++outletSamples;
                assert(hydro.channelWeight>0.10);
                assert(std::isfinite(hydro.lakeOutletFillLevel));
                assert(std::isfinite(hydro.lakeOutletElevation));
                assert(hydro.lakeOutletFillLevel>hydro.lakeOutletElevation);
            }

            if(!checkedFlatFill&&hydro.lakeMask>0.65&&
               hydro.lakeOutletWeight<0.01) {
                const auto surface=racing::world::sampleLandformAt(
                    x,z,racing::world::kWorldTerrainAmplitude,seed);
                const auto nearby=racing::world::sampleLandformAt(
                    x+24.0,z-18.0,racing::world::kWorldTerrainAmplitude,seed);
                assert(surface.lakeMask>0.65);
                assert(surface.waterSurfaceHeight>surface.height);
                assert(std::abs(surface.waterSurfaceHeight-
                                surface.lakeFillLevel)<1.0e-6);
                if(nearby.lakeMask>0.55&&nearby.lakeOutletWeight<0.05) {
                    assert(std::abs(surface.lakeFillLevel-
                                    nearby.lakeFillLevel)<1.0e-9);
                    assert(std::abs(surface.waterSurfaceHeight-
                                    nearby.waterSurfaceHeight)<1.0e-6);
                    checkedFlatFill=true;
                }
            }
        }
    }

    assert(foundLake&&foundOutlet&&checkedFlatFill);
    assert(lakeSamples>0U&&outletSamples>0U);

    const auto first=racing::world::sampleConnectedRiverNetwork(1234.5,-6789.0,seed);
    const auto repeat=racing::world::sampleConnectedRiverNetwork(1234.5,-6789.0,seed);
    assert(std::abs(first.lakeMask-repeat.lakeMask)<1.0e-12);
    assert(std::abs(first.lakeFillLevel-repeat.lakeFillLevel)<1.0e-12);
    assert(std::abs(first.lakeOutletWeight-repeat.lakeOutletWeight)<1.0e-12);
    assert(std::abs(first.lakeOutletFillLevel-repeat.lakeOutletFillLevel)<1.0e-12);

    const auto alternate=racing::world::sampleConnectedRiverNetwork(
        1234.5,-6789.0,seed+1U);
    assert(std::abs(first.channelWeight-alternate.channelWeight)>1.0e-5||
           std::abs(first.watershedWeight-alternate.watershedWeight)>1.0e-5);

    const auto before=racing::world::sampleConnectedRiverNetwork(
        1450.0-0.01,2345.0,seed);
    const auto after=racing::world::sampleConnectedRiverNetwork(
        1450.0+0.01,2345.0,seed);
    assert(std::abs(before.channelWeight-after.channelWeight)<0.08);
    assert(std::abs(before.lakeMask-after.lakeMask)<0.12);
    assert(std::abs(before.lakeOutletWeight-after.lakeOutletWeight)<0.12);

    std::cout<<"Lake basin tests passed: depression detection, stable fill levels, "
                "connected downhill outlets, determinism and continuity.\n";
    return 0;
}
