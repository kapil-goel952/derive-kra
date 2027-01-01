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

struct NodeCache {
    std::int64_t baseX{};
    std::int64_t baseZ{};
    std::uint32_t seed{};
    std::array<Node,81> nodes{};
    bool valid{};
};

[[nodiscard]] Node makeNode(
    std::int64_t cellX,std::int64_t cellZ,std::uint32_t seed
) noexcept {
    const auto hash=cellHash(cellX,cellZ,seed^0x7a31d92bU);
    const double jitterX=(unitHash(hash^0x243f6a88U)*2.0-1.0)*kNodeJitter;
    const double jitterZ=(unitHash(hash^0x85a308d3U)*2.0-1.0)*kNodeJitter;
    const double x=(static_cast<double>(cellX)+0.5+jitterX)*kCellSpacing;
    const double z=(static_cast<double>(cellZ)+0.5+jitterZ)*kCellSpacing;

    // This shared regional elevation potential feeds the terrain heightfield
    // and the drainage graph. Strictly descending links keep the graph acyclic.
    const double regional=sampleFractalNoise2D(
        x*0.000055,z*0.000055,seed^0x6a09e667U,3)*0.92;
    // Add the first, inexpensive octave of the same broad/local hill fields
    // used by the visible terrain. This helps drainage sinks and spill saddles
    // react to real local relief without evaluating a full terrain stack.
    const double broadHills=sampleGradientNoise2D(
        x*0.00053,z*0.00053,seed^0x85a308d3U)*0.34;
    const double localHills=sampleGradientNoise2D(
        x*0.00145,z*0.00145,seed^0x03707344U)*0.14;
    const double elevation=regional+broadHills+localHills;
    return {cellX,cellZ,x,z,elevation};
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
    // Shared absolute-coordinate warp bends the graph while preserving the
    // identity and exact endpoints of every seeded drainage node.
    const double warpX=sampleFractalNoise2D(
        worldX*0.00012,worldZ*0.00012,seed^0x1f83d9abU,2)*190.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.00012+13.7,worldZ*0.00012-21.4,
        seed^0x5be0cd19U,2)*190.0;
    const double x=worldX+warpX;
    const double z=worldZ+warpZ;
    const auto baseX=static_cast<std::int64_t>(std::floor(x/kCellSpacing));
    const auto baseZ=static_cast<std::int64_t>(std::floor(z/kCellSpacing));

    // Cache the 9x9 neighbourhood for this seed and grid cell. Terrain
    // backdrops request thousands of nearby samples; this thread-local cache
    // computes each absolute graph node only once per cell rather than once
    // per terrain vertex. It introduces no query-order dependence.
    thread_local NodeCache nodeCache{};
    if(!nodeCache.valid||nodeCache.baseX!=baseX||
       nodeCache.baseZ!=baseZ||nodeCache.seed!=seed) {
        const auto cacheIndex=[](int dx,int dz) noexcept {
            return static_cast<std::size_t>((dz+4)*9+(dx+4));
        };
        for(int dz=-4;dz<=4;++dz) {
            for(int dx=-4;dx<=4;++dx) {
                nodeCache.nodes[cacheIndex(dx,dz)]=
                    makeNode(baseX+dx,baseZ+dz,seed);
            }
        }
        nodeCache.baseX=baseX;
        nodeCache.baseZ=baseZ;
        nodeCache.seed=seed;
        nodeCache.valid=true;
    }
    const auto& nodes=nodeCache.nodes;
    const auto index=[](int dx,int dz) noexcept {
        return static_cast<std::size_t>((dz+4)*9+(dx+4));
    };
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
    double nearestRiverDistance=1.0e9;
    double nearestAccumulation=0.0;
    double lakeOutletChannel=0.0;
    double nearestLakeOutletDistance=1.0e9;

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

            if(end.x!=start.x||end.z!=start.z) {
                const auto river=projectToSegment(
                    x,z,start.worldX,start.worldZ,end.worldX,end.worldZ);
                if(river.distance<nearestRiverDistance) {
                    nearestRiverDistance=river.distance;
                    nearestAccumulation=static_cast<double>(incoming);
                }
                if(incoming==0&&dx==0&&dz==0) {
                    const double sourceDistance=std::hypot(
                        x-start.worldX,z-start.worldZ);
                    result.sourceWeight=std::max(result.sourceWeight,
                        1.0-smoothstep(25.0,155.0,sourceDistance));
                }
                continue;
            }

            // A graph sink is a genuine local depression: all eight adjacent
            // nodes are higher. Fill it only to the lowest viable rim saddle.
            Node spillNode{};
            Node outletNode{};
            double spillLevel=1.0e9;
            for(int spillZ=-1;spillZ<=1;++spillZ) {
                for(int spillX=-1;spillX<=1;++spillX) {
                    if(spillX==0&&spillZ==0)continue;
                    const Node& spill=nodes[index(dx+spillX,dz+spillZ)];
                    if(spill.elevation<=start.elevation+0.025)continue;

                    // Search just beyond the rim for a lower outlet node. It
                    // must also have its own lower neighbour so the outlet
                    // connects to the ordinary downhill river graph.
                    for(int outerZ=-2;outerZ<=2;++outerZ) {
                        for(int outerX=-2;outerX<=2;++outerX) {
                            if(std::max(std::abs(outerX),std::abs(outerZ))!=2)
                                continue;
                            if(std::max(std::abs(outerX-spillX),
                                        std::abs(outerZ-spillZ))>1)continue;
                            const int candidateX=dx+outerX;
                            const int candidateZ=dz+outerZ;
                            const Node& candidate=nodes[index(candidateX,candidateZ)];
                            if(candidate.elevation>=spill.elevation-0.008)continue;
                            Node next=candidate;
                            for(int nextZ=-1;nextZ<=1;++nextZ) {
                                for(int nextX=-1;nextX<=1;++nextX) {
                                    if(nextX==0&&nextZ==0)continue;
                                    const Node& neighbour=nodes[index(
                                        candidateX+nextX,candidateZ+nextZ)];
                                    if(neighbour.elevation<next.elevation)
                                        next=neighbour;
                                }
                            }
                            if(next.x==candidate.x&&next.z==candidate.z)continue;
                            const double candidateRadiusSquared=
                                static_cast<double>(outerX*outerX+outerZ*outerZ);
                            const double nextOffsetX=
                                static_cast<double>(next.x-start.x);
                            const double nextOffsetZ=
                                static_cast<double>(next.z-start.z);
                            if(nextOffsetX*nextOffsetX+
                               nextOffsetZ*nextOffsetZ<=candidateRadiusSquared)
                                continue;
                            if(spill.elevation<spillLevel) {
                                spillLevel=spill.elevation;
                                spillNode=spill;
                                outletNode=candidate;
                            }
                        }
                    }
                }
            }
            if(spillLevel>=1.0e8) {
                const double sinkDistance=std::hypot(
                    x-start.worldX,z-start.worldZ);
                result.outletWeight=std::max(result.outletWeight,
                    1.0-smoothstep(35.0,190.0,sinkDistance));
                continue;
            }

            const auto basinHash=cellHash(
                start.x,start.z,seed^0xb492b66fU);
            if(unitHash(basinHash^0x6c44198cU)>0.35)continue;
            const double moisture=sampleFractalNoise2D(
                start.worldX*0.00049,start.worldZ*0.00049,
                seed^0x68bc21ebU,3);
            const double climate=smoothstep(-0.50,0.26,moisture);
            if(climate<0.30||
               biomeAtWorldPosition(start.worldX,start.worldZ,seed)==BiomeId::Mountain)
                continue;

            const double radius=220.0+
                unitHash(basinHash^0x2f6e2b1U)*80.0;
            const double centreDistance=std::hypot(
                x-start.worldX,z-start.worldZ);
            const double normalizedRadius=centreDistance/radius;
            const double basinWeight=1.0-smoothstep(0.82,1.30,normalizedRadius);
            const double lakeMask=climate*
                (1.0-smoothstep(0.72,0.98,normalizedRadius));
            const double depth=std::min(spillLevel-start.elevation,0.085);

            if(lakeMask>result.lakeMask) {
                result.basinWeight=basinWeight;
                result.lakeMask=lakeMask;
                result.lakeRimWeight=smoothstep(0.92,1.08,normalizedRadius)*
                    (1.0-smoothstep(1.08,1.28,normalizedRadius));
                result.lakeFillLevel=spillLevel;
                result.lakeDepth=depth;
                result.lakeFloorProfile=0.22+0.78*
                    (1.0-normalizedRadius*normalizedRadius);
            }

            // The lake outlet starts near the shore, crosses the lowest spill
            // saddle, then descends to an outer graph node. That outer node has
            // a normal downhill edge of its own, joining the river network.
            const double directionX=spillNode.worldX-start.worldX;
            const double directionZ=spillNode.worldZ-start.worldZ;
            const double directionLength=std::max(
                std::hypot(directionX,directionZ),1.0e-6);
            const double shoreX=start.worldX+
                directionX/directionLength*radius*0.80;
            const double shoreZ=start.worldZ+
                directionZ/directionLength*radius*0.80;
            const auto first=projectToSegment(
                x,z,shoreX,shoreZ,spillNode.worldX,spillNode.worldZ);
            const auto second=projectToSegment(
                x,z,spillNode.worldX,spillNode.worldZ,
                outletNode.worldX,outletNode.worldZ);
            const double totalLength=std::max(first.length+second.length,1.0e-6);
            double outletDistance=first.distance;
            double outletProgress=first.amount*first.length/totalLength;
            if(second.distance<outletDistance) {
                outletDistance=second.distance;
                outletProgress=(first.length+
                    second.amount*second.length)/totalLength;
            }

            lakeOutletChannel=std::max(lakeOutletChannel,
                1.0-smoothstep(24.0,88.0,outletDistance));
            if(outletDistance<nearestLakeOutletDistance) {
                nearestLakeOutletDistance=outletDistance;
                result.lakeOutletWeight=1.0-smoothstep(
                    18.0,64.0,outletDistance);
                result.lakeOutletProgress=std::clamp(
                    outletProgress,0.0,1.0);
                result.lakeOutletFillLevel=spillLevel;
                result.lakeOutletElevation=outletNode.elevation;
                result.lakeBankWeight=smoothstep(42.0,95.0,outletDistance)*
                    (1.0-smoothstep(170.0,290.0,outletDistance));
            }
        }
    }

    if(nearestRiverDistance<1.0e8) {
        const double width=19.0+nearestAccumulation*15.0;
        const double accumulation=std::clamp(
            0.48+nearestAccumulation*0.18,0.48,1.0);
        result.channelWeight=std::clamp(
            (1.0-smoothstep(width,width+58.0,nearestRiverDistance))*
            accumulation,0.0,1.0);
        result.watershedWeight=std::clamp(
            1.0-smoothstep(115.0,620.0,nearestRiverDistance),0.0,1.0);
        result.bankWeight=std::clamp(
            smoothstep(45.0,105.0,nearestRiverDistance)*
            (1.0-smoothstep(180.0,330.0,nearestRiverDistance)),0.0,1.0);
    }
    result.channelWeight=std::max(result.channelWeight,lakeOutletChannel);
    result.watershedWeight=std::max(
        result.watershedWeight,result.basinWeight*0.60);
    result.bankWeight=std::max(result.bankWeight,result.lakeBankWeight);
    return result;
}

} // namespace racing::world
