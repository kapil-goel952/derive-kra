#pragma once

#include "physics/car.hpp"
#include "render/mesh.hpp"
#include "render/shader.hpp"
#include "render/terrain_backdrop.hpp"
#include "world/tile_pool.hpp"
#include "world/track_world.hpp"

#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace racing::render {

class Renderer {
public:
    Renderer();
    ~Renderer();
    Renderer(const Renderer&)=delete;
    Renderer& operator=(const Renderer&)=delete;

    void draw(world::TrackWorld& track,const physics::CarController& car,
              int width,int height,bool showTouchHud,double distanceMeters,
              double bestDistanceMeters,const std::string& notification);

private:
    struct GpuTile {
        std::uint32_t seed{};
        GpuMesh road;
        GpuMesh rails;
        GpuMesh props;
    };

    void syncWorld(world::TrackWorld& track);
    void createNoiseTexture();
    void createNormalMapTexture();
    void createCarMesh();
    void createHudMesh();
    void drawMesh(const GpuMesh& mesh,const glm::mat4& model,int surfaceKind);
    void drawHud(int width,int height,double speedMph,bool showTouchHud,
                 double distanceMeters,double bestDistanceMeters,const std::string& notification);
    static void appendHudRect(std::vector<world::SurfaceVertex>& vertices,
                              std::vector<std::uint32_t>& indices,
                              float x,float y,float width,float height,const glm::vec3& color);

    ShaderProgram shader_;
    GLuint noiseTexture_{};
    GLuint normalMapTexture_{};
    GLint viewProjectionLocation_{-1};
    GLint modelLocation_{-1};
    GLint normalMatrixLocation_{-1};
    GLint surfaceKindLocation_{-1};
    GLint lightLocation_{-1};
    GLint noiseLocation_{-1};
    GLint normalMapLocation_{-1};
    GLint normalStrengthLocation_{-1};
    GpuMesh terrainGpu_;
    GpuMesh horizonGpu_;
    GpuMesh waterGpu_;
    GpuMesh riverbanksGpu_;
    GpuMesh rapidsGpu_;
    GpuMesh waterfallsGpu_;
    GpuMesh carGpu_;
    GpuMesh offRoadParticlesGpu_;
    std::vector<world::SurfaceVertex> offRoadParticleVertices_;
    std::vector<std::uint32_t> offRoadParticleIndices_;
    bool offRoadParticlesUploaded_{};
    GpuMesh hudGpu_;
    std::vector<world::SurfaceVertex> hudVertices_;
    std::size_t hudTextVertexStart_{};
    GLsizei hudBaseIndexCount_{};
    GLsizei hudTotalIndexCount_{};
    TerrainBackdrop terrainBackdrop_;
    world::TilePool tilePool_{18U};
    std::unordered_map<std::size_t,std::unique_ptr<GpuTile>> activeTiles_;
    std::vector<std::unique_ptr<GpuTile>> freeGpuTiles_;
    std::uint64_t terrainRevision_{};
};

} // namespace racing::render
