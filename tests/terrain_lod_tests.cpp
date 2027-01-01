#include "render/terrain_backdrop.hpp"
#include "world/biomes.hpp"
#include "world/landforms.hpp"
#include "world/noise.hpp"
#include "world/track_world.hpp"

#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <map>
#include <limits>
#include <set>
#include <tuple>
#include <utility>

using namespace racing;

namespace {
constexpr int kBoundarySegments = 64;
constexpr double kBoundaryEpsilon = 0.0005;

using CoordinateKey = std::pair<long long, long long>;
using WaterPointKey = std::tuple<long long, long long, long long>;
using WaterSegmentKey = std::pair<WaterPointKey, WaterPointKey>;

[[nodiscard]] long long quantize(double value) {
    return std::llround(value * 10000.0);
}

[[nodiscard]] CoordinateKey coordinateKey(double x, double z) {
    return {quantize(x), quantize(z)};
}

[[nodiscard]] WaterPointKey waterPointKey(const glm::vec3& position) {
    return {
        quantize(position.x),
        quantize(position.y),
        quantize(position.z)
    };
}

[[nodiscard]] double normalizedBoundaryCoordinate(int index) {
    return (static_cast<double>(index) / kBoundarySegments) * 2.0 - 1.0;
}

[[nodiscard]] std::set<CoordinateKey> expectedBoundaryPoints(
    double centerX, double centerZ, double radius
) {
    std::set<CoordinateKey> expected;
    for (int index = 0; index <= kBoundarySegments; ++index) {
        const double along = normalizedBoundaryCoordinate(index);
        expected.insert(coordinateKey(centerX + along * radius, centerZ + radius));
        expected.insert(coordinateKey(centerX + radius, centerZ - along * radius));
        expected.insert(coordinateKey(centerX - along * radius, centerZ - radius));
        expected.insert(coordinateKey(centerX - radius, centerZ + along * radius));
    }
    return expected;
}

[[nodiscard]] bool liesOnSquareBoundary(
    const glm::vec3& position, double centerX, double centerZ,
    double radius, double epsilon = kBoundaryEpsilon
) {
    const double x = static_cast<double>(position.x) - centerX;
    const double z = static_cast<double>(position.z) - centerZ;
    const bool onVerticalEdge =
        std::abs(std::abs(x) - radius) <= epsilon &&
        std::abs(z) <= radius + epsilon;
    const bool onHorizontalEdge =
        std::abs(std::abs(z) - radius) <= epsilon &&
        std::abs(x) <= radius + epsilon;
    return onVerticalEdge || onHorizontalEdge;
}

void assertTerrainBoundaryIsShared(
    const world::CpuMesh& terrain, double centerX, double centerZ, double radius
) {
    struct HeightRange {
        float minimum{std::numeric_limits<float>::max()};
        float maximum{std::numeric_limits<float>::lowest()};
        std::size_t occurrences{};
    };

    std::map<CoordinateKey, HeightRange> observed;
    for (const auto& vertex : terrain.vertices) {
        if (!liesOnSquareBoundary(vertex.position, centerX, centerZ, radius)) continue;
        auto& range = observed[coordinateKey(vertex.position.x, vertex.position.z)];
        range.minimum = std::min(range.minimum, vertex.position.y);
        range.maximum = std::max(range.maximum, vertex.position.y);
        ++range.occurrences;
    }

    const auto expected = expectedBoundaryPoints(centerX, centerZ, radius);
    assert(expected.size() == 4U * kBoundarySegments);
    for (const auto& key : expected) {
        const auto found = observed.find(key);
        assert(found != observed.end());
        // At least one triangle on each side of the LOD boundary must contain
        // this shared sample. Flat-shaded triangle vertices are intentionally
        // duplicated, so the occurrence count is greater than two in practice.
        assert(found->second.occurrences >= 2U);
        assert(std::abs(found->second.maximum - found->second.minimum) <= 1.0e-4F);
    }
}

[[nodiscard]] bool liesOnSameSquareEdge(
    const glm::vec3& a, const glm::vec3& b,
    double centerX, double centerZ, double radius
) {
    constexpr double epsilon = kBoundaryEpsilon;
    for (const double sign : {-1.0, 1.0}) {
        const double edgeX = centerX + sign * radius;
        if (std::abs(static_cast<double>(a.x) - edgeX) <= epsilon &&
            std::abs(static_cast<double>(b.x) - edgeX) <= epsilon &&
            std::abs(static_cast<double>(a.z) - centerZ) <= radius + epsilon &&
            std::abs(static_cast<double>(b.z) - centerZ) <= radius + epsilon) {
            return true;
        }

        const double edgeZ = centerZ + sign * radius;
        if (std::abs(static_cast<double>(a.z) - edgeZ) <= epsilon &&
            std::abs(static_cast<double>(b.z) - edgeZ) <= epsilon &&
            std::abs(static_cast<double>(a.x) - centerX) <= radius + epsilon &&
            std::abs(static_cast<double>(b.x) - centerX) <= radius + epsilon) {
            return true;
        }
    }
    return false;
}

[[nodiscard]] std::map<WaterSegmentKey, std::size_t> waterBoundarySegmentCounts(
    const world::CpuMesh& water, double centerX, double centerZ, double radius
) {
    std::map<WaterSegmentKey, std::size_t> counts;
    assert(water.indices.size() % 3U == 0U);
    for (std::size_t triangle = 0; triangle < water.indices.size(); triangle += 3U) {
        const auto& a = water.vertices[water.indices[triangle]].position;
        const auto& b = water.vertices[water.indices[triangle + 1U]].position;
        const auto& c = water.vertices[water.indices[triangle + 2U]].position;
        const std::array<std::pair<const glm::vec3*, const glm::vec3*>, 3> edges{{
            {&a, &b}, {&b, &c}, {&c, &a}
        }};
        for (const auto& [first, second] : edges) {
            if (!liesOnSameSquareEdge(*first, *second, centerX, centerZ, radius)) continue;
            auto firstKey = waterPointKey(*first);
            auto secondKey = waterPointKey(*second);
            if (firstKey == secondKey) continue;
            if (secondKey < firstKey) std::swap(firstKey, secondKey);
            ++counts[{firstKey, secondKey}];
        }
    }
    return counts;
}


void assertHorizonBoundaryIsShared(
    const world::CpuMesh& terrain, const world::CpuMesh& horizon,
    double centerX, double centerZ, double radius
) {
    std::set<CoordinateKey> terrainPoints;
    std::set<CoordinateKey> horizonPoints;
    std::map<CoordinateKey, std::pair<float, float>> terrainHeights;
    std::map<CoordinateKey, std::pair<float, float>> horizonHeights;

    const auto collect = [&](const world::CpuMesh& mesh,
                             std::set<CoordinateKey>& points,
                             std::map<CoordinateKey, std::pair<float, float>>& heights) {
        for (const auto& vertex : mesh.vertices) {
            if (!liesOnSquareBoundary(vertex.position, centerX, centerZ, radius)) continue;
            const auto key = coordinateKey(vertex.position.x, vertex.position.z);
            points.insert(key);
            auto [it, inserted] = heights.try_emplace(
                key, std::pair<float, float>{vertex.position.y, vertex.position.y});
            if (!inserted) {
                it->second.first = std::min(it->second.first, vertex.position.y);
                it->second.second = std::max(it->second.second, vertex.position.y);
            }
        }
    };

    collect(terrain, terrainPoints, terrainHeights);
    collect(horizon, horizonPoints, horizonHeights);
    for (const auto& key : expectedBoundaryPoints(centerX, centerZ, radius)) {
        assert(terrainPoints.contains(key));
        assert(horizonPoints.contains(key));
        const auto& a = terrainHeights.at(key);
        const auto& b = horizonHeights.at(key);
        assert(std::abs(a.second - a.first) <= 1.0e-4F);
        assert(std::abs(b.second - b.first) <= 1.0e-4F);
        assert(std::abs(a.first - b.first) <= 1.0e-4F);
    }
}

void assertWaterBoundaryHasMatchingEdges(
    const world::CpuMesh& water, double centerX, double centerZ, double radius
) {
    const auto segments = waterBoundarySegmentCounts(water, centerX, centerZ, radius);
    // The test fixture is deliberately chosen with water crossing this LOD
    // boundary, so this assertion cannot pass without exercising clipping.
    assert(!segments.empty());
    for (const auto& [segment, occurrences] : segments) {
        (void)segment;
        // Each clipped boundary edge must be emitted once by the inner patch
        // and once by the adjoining ring. Canonical interpolation makes both
        // copies bit-identical even though the patches traverse opposite ways.
        assert(occurrences == 2U);
    }
}

void assertOptionalEffectMeshIsWellFormed(const world::CpuMesh& mesh) {
    assert(mesh.indices.size()%3U==0U);
    for(const auto index:mesh.indices)assert(index<mesh.vertices.size());
    for(const auto& vertex:mesh.vertices) {
        assert(std::isfinite(vertex.position.x));
        assert(std::isfinite(vertex.position.y));
        assert(std::isfinite(vertex.position.z));
        assert(std::isfinite(vertex.normal.x));
        assert(std::isfinite(vertex.normal.y));
        assert(std::isfinite(vertex.normal.z));
        assert(std::isfinite(vertex.color.r));
        assert(std::isfinite(vertex.color.g));
        assert(std::isfinite(vertex.color.b));
    }
}

void assertOptionalBankBoundaryEdgesArePaired(
    const world::CpuMesh& banks,double centerX,double centerZ,double radius
) {
    const auto segments=waterBoundarySegmentCounts(banks,centerX,centerZ,radius);
    // Bank masks need not cross every selected seam, but any clipped bank edge
    // that does cross one must be reproduced exactly by both adjacent LODs.
    for(const auto& [segment,occurrences]:segments) {
        (void)segment;
        assert(occurrences==2U);
    }
}

struct WaterAnchor {
    double x{};
    double z{};
};

[[nodiscard]] WaterAnchor findWaterAnchor(
    world::TrackWorld& track, std::uint32_t seed
) {
    // The existing world-generation regression grid guarantees lake samples
    // above 0.52 somewhere in this scan. A small offset makes the LOD centre
    // deliberately non-grid-aligned while retaining a deterministic fixture.
    for (double z = -12000.0; z <= 12000.0; z += 600.0) {
        for (double x = -12000.0; x <= 12000.0; x += 600.0) {
            for (const auto& offset : {
                glm::dvec2(37.25, -82.75), glm::dvec2(0.0, 0.0)
            }) {
                const double anchorX = x + offset.x;
                const double anchorZ = z + offset.y;
                const auto sample = world::sampleLandformAt(
                    anchorX, anchorZ, world::kWorldTerrainAmplitude, seed);
                if (std::max(sample.riverMask, sample.lakeMask) <= 0.52) continue;

                world::TrackProjection projection{};
                const bool hasProjection =
                    track.projectPosition(anchorX, anchorZ, projection);
                const bool roadSuppressed = hasProjection &&
                    std::abs(projection.lateralOffset) <= projection.roadHalfWidth + 14.0;
                if (!roadSuppressed) return {anchorX, anchorZ};
            }
        }
    }
    assert(false && "Expected a deterministic water sample away from the road corridor.");
    return {};
}
} // namespace

int main() {
    constexpr std::uint32_t seed = world::kDefaultWorldSeed;
    world::TrackWorld track(seed);
    track.update(0.0);

    render::TerrainBackdrop backdrop;
    backdrop.update(
        0.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);

    const auto& terrain = backdrop.mesh();
    const auto& water = backdrop.waterMesh();
    const auto& banks = backdrop.bankMesh();
    const auto& rapids = backdrop.rapidsMesh();
    const auto& waterfalls = backdrop.waterfallsMesh();
    const auto& horizon = backdrop.horizonMesh();
    assertOptionalEffectMeshIsWellFormed(banks);
    assertOptionalEffectMeshIsWellFormed(rapids);
    assertOptionalEffectMeshIsWellFormed(waterfalls);

    // 64×64 near patch + four 64×18 mid strips + four 64×16 far strips.
    // Each quad contributes two flat-shaded triangles with duplicated vertices.
    constexpr std::size_t expectedTriangles =
        (64U * 64U + 4U * 64U * 18U + 4U * 64U * 16U) * 2U;
    assert(terrain.vertices.size() == expectedTriangles * 3U);
    assert(terrain.indices.size() == expectedTriangles * 3U);
    constexpr std::size_t expectedHorizonTriangles = 4U * 64U * 12U * 2U;
    assert(horizon.vertices.size() == expectedHorizonTriangles * 3U);
    assert(horizon.indices.size() == expectedHorizonTriangles * 3U);
    assert(backdrop.revision() == 1U);

    std::set<int> nearAxisSamples;
    std::set<int> midAxisSamples;
    std::set<int> farAxisSamples;
    for (const auto& vertex : terrain.vertices) {
        assert(std::isfinite(vertex.position.x));
        assert(std::isfinite(vertex.position.y));
        assert(std::isfinite(vertex.position.z));
        assert(std::isfinite(vertex.normal.x));
        assert(std::isfinite(vertex.normal.y));
        assert(std::isfinite(vertex.normal.z));
        assert(vertex.normal.y >= 0.0F);
        assert(vertex.normal.y <= 1.0F);
        assert(vertex.position.x >= -900.001F && vertex.position.x <= 900.001F);
        assert(vertex.position.z >= -900.001F && vertex.position.z <= 900.001F);

        if (std::abs(vertex.position.z) < 1.0e-4F) {
            const int quantizedX = static_cast<int>(std::lround(vertex.position.x * 1000.0F));
            const float distance = std::abs(vertex.position.x);
            if (distance <= 144.001F) nearAxisSamples.insert(quantizedX);
            else if (distance < 450.0F) midAxisSamples.insert(quantizedX);
            else if (distance > 450.001F && distance < 900.0F)
                farAxisSamples.insert(quantizedX);
        }
    }

    assert(nearAxisSamples.size() == 65U);
    assert(midAxisSamples.size() == 34U);
    assert(farAxisSamples.size() == 30U);

    for (const auto index : terrain.indices) assert(index < terrain.vertices.size());
    for (const auto& vertex : water.vertices) {
        assert(std::isfinite(vertex.position.x));
        assert(std::isfinite(vertex.position.y));
        assert(std::isfinite(vertex.position.z));
    }

    std::size_t fullyFadedHorizonVertices = 0U;
    float minimumHorizonZ = std::numeric_limits<float>::max();
    float maximumHorizonZ = std::numeric_limits<float>::lowest();
    for (const auto& vertex : horizon.vertices) {
        assert(std::isfinite(vertex.position.x));
        assert(std::isfinite(vertex.position.y));
        assert(std::isfinite(vertex.position.z));
        assert(std::abs(vertex.position.x) <= 4200.001F);
        assert(std::abs(vertex.position.z) <= 4200.001F);
        minimumHorizonZ = std::min(minimumHorizonZ, vertex.position.z);
        maximumHorizonZ = std::max(maximumHorizonZ, vertex.position.z);
        const bool onOuterEdge = std::abs(std::abs(vertex.position.x) - 4200.0F) < 0.001F ||
            std::abs(std::abs(vertex.position.z) - 4200.0F) < 0.001F;
        if (onOuterEdge) {
            const auto& sky = world::biomeDefinition(world::BiomeId::Desert).palette.skyBottom;
            assert(glm::length(vertex.color - sky) <= 1.0e-4F);
            ++fullyFadedHorizonVertices;
        }
    }
    assert(fullyFadedHorizonVertices > 0U);
    assert(minimumHorizonZ <= -4199.999F);
    assert(maximumHorizonZ >= 4199.999F);
    assertHorizonBoundaryIsShared(terrain, horizon, 0.0, 0.0, 900.0);

    // Identical seeds and absolute coordinates must reproduce the same distant ridges.
    render::TerrainBackdrop repeatedBackdrop;
    repeatedBackdrop.update(
        0.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    const auto& repeatedHorizon = repeatedBackdrop.horizonMesh();
    assert(repeatedHorizon.vertices.size() == horizon.vertices.size());
    for (std::size_t index = 0; index < horizon.vertices.size(); index += 97U) {
        const auto& a = horizon.vertices[index];
        const auto& b = repeatedHorizon.vertices[index];
        assert(glm::length(a.position - b.position) <= 1.0e-5F);
        assert(glm::length(a.color - b.color) <= 1.0e-5F);
    }


    // Changing the player's biome must change the haze target, not introduce
    // remote biome-coloured stripes along the far edge.
    render::TerrainBackdrop forestBackdrop;
    forestBackdrop.update(
        0.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Forest, seed, track);
    const auto& forestSky = world::biomeDefinition(world::BiomeId::Forest).palette.skyBottom;
    bool checkedForestHorizonEdge = false;
    for (const auto& vertex : forestBackdrop.horizonMesh().vertices) {
        const bool onOuterEdge =
            std::abs(std::abs(vertex.position.x) - 4200.0F) < 0.001F ||
            std::abs(std::abs(vertex.position.z) - 4200.0F) < 0.001F;
        if (!onOuterEdge) continue;
        assert(glm::length(vertex.color - forestSky) <= 1.0e-4F);
        checkedForestHorizonEdge = true;
    }
    assert(checkedForestHorizonEdge);

    // The LOD seams must remain coincident away from the origin too. These
    // checks cover all four edges and all 65 shared samples on each edge.
    constexpr double offsetCenterX = 37.25;
    constexpr double offsetCenterZ = -82.75;
    render::TerrainBackdrop offsetBackdrop;
    offsetBackdrop.update(
        offsetCenterX, offsetCenterZ, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    assertTerrainBoundaryIsShared(offsetBackdrop.mesh(), offsetCenterX, offsetCenterZ, 144.0);
    assertTerrainBoundaryIsShared(offsetBackdrop.mesh(), offsetCenterX, offsetCenterZ, 450.0);

    // Exercise actual clipped water crossing each LOD seam. The anchor is
    // placed at the centre of the east edge, first for the 144 m seam and then
    // for the 450 m seam.
    const WaterAnchor anchor = findWaterAnchor(track, seed);
    for (const double radius : {144.0, 450.0}) {
        const double centerX = anchor.x - radius;
        const double centerZ = anchor.z;
        render::TerrainBackdrop waterSeamBackdrop;
        waterSeamBackdrop.update(
            centerX, centerZ, 0.0, world::kWorldTerrainAmplitude,
            world::BiomeId::Desert, seed, track);
        assertTerrainBoundaryIsShared(waterSeamBackdrop.mesh(), centerX, centerZ, 144.0);
        assertTerrainBoundaryIsShared(waterSeamBackdrop.mesh(), centerX, centerZ, 450.0);
        assertWaterBoundaryHasMatchingEdges(
            waterSeamBackdrop.waterMesh(), centerX, centerZ, radius);
        assertOptionalEffectMeshIsWellFormed(waterSeamBackdrop.bankMesh());
        assertOptionalEffectMeshIsWellFormed(waterSeamBackdrop.rapidsMesh());
        assertOptionalEffectMeshIsWellFormed(waterSeamBackdrop.waterfallsMesh());
        assertOptionalBankBoundaryEdgesArePaired(
            waterSeamBackdrop.bankMesh(),centerX,centerZ,radius);
    }

    // Rebuild only after crossing the movement threshold; seeded sampling and
    // the LOD topology do not change merely because update() is called again.
    backdrop.update(
        43.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    assert(backdrop.revision() == 1U);
    backdrop.update(
        45.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    assert(backdrop.revision() == 2U);

    std::cout << "Terrain LOD tests passed: density, shared terrain boundaries, clipped water seams and rebuild threshold.\n";
    return 0;
}
