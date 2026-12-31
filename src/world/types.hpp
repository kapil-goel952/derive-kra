#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include <glm/glm.hpp>

namespace racing::world {

enum class BiomeId : std::uint8_t { Desert, Snow, Forest, Grassland, Mountain };
enum class SurfaceType : std::uint8_t { Asphalt, Gravel, Ice, Mud };

struct BiomePalette {
    glm::vec3 skyTop{};
    glm::vec3 skyBottom{};
    glm::vec3 farTerrain{};
    glm::vec3 nearTerrain{};
    glm::vec3 accent{};
    glm::vec3 road{};
    glm::vec3 shoulder{};
    glm::vec3 edge{};
    glm::vec3 laneMarking{};
};

// Biomes are environmental classifications sampled from the seeded climate
// field. They are not assigned through a hand-authored sequence of chunks.
struct BiomeDefinition {
    BiomeId id{BiomeId::Desert};
    std::string name;
    BiomePalette palette{};
};

struct PathSample {
    double distance{};
    glm::dvec3 position{};
    double heading{};
    double pitch{};
    double bank{};
    bool launchRamp{};
};

struct TrackSurfaceSegment {
    std::size_t chunkIndex{};
    BiomeId biome{BiomeId::Desert};
    SurfaceType surface{SurfaceType::Asphalt};
    double roadHalfWidth{5.45};
    bool launchRamp{};

    double startDistance{};
    double distanceSpan{};
    glm::dvec2 startXZ{};
    glm::dvec2 deltaXZ{};
    double inverseLengthSquared{};

    double startY{};
    double deltaY{};
    double startHeading{};
    double headingDelta{};
    double startPitch{};
    double deltaPitch{};
    double startBank{};
    double deltaBank{};

    glm::dvec3 startNormal{0.0, 1.0, 0.0};
    glm::dvec3 deltaNormal{};
};

struct TrackChunk {
    std::size_t index{};
    BiomeId biome{BiomeId::Desert};
    BiomeId transitionFrom{BiomeId::Desert};
    bool hasTransition{};
    std::string definitionId;
    SurfaceType surface{SurfaceType::Asphalt};
    double roadHalfWidth{5.45};
    double turnAngle{};
    double startDistance{};
    double endDistance{};
    std::uint32_t seed{};
    std::uint32_t worldSeed{};
    std::vector<PathSample> points;
    std::vector<TrackSurfaceSegment> surfaceSegments;
};

struct TrackProjection {
    glm::dvec3 center{};
    double heading{};
    double distance{};
    double pitch{};
    double bank{};
    glm::dvec3 normal{0.0, 1.0, 0.0};
    double lateralOffset{};
    double roadHalfWidth{5.45};
    SurfaceType surface{SurfaceType::Asphalt};
    BiomeId biome{BiomeId::Desert};
    std::size_t chunkIndex{};
    bool launchRamp{};
};

struct BiomeBlend {
    BiomeId current{BiomeId::Desert};
    BiomeId previous{BiomeId::Desert};
    bool hasPrevious{};
    double progress{1.0};
};

struct SurfaceVertex {
    glm::vec3 position{};
    glm::vec3 normal{0.0F, 1.0F, 0.0F};
    glm::vec2 uv{};
    glm::vec3 color{1.0F};
};

[[nodiscard]] inline double surfaceGrip(SurfaceType surface) noexcept {
    switch (surface) {
        case SurfaceType::Asphalt: return 1.0;
        case SurfaceType::Gravel: return 0.82;
        case SurfaceType::Ice: return 0.46;
        case SurfaceType::Mud: return 0.68;
    }
    return 1.0;
}

[[nodiscard]] inline const char* biomeName(BiomeId id) noexcept {
    switch (id) {
        case BiomeId::Desert: return "Desert";
        case BiomeId::Snow: return "Snow";
        case BiomeId::Forest: return "Forest";
        case BiomeId::Grassland: return "Grassland";
        case BiomeId::Mountain: return "Mountain";
    }
    return "Unknown";
}

} // namespace racing::world
