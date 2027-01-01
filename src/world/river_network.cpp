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

    // The regional field is the shared macro-elevation potential used by
    // every river edge. A strictly lower neighbour defines each downstream
    // link, keeping the graph acyclic and deterministic.
    const double elevation=sampleFractalNoise2D(
        x*0.000055,z*0.000055,seed^0x6a09e667U,3);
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

            // A low node with a broad higher rim and an existing downhill
            // edge is a natural open-basin candidate. Its fill plane is
            // bounded by the lowest rim saddle; its outlet reuses this exact
            // directed river edge, so the water body and stream cannot gap.
            int higherNeighbours=0;
            double spillElevation=std::numeric_limits<double>::max();
            for(int oz=-1;oz<=1;++oz) {
                for(int ox=-1;ox<=1;++ox) {
                    if(ox==0&&oz==0)continue;
                    const Node& neighbour=nodes[index(dx+ox,dz+oz)];
                    if(neighbour.elevation>start.elevation+0.004) {
                        ++higherNeighbours;
                        spillElevation=std::min(
                            spillElevation,neighbour.elevation);
                    }
                }
            }
            if(higherNeighbours>=5&&
               spillElevation>start.elevation+0.025) {
                const auto basinHash=cellHash(
                    start.x,start.z,seed^0xb492b66fU);
                if(unitHash(basinHash^0x6c44198cU)>0.35)continue;
                const double radius=220.0+
                    unitHash(basinHash^0x2f6e2b1U)*80.0;
                const double centreDistance=std::hypot(
                    x-start.worldX,z-start.worldZ);
                const double directionX=end.worldX-start.worldX;
                const double directionZ=end.worldZ-start.worldZ;
                const double directionLength=std::max(
                    std::hypot(directionX,directionZ),1.0e-6);
                const double shoreX=start.worldX+
                    directionX/directionLength*radius*0.80;
                const double shoreZ=start.worldZ+
                    directionZ/directionLength*radius*0.80;
                const auto outletProjection=projectToSegment(
                    x,z,shoreX,shoreZ,end.worldX,end.worldZ);
                if(centreDistance<=radius*1.30||
                   outletProjection.distance<=64.0) {
                    const double moisture=sampleFractalNoise2D(
                        start.worldX*0.00049,start.worldZ*0.00049,
                        seed^0x68bc21ebU,3);
                    const double lakeClimate=smoothstep(-0.50,0.26,moisture);
                    if(lakeClimate>=0.30&&
                       biomeAtWorldPosition(start.worldX,start.worldZ,seed)!=
                           BiomeId::Mountain) {
                        const double normalizedRadius=centreDistance/radius;
                        const double basinWeight=1.0-smoothstep(
                            0.82,1.30,normalizedRadius);
                        const double lakeMask=lakeClimate*
                            (1.0-smoothstep(0.72,0.98,normalizedRadius));
                        const double depth=std::min(
                            spillElevation-start.elevation,0.085);
                        if(lakeMask>result.lakeMask) {
                            result.basinWeight=basinWeight;
                            result.lakeMask=lakeMask;
                            result.lakeRimWeight=
                                smoothstep(0.92,1.08,normalizedRadius)*
                                (1.0-smoothstep(1.08,1.28,normalizedRadius));
                            result.lakeFillLevel=start.elevation+depth;
                            result.lakeDepth=depth;
                            result.lakeFloorProfile=0.22+0.78*
                                (1.0-normalizedRadius*normalizedRadius);
                        }
                        const double outletWeight=1.0-smoothstep(
                            18.0,64.0,outletProjection.distance);
                        if(outletWeight>result.lakeOutletWeight) {
                            result.lakeOutletWeight=outletWeight;
                            result.lakeOutletProgress=outletProjection.amount;
                            result.lakeOutletFillLevel=start.elevation+depth;
                            result.lakeBankWeight=
                                smoothstep(42.0,95.0,outletProjection.distance)*
                                (1.0-smoothstep(170.0,290.0,
                                    outletProjection.distance));
                            result.lakeOutletElevation=end.elevation;
                        }
                    }
                }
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

} // namespace racing::world
