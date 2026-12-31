#include "render/renderer.hpp"

#include "world/biomes.hpp"
#include "world/noise.hpp"

#include <SDL3/SDL.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

#include <glm/gtc/matrix_transform.hpp>

namespace racing::render {
namespace {
[[nodiscard]] std::string shaderPath(const char* file) {
#if defined(RACING_ANDROID)
    const std::string profile="gles/";
#else
    const std::string profile="gl/";
#endif
    char* executableDirectory=SDL_GetBasePath();
    const std::string base=executableDirectory!=nullptr?executableDirectory:"./";
    if(executableDirectory!=nullptr)SDL_free(executableDirectory);
    return base+"shaders/"+profile+file;
}

void appendBox(std::vector<world::SurfaceVertex>& vertices,
               std::vector<std::uint32_t>& indices,
               const glm::vec3& center,const glm::vec3& size,const glm::vec3& color) {
    const std::array<glm::vec3,8> points{{
        {-0.5F,-0.5F,-0.5F},{0.5F,-0.5F,-0.5F},{0.5F,0.5F,-0.5F},{-0.5F,0.5F,-0.5F},
        {-0.5F,-0.5F,0.5F},{0.5F,-0.5F,0.5F},{0.5F,0.5F,0.5F},{-0.5F,0.5F,0.5F}
    }};
    const std::array<std::array<int,4>,6> faces{{
        {{0,1,2,3}},{{5,4,7,6}},{{4,0,3,7}},{{1,5,6,2}},{{3,2,6,7}},{{4,5,1,0}}
    }};
    const std::array<glm::vec3,6> normals{{
        {0,0,-1},{0,0,1},{-1,0,0},{1,0,0},{0,1,0},{0,-1,0}
    }};
    for(std::size_t face=0;face<faces.size();++face) {
        const auto base=static_cast<std::uint32_t>(vertices.size());
        for(int corner=0;corner<4;++corner) {
            const auto point=points[static_cast<std::size_t>(faces[face][static_cast<std::size_t>(corner)])];
            vertices.push_back({
                center+point*size,normals[face],
                {(corner==1||corner==2)?1.0F:0.0F,(corner>=2)?1.0F:0.0F},color
            });
        }
        indices.insert(indices.end(),{base,base+1U,base+2U,base,base+2U,base+3U});
    }
}

[[nodiscard]] glm::mat4 carModel(const physics::CarController& car) {
    glm::mat4 model=glm::translate(glm::mat4(1.0F),{
        static_cast<float>(car.state.x),static_cast<float>(car.height),static_cast<float>(car.state.z)});
    model=glm::rotate(model,static_cast<float>(car.state.worldHeading),{0,1,0});
    model=glm::rotate(model,static_cast<float>(-car.pitch),{1,0,0});
    model=glm::rotate(model,static_cast<float>(-car.bank),{0,0,1});
    return model;
}
} // namespace

Renderer::Renderer() {
    shader_.load(shaderPath("scene.vert"),shaderPath("scene.frag"));
    viewProjectionLocation_=shader_.uniform("uViewProjection");
    modelLocation_=shader_.uniform("uModel");
    normalMatrixLocation_=shader_.uniform("uNormalMatrix");
    surfaceKindLocation_=shader_.uniform("uSurfaceKind");
    lightLocation_=shader_.uniform("uLightDirection");
    noiseLocation_=shader_.uniform("uNoiseTexture");
    createNoiseTexture();
    createCarMesh();
    createHudMesh();
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glCullFace(GL_BACK);
}

Renderer::~Renderer() {
    if(noiseTexture_!=0)glDeleteTextures(1,&noiseTexture_);
}

void Renderer::createNoiseTexture() {
    constexpr int size=256;
    std::vector<std::uint8_t> pixels(static_cast<std::size_t>(size*size));
    for(int y=0;y<size;++y) {
        for(int x=0;x<size;++x) {
            const double u=static_cast<double>(x)/size;
            const double v=static_cast<double>(y)/size;
            const double broad=world::sampleTileableNoise(u*8.0,v*8.0,8,0x04a92e31U);
            const double fine=world::sampleTileableNoise(u*96.0,v*96.0,96,0x6c8e9cf5U);
            const double value=std::clamp(0.82+broad*0.12+fine*0.12,0.0,1.0);
            pixels[static_cast<std::size_t>(y*size+x)]=static_cast<std::uint8_t>(value*255.0);
        }
    }
    glGenTextures(1,&noiseTexture_);
    glBindTexture(GL_TEXTURE_2D,noiseTexture_);
    glTexImage2D(GL_TEXTURE_2D,0,GL_R8,size,size,0,GL_RED,GL_UNSIGNED_BYTE,pixels.data());
    glGenerateMipmap(GL_TEXTURE_2D);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_REPEAT);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_REPEAT);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_LINEAR_MIPMAP_LINEAR);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
    glBindTexture(GL_TEXTURE_2D,0);
}

void Renderer::createCarMesh() {
    std::vector<world::SurfaceVertex> vertices;
    std::vector<std::uint32_t> indices;
    appendBox(vertices,indices,{0.0F,0.65F,0.0F},{2.0F,0.65F,4.0F},{0.78F,0.10F,0.055F});
    appendBox(vertices,indices,{0.0F,1.28F,-0.25F},{1.5F,0.65F,1.8F},{0.08F,0.16F,0.20F});
    appendBox(vertices,indices,{-0.82F,0.24F,1.15F},{0.42F,0.38F,0.72F},{0.035F,0.04F,0.045F});
    appendBox(vertices,indices,{0.82F,0.24F,1.15F},{0.42F,0.38F,0.72F},{0.035F,0.04F,0.045F});
    appendBox(vertices,indices,{-0.82F,0.24F,-1.22F},{0.42F,0.38F,0.72F},{0.035F,0.04F,0.045F});
    appendBox(vertices,indices,{0.82F,0.24F,-1.22F},{0.42F,0.38F,0.72F},{0.035F,0.04F,0.045F});
    carGpu_.upload(vertices,indices);
}

void Renderer::createHudMesh() {
    hudVertices_.clear();
    hudVertices_.reserve(24U);
    std::vector<std::uint32_t> indices;
    indices.reserve(36U);
    appendHudRect(hudVertices_,indices,-0.96F,0.84F,0.42F,0.055F,{0.07F,0.09F,0.10F});
    appendHudRect(hudVertices_,indices,-0.95F,0.85F,0.40F,0.035F,{0.88F,0.55F,0.16F});
    const glm::vec3 buttonColor(0.08F,0.11F,0.13F);
    appendHudRect(hudVertices_,indices,-0.94F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,-0.73F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,0.55F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,0.76F,-0.88F,0.18F,0.19F,buttonColor);
    hudGpu_.upload(hudVertices_,indices,GL_DYNAMIC_DRAW);
}

void Renderer::syncWorld(world::TrackWorld& track) {
    tilePool_.sync(track);
    std::vector<std::size_t> activeIndices;
    activeIndices.reserve(tilePool_.activeTiles().size());
    for(const auto* tile:tilePool_.activeTiles()) {
        activeIndices.push_back(tile->chunkIndex);
        auto found=activeTiles_.find(tile->chunkIndex);
        if(found==activeTiles_.end()) {
            std::unique_ptr<GpuTile> gpu;
            if(freeGpuTiles_.empty())gpu=std::make_unique<GpuTile>();
            else {gpu=std::move(freeGpuTiles_.back());freeGpuTiles_.pop_back();}
            gpu->seed=tile->seed;
            gpu->road.upload(tile->road.vertices,tile->road.indices);
            gpu->rails.upload(tile->rails.vertices,tile->rails.indices);
            gpu->props.upload(tile->props.vertices,tile->props.indices);
            activeTiles_.emplace(tile->chunkIndex,std::move(gpu));
        } else if(found->second->seed!=tile->seed) {
            found->second->seed=tile->seed;
            found->second->road.upload(tile->road.vertices,tile->road.indices);
            found->second->rails.upload(tile->rails.vertices,tile->rails.indices);
            found->second->props.upload(tile->props.vertices,tile->props.indices);
        }
    }
    for(auto it=activeTiles_.begin();it!=activeTiles_.end();) {
        if(std::find(activeIndices.begin(),activeIndices.end(),it->first)==activeIndices.end()) {
            freeGpuTiles_.push_back(std::move(it->second));
            it=activeTiles_.erase(it);
        } else ++it;
    }
}

void Renderer::drawMesh(const GpuMesh& mesh,const glm::mat4& model,int surfaceKind) {
    // All current model transforms are rigid (rotation + translation), so the
    // upper-left 3x3 is already the correct normal matrix. Avoid a matrix inverse
    // for every terrain, tile and vehicle draw.
    const glm::mat3 normalMatrix(model);
    glUniformMatrix4fv(modelLocation_,1,GL_FALSE,&model[0][0]);
    glUniformMatrix3fv(normalMatrixLocation_,1,GL_FALSE,&normalMatrix[0][0]);
    glUniform1i(surfaceKindLocation_,surfaceKind);
    mesh.draw();
}

void Renderer::appendHudRect(std::vector<world::SurfaceVertex>& vertices,
                             std::vector<std::uint32_t>& indices,
                             float x,float y,float width,float height,const glm::vec3& color) {
    const auto base=static_cast<std::uint32_t>(vertices.size());
    vertices.push_back({{x,y,0},{0,0,1},{0,0},color});
    vertices.push_back({{x+width,y,0},{0,0,1},{1,0},color});
    vertices.push_back({{x+width,y+height,0},{0,0,1},{1,1},color});
    vertices.push_back({{x,y+height,0},{0,0,1},{0,1},color});
    indices.insert(indices.end(),{base,base+1U,base+2U,base,base+2U,base+3U});
}

void Renderer::drawHud(int width,int height,double speedMph,bool showTouchHud) {
    (void)width;(void)height;
    const float fill=static_cast<float>(std::clamp(speedMph/145.0,0.0,1.0))*0.40F;
    hudVertices_[5].position.x=-0.95F+fill;
    hudVertices_[6].position.x=-0.95F+fill;
    hudGpu_.updateVertices(hudVertices_);
    glDisable(GL_DEPTH_TEST);
    const glm::mat4 identity(1.0F);
    const glm::mat3 identityNormal(1.0F);
    glUniformMatrix4fv(viewProjectionLocation_,1,GL_FALSE,&identity[0][0]);
    glUniformMatrix4fv(modelLocation_,1,GL_FALSE,&identity[0][0]);
    glUniformMatrix3fv(normalMatrixLocation_,1,GL_FALSE,&identityNormal[0][0]);
    glUniform1i(surfaceKindLocation_,3);
    // The first two quads are the speed meter; four touch controls follow.
    hudGpu_.draw(showTouchHud?36:12);
    glEnable(GL_DEPTH_TEST);
}

void Renderer::draw(world::TrackWorld& track,const physics::CarController& car,
                    int width,int height,bool showTouchHud) {
    width=std::max(width,1);height=std::max(height,1);
    track.update(car.state.distance);
    syncWorld(track);

    const auto biome=track.biomeAt(car.state.distance);
    const double targetAmplitude=biome.current==world::BiomeId::Desert?9.0:
        biome.current==world::BiomeId::Forest?6.0:
        biome.current==world::BiomeId::Mountain?8.0:7.0;
    const double previousAmplitude=biome.previous==world::BiomeId::Desert?9.0:
        biome.previous==world::BiomeId::Forest?6.0:
        biome.previous==world::BiomeId::Mountain?8.0:7.0;
    const double amplitude=biome.hasPrevious?
        previousAmplitude+(targetAmplitude-previousAmplitude)*biome.progress:targetAmplitude;
    world::PathSample playerSample{};
    const double roadGroundY=track.sampleAt(car.state.distance,playerSample)
        ? playerSample.position.y
        : car.height+0.325;
    terrainBackdrop_.update(car.state.x,car.state.z,roadGroundY,amplitude,biome.current,track);
    if(terrainRevision_!=terrainBackdrop_.revision()) {
        terrainGpu_.upload(terrainBackdrop_.mesh().vertices,terrainBackdrop_.mesh().indices);
        terrainRevision_=terrainBackdrop_.revision();
    }

    const auto& palette=world::biomeDefinition(biome.current).palette;
    glViewport(0,0,width,height);
    glClearColor(palette.skyBottom.r,palette.skyBottom.g,palette.skyBottom.b,1.0F);
    glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);

    const double heading=car.state.worldHeading;
    const glm::vec3 position(static_cast<float>(car.state.x),static_cast<float>(car.height),static_cast<float>(car.state.z));
    const glm::vec3 forward(static_cast<float>(std::sin(heading)),0.0F,static_cast<float>(std::cos(heading)));
    const glm::vec3 cameraPosition=position-forward*12.0F+glm::vec3(0,6,0);
    const glm::vec3 target=position+forward*7.0F+glm::vec3(0,1,0);
    const glm::mat4 view=glm::lookAt(cameraPosition,target,glm::vec3(0,1,0));
    const glm::mat4 projection=glm::perspective(glm::radians(65.0F),
        static_cast<float>(width)/static_cast<float>(height),0.1F,650.0F);
    const glm::mat4 viewProjection=projection*view;

    shader_.use();
    glUniform3f(lightLocation_,-0.48F,-0.56F,0.68F);
    glUniform1i(noiseLocation_,0);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,noiseTexture_);
    glUniformMatrix4fv(viewProjectionLocation_,1,GL_FALSE,&viewProjection[0][0]);
    drawMesh(terrainGpu_,glm::mat4(1.0F),0);
    for(const auto& [chunkIndex,tile]:activeTiles_) {
        (void)chunkIndex;
        drawMesh(tile->road,glm::mat4(1.0F),1);
        drawMesh(tile->rails,glm::mat4(1.0F),2);
        drawMesh(tile->props,glm::mat4(1.0F),2);
    }
    drawMesh(carGpu_,carModel(car),2);
    drawHud(width,height,car.state.speedMph,showTouchHud);
    glBindTexture(GL_TEXTURE_2D,0);
}

} // namespace racing::render
