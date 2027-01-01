#include "world/river_network.hpp"

#include "world/noise.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>

namespace racing::world {
namespace {
constexpr double kCellSpacing=1450.0;
constexpr double kNodeJitter=0.22;

[[nodiscard]] double smoothstep(double edge0,double edge1,double value) noexcept {
    const double t=std::clamp((value-edge0)/(edge1-edge0),0.0,1.0);
    return t*t*(3.0-2.0*t);
}

[[nodiscard]] std::uint64_t mixHash(std::uint64_t value) noexcept {
    value+=0x9e3779b97f4a7c15ULL;
    value=(value^(value>>30U))*0xbf58476d1ce4e5b9ULL;
    value=(value^(value>>27U))*0x94d049bb133111ebULL;
    return value^(value>>31U);
}

[[nodiscard]] std::uint64_t cellHash(
    std::int64_t x,std::int64_t z,std::uint32_t seed
) noexcept {
    return mixHash(mixHash(static_cast<std::uint64_t>(x)^seed) ^
        mixHash(static_cast<std::uint64_t>(z)+0x632be59bd9b4e019ULL));
}

[[nodiscard]] double unitHash(std::uint64_t value) noexcept {
    return static_cast<double>(value>>11U)*(1.0/9007199254740992.0);
}

struct Node {
    std::int64_t x{};
    std::int64_t z{};
    double worldX{};
    double worldZ{};
    double elevation{};
};

[[nodiscard]] Node makeNode(
    std::int64_t cellX,std::int64_t cellZ,std::uint32_t seed
) noexcept {
    const auto hash=cellHash(cellX,cellZ,seed^0x7a31d92bU);
    const double jitterX=(unitHash(hash^0x243f6a88U)*2.0-1.0)*kNodeJitter;
    const double jitterZ=(unitHash(hash^0x85a308d3U)*2.0-1.0)*kNodeJitter;
    const double x=(static_cast<double>(cellX)+0.5+jitterX)*kCellSpacing;
    const double z=(static_cast<double>(cellZ)+0.5+jitterZ)*kCellSpacing;

    // This potential uses the same broad-to-local frequency range as the
    // terrain's regional, continental and hill fields. It is sampled at graph
    // nodes, not per frame, and strictly decreases along every flow edge.
    const double regional=sampleFractalNoise2D(
        x*0.000055,z*0.000055,seed^0x6a09e667U,3);
    const double continental=sampleFractalNoise2D(
        x*0.00016,z*0.00016,seed^0x243f6a88U,4);
    const double hills=sampleFractalNoise2D(
        x*0.00053,z*0.00053,seed^0x85a308d3U,3);
    const double detail=sampleFractalNoise2D(
        x*0.00145,z*0.00145,seed^0x03707344U,2);
    const double warp=sampleFractalNoise2D(
        x*0.00011,z*0.00011,seed^0x510e527fU,2);
    return {cellX,cellZ,x,z,regional*0.92+continental*0.52+
        hills*0.34+detail*0.14+warp*0.08};
}

[[nodiscard]] Node downstream(const Node& node,std::uint32_t seed) noexcept {
    Node lowest=node;
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            if(dx==0&&dz==0)continue;
            const Node candidate=makeNode(node.x+dx,node.z+dz,seed);
            if(candidate.elevation<lowest.elevation)lowest=candidate;
        }
    }
    return lowest;
}

[[nodiscard]] int upstreamCount(
    const Node& node,std::uint32_t seed
) noexcept {
    int count=0;
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            if(dx==0&&dz==0)continue;
            const Node neighbour=makeNode(node.x+dx,node.z+dz,seed);
            const Node target=downstream(neighbour,seed);
            if(target.x==node.x&&target.z==node.z)++count;
        }
    }
    return count;
}

[[nodiscard]] double segmentDistance(
    double x,double z,const Node& start,const Node& end
) noexcept {
    const double dx=end.worldX-start.worldX;
    const double dz=end.worldZ-start.worldZ;
    const double lengthSquared=dx*dx+dz*dz;
    const double t=lengthSquared>1.0e-9
        ?std::clamp(((x-start.worldX)*dx+(z-start.worldZ)*dz)/
            lengthSquared,0.0,1.0):0.0;
    return std::hypot(x-(start.worldX+dx*t),z-(start.worldZ+dz*t));
}
} // namespace

ConnectedRiverSample sampleConnectedRiverNetwork(
    double worldX,double worldZ,std::uint32_t seed
) noexcept {
    // A gentle coordinate warp bends the lattice without changing node
    // identity; node endpoints remain globally shared by adjacent queries.
    const double warpX=sampleFractalNoise2D(
        worldX*0.00012,worldZ*0.00012,seed^0x1f83d9abU,2)*190.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.00012+13.7,worldZ*0.00012-21.4,
        seed^0x5be0cd19U,2)*190.0;
    const double x=worldX+warpX;
    const double z=worldZ+warpZ;
    const auto baseX=static_cast<std::int64_t>(std::floor(x/kCellSpacing));
    const auto baseZ=static_cast<std::int64_t>(std::floor(z/kCellSpacing));

    ConnectedRiverSample result{};
    double nearestDistance=std::numeric_limits<double>::max();
    double nearestAccumulation=0.0;
    double nearestSource=0.0;
    double nearestOutlet=0.0;
    for(int dz=-2;dz<=2;++dz) {
        for(int dx=-2;dx<=2;++dx) {
            const Node start=makeNode(baseX+dx,baseZ+dz,seed);
            const Node end=downstream(start,seed);
            if(end.x==start.x&&end.z==start.z) {
                const double distance=std::hypot(x-start.worldX,z-start.worldZ);
                if(distance<170.0) {
                    result.outletWeight=std::max(
                        result.outletWeight,1.0-smoothstep(35.0,170.0,distance));
                }
                continue;
            }

            const int incoming=upstreamCount(start,seed);
            const double distance=segmentDistance(x,z,start,end);
            const double width=19.0+static_cast<double>(incoming)*15.0;
            const double channel=1.0-smoothstep(width,width+58.0,distance);
            if(channel>0.0&&distance<nearestDistance) {
                nearestDistance=distance;
                nearestAccumulation=static_cast<double>(incoming);
            }

            if(incoming==0) {
                const double sourceDistance=std::hypot(x-start.worldX,z-start.worldZ);
                nearestSource=std::max(nearestSource,
                    1.0-smoothstep(25.0,145.0,sourceDistance));
            }
        }
    }

    if(nearestDistance<std::numeric_limits<double>::max()) {
        const double accumulationFactor=std::clamp(
            0.48+nearestAccumulation*0.18,0.48,1.0);
        result.channelWeight=std::clamp(
            (1.0-smoothstep(19.0+nearestAccumulation*15.0,
                77.0+nearestAccumulation*15.0,nearestDistance))*
            accumulationFactor,0.0,1.0);
        result.watershedWeight=std::clamp(
            1.0-smoothstep(115.0,620.0,nearestDistance),0.0,1.0);
        result.bankWeight=std::clamp(
            smoothstep(45.0,105.0,nearestDistance)*
            (1.0-smoothstep(180.0,330.0,nearestDistance)),0.0,1.0);
    }
    result.sourceWeight=nearestSource;
    return result;
}

} // namespace racing::world
