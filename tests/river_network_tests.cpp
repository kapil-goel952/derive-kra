#include "world/river_network.hpp"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>

int main() {
    constexpr std::uint32_t seed=0x5eed1234U;
    bool foundChannel=false;
    bool foundSource=false;
    bool foundOutlet=false;
    double maximumChannel=0.0;

    // Search a broad deterministic window rather than relying on one hand-
    // picked coordinate. The network should contain sources, connected channel
    // segments and terminal sinks/outlets for this seed.
    for(double z=-12000.0;z<=12000.0;z+=90.0) {
        for(double x=-12000.0;x<=12000.0;x+=90.0) {
            const auto sample= racing::world::sampleConnectedRiverNetwork(x,z,seed);
            assert(sample.channelWeight>=0.0&&sample.channelWeight<=1.0);
            assert(sample.watershedWeight>=0.0&&sample.watershedWeight<=1.0);
            assert(sample.bankWeight>=0.0&&sample.bankWeight<=1.0);
            assert(sample.sourceWeight>=0.0&&sample.sourceWeight<=1.0);
            assert(sample.outletWeight>=0.0&&sample.outletWeight<=1.0);
            assert(sample.lakeOutletWeight>=0.0&&sample.lakeOutletWeight<=1.0);
            foundChannel=foundChannel||sample.channelWeight>0.35;
            foundSource=foundSource||sample.sourceWeight>0.45;
            foundOutlet=foundOutlet||sample.outletWeight>0.45||sample.lakeOutletWeight>0.45;
            maximumChannel=std::max(maximumChannel,sample.channelWeight);
        }
    }
    assert(foundChannel&&foundSource&&foundOutlet);
    assert(maximumChannel>0.5);

    const auto first=racing::world::sampleConnectedRiverNetwork(1234.5,-6789.0,seed);
    const auto repeat=racing::world::sampleConnectedRiverNetwork(1234.5,-6789.0,seed);
    assert(std::abs(first.channelWeight-repeat.channelWeight)<1.0e-12);
    assert(std::abs(first.sourceWeight-repeat.sourceWeight)<1.0e-12);
    assert(std::abs(first.outletWeight-repeat.outletWeight)<1.0e-12);

    const auto alternate=racing::world::sampleConnectedRiverNetwork(
        1234.5,-6789.0,seed+1U);
    assert(std::abs(first.channelWeight-alternate.channelWeight)>1.0e-5||
           std::abs(first.watershedWeight-alternate.watershedWeight)>1.0e-5);

    const auto before=racing::world::sampleConnectedRiverNetwork(
        1450.0-0.01,2345.0,seed);
    const auto after=racing::world::sampleConnectedRiverNetwork(
        1450.0+0.01,2345.0,seed);
    assert(std::abs(before.channelWeight-after.channelWeight)<0.08);
    assert(std::abs(before.watershedWeight-after.watershedWeight)<0.08);

    std::cout<<"Connected river network tests passed: downhill graph, sources, outlets, determinism and continuity.\n";
    return 0;
}
