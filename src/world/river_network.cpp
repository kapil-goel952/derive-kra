#include "world/river_network.hpp"

#include "world/noise.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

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

    // Reuse the same coordinate warp and broad-to-local terrain layers as
    // sampleLandformAt. River and lake graph nodes therefore share one
    // deterministic elevation potential rather than routing on an unrelated
    // noise field.
    const double warpedX=x+sampleFractalNoise2D(
        x*0.00013,z*0.00013,seed^0x4f1bbcdcU,2)*520.0;
    const double warpedZ=z+sampleFractalNoise2D(
        x*0.00013+23.1,z*0.00013-17.4,seed^0x7f4a7c15U,2)*520.0;
    const double regional=sampleFractalNoise2D(
        warpedX*0.000055,warpedZ*0.000055,seed^0x6a09e667U,3);
    const double continental=sampleFractalNoise2D(
        warpedX*0.00016,warpedZ*0.00016,seed^0x243f6a88U,4);
    const double broadHills=sampleFractalNoise2D(
        warpedX*0.00053,warpedZ*0.00053,seed^0x85a308d3U,3);
    const double localHills=sampleFractalNoise2D(
        warpedX*0.00145,warpedZ*0.00145,seed^0x03707344U,2);
    const double fine=sampleFractalNoise2D(
        warpedX*0.0062,warpedZ*0.0062,seed^0xa54ff53aU,2);
    const double elevation=regional*0.92+continental*0.52+
        broadHills*0.34+localHills*0.14+fine*0.03;
    return {cellX,cellZ,x,z,elevation};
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
    // The coordinate warp bends the visible network, while graph node
    // positions remain absolute and shared across every terrain tile.
    const double warpX=sampleFractalNoise2D(
        worldX*0.00012,worldZ*0.00012,seed^0x1f83d9abU,2)*190.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.00012+13.7,worldZ*0.00012-21.4,
        seed^0x5be0cd19U,2)*190.0;
    const double x=worldX+warpX;
    const double z=worldZ+warpZ;
    const auto baseX=static_cast<std::int64_t>(std::floor(x/kCellSpacing));
    const auto baseZ=static_cast<std::int64_t>(std::floor(z/kCellSpacing));

    // Cache the 5x5 node neighbourhood once. The central 3x3 nodes own the
    // segments queried here; their complete 8-neighbour downhill choices and
    // immediate tributary counts are available without a global height map.
    std::array<Node,25> nodes{};
    const auto index=[](int dx,int dz) noexcept {
        return static_cast<std::size_t>((dz+2)*5+(dx+2));
    };
    for(int dz=-2;dz<=2;++dz) {
        for(int dx=-2;dx<=2;++dx) {
            nodes[index(dx,dz)]=makeNode(baseX+dx,baseZ+dz,seed);
        }
    }
    const auto downstream=[&](int dx,int dz) noexcept {
        Node lowest=nodes[index(dx,dz)];
        for(int oz=-1;oz<=1;++oz) {
            for(int ox=-1;ox<=1;++ox) {
                if(ox==0&&oz==0)continue;
                const Node& candidate=nodes[index(dx+ox,dz+oz)];
                if(candidate.elevation<lowest.elevation)lowest=candidate;
            }
        }
        return lowest;
    };

    ConnectedRiverSample result{};
    double nearestDistance=1.0e9;
    double nearestAccumulation=0.0;
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            const Node& start=nodes[index(dx,dz)];
            const Node end=downstream(dx,dz);
            int incoming=0;
            for(int oz=-1;oz<=1;++oz) {
                for(int ox=-1;ox<=1;++ox) {
                    if(ox==0&&oz==0)continue;
                    const int neighbourX=dx+ox;
                    const int neighbourZ=dz+oz;
                    if(neighbourX< -1||neighbourX>1||
                       neighbourZ< -1||neighbourZ>1)continue;
                    const Node neighbourTarget=downstream(neighbourX,neighbourZ);
                    if(neighbourTarget.x==start.x&&neighbourTarget.z==start.z)
                        ++incoming;
                }
            }

            if(end.x==start.x&&end.z==start.z) {
                const double distance=std::hypot(x-start.worldX,z-start.worldZ);
                result.outletWeight=std::max(
                    result.outletWeight,1.0-smoothstep(35.0,190.0,distance));
                continue;
            }

            const double distance=segmentDistance(x,z,start,end);
            if(distance<nearestDistance) {
                nearestDistance=distance;
                nearestAccumulation=static_cast<double>(incoming);
            }
            if(incoming==0&&dx==0&&dz==0) {
                const double sourceDistance=std::hypot(
                    x-start.worldX,z-start.worldZ);
                result.sourceWeight=std::max(result.sourceWeight,
                    1.0-smoothstep(25.0,155.0,sourceDistance));
            }
        }
    }

    if(nearestDistance<1.0e8) {
        const double width=19.0+nearestAccumulation*15.0;
        const double accumulationFactor=std::clamp(
            0.48+nearestAccumulation*0.18,0.48,1.0);
        result.channelWeight=std::clamp(
            (1.0-smoothstep(width,width+58.0,nearestDistance))*
            accumulationFactor,0.0,1.0);
        result.watershedWeight=std::clamp(
            1.0-smoothstep(115.0,620.0,nearestDistance),0.0,1.0);
        result.bankWeight=std::clamp(
            smoothstep(45.0,105.0,nearestDistance)*
            (1.0-smoothstep(180.0,330.0,nearestDistance)),0.0,1.0);
    }
    return result;
}

namespace {
struct SegmentProjection {
    double distance{};
    double amount{};
    double length{};
};

[[nodiscard]] SegmentProjection projectToSegment(
    double x,double z,double ax,double az,double bx,double bz
) noexcept {
    const double dx=bx-ax;
    const double dz=bz-az;
    const double lengthSquared=dx*dx+dz*dz;
    const double length=std::sqrt(lengthSquared);
    const double amount=lengthSquared>1.0e-9
        ?std::clamp(((x-ax)*dx+(z-az)*dz)/lengthSquared,0.0,1.0):0.0;
    return {std::hypot(x-(ax+dx*amount),z-(az+dz*amount)),amount,length};
}
} // namespace

LakeBasinSample sampleLakeBasinAt(
    double worldX,double worldZ,std::uint32_t seed
) noexcept {
    // Keep the basin lattice aligned with the river graph so the selected
    // outlet's final segment is an ordinary downstream river edge.
    const double warpX=sampleFractalNoise2D(
        worldX*0.00012,worldZ*0.00012,seed^0x1f83d9abU,2)*190.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.00012+13.7,worldZ*0.00012-21.4,
        seed^0x5be0cd19U,2)*190.0;
    const double x=worldX+warpX;
    const double z=worldZ+warpZ;
    const auto cellX=static_cast<std::int64_t>(std::floor(x/kCellSpacing));
    const auto cellZ=static_cast<std::int64_t>(std::floor(z/kCellSpacing));
    const Node centre=makeNode(cellX,cellZ,seed);
    const auto hash=cellHash(cellX,cellZ,seed^0xb492b66fU);
    const double radius=220.0+unitHash(hash^0x2f6e2b1U)*80.0;
    const double radialDistance=std::hypot(x-centre.worldX,z-centre.worldZ);
    if(radialDistance>radius*1.30)return {};

    // Only genuine local lows in moist, non-mountain regions become lakes.
    // The lowest viable neighbouring saddle defines the water fill elevation.
    const double moisture=sampleFractalNoise2D(
        centre.worldX*0.00049,centre.worldZ*0.00049,
        seed^0x68bc21ebU,3);
    const double climate=smoothstep(-0.50,0.26,moisture);
    if(climate<0.24||
       biomeAtWorldPosition(centre.worldX,centre.worldZ,seed)==BiomeId::Mountain)
        return {};

    double lowestNeighbour=std::numeric_limits<double>::max();
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            if(dx==0&&dz==0)continue;
            const Node neighbour=makeNode(cellX+dx,cellZ+dz,seed);
            if(neighbour.elevation<=centre.elevation+1.0e-6)return {};
            lowestNeighbour=std::min(lowestNeighbour,neighbour.elevation);
        }
    }

    Node spillNode{};
    Node outletNode{};
    double fillLevel=std::numeric_limits<double>::max();
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            if(dx==0&&dz==0)continue;
            const Node spill=makeNode(cellX+dx,cellZ+dz,seed);
            const Node outlet=makeNode(cellX+dx*2,cellZ+dz*2,seed);
            // The outlet must descend beyond the rim saddle. Prefer the
            // lowest available sill, which is the basin's deterministic fill
            // level and fixes the direction of its overflow channel.
            if(outlet.elevation>=spill.elevation-0.004)continue;
            if(spill.elevation<fillLevel) {
                fillLevel=spill.elevation;
                spillNode=spill;
                outletNode=outlet;
            }
        }
    }
    if(fillLevel==std::numeric_limits<double>::max())return {};

    // Continue from the outer outlet node along its lowest downstream edge.
    // This is the same edge selected by sampleConnectedRiverNetwork.
    Node downstream=outletNode;
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            if(dx==0&&dz==0)continue;
            const Node candidate=makeNode(
                outletNode.x+dx,outletNode.z+dz,seed);
            if(candidate.elevation<downstream.elevation)downstream=candidate;
        }
    }
    if(downstream.x==outletNode.x&&downstream.z==outletNode.z)return {};

    const double prominence=fillLevel-centre.elevation;
    if(prominence<0.012)return {};

    const double dx=spillNode.worldX-centre.worldX;
    const double dz=spillNode.worldZ-centre.worldZ;
    const double directionLength=std::max(std::hypot(dx,dz),1.0e-6);
    const double shoreX=centre.worldX+dx/directionLength*radius*0.80;
    const double shoreZ=centre.worldZ+dz/directionLength*radius*0.80;

    // The outlet is a three-segment route: basin shore to spill saddle,
    // saddle to lower outlet node, then onto that node's normal river edge.
    const auto first=projectToSegment(
        x,z,shoreX,shoreZ,spillNode.worldX,spillNode.worldZ);
    const auto second=projectToSegment(
        x,z,spillNode.worldX,spillNode.worldZ,outletNode.worldX,outletNode.worldZ);
    const auto third=projectToSegment(
        x,z,outletNode.worldX,outletNode.worldZ,
        downstream.worldX,downstream.worldZ);
    const double cumulativeSecond=first.length+second.length;
    const double totalLength=std::max(
        cumulativeSecond+third.length,1.0e-6);
    double outletDistance=first.distance;
    double outletProgress=first.amount*first.length/totalLength;
    if(second.distance<outletDistance) {
        outletDistance=second.distance;
        outletProgress=(first.length+second.amount*second.length)/totalLength;
    }
    if(third.distance<outletDistance) {
        outletDistance=third.distance;
        outletProgress=(cumulativeSecond+third.amount*third.length)/totalLength;
    }

    const double normalizedRadius=radialDistance/radius;
    const double basinWeight=1.0-smoothstep(0.82,1.30,normalizedRadius);
    const double lakeMask=climate*
        (1.0-smoothstep(0.72,0.98,normalizedRadius));
    const double rimWeight=smoothstep(0.92,1.08,normalizedRadius)*
        (1.0-smoothstep(1.08,1.28,normalizedRadius));
    const double outletWeight=1.0-smoothstep(18.0,64.0,outletDistance);
    const double bankWeight=smoothstep(42.0,95.0,outletDistance)*
        (1.0-smoothstep(170.0,290.0,outletDistance));
    const double depth=std::clamp(prominence*0.70,0.022,0.075);
    const double floorProfile=0.22+0.78*
        (1.0-normalizedRadius*normalizedRadius);

    return {
        basinWeight,lakeMask,rimWeight,fillLevel,depth,floorProfile,
        outletWeight,std::clamp(outletProgress,0.0,1.0),bankWeight,
        downstream.elevation
    };
}

} // namespace racing::world
