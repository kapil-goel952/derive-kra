#include "render/renderer.hpp"

#include "world/biomes.hpp"
#include "world/noise.hpp"

#include <SDL3/SDL.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <string>
#include <sstream>
#include <iomanip>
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
    // SDL3 caches and owns this path; the returned pointer is const and must
    // not be freed by the application.
    const char* executableDirectory=SDL_GetBasePath();
    const std::string base=executableDirectory!=nullptr?executableDirectory:"./";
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

[[nodiscard]] std::array<std::uint8_t,7> glyphRows(char character) {
    switch(character) {
        case 'A': return {14,17,17,31,17,17,17};
        case 'B': return {30,17,17,30,17,17,30};
        case 'C': return {14,17,16,16,16,17,14};
        case 'D': return {30,17,17,17,17,17,30};
        case 'E': return {31,16,16,30,16,16,31};
        case 'I': return {31,4,4,4,4,4,31};
        case 'K': return {17,18,20,24,20,18,17};
        case 'L': return {16,16,16,16,16,16,31};
        case 'M': return {17,27,21,21,17,17,17};
        case 'N': return {17,25,21,19,17,17,17};
        case 'O': return {14,17,17,17,17,17,14};
        case 'R': return {30,17,17,30,20,18,17};
        case 'S': return {15,16,16,14,1,1,30};
        case 'T': return {31,4,4,4,4,4,4};
        case '0': return {14,17,19,21,25,17,14};
        case '1': return {4,12,4,4,4,4,14};
        case '2': return {14,17,1,2,4,8,31};
        case '3': return {30,1,1,14,1,1,30};
        case '4': return {2,6,10,18,31,2,2};
        case '5': return {31,16,16,30,1,1,30};
        case '6': return {14,16,16,30,17,17,14};
        case '7': return {31,1,2,4,8,8,8};
        case '8': return {14,17,17,14,17,17,14};
        case '9': return {14,17,17,15,1,1,14};
        default: return {};
    }
}
[[nodiscard]] std::string paddedValue(double value) {
    std::ostringstream stream;
    stream<<std::setw(6)<<std::setfill('0')
          <<static_cast<unsigned long long>(std::max(0.0,std::floor(value)));
    return stream.str();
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
    normalMapLocation_=shader_.uniform("uNormalTexture");
    normalStrengthLocation_=shader_.uniform("uNormalStrength");
    createNoiseTexture();
    createNormalMapTexture();
    createCarMesh();
    createHudMesh();
    constexpr std::size_t particleCount=24U;
    offRoadParticleVertices_.resize(particleCount*4U);
    offRoadParticleIndices_.reserve(particleCount*6U);
    for(std::size_t i=0;i<particleCount;++i) {
        const auto base=static_cast<std::uint32_t>(i*4U);
        offRoadParticleIndices_.insert(offRoadParticleIndices_.end(),
            {base,base+1U,base+2U,base,base+2U,base+3U});
    }
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glCullFace(GL_BACK);
}

Renderer::~Renderer() {
    if(normalMapTexture_!=0)glDeleteTextures(1,&normalMapTexture_);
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


void Renderer::createNormalMapTexture() {
    // A small tileable tangent-space normal map is generated once at startup.
    // This keeps the effect self-contained and avoids shipping large texture assets.
    constexpr int size=256;
    constexpr std::uint32_t broadSeed=0x72a4c91dU;
    constexpr std::uint32_t fineSeed=0x19d3b6e7U;
    std::vector<float> heights(static_cast<std::size_t>(size*size));
    std::vector<std::uint8_t> pixels(static_cast<std::size_t>(size*size*3));
    const auto index=[](int x,int y) {
        x=(x+size)%size;
        y=(y+size)%size;
        return static_cast<std::size_t>(y*size+x);
    };
    for(int y=0;y<size;++y) {
        for(int x=0;x<size;++x) {
            const double u=static_cast<double>(x)/size;
            const double v=static_cast<double>(y)/size;
            const double broad=world::sampleTileableNoise(u*12.0,v*12.0,12,broadSeed);
            const double fine=world::sampleTileableNoise(u*64.0,v*64.0,64,fineSeed);
            heights[index(x,y)]=static_cast<float>(broad*0.68+fine*0.32);
        }
    }
    for(int y=0;y<size;++y) {
        for(int x=0;x<size;++x) {
            const float dx=(heights[index(x+1,y)]-heights[index(x-1,y)])*0.5F;
            const float dy=(heights[index(x,y+1)]-heights[index(x,y-1)])*0.5F;
            const glm::vec3 normal=glm::normalize(glm::vec3(-dx*10.0F,-dy*10.0F,1.0F));
            const auto offset=index(x,y)*3U;
            pixels[offset]=static_cast<std::uint8_t>((normal.x*0.5F+0.5F)*255.0F);
            pixels[offset+1U]=static_cast<std::uint8_t>((normal.y*0.5F+0.5F)*255.0F);
            pixels[offset+2U]=static_cast<std::uint8_t>((normal.z*0.5F+0.5F)*255.0F);
        }
    }
    glGenTextures(1,&normalMapTexture_);
    glBindTexture(GL_TEXTURE_2D,normalMapTexture_);
    glTexImage2D(GL_TEXTURE_2D,0,GL_RGB8,size,size,0,GL_RGB,GL_UNSIGNED_BYTE,pixels.data());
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
    std::vector<std::uint32_t> indices;
    constexpr std::size_t textQuadCount=4U*14U*35U;
    hudVertices_.reserve(64U+textQuadCount*4U);
    indices.reserve(96U+textQuadCount*6U);
    appendHudRect(hudVertices_,indices,-0.96F,0.84F,0.42F,0.055F,{0.07F,0.09F,0.10F});
    appendHudRect(hudVertices_,indices,-0.95F,0.85F,0.40F,0.035F,{0.88F,0.55F,0.16F});

    // Compact top-right information panel. Text cells are allocated once and
    // only their colours change, avoiding per-frame geometry allocation.
    const glm::vec3 panel(0.035F,0.055F,0.065F);
    appendHudRect(hudVertices_,indices,0.53F,0.48F,0.44F,0.47F,panel);
    hudTextVertexStart_=hudVertices_.size();
    constexpr float cellWidth=0.0044F,cellHeight=0.0072F;
    constexpr float firstX=0.565F,firstTop=0.875F,rowStep=0.095F;
    for(int line=0;line<4;++line) {
        for(int character=0;character<14;++character) {
            for(int row=0;row<7;++row) {
                for(int column=0;column<5;++column) {
                    const float x=firstX+static_cast<float>(character)*cellWidth*6.0F+
                        static_cast<float>(column)*cellWidth;
                    const float y=firstTop-static_cast<float>(line)*rowStep-
                        static_cast<float>(row+1)*cellHeight;
                    appendHudRect(hudVertices_,indices,x,y,cellWidth*0.82F,
                        cellHeight*0.82F,panel);
                }
            }
        }
    }
    hudBaseIndexCount_=static_cast<GLsizei>(indices.size());
    const glm::vec3 buttonColor(0.08F,0.11F,0.13F);
    appendHudRect(hudVertices_,indices,-0.94F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,-0.73F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,0.55F,-0.88F,0.18F,0.19F,buttonColor);
    appendHudRect(hudVertices_,indices,0.76F,-0.88F,0.18F,0.19F,buttonColor);
    hudTotalIndexCount_=static_cast<GLsizei>(indices.size());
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
    const float normalStrength=surfaceKind==0?0.82F:(surfaceKind==1?0.52F:0.30F);
    glUniform1f(normalStrengthLocation_,normalStrength);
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

void Renderer::drawHud(int width,int height,double speedMph,bool showTouchHud,
                       double distanceMeters,double bestDistanceMeters,
                       const std::string& notification) {
    (void)width;(void)height;
    const float fill=static_cast<float>(std::clamp(speedMph/145.0,0.0,1.0))*0.40F;
    hudVertices_[5].position.x=-0.95F+fill;
    hudVertices_[6].position.x=-0.95F+fill;

    std::array<std::string,4> lines{
        "SCORE "+paddedValue(distanceMeters),
        "DIST "+paddedValue(distanceMeters)+"M",
        "BEST "+paddedValue(bestDistanceMeters)+"M",
        notification
    };
    for(auto& line:lines) {
        if(line.size()>14U)line.resize(14U);
        if(line.size()<14U)line.append(14U-line.size(),' ');
    }
    constexpr std::size_t verticesPerCell=4U;
    const glm::vec3 panel(0.035F,0.055F,0.065F);
    const glm::vec3 normalText(0.88F,0.92F,0.93F);
    const glm::vec3 alertText(1.0F,0.72F,0.22F);
    std::size_t vertex=hudTextVertexStart_;
    for(std::size_t line=0;line<lines.size();++line) {
        for(char character:lines[line]) {
            const auto glyph=glyphRows(character);
            for(int row=0;row<7;++row) {
                for(int column=0;column<5;++column) {
                    const bool lit=(glyph[static_cast<std::size_t>(row)]&
                        (1U<<static_cast<unsigned>(4-column)))!=0U;
                    const glm::vec3 color=lit?(line==3U?alertText:normalText):panel;
                    for(std::size_t corner=0;corner<verticesPerCell;++corner)
                        hudVertices_[vertex+corner].color=color;
                    vertex+=verticesPerCell;
                }
            }
        }
    }
    hudGpu_.updateVertices(hudVertices_);
    glDisable(GL_DEPTH_TEST);
    const glm::mat4 identity(1.0F);
    const glm::mat3 identityNormal(1.0F);
    glUniformMatrix4fv(viewProjectionLocation_,1,GL_FALSE,&identity[0][0]);
    glUniformMatrix4fv(modelLocation_,1,GL_FALSE,&identity[0][0]);
    glUniformMatrix3fv(normalMatrixLocation_,1,GL_FALSE,&identityNormal[0][0]);
    glUniform1i(surfaceKindLocation_,3);
    hudGpu_.draw(showTouchHud?hudTotalIndexCount_:hudBaseIndexCount_);
    glEnable(GL_DEPTH_TEST);
}

void Renderer::draw(world::TrackWorld& track,const physics::CarController& car,
                    int width,int height,bool showTouchHud,double distanceMeters,
                    double bestDistanceMeters,const std::string& notification) {
    width=std::max(width,1);height=std::max(height,1);
    track.update(car.state.distance);
    syncWorld(track);

    const auto biome=track.biomeAt(car.state.distance);
    constexpr double terrainAmplitude=world::kWorldTerrainAmplitude;
    world::PathSample playerSample{};
    const double roadGroundY=track.sampleAt(car.state.distance,playerSample)
        ? playerSample.position.y
        : car.height+0.325;
    terrainBackdrop_.update(car.state.x,car.state.z,roadGroundY,terrainAmplitude,
        biome.current,track.seed(),track);
    if(terrainRevision_!=terrainBackdrop_.revision()) {
        terrainGpu_.upload(terrainBackdrop_.mesh().vertices,terrainBackdrop_.mesh().indices);
        horizonGpu_.upload(
            terrainBackdrop_.horizonMesh().vertices, terrainBackdrop_.horizonMesh().indices);
        waterGpu_.upload(terrainBackdrop_.waterMesh().vertices,terrainBackdrop_.waterMesh().indices);
        riverbanksGpu_.upload(
            terrainBackdrop_.bankMesh().vertices,terrainBackdrop_.bankMesh().indices);
        rapidsGpu_.upload(
            terrainBackdrop_.rapidsMesh().vertices,terrainBackdrop_.rapidsMesh().indices);
        waterfallsGpu_.upload(
            terrainBackdrop_.waterfallsMesh().vertices,terrainBackdrop_.waterfallsMesh().indices);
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
        static_cast<float>(width)/static_cast<float>(height),0.1F,5000.0F);
    const glm::mat4 viewProjection=projection*view;

    shader_.use();
    glUniform3f(lightLocation_,-0.48F,-0.56F,0.68F);
    glUniform1i(noiseLocation_,0);
    glUniform1i(normalMapLocation_,1);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,noiseTexture_);
    glActiveTexture(GL_TEXTURE1);
    glBindTexture(GL_TEXTURE_2D,normalMapTexture_);
    glActiveTexture(GL_TEXTURE0);
    glUniformMatrix4fv(viewProjectionLocation_,1,GL_FALSE,&viewProjection[0][0]);
    drawMesh(terrainGpu_,glm::mat4(1.0F),0);
    drawMesh(horizonGpu_,glm::mat4(1.0F),6);
    // Banks sit on the terrain edge, water fills their clipped shoreline,
    // then flow effects overlay only steep river sections.
    drawMesh(riverbanksGpu_,glm::mat4(1.0F),0);
    drawMesh(waterGpu_,glm::mat4(1.0F),5);
    drawMesh(waterfallsGpu_,glm::mat4(1.0F),5);
    drawMesh(rapidsGpu_,glm::mat4(1.0F),5);
    for(const auto& [chunkIndex,tile]:activeTiles_) {
        (void)chunkIndex;
        drawMesh(tile->road,glm::mat4(1.0F),1);
        drawMesh(tile->rails,glm::mat4(1.0F),2);
        drawMesh(tile->props,glm::mat4(1.0F),2);
    }
    drawMesh(carGpu_,carModel(car),2);

    // Biome-specific off-road debris. Nothing is submitted while the car
    // footprint is on the drivable road surface.
    world::TrackProjection roadProjection{};
    const bool onRoad=track.projectPosition(car.state.x,car.state.z,roadProjection,false,0.0)&&
        std::abs(roadProjection.lateralOffset)<=roadProjection.roadHalfWidth;
    if(!onRoad) {
        constexpr std::size_t particleCount=24U;
        const double time=static_cast<double>(SDL_GetTicks())*0.001;
        const auto particleBiome=world::biomeAtWorldPosition(car.state.x,car.state.z,track.seed());
        const glm::vec3 particleColor=particleBiome==world::BiomeId::Desert
            ?glm::vec3(0.78F,0.61F,0.36F)
            :particleBiome==world::BiomeId::Snow?glm::vec3(0.91F,0.96F,1.0F)
            :particleBiome==world::BiomeId::Forest?glm::vec3(0.30F,0.54F,0.22F)
            :particleBiome==world::BiomeId::Grassland?glm::vec3(0.69F,0.67F,0.31F)
            :glm::vec3(0.56F,0.51F,0.43F);
        const glm::vec3 right=glm::normalize(glm::cross(forward,glm::vec3(0,1,0)));
        const glm::vec3 up(0,1,0);
        for(std::size_t i=0;i<particleCount;++i) {
            const double phase=time*2.1+static_cast<double>(i)*2.399963;
            const double age=std::fmod(time*1.25+static_cast<double>(i)/particleCount,1.0);
            const double spread=0.25+age*1.35;
            const glm::vec3 trail=position-forward*static_cast<float>(1.55+age*2.6)+
                right*static_cast<float>(std::sin(phase)*spread);

            glm::vec3 p0{},p1{},p2{},p3{};
            if(particleBiome==world::BiomeId::Forest||particleBiome==world::BiomeId::Grassland) {
                // Green terrain kicks up narrow grass/leaf blades close to the ground.
                const glm::vec3 root=trail+up*static_cast<float>(0.10+0.08*std::sin(phase));
                const glm::vec3 bladeSide=glm::normalize(right*static_cast<float>(std::cos(phase))+
                    forward*static_cast<float>(std::sin(phase)))*static_cast<float>(0.035+age*0.018);
                const double bladeHeight=particleBiome==world::BiomeId::Grassland?0.24+age*0.34:0.32+age*0.48;
                const glm::vec3 tip=root+up*static_cast<float>(bladeHeight)+
                    right*static_cast<float>(0.08*std::sin(phase*1.7));
                p0=root-bladeSide;p1=root+bladeSide;
                p2=tip+bladeSide*0.22F;p3=tip-bladeSide*0.22F;
            } else {
                // Desert and mountain use spreading dust; snow uses finer,
                // slower flakes that drift higher behind the rear tyres.
                const bool snow=particleBiome==world::BiomeId::Snow;
                const float size=snow
                    ?static_cast<float>(0.045+age*0.07)
                    :static_cast<float>(0.16+age*(particleBiome==world::BiomeId::Desert?0.52:0.34));
                const float lift=snow?static_cast<float>(0.20+age*1.35)
                    :static_cast<float>(0.12+age*0.56);
                const glm::vec3 center=trail+up*lift+
                    right*static_cast<float>(0.12*std::cos(phase*1.3));
                const glm::vec3 side=right*size;
                const glm::vec3 vertical=up*size*(snow?1.0F:0.78F);
                p0=center-side-vertical;p1=center+side-vertical;
                p2=center+side+vertical;p3=center-side+vertical;
            }
            const std::size_t base=i*4U;
            const auto makeVertex=[&](const glm::vec3& point,const glm::vec2& uv) {
                return world::SurfaceVertex{point,{0,1,0},uv,particleColor};
            };
            // Per-quad UVs let the fragment shader soften particle silhouettes
            // instead of drawing every dust puff/leaf as a hard-edged rectangle.
            offRoadParticleVertices_[base]=makeVertex(p0,{0.0F,0.0F});
            offRoadParticleVertices_[base+1U]=makeVertex(p1,{1.0F,0.0F});
            offRoadParticleVertices_[base+2U]=makeVertex(p2,{1.0F,1.0F});
            offRoadParticleVertices_[base+3U]=makeVertex(p3,{0.0F,1.0F});
        }
        if(!offRoadParticlesUploaded_) {
            offRoadParticlesGpu_.upload(offRoadParticleVertices_,offRoadParticleIndices_,GL_DYNAMIC_DRAW);
            offRoadParticlesUploaded_=true;
        } else {
            offRoadParticlesGpu_.updateVertices(offRoadParticleVertices_);
        }
        glEnable(GL_BLEND);
        glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);
        glDepthMask(GL_FALSE);
        drawMesh(offRoadParticlesGpu_,glm::mat4(1.0F),4);
        glDepthMask(GL_TRUE);
        glDisable(GL_BLEND);
    }
    drawHud(width,height,car.state.speedMph,showTouchHud,distanceMeters,
        bestDistanceMeters,notification);
    glActiveTexture(GL_TEXTURE1);
    glBindTexture(GL_TEXTURE_2D,0);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D,0);
}

} // namespace racing::render
