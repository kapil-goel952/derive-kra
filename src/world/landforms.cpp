#include "world/landforms.hpp"

#include "world/noise.hpp"
#include "world/river_network.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>

namespace racing::world {
namespace {
[[nodiscard]] double smoothstep(double edge0,double edge1,double value) noexcept {
    const double t=std::clamp((value-edge0)/(edge1-edge0),0.0,1.0);
    return t*t*(3.0-2.0*t);
}
[[nodiscard]] double ridged(double value) noexcept {
    const double ridge=1.0-std::abs(value);
    return ridge*ridge;
}

[[nodiscard]] std::uint64_t mixHash(std::uint64_t value) noexcept {
    value+=0x9e3779b97f4a7c15ULL;
    value=(value^(value>>30U))*0xbf58476d1ce4e5b9ULL;
    value=(value^(value>>27U))*0x94d049bb133111ebULL;
    return value^(value>>31U);
}

[[nodiscard]] std::uint64_t ridgeCellHash(
    std::int64_t cellX,std::int64_t cellZ,std::uint32_t seed
) noexcept {
    const auto xHash=mixHash(
        static_cast<std::uint64_t>(cellX) ^
        (static_cast<std::uint64_t>(seed)<<1U));
    return mixHash(xHash ^ mixHash(
        static_cast<std::uint64_t>(cellZ)+0x632be59bd9b4e019ULL));
}

[[nodiscard]] double unitHash(std::uint64_t value) noexcept {
    return static_cast<double>(value>>11U)*
        (1.0/9007199254740992.0);
}

struct RidgeNetworkSample {
    double crest{};
    double foothills{};
    double valleyCorridor{};
    double passCorridor{};
};

struct RidgeSite {
    double x{};
    double z{};
};

[[nodiscard]] double pointSegmentDistanceSquared(
    double pointX,double pointZ,
    const RidgeSite& start,const RidgeSite& end
) noexcept {
    const double segmentX=end.x-start.x;
    const double segmentZ=end.z-start.z;
    const double lengthSquared=segmentX*segmentX+segmentZ*segmentZ;
    const double inverseLengthSquared=lengthSquared>1.0e-9
        ? 1.0/lengthSquared : 0.0;
    const double projection=std::clamp(
        ((pointX-start.x)*segmentX+(pointZ-start.z)*segmentZ)*
            inverseLengthSquared,
        0.0,1.0);
    const double deltaX=pointX-(start.x+segmentX*projection);
    const double deltaZ=pointZ-(start.z+segmentZ*projection);
    return deltaX*deltaX+deltaZ*deltaZ;
}

struct MesaFeatureSample {
    double cap{};
    double rim{};
    double bench{};
    double apron{};
    double topHeight{0.9};
};

// Compact deterministic mesa/butte features. A jittered lattice supplies
// isolated caprock sites; an inexpensive warped elliptical distance field
// gives each site a broad, nearly level top, a sharp escarpment, and a lower
// outer apron. The field is evaluated from absolute coordinates, so streamed
// terrain tiles always agree without storing feature instances.
[[nodiscard]] MesaFeatureSample sampleMesaFeatures(
    double worldX,double worldZ,std::uint32_t seed
) noexcept {
    constexpr double kCellSpacing=9800.0;
    constexpr double kNodeJitter=0.27;
    const double warpedX=worldX+
        sampleFractalNoise2D(
            worldX*0.00012,worldZ*0.00012,seed^0x428a2f98U,2)*185.0;
    const double warpedZ=worldZ+
        sampleFractalNoise2D(
            worldX*0.00012+17.1,worldZ*0.00012-29.4,
            seed^0x71374491U,2)*185.0;
    const double edgeWarp=sampleFractalNoise2D(
        warpedX*0.00067,warpedZ*0.00067,seed^0xb5c0fbcfU,2)*0.075;
    const auto baseX=static_cast<std::int64_t>(std::floor(warpedX/kCellSpacing));
    const auto baseZ=static_cast<std::int64_t>(std::floor(warpedZ/kCellSpacing));

    MesaFeatureSample result{};
    double strongestCap=-1.0;
    for(int dz=-1;dz<=1;++dz) {
        for(int dx=-1;dx<=1;++dx) {
            const auto cellX=baseX+dx;
            const auto cellZ=baseZ+dz;
            const auto hash=ridgeCellHash(cellX,cellZ,seed^0x3956c25bU);
            const double offsetX=
                (unitHash(hash^0x59f111f1U)*2.0-1.0)*kNodeJitter;
            const double offsetZ=
                (unitHash(hash^0x923f82a4U)*2.0-1.0)*kNodeJitter;
            const double centerX=
                (static_cast<double>(cellX)+0.5+offsetX)*kCellSpacing;
            const double centerZ=
                (static_cast<double>(cellZ)+0.5+offsetZ)*kCellSpacing;
            const double radiusX=2350.0+unitHash(hash^0xab1c5ed5U)*1250.0;
            const double radiusZ=radiusX*
                (0.72+unitHash(hash^0xd807aa98U)*0.46);
            const double deltaX=(warpedX-centerX)/radiusX;
            const double deltaZ=(warpedZ-centerZ)/radiusZ;
            const double distance=std::sqrt(deltaX*deltaX+deltaZ*deltaZ)*
                (1.0+edgeWarp);

            const double cap=1.0-smoothstep(0.68,0.80,distance);
            const double rim=smoothstep(0.70,0.77,distance)*
                (1.0-smoothstep(0.82,0.91,distance));
            const double bench=smoothstep(0.82,0.88,distance)*
                (1.0-smoothstep(0.93,1.02,distance));
            const double apron=1.0-smoothstep(0.90,1.28,distance);

            result.rim=std::max(result.rim,rim);
            result.bench=std::max(result.bench,bench);
            result.apron=std::max(result.apron,apron);
            if(cap>strongestCap) {
                strongestCap=cap;
                result.cap=cap;
                result.topHeight=0.84+
                    unitHash(hash^0x243185beU)*0.18;
            }
        }
    }
    return result;
}

// A seeded jittered Voronoi skeleton creates connected, branching ridge lines.
// The d2-d1 distance field is zero on cell boundaries and grows away from the
// crest network. Low-frequency domain warping bends the network into organic
// ranges while absolute cell hashing keeps samples stable across streamed tiles.
[[nodiscard]] RidgeNetworkSample sampleRidgeNetwork(
    double worldX,double worldZ,std::uint32_t seed
) noexcept {
    constexpr double kCellSpacing=6800.0;
    constexpr double kNodeJitter=0.34;

    const double warpX=sampleFractalNoise2D(
        worldX*0.000095,worldZ*0.000095,seed^0x510e527fU,2)*820.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.000095+31.7,worldZ*0.000095-19.3,
        seed^0x9b05688cU,2)*820.0;
    const double warpedX=worldX+warpX;
    const double warpedZ=worldZ+warpZ;
    const auto baseX=static_cast<std::int64_t>(std::floor(warpedX/kCellSpacing));
    const auto baseZ=static_cast<std::int64_t>(std::floor(warpedZ/kCellSpacing));

    // Cache a 5x5 block of seeded sites. The outer row/column provides
    // neighbour endpoints for the corridor links around the local 3x3 cells.
    std::array<RidgeSite,25> sites{};
    const auto siteIndex=[](int offsetX,int offsetZ) noexcept {
        return static_cast<std::size_t>((offsetZ+2)*5+(offsetX+2));
    };
    double nearest=std::numeric_limits<double>::max();
    double secondNearest=std::numeric_limits<double>::max();
    // Search two cells in every direction so the nearest pair cannot change
    // merely because the query crosses an integer lattice-cell boundary.
    for(int dz=-2;dz<=2;++dz) {
        for(int dx=-2;dx<=2;++dx) {
            const auto cellX=baseX+dx;
            const auto cellZ=baseZ+dz;
            const auto hash=ridgeCellHash(cellX,cellZ,seed^0x1f83d9abU);
            const double offsetX=(unitHash(hash^0xa54ff53aU)*2.0-1.0)*kNodeJitter;
            const double offsetZ=(unitHash(hash^0x3c6ef372U)*2.0-1.0)*kNodeJitter;
            const RidgeSite site{
                (static_cast<double>(cellX)+0.5+offsetX)*kCellSpacing,
                (static_cast<double>(cellZ)+0.5+offsetZ)*kCellSpacing
            };
            sites[siteIndex(dx,dz)]=site;
            const double deltaX=warpedX-site.x;
            const double deltaZ=warpedZ-site.z;
            const double distanceSquared=deltaX*deltaX+deltaZ*deltaZ;
            if(distanceSquared<nearest) {
                secondNearest=nearest;
                nearest=distanceSquared;
            } else if(distanceSquared<secondNearest) {
                secondNearest=distanceSquared;
            }
        }
    }

    const double nearestDistance=std::sqrt(nearest);
    const double secondDistance=std::sqrt(secondNearest);
    const double normalizedEdgeDistance=
        std::max(0.0,secondDistance-nearestDistance)/kCellSpacing;
    const double crest=1.0-smoothstep(0.012,0.105,normalizedEdgeDistance);
    const double foothills=1.0-smoothstep(0.085,0.44,normalizedEdgeDistance);

    // Connect neighbouring cell sites with a sparse, triangulated corridor
    // graph. The links cross the Voronoi ridge skeleton at natural saddle
    // points, creating traversable mountain passes between adjoining valleys.
    // Every cell owns only forward-facing links, so the graph is deterministic
    // and connected without storing a global graph or per-world tile state.
    static constexpr std::array<std::array<int,2>,4> kNeighbourLinks{{
        {{1,0}}, {{0,1}}, {{1,1}}, {{-1,1}}
    }};
    double nearestCorridorSquared=std::numeric_limits<double>::max();
    for(int cellZ=-1;cellZ<=1;++cellZ) {
        for(int cellX=-1;cellX<=1;++cellX) {
            const auto& start=sites[siteIndex(cellX,cellZ)];
            for(const auto& link:kNeighbourLinks) {
                const auto& end=sites[siteIndex(
                    cellX+link[0],cellZ+link[1])];
                nearestCorridorSquared=std::min(
                    nearestCorridorSquared,
                    pointSegmentDistanceSquared(warpedX,warpedZ,start,end));
            }
        }
    }

    const double corridorDistance=std::sqrt(nearestCorridorSquared);
    const double valleyCorridor=1.0-smoothstep(180.0,1120.0,corridorDistance);
    const double passCorridor=valleyCorridor*crest;
    return {crest,foothills,valleyCorridor,passCorridor};
}
}

LandformSample sampleLandformAt(
    double worldX,double worldZ,double amplitude,std::uint32_t seed
) noexcept {
    // Low-frequency domain warp prevents the large geographic regions from
    // looking like a regular grid while retaining absolute-coordinate seams.
    const double warpX=sampleFractalNoise2D(
        worldX*0.00013,worldZ*0.00013,seed^0x4f1bbcdcU,2)*520.0;
    const double warpZ=sampleFractalNoise2D(
        worldX*0.00013+23.1,worldZ*0.00013-17.4,seed^0x7f4a7c15U,2)*520.0;
    const double x=worldX+warpX;
    const double z=worldZ+warpZ;

    const BiomeId biome=biomeAtWorldPosition(worldX,worldZ,seed);
    // Regional elevation is deliberately much broader than the existing
    // hill fields. Its first octave spans roughly 18 km; the two higher
    // octaves soften transitions without turning the field into local noise.
    // Because it is sampled in absolute world coordinates, tile rebuilds and
    // the distant horizon share one continuous regional height envelope.
    const double regionalElevation=sampleFractalNoise2D(
        x*0.000055,z*0.000055,seed^0x6a09e667U,3);
    const double uplandWeight=smoothstep(0.05,0.52,regionalElevation);
    const double lowlandWeight=1.0-smoothstep(-0.52,-0.05,regionalElevation);

    const double continental=sampleFractalNoise2D(
        x*0.00016,z*0.00016,seed^0x243f6a88U,4);
    const double broadHills=sampleFractalNoise2D(
        x*0.00053,z*0.00053,seed^0x85a308d3U,3);
    const double localHills=sampleFractalNoise2D(
        x*0.00145,z*0.00145,seed^0x03707344U,2);
    const double fine=sampleFractalNoise2D(
        x*0.0062,z*0.0062,seed^0xa54ff53aU,2);

    // Mountain belts occupy broad regional zones. A separate elongated ridged
    // field creates connected spines instead of isolated conical hill peaks.
    const double mountainRegionNoise=sampleFractalNoise2D(
        x*0.00017,z*0.00017,seed^0x1f83d9abU,3);
    const double mountainBelt=smoothstep(-0.13,0.40,mountainRegionNoise);
    // Broad lowlands soften mountain coverage; uplands support larger
    // mountain masses. This modulation keeps mountain placement coherent
    // with the regional height field without making hard region borders.
    const double mountainRegion=mountainBelt*
        (0.78+uplandWeight*0.32)*(1.0-lowlandWeight*0.18);
    const RidgeNetworkSample ridgeNetwork=sampleRidgeNetwork(x,z,seed);
    const double ridgeDetailNoise=sampleFractalNoise2D(
        x*0.00076+z*0.00022,z*0.00029-x*0.00010,
        seed^0x5be0cd19U,4);
    const double ridgeDetail=ridged(ridgeDetailNoise);
    const double spineProfile=ridgeNetwork.crest*(0.80+ridgeDetail*0.20);
    const double ridgeWeight=std::clamp(
        mountainRegion*spineProfile,0.0,1.0);
    const double foothillWeight=std::clamp(
        mountainRegion*ridgeNetwork.foothills,0.0,1.0);
    const double mountainWeight=std::clamp(
        ridgeWeight*0.82+foothillWeight*0.18,0.0,1.0);

    // Broad shoulders carry most of the range's footprint; the sharper,
    // connected Voronoi crest network adds the high spine and local peaks.
    const double valleyCorridorWeight=std::clamp(
        mountainRegion*ridgeNetwork.valleyCorridor,0.0,1.0);
    const double mountainPassWeight=std::clamp(
        mountainRegion*ridgeNetwork.passCorridor,0.0,1.0);
    const double mountainMass=mountainRegion*
        (0.08+ridgeNetwork.foothills*0.46+
         spineProfile*(1.38+ridgeDetail*0.34))*
        (0.88+uplandWeight*0.24)*
        (1.0-mountainPassWeight*0.36);

    // Broad plateaus are formed from a thresholded low-frequency field.
    // A small higher-frequency warp roughens the escarpment outline while a
    // saturated interior mask suppresses ordinary hill detail on the cap.
    const double plateauNoise=sampleFractalNoise2D(
        x*0.00019,z*0.00019,seed^0x510e527fU,3);
    const double plateauEdgeNoise=sampleFractalNoise2D(
        x*0.00062,z*0.00062,seed^0x1f83d9abU,2);
    const double plateauField=plateauNoise+plateauEdgeNoise*0.085;
    const double plateauAvailability=1.0-mountainRegion*0.84;
    const double plateauWeight=std::clamp(
        smoothstep(0.29,0.43,plateauField)*plateauAvailability,0.0,1.0);
    const double plateauRimWeight=std::clamp(
        smoothstep(0.20,0.28,plateauField)*
        (1.0-smoothstep(0.40,0.48,plateauField))*
        plateauAvailability,0.0,1.0);
    const double plateauBenchWeight=std::clamp(
        smoothstep(0.14,0.21,plateauField)*
        (1.0-smoothstep(0.25,0.33,plateauField))*
        plateauAvailability,0.0,1.0);
    const double plateauLevel=0.82+regionalElevation*0.11+
        continental*0.035;

    // Isolated seeded caps create mesas and narrower buttes away from the
    // connected mountain belts. Their rim and bench masks remain separate so
    // later material/prop passes can distinguish caprock from talus slopes.
    const MesaFeatureSample mesaFeatures=sampleMesaFeatures(x,z,seed);
    const double mesaAvailability=1.0-mountainRegion*0.90;
    const double mesaWeight=std::clamp(
        mesaFeatures.cap*mesaAvailability,0.0,1.0);
    const double mesaRimWeight=std::clamp(
        mesaFeatures.rim*mesaAvailability,0.0,1.0);
    const double mesaBenchWeight=std::clamp(
        mesaFeatures.bench*mesaAvailability,0.0,1.0);

    // A broad warped drainage field creates winding valley corridors. The
    // narrower channel mask is re-used by the hydrology pass for river meshes.
    const double drainage=sampleFractalNoise2D(
        x*0.00043,z*0.00043,seed^0x9b05688cU,3);
    const double valleyCore=1.0-smoothstep(0.018,0.13,std::abs(drainage));
    const double valleyWide=1.0-smoothstep(0.075,0.34,std::abs(drainage));
    const double drainageValleyWeight=std::clamp(
        std::max(valleyCore*0.72,valleyWide*0.30)*
        (0.48+mountainRegion*0.52),0.0,1.0);
    // The connected corridor graph links low basins through mountain belts.
    // Keep the existing broad drainage field, but let the new path network
    // supply the continuous valley floor and its narrow pass intersections.
    const double valleyWeight=std::clamp(
        std::max(drainageValleyWeight,valleyCorridorWeight*0.78),0.0,1.0);

    const double moisture=sampleFractalNoise2D(
        worldX*0.00049,worldZ*0.00049,seed^0x68bc21ebU,3);
    const double riverClimate=smoothstep(-0.48,0.24,moisture);

    // River channels, basin candidates and lake outlets share one cached
    // local drainage graph. A basin outlet is the same downstream edge used
    // by the river mesh, so no separate spline or world-sized map is needed.
    const ConnectedRiverSample riverNetwork=
        sampleConnectedRiverNetwork(worldX,worldZ,seed);
    const double lakeBasinWeight=riverNetwork.basinWeight;
    const double lakeMask=riverNetwork.lakeMask;
    const double lakeOutletWeight=riverNetwork.lakeOutletWeight;
    const double watershedWeight=std::clamp(
        std::max(riverNetwork.watershedWeight,lakeBasinWeight*0.60)*
            (0.45+riverClimate*0.55),0.0,1.0);
    const double riverMask=std::clamp(
        std::max(riverNetwork.channelWeight*riverClimate,
                 riverNetwork.lakeOutletWeight),0.0,1.0);
    const double riverBankWeight=std::clamp(
        std::max(riverNetwork.bankWeight*riverClimate,
                 riverNetwork.lakeBankWeight),0.0,1.0);
    const double riverSourceWeight=riverNetwork.sourceWeight*riverClimate;
    const double riverOutletWeight=std::max(
        riverNetwork.outletWeight*riverClimate,riverNetwork.lakeOutletWeight);

    // A separately seeded, warped field creates long canyon systems. Its
    // narrow zero bands form the canyon floor; adjacent bands become steep
    // cliff walls. Absolute-coordinate noise keeps streamed tiles continuous
    // and avoids storing any canyon geometry.
    const double canyonNoise=sampleFractalNoise2D(
        x*0.00031+z*0.000075,z*0.00027-x*0.00011,
        seed^0x5a827999U,4);
    const double canyonWeight=std::clamp(
        (1.0-smoothstep(0.010,0.075,std::abs(canyonNoise)))*
        (0.42+mountainRegion*0.58),0.0,1.0);
    const double cliffWeight=std::clamp(
        smoothstep(0.070,0.105,std::abs(canyonNoise))*
        (1.0-smoothstep(0.135,0.205,std::abs(canyonNoise)))*
        (0.35+uplandWeight*0.30+mountainRegion*0.35),0.0,1.0);


    const double duneU=x*0.00155+z*0.00034;
    const double duneV=z*0.00072-x*0.00016;
    const double duneNoise=sampleFractalNoise2D(
        duneU,duneV,seed^0x3c6ef372U,3);
    const double duneShape=duneNoise*0.34+(1.0-std::abs(duneNoise))*0.25;

    const double naturalBaseShape=
        regionalElevation*0.92+continental*0.52+broadHills*0.34+
        localHills*0.14+fine*0.03+
        mountainMass+
        (biome==BiomeId::Desert?duneShape*0.70:0.0);
    // Blend broad plateau interiors toward a gently varying caprock level.
    // The narrow rim and lower bench bands produce stepped escarpments
    // without a discontinuous height jump or a per-frame erosion simulation.
    const double plateauShape=
        naturalBaseShape+
        (plateauLevel-naturalBaseShape)*(plateauWeight*0.84)+
        plateauRimWeight*0.035+plateauBenchWeight*0.045;
    // Mesa caps use a site-specific elevation and a sharper blend than broad
    // tablelands. A small apron/bench remains at the foot of each escarpment.
    const double baseShape=
        plateauShape+
        (mesaFeatures.topHeight-plateauShape)*(mesaWeight*0.90)+
        mesaRimWeight*0.018+mesaBenchWeight*0.060+
        mesaFeatures.apron*mesaAvailability*0.035;

    // Deepen the canyon channel while lifting its paired walls into a
    // pronounced escarpment. Both profiles are smooth, so no height seams
    // appear when terrain chunks are regenerated at different LODs.
    const double canyonShape=baseShape-canyonWeight*(0.30+uplandWeight*0.12+
        mountainRegion*0.18)+cliffWeight*0.19;

    const double valleyCarve=
        valleyWeight*(0.20+foothillWeight*0.30+uplandWeight*0.06)+
        valleyCorridorWeight*(0.06+mountainRegion*0.08)+
        mountainPassWeight*(0.18+ridgeWeight*0.12);
    const double riverCarve=riverMask*0.19;
    const double bankShoulder=riverBankWeight*0.018;
    const double preLakeShape=canyonShape-valleyCarve-riverCarve+bankShoulder;

    // A filled basin has one stable spill elevation across its water surface.
    // Carve a shallow bowl beneath that plane, then retain a subtle outer rim
    // so the shoreline reads as a contained landform rather than a noise mask.
    const double lakeFloorTarget=riverNetwork.lakeFillLevel-
        riverNetwork.lakeDepth*riverNetwork.lakeFloorProfile;
    const double lakeFloor=std::min(preLakeShape,lakeFloorTarget);
    const double basinShape=preLakeShape+
        (lakeFloor-preLakeShape)*lakeBasinWeight+
        riverNetwork.lakeRimWeight*0.018;

    // The graph's spill level is an approximate terrain potential. Local
    // landforms can sit above that potential, so explicitly keep the ground
    // below the flat lake plane anywhere the water mask is active. The cap
    // fades in before the shoreline is rendered; it cannot leave a submerged
    // water polygon or a sharp cut at the visible water boundary.
    const double lakeCarveCoverage=smoothstep(0.04,0.12,lakeMask);
    const double lakeLevelFloor=std::min(
        basinShape,riverNetwork.lakeFillLevel-0.003);
    double finalShape=std::lerp(
        basinShape,lakeLevelFloor,lakeCarveCoverage);

    // The overflow channel uses a separate downhill plane from the spill
    // saddle to the lower outlet node. Continue carving its bed beneath that
    // sloping surface so the outlet cannot disappear inside local terrain.
    const double outletCarveCoverage=smoothstep(0.04,0.12,lakeOutletWeight);
    const double outletTargetShape=std::lerp(
        riverNetwork.lakeOutletFillLevel,
        riverNetwork.lakeOutletElevation,
        riverNetwork.lakeOutletProgress)-0.003;
    const double outletFloor=std::min(finalShape,outletTargetShape);
    finalShape=std::lerp(finalShape,outletFloor,outletCarveCoverage);
    const double height=finalShape*amplitude;

    // Lake interiors use a single basin fill elevation. Along the spill path,
    // water descends toward the lower outlet node before joining the river.
    const double riverWaterSurface=height+amplitude*riverMask*0.035;
    const double lakeFillHeight=riverNetwork.lakeFillLevel*amplitude;
    const double outletFillHeight=
        riverNetwork.lakeOutletFillLevel*amplitude;
    const double outletEndHeight=
        riverNetwork.lakeOutletElevation*amplitude;
    double waterSurface=lakeMask>0.01?lakeFillHeight:riverWaterSurface;
    const double outletWaterSurface=std::lerp(
        outletFillHeight,outletEndHeight,
        riverNetwork.lakeOutletProgress);
    waterSurface=std::lerp(
        waterSurface,outletWaterSurface,lakeOutletWeight);

    // A final geometric clearance check protects the water mesh at the
    // transition between the lake plane, outlet ramp and downstream channel.
    if(std::max(riverMask,lakeMask)>0.12) {
        waterSurface=std::max(waterSurface,height+amplitude*0.001);
    }

    LandformKind kind=LandformKind::Plains;
    if(mountainPassWeight>0.46)kind=LandformKind::MountainPass;
    else if(lakeMask>0.52)kind=LandformKind::Basin;
    else if(valleyCorridorWeight>0.42||valleyWeight>0.55)
        kind=LandformKind::Valley;
    else if(canyonWeight>0.52)kind=LandformKind::Canyon;
    else if(cliffWeight>0.48)kind=LandformKind::Cliff;
    else if(mountainWeight>0.30)kind=LandformKind::MountainRange;
    else if(mesaWeight>0.58)kind=LandformKind::Mesa;
    else if(plateauWeight>0.58)kind=LandformKind::Plateau;
    else if(biome==BiomeId::Desert)kind=LandformKind::Dunes;
    else if(std::abs(broadHills)>0.18||std::abs(localHills)>0.20)
        kind=LandformKind::RollingHills;

    return {
        height,regionalElevation,uplandWeight,lowlandWeight,waterSurface,
        mountainWeight,ridgeWeight,foothillWeight,valleyCorridorWeight,
        mountainPassWeight,valleyWeight,plateauWeight,plateauRimWeight,
        mesaWeight,mesaRimWeight,mesaBenchWeight,
        canyonWeight,cliffWeight,watershedWeight,riverBankWeight,
        riverSourceWeight,riverOutletWeight,riverMask,lakeBasinWeight,
        lakeMask,riverNetwork.lakeRimWeight,lakeOutletWeight,lakeFillHeight,
        outletFillHeight,riverNetwork.lakeOutletElevation*amplitude,biome,kind
    };
}

} // namespace racing::world
