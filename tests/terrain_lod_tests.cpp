#include "render/terrain_backdrop.hpp"
#include "world/noise.hpp"
#include "world/track_world.hpp"

#include <cassert>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <set>

using namespace racing;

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

    // 64×64 near patch + four 64×18 mid strips + four 64×16 far strips.
    // Each quad contributes two flat-shaded triangles with duplicated vertices.
    constexpr std::size_t expectedTriangles =
        (64U * 64U + 4U * 64U * 18U + 4U * 64U * 16U) * 2U;
    assert(terrain.vertices.size() == expectedTriangles * 3U);
    assert(terrain.indices.size() == expectedTriangles * 3U);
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

        // Count distinct mesh samples along the centre axis to verify the
        // intended high-to-low density progression across the LOD zones.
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
    // Both west and east ring faces cross the centre line; exclude the
    // shared inner/outer boundaries already counted by adjacent zones.
    assert(midAxisSamples.size() == 34U);
    // The far ring likewise contributes its interior radial samples on
    // both sides of the player.
    assert(farAxisSamples.size() == 30U);

    for (const auto index : terrain.indices) {
        assert(index < terrain.vertices.size());
    }
    for (const auto& vertex : water.vertices) {
        assert(std::isfinite(vertex.position.x));
        assert(std::isfinite(vertex.position.y));
        assert(std::isfinite(vertex.position.z));
    }

    // Rebuild only after crossing the movement threshold; mesh density and
    // seeded sampling do not change merely because update() is called again.
    backdrop.update(
        43.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    assert(backdrop.revision() == 1U);
    backdrop.update(
        45.0, 0.0, 0.0, world::kWorldTerrainAmplitude,
        world::BiomeId::Desert, seed, track);
    assert(backdrop.revision() == 2U);

    std::cout << "Terrain LOD tests passed: near/mid/far density, finite geometry and rebuild threshold.\n";
    return 0;
}
