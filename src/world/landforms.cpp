#include "world/landforms.hpp"

#include "world/noise.hpp"

#include <algorithm>
#include <cmath>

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
    const double ridgeNoise=sampleFractalNoise2D(
        x*0.00076+z*0.00022,z*0.00029-x*0.00010,
        seed^0x5be0cd19U,4);
    const double ridgeStrength=ridged(ridgeNoise);
    const double mountainWeight=mountainRegion*
        smoothstep(0.16,0.52,ridgeStrength);
    const double mountainMass=mountainRegion*
        (0.24+ridgeStrength*2.45)*(0.88+uplandWeight*0.24);

    // Flat-topped highlands with a relatively narrow erosion boundary read as
    // plateaus and mesas. They are suppressed where major mountain belts form.
    const double plateauNoise=sampleFractalNoise2D(
        x*0.00019,z*0.00019,seed^0x510e527fU,3);
    const double plateauWeight=smoothstep(0.25,0.43,plateauNoise)*
        (1.0-mountainRegion*0.78);
    const double plateauTop=0.86+regionalElevation*0.13+
        continental*0.045+localHills*0.025;

    // A broad warped drainage field creates winding valley corridors. The
    // narrower channel mask is re-used by the hydrology pass for river meshes.
    const double drainage=sampleFractalNoise2D(
        x*0.00043,z*0.00043,seed^0x9b05688cU,3);
    const double valleyCore=1.0-smoothstep(0.018,0.13,std::abs(drainage));
    const double valleyWide=1.0-smoothstep(0.075,0.34,std::abs(drainage));
    const double valleyWeight=std::clamp(
        std::max(valleyCore*0.72,valleyWide*0.30)*
        (0.48+mountainRegion*0.52),0.0,1.0);

    const double moisture=sampleFractalNoise2D(
        worldX*0.00049,worldZ*0.00049,seed^0x68bc21ebU,3);
    const double riverClimate=smoothstep(-0.48,0.24,moisture);
    const double riverMask=std::clamp(
        (1.0-smoothstep(0.007,0.042,std::abs(drainage)))*
        riverClimate*(0.30+valleyWeight*0.70),0.0,1.0);

    // Lakes occupy broad, lowland basins. A water surface remains above the
    // carved basin floor so later rendering can draw water without inventing
    // a second, disconnected terrain height calculation.
    const double lakeNoise=sampleFractalNoise2D(
        x*0.00021,z*0.00021,seed^0xcbbb9d5dU,3);
    const double lakeClimate=smoothstep(-0.50,0.26,moisture);
    const double lakeMask=std::clamp(
        smoothstep(0.56,0.78,lakeNoise)*
        (1.0-mountainRegion*0.72)*lakeClimate,0.0,1.0);

    const double duneU=x*0.00155+z*0.00034;
    const double duneV=z*0.00072-x*0.00016;
    const double duneNoise=sampleFractalNoise2D(
        duneU,duneV,seed^0x3c6ef372U,3);
    const double duneShape=duneNoise*0.34+(1.0-std::abs(duneNoise))*0.25;

    const double baseShape=
        regionalElevation*0.92+continental*0.52+broadHills*0.34+
        localHills*0.14+fine*0.03+
        mountainMass+plateauWeight*plateauTop+
        (biome==BiomeId::Desert?duneShape*0.70:0.0);

    const double valleyCarve=valleyWeight*
        (0.20+mountainRegion*0.46+uplandWeight*0.06);
    const double riverCarve=riverMask*0.16;
    const double lakeCarve=lakeMask*0.24;
    const double baseHeight=baseShape*amplitude;
    const double height=(baseShape-valleyCarve-riverCarve-lakeCarve)*amplitude;
    const double waterSurface=baseHeight-
        amplitude*(lakeMask>riverMask?0.105:0.065);

    LandformKind kind=LandformKind::Plains;
    if(lakeMask>0.52)kind=LandformKind::Basin;
    else if(mountainWeight>0.30)kind=LandformKind::MountainRange;
    else if(plateauWeight>0.58)kind=LandformKind::Plateau;
    else if(valleyWeight>0.48)kind=LandformKind::Valley;
    else if(biome==BiomeId::Desert)kind=LandformKind::Dunes;
    else if(std::abs(broadHills)>0.18||std::abs(localHills)>0.20)
        kind=LandformKind::RollingHills;

    return {
        height,regionalElevation,uplandWeight,lowlandWeight,waterSurface,
        mountainWeight,valleyWeight,plateauWeight,riverMask,lakeMask,biome,kind
    };
}

} // namespace racing::world
