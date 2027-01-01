#include "render/terrain_backdrop.hpp"

#include "world/terrain.hpp"
#include "world/biomes.hpp"
#include "world/noise.hpp"
#include "world/landforms.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <tuple>
#include <vector>

namespace racing::render {
namespace {
constexpr int kNearGridSegments = 64;
constexpr double kNearRadius = 144.0;
constexpr double kMidRadius = 450.0;
constexpr double kFarRadius = 900.0;
constexpr double kHorizonRadius = 4200.0;
constexpr double kAtmosphereStart = 2350.0;
constexpr double kAtmosphereEnd = 4200.0;
constexpr int kMidRingRadialSegments = 18;
constexpr int kFarRingRadialSegments = 16;
constexpr int kHorizonRingRadialSegments = 12;
constexpr double kRecenterDistance = 44.0;
constexpr double kAmplitudeThreshold = 0.8;

struct WaterClipVertex {
    glm::vec3 position{};
    glm::vec3 bankPosition{};
    glm::vec2 uv{};
    glm::vec3 color{};
    glm::vec3 bankColor{};
    float mask{};
    float bankMask{};
    float riverFlow{};
};

struct TerrainVertexSample {
    world::SurfaceVertex terrain{};
    WaterClipVertex water{};
    world::BiomeId biome{world::BiomeId::Desert};
    float atmosphereFade{};
    glm::vec3 atmosphereColor{};
};

[[nodiscard]] bool waterVertexLess(
    const WaterClipVertex& a, const WaterClipVertex& b
) noexcept {
    return std::tie(a.position.x, a.position.y, a.position.z, a.mask) <
           std::tie(b.position.x, b.position.y, b.position.z, b.mask);
}

// Always interpolate a shared water edge in the same endpoint order. Adjacent
// LOD patches traverse their common edge in opposite directions; canonical
// ordering prevents tiny floating-point differences from opening water seams.
[[nodiscard]] WaterClipVertex interpolateWaterVertex(
    const WaterClipVertex& a, const WaterClipVertex& b, float threshold
) {
    const WaterClipVertex* first = &a;
    const WaterClipVertex* second = &b;
    if (waterVertexLess(b, a)) std::swap(first, second);

    const float denominator = second->mask - first->mask;
    const float t = std::abs(denominator) > 1.0e-7F
        ? std::clamp((threshold - first->mask) / denominator, 0.0F, 1.0F)
        : 0.5F;
    return {
        first->position + (second->position - first->position) * t,
        first->bankPosition + (second->bankPosition - first->bankPosition) * t,
        first->uv + (second->uv - first->uv) * t,
        first->color + (second->color - first->color) * t,
        first->bankColor + (second->bankColor - first->bankColor) * t,
        first->mask + (second->mask - first->mask) * t,
        first->bankMask + (second->bankMask - first->bankMask) * t,
        first->riverFlow + (second->riverFlow - first->riverFlow) * t
    };
}

[[nodiscard]] double normalizedGridCoordinate(int index, int segments) noexcept {
    return (static_cast<double>(index) / static_cast<double>(segments)) * 2.0 - 1.0;
}

[[nodiscard]] double smoothStep(double edge0, double edge1, double value) noexcept {
    const double t = std::clamp((value - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

void appendWaterTriangle(
    world::CpuMesh& mesh, const std::array<WaterClipVertex, 3>& triangle
) {
    constexpr float kWaterThreshold = 0.46F;
    std::array<WaterClipVertex, 6> input{}, output{};
    std::copy(triangle.begin(), triangle.end(), input.begin());
    const std::size_t inputCount = triangle.size();

    // Clip the triangle to the continuous river/lake mask. This produces
    // irregular shorelines instead of drawing square water patches per cell.
    std::size_t outputCount = 0U;
    for (std::size_t i = 0; i < inputCount; ++i) {
        const auto& current = input[i];
        const auto& previous = input[(i + inputCount - 1U) % inputCount];
        const bool currentInside = current.mask >= kWaterThreshold;
        const bool previousInside = previous.mask >= kWaterThreshold;
        if (currentInside != previousInside) {
            output[outputCount++] = interpolateWaterVertex(
                previous, current, kWaterThreshold);
        }
        if (currentInside) output[outputCount++] = current;
    }
    if (outputCount < 3U) return;

    for (std::size_t i = 1U; i + 1U < outputCount; ++i) {
        const auto base = static_cast<std::uint32_t>(mesh.vertices.size());
        const std::array<WaterClipVertex, 3> face{{output[0], output[i], output[i + 1U]}};
        for (const auto& vertex : face) {
            mesh.vertices.push_back({
                vertex.position, {0.0F, 1.0F, 0.0F}, vertex.uv, vertex.color
            });
        }
        mesh.indices.insert(mesh.indices.end(), {base, base + 1U, base + 2U});
    }
}

void appendBankTriangle(
    world::CpuMesh& mesh, const std::array<WaterClipVertex, 3>& triangle
) {
    constexpr float kBankThreshold = 0.42F;
    std::array<WaterClipVertex, 6> input{}, output{};
    std::copy(triangle.begin(), triangle.end(), input.begin());
    const std::size_t inputCount = triangle.size();
    std::size_t outputCount = 0U;

    // Wet banks and lake rims are clipped independently from the water plane.
    // This leaves a continuous, irregular shoreline even when the water mask
    // itself is too narrow to occupy an entire terrain grid cell.
    for (std::size_t i = 0; i < inputCount; ++i) {
        const auto& current = input[i];
        const auto& previous = input[(i + inputCount - 1U) % inputCount];
        const bool currentInside = current.bankMask >= kBankThreshold;
        const bool previousInside = previous.bankMask >= kBankThreshold;
        if (currentInside != previousInside) {
            const auto* first = &previous;
            const auto* second = &current;
            if (waterVertexLess(current, previous)) std::swap(first, second);
            const float denominator = second->bankMask - first->bankMask;
            const float t = std::abs(denominator) > 1.0e-7F
                ? std::clamp((kBankThreshold - first->bankMask) / denominator, 0.0F, 1.0F)
                : 0.5F;
            output[outputCount++] = {
                first->position + (second->position - first->position) * t,
                first->bankPosition + (second->bankPosition - first->bankPosition) * t,
                first->uv + (second->uv - first->uv) * t,
                first->color + (second->color - first->color) * t,
                first->bankColor + (second->bankColor - first->bankColor) * t,
                first->mask + (second->mask - first->mask) * t,
                first->bankMask + (second->bankMask - first->bankMask) * t,
                first->riverFlow + (second->riverFlow - first->riverFlow) * t
            };
        }
        if (currentInside) output[outputCount++] = current;
    }
    if (outputCount < 3U) return;

    for (std::size_t i = 1U; i + 1U < outputCount; ++i) {
        const std::array<WaterClipVertex, 3> face{{output[0], output[i], output[i + 1U]}};
        const glm::vec3 a=face[0].bankPosition;
        const glm::vec3 b=face[1].bankPosition;
        const glm::vec3 d=face[2].bankPosition;
        glm::vec3 normal=glm::cross(b-a,d-a);
        const float lengthSquared=glm::dot(normal,normal);
        normal=lengthSquared>1.0e-10F
            ?normal*(1.0F/std::sqrt(lengthSquared)):glm::vec3(0.0F,1.0F,0.0F);
        if(normal.y<0.0F)normal=-normal;
        const auto base=static_cast<std::uint32_t>(mesh.vertices.size());
        for(const auto& vertex:face) {
            mesh.vertices.push_back({
                vertex.bankPosition,normal,vertex.uv,vertex.bankColor
            });
        }
        mesh.indices.insert(mesh.indices.end(),{base,base+1U,base+2U});
    }
}

[[nodiscard]] glm::vec3 wetBankColor(world::BiomeId biome) {
    switch(biome) {
        case world::BiomeId::Desert: return {0.39F,0.31F,0.21F};
        case world::BiomeId::Snow: return {0.50F,0.60F,0.64F};
        case world::BiomeId::Forest: return {0.13F,0.24F,0.18F};
        case world::BiomeId::Grassland: return {0.29F,0.34F,0.20F};
        case world::BiomeId::Mountain: return {0.30F,0.31F,0.29F};
    }
    return {0.27F,0.30F,0.24F};
}

void appendEffectQuad(
    world::CpuMesh& mesh,const std::array<glm::vec3,4>& points,
    const glm::vec3& color,bool doubleSided
) {
    glm::vec3 normal=glm::cross(points[1]-points[0],points[2]-points[0]);
    const float lengthSquared=glm::dot(normal,normal);
    normal=lengthSquared>1.0e-10F
        ?normal*(1.0F/std::sqrt(lengthSquared)):glm::vec3(0.0F,1.0F,0.0F);
    const auto base=static_cast<std::uint32_t>(mesh.vertices.size());
    constexpr std::array<glm::vec2,4> uvs{{
        {0.0F,0.0F},{1.0F,0.0F},{1.0F,1.0F},{0.0F,1.0F}
    }};
    for(std::size_t i=0;i<points.size();++i)
        mesh.vertices.push_back({points[i],normal,uvs[i],color});
    mesh.indices.insert(mesh.indices.end(),{
        base,base+1U,base+2U,base,base+2U,base+3U
    });
    if(doubleSided) {
        mesh.indices.insert(mesh.indices.end(),{
            base+2U,base+1U,base,base+3U,base+2U,base
        });
    }
}

void appendWaterFlowEffects(
    world::CpuMesh& rapidsMesh,world::CpuMesh& waterfallsMesh,
    const std::array<WaterClipVertex,4>& corners
) {
    const double flowWeight=(
        static_cast<double>(corners[0].riverFlow)+
        static_cast<double>(corners[1].riverFlow)+
        static_cast<double>(corners[2].riverFlow)+
        static_cast<double>(corners[3].riverFlow))*0.25;
    if(flowWeight<0.50)return;

    // Estimate the water-plane gradient over the actual warped grid cell. The
    // local downhill direction determines foam streaks and the orientation of
    // any steep-drop curtain; lake interiors remain calm because their water
    // plane is level and they carry no river-flow mask.
    const glm::dvec2 p00(corners[0].position.x,corners[0].position.z);
    const glm::dvec2 p10(corners[1].position.x,corners[1].position.z);
    const glm::dvec2 p01(corners[2].position.x,corners[2].position.z);
    const glm::dvec2 p11(corners[3].position.x,corners[3].position.z);
    const glm::dvec2 uAxis=((p10-p00)+(p11-p01))*0.5;
    const glm::dvec2 vAxis=((p01-p00)+(p11-p10))*0.5;
    const double du=((corners[1].position.y-corners[0].position.y)+
                     (corners[3].position.y-corners[2].position.y))*0.5;
    const double dv=((corners[2].position.y-corners[0].position.y)+
                     (corners[3].position.y-corners[1].position.y))*0.5;
    const double determinant=uAxis.x*vAxis.y-uAxis.y*vAxis.x;
    if(std::abs(determinant)<1.0e-5)return;
    const double gradientX=(du*vAxis.y-uAxis.y*dv)/determinant;
    const double gradientZ=(uAxis.x*dv-du*vAxis.x)/determinant;
    const double slope=std::hypot(gradientX,gradientZ);
    if(slope<0.09)return;

    const double flowLength=std::max(
        1.0,(std::hypot(uAxis.x,uAxis.y)+std::hypot(vAxis.x,vAxis.y))*0.5);
    const glm::dvec2 flow(-gradientX/slope,-gradientZ/slope);
    const glm::dvec2 across(flow.y,-flow.x);
    const glm::dvec2 center=(p00+p10+p01+p11)*0.25;
    const double waterY=(
        static_cast<double>(corners[0].position.y)+
        static_cast<double>(corners[1].position.y)+
        static_cast<double>(corners[2].position.y)+
        static_cast<double>(corners[3].position.y))*0.25;
    const float foam=static_cast<float>(
        std::clamp((slope-0.09)/0.20,0.0,1.0)*flowWeight);
    const glm::vec3 foamColor=glm::mix(
        glm::vec3(0.50F,0.74F,0.80F),
        glm::vec3(0.86F,0.95F,0.96F),foam);

    const double streakLength=std::clamp(flowLength*1.20,2.2,15.0);
    const double streakWidth=std::clamp(flowLength*0.55,1.0,7.0);
    const glm::dvec2 along=flow*(streakLength*0.5);
    const glm::dvec2 side=across*(streakWidth*0.5);
    const float foamY=static_cast<float>(waterY+0.045);
    const auto foamPoint=[&](const glm::dvec2& point) {
        return glm::vec3(static_cast<float>(point.x),foamY,
                         static_cast<float>(point.y));
    };
    appendEffectQuad(rapidsMesh,{{
        foamPoint(center-along-side),foamPoint(center+along-side),
        foamPoint(center+along+side),foamPoint(center-along+side)
    }},foamColor,false);

    // Only pronounced downhill drops receive a vertical low-poly water sheet.
    // It spans the channel across-flow and is double-sided for the fixed
    // back-face-culling renderer. Moderate slopes get foam alone.
    if(slope<0.50)return;
    const double drop=std::clamp(slope*flowLength*0.72,0.35,3.2);
    const double fallWidth=std::clamp(flowLength*1.5,4.0,17.0);
    const glm::dvec2 halfSide=across*(fallWidth*0.5);
    const float top=static_cast<float>(waterY+drop*0.48);
    const float bottom=static_cast<float>(waterY-drop*0.52);
    const glm::vec3 leftTop(
        static_cast<float>(center.x-halfSide.x),top,
        static_cast<float>(center.y-halfSide.y));
    const glm::vec3 rightTop(
        static_cast<float>(center.x+halfSide.x),top,
        static_cast<float>(center.y+halfSide.y));
    const glm::vec3 rightBottom(
        static_cast<float>(center.x+halfSide.x),bottom,
        static_cast<float>(center.y+halfSide.y));
    const glm::vec3 leftBottom(
        static_cast<float>(center.x-halfSide.x),bottom,
        static_cast<float>(center.y-halfSide.y));
    appendEffectQuad(waterfallsMesh,{{
        leftTop,rightTop,rightBottom,leftBottom
    }},{0.43F,0.72F,0.83F},true);
}


[[nodiscard]] glm::vec3 waterColor(world::BiomeId biome) {
    switch (biome) {
        case world::BiomeId::Desert: return {0.10F, 0.37F, 0.43F};
        case world::BiomeId::Snow: return {0.32F, 0.57F, 0.69F};
        case world::BiomeId::Forest: return {0.08F, 0.29F, 0.31F};
        case world::BiomeId::Grassland: return {0.15F, 0.37F, 0.35F};
        case world::BiomeId::Mountain: return {0.13F, 0.34F, 0.42F};
    }
    return {0.10F, 0.32F, 0.38F};
}

[[nodiscard]] TerrainVertexSample sampleTerrainVertex(
    double worldX, double worldZ, double amplitude, std::uint32_t worldSeed,
    const world::TrackWorld& track, double centerX, double centerZ,
    world::BiomeId atmosphereBiome
) {
    world::TrackProjection projection{};
    const bool hasProjection = track.projectPosition(worldX, worldZ, projection);
    const auto landform = world::sampleLandformAt(worldX, worldZ, amplitude, worldSeed);
    const double distanceFromCenter = std::hypot(worldX - centerX, worldZ - centerZ);
    const float atmosphereFade = static_cast<float>(
        smoothStep(kAtmosphereStart, kAtmosphereEnd, distanceFromCenter));
    const glm::vec3 atmosphereColor =
        world::biomeDefinition(atmosphereBiome).palette.skyBottom;
    const double height = world::terrainSurfaceHeightAt(
        landform, hasProjection ? &projection : nullptr);

    float waterMask = static_cast<float>(std::max(landform.riverMask, landform.lakeMask));
    const float riverFlow = static_cast<float>(landform.riverMask);
    // riverBankWeight is a broad riparian influence field (hundreds of metres),
    // not the shoreline itself. Turning it directly into geometry filled huge
    // belts of terrain with duplicate bank triangles. Build a narrow band at
    // the actual river-channel edge instead; lake rims already have their own
    // compact shoreline mask.
    const float riverShoreWeight = static_cast<float>(
        smoothStep(0.20,0.46,landform.riverMask) *
        (1.0-smoothStep(0.46,0.70,landform.riverMask)));
    float bankMask = std::max(
        riverShoreWeight,static_cast<float>(landform.lakeRimWeight));
    // Do not draw water or wet banks over the current road corridor. Crossings
    // remain reserved for the later road/bridge integration pass.
    if (hasProjection &&
        std::abs(projection.lateralOffset) <= projection.roadHalfWidth + 14.0) {
        waterMask = 0.0F;
        bankMask = 0.0F;
        riverFlow = 0.0F;
    }

    const float u = static_cast<float>(worldX / world::kTerrainNoiseWorldRepeat);
    const float v = static_cast<float>(worldZ / world::kTerrainNoiseWorldRepeat);
    const auto& palette = world::biomeDefinition(landform.biome).palette;
    const glm::vec3 groundPosition(
        static_cast<float>(worldX),static_cast<float>(height+0.018),
        static_cast<float>(worldZ));

    return {
        {
            {static_cast<float>(worldX), static_cast<float>(height), static_cast<float>(worldZ)},
            {0.0F, 1.0F, 0.0F},
            {u, v},
            palette.nearTerrain
        },
        {
            {static_cast<float>(worldX), static_cast<float>(landform.waterSurfaceHeight),
             static_cast<float>(worldZ)},
            groundPosition,
            {u, v},
            waterColor(landform.biome),
            wetBankColor(landform.biome),
            waterMask,
            bankMask,
            riverFlow
        },
        landform.biome,
        atmosphereFade,
        atmosphereColor
    };
}

void appendTerrainTriangle(
    world::CpuMesh& mesh, const std::array<TerrainVertexSample, 3>& triangle
) {
    const glm::vec3& a = triangle[0].terrain.position;
    const glm::vec3& b = triangle[1].terrain.position;
    const glm::vec3& c = triangle[2].terrain.position;
    glm::vec3 faceNormal = glm::cross(b - a, c - a);
    const float normalLengthSquared = glm::dot(faceNormal, faceNormal);
    if (normalLengthSquared > 1.0e-10F) {
        faceNormal *= 1.0F / std::sqrt(normalLengthSquared);
    } else {
        faceNormal = {0.0F, 1.0F, 0.0F};
    }
    if (faceNormal.y < 0.0F) faceNormal = -faceNormal;

    // Flat-shaded triangles keep the deliberately low-poly look. The face
    // slope also shifts steep ground toward the biome's exposed-rock palette.
    const float slopeMagnitude = std::sqrt(
        faceNormal.x * faceNormal.x + faceNormal.z * faceNormal.z
    ) / std::max(std::abs(faceNormal.y), 0.05F);
    const float exposedRock = std::clamp((slopeMagnitude - 0.24F) * 0.85F, 0.0F, 0.58F);

    const auto base = static_cast<std::uint32_t>(mesh.vertices.size());
    for (const auto& sample : triangle) {
        auto vertex = sample.terrain;
        vertex.normal = faceNormal;
        const auto& palette = world::biomeDefinition(sample.biome).palette;
        const glm::vec3 surfaceColor = glm::mix(
            palette.nearTerrain, palette.farTerrain, exposedRock);
        // Bake biome-coloured atmospheric fade into the distant vertices.
        // This remains compatible with the desktop OpenGL 3.1 renderer.
        vertex.color = glm::mix(surfaceColor, sample.atmosphereColor, sample.atmosphereFade);
        mesh.vertices.push_back(vertex);
    }
    mesh.indices.insert(mesh.indices.end(), {base, base + 1U, base + 2U});
}

template <typename CoordinateAt>
void appendTerrainGrid(
    world::CpuMesh& terrainMesh, world::CpuMesh& waterMesh,
    world::CpuMesh& bankMesh, world::CpuMesh& rapidsMesh,
    world::CpuMesh& waterfallsMesh,
    int columnSegments, int rowSegments, CoordinateAt coordinateAt,
    double amplitude, std::uint32_t worldSeed, const world::TrackWorld& track,
    double centerX, double centerZ, world::BiomeId atmosphereBiome, bool generateWater
) {
    const int stride = columnSegments + 1;
    std::vector<TerrainVertexSample> vertices(
        static_cast<std::size_t>(stride * (rowSegments + 1)));
    for (int row = 0; row <= rowSegments; ++row) {
        for (int column = 0; column <= columnSegments; ++column) {
            const glm::dvec2 coordinate = coordinateAt(column, row);
            vertices[static_cast<std::size_t>(row * stride + column)] =
                sampleTerrainVertex(
                    coordinate.x, coordinate.y, amplitude, worldSeed, track,
                    centerX, centerZ, atmosphereBiome);
        }
    }

    for (int row = 0; row < rowSegments; ++row) {
        for (int column = 0; column < columnSegments; ++column) {
            const auto cellBase = static_cast<std::uint32_t>(row * stride + column);
            const std::array<std::array<std::uint32_t, 3>, 2> cellTriangles{{
                {{cellBase, cellBase + static_cast<std::uint32_t>(stride), cellBase + 1U}},
                {{cellBase + 1U, cellBase + static_cast<std::uint32_t>(stride),
                  cellBase + static_cast<std::uint32_t>(stride + 1)}}
            }};
            for (const auto& indices : cellTriangles) {
                const std::array<TerrainVertexSample, 3> face{{
                    vertices[indices[0]], vertices[indices[1]], vertices[indices[2]]
                }};
                appendTerrainTriangle(terrainMesh, face);
                if (generateWater) {
                    const std::array<WaterClipVertex,3> waterFace{{
                        face[0].water,face[1].water,face[2].water
                    }};
                    appendBankTriangle(bankMesh,waterFace);
                    appendWaterTriangle(waterMesh,waterFace);
                }
            }
            if(generateWater) {
                const auto index00=static_cast<std::size_t>(cellBase);
                const auto index10=index00+1U;
                const auto index01=index00+static_cast<std::size_t>(stride);
                const auto index11=index01+1U;
                appendWaterFlowEffects(rapidsMesh,waterfallsMesh,{{
                    vertices[index00].water,vertices[index10].water,
                    vertices[index01].water,vertices[index11].water
                }});
            }
        }
    }
}

template <typename CoordinateAt>
void appendSquareRing(
    world::CpuMesh& terrainMesh, world::CpuMesh& waterMesh,
    world::CpuMesh& bankMesh, world::CpuMesh& rapidsMesh,
    world::CpuMesh& waterfallsMesh,
    int tangentialSegments, int radialSegments,
    double centerX, double centerZ, double innerRadius, double outerRadius,
    CoordinateAt sideCoordinate,
    double amplitude, std::uint32_t worldSeed, const world::TrackWorld& track,
    world::BiomeId atmosphereBiome, bool generateWater = true
) {
    // Four non-overlapping side strips form a square ring. Each inner edge has
    // exactly the same samples as the preceding ring's outer edge, avoiding
    // T-junctions where different LOD densities meet.
    for (int side = 0; side < 4; ++side) {
        const auto coordinateAt = [&](int column, int row) {
            const double along = normalizedGridCoordinate(column, tangentialSegments);
            const double radial = static_cast<double>(row) /
                static_cast<double>(radialSegments);
            const double radius = innerRadius + (outerRadius - innerRadius) * radial;
            return sideCoordinate(side, along, radius, centerX, centerZ);
        };
        appendTerrainGrid(
            terrainMesh,waterMesh,bankMesh,rapidsMesh,waterfallsMesh,
            tangentialSegments,radialSegments,coordinateAt,
            amplitude,worldSeed,track,centerX,centerZ,atmosphereBiome,generateWater);
    }
}

} // namespace

void TerrainBackdrop::update(
    double centerX, double centerZ, double groundY, double amplitude,
    world::BiomeId biome, std::uint32_t worldSeed, const world::TrackWorld& track
) {
    (void)groundY;
    const bool rebuild = !initialized_ ||
        std::hypot(centerX - lastX_, centerZ - lastZ_) >= kRecenterDistance ||
        std::abs(amplitude - lastAmplitude_) >= kAmplitudeThreshold ||
        biome != lastBiome_ || worldSeed != lastSeed_;
    if (!rebuild) return;

    mesh_.clear();
    waterMesh_.clear();
    bankMesh_.clear();
    rapidsMesh_.clear();
    waterfallsMesh_.clear();
    horizonMesh_.clear();

    // Highest density surrounds the vehicle. Two successively wider rings use
    // lower geometry density, but all vertices sample the exact same seeded
    // landform/terrain functions and water masks.
    appendTerrainGrid(
        mesh_,waterMesh_,bankMesh_,rapidsMesh_,waterfallsMesh_,
        kNearGridSegments,kNearGridSegments,
        [&](int column, int row) {
            // Use the same normalized boundary coordinates as the rings.
            // This keeps the near-grid perimeter bit-for-bit coincident with
            // the adjacent ring's inner edge.
            const double x = normalizedGridCoordinate(column, kNearGridSegments) * kNearRadius;
            const double z = normalizedGridCoordinate(row, kNearGridSegments) * kNearRadius;
            return glm::dvec2(centerX + x, centerZ + z);
        },
        amplitude, worldSeed, track, centerX, centerZ, biome, true);

    const auto sideCoordinate = [](int side, double normalized, double radius,
                                   double worldCenterX, double worldCenterZ) {
        switch (side) {
            case 0: // North: west to east.
                return glm::dvec2(worldCenterX + normalized * radius,
                                  worldCenterZ + radius);
            case 1: // East: north to south.
                return glm::dvec2(worldCenterX + radius,
                                  worldCenterZ - normalized * radius);
            case 2: // South: east to west.
                return glm::dvec2(worldCenterX - normalized * radius,
                                  worldCenterZ - radius);
            default: // West: south to north.
                return glm::dvec2(worldCenterX - radius,
                                  worldCenterZ + normalized * radius);
        }
    };

    appendSquareRing(
        mesh_,waterMesh_,bankMesh_,rapidsMesh_,waterfallsMesh_,
        kNearGridSegments,kMidRingRadialSegments,
        centerX, centerZ, kNearRadius, kMidRadius, sideCoordinate,
        amplitude, worldSeed, track, biome);
    appendSquareRing(
        mesh_,waterMesh_,bankMesh_,rapidsMesh_,waterfallsMesh_,
        kNearGridSegments,kFarRingRadialSegments,
        centerX, centerZ, kMidRadius, kFarRadius, sideCoordinate,
        amplitude, worldSeed, track, biome);

    // Sample a low-density outer ring from the same seeded world field. This
    // produces real distant ridges instead of a detached screen-space backdrop.
    // Distant water is omitted to keep the horizon pass compact and clean.
    appendSquareRing(
        horizonMesh_,waterMesh_,bankMesh_,rapidsMesh_,waterfallsMesh_,
        kNearGridSegments,kHorizonRingRadialSegments,
        centerX, centerZ, kFarRadius, kHorizonRadius, sideCoordinate,
        amplitude, worldSeed, track, biome, false);

    lastX_ = centerX;
    lastZ_ = centerZ;
    lastAmplitude_ = amplitude;
    lastBiome_ = biome;
    lastSeed_ = worldSeed;
    initialized_ = true;
    ++revision_;
}
} // namespace racing::render
