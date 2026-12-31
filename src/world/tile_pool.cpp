#include "world/tile_pool.hpp"

#include "world/noise.hpp"
#include "world/random.hpp"
#include "world/terrain.hpp"

#include <glm/gtc/matrix_transform.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <numbers>

namespace racing::world {
namespace {
constexpr std::size_t kMaxPropsPerTile=24U;
constexpr double kTerrainHalfWidth=240.0;
constexpr double kCarReferenceLength=4.0;
constexpr double kCarReferenceWidth=2.0;

enum class PropKind : std::uint8_t {
    Pine,
    Deciduous,
    Boulder,
    Cactus,
    Mesa,
    SnowPine,
    SnowRock,
    GrassClump,
    ChevronLeft,
    ChevronRight
};

[[nodiscard]] glm::vec3 toFloat(const glm::dvec3& value) {
    return {static_cast<float>(value.x),static_cast<float>(value.y),static_cast<float>(value.z)};
}
[[nodiscard]] double clamp(double value,double lo,double hi) {
    return std::max(lo,std::min(hi,value));
}

void appendVertex(CpuMesh& mesh,const glm::dvec3& position,const glm::dvec3& normal,
                  const glm::vec2& uv,const glm::vec3& color) {
    mesh.vertices.push_back({toFloat(position),glm::vec3(normal),uv,color});
}

void appendBox(CpuMesh& mesh,const glm::dvec3& center,const glm::dvec3& size,
               double yaw,const glm::vec3& color,double tiltX=0.0,double tiltZ=0.0) {
    const std::array<glm::dvec3,8> points{{
        {-0.5,-0.5,-0.5},{0.5,-0.5,-0.5},{0.5,0.5,-0.5},{-0.5,0.5,-0.5},
        {-0.5,-0.5,0.5},{0.5,-0.5,0.5},{0.5,0.5,0.5},{-0.5,0.5,0.5}
    }};
    const std::array<std::array<int,4>,6> faces{{
        {{0,1,2,3}},{{5,4,7,6}},{{4,0,3,7}},{{1,5,6,2}},{{3,2,6,7}},{{4,5,1,0}}
    }};
    const std::array<glm::dvec3,6> normals{{
        {0,0,-1},{0,0,1},{-1,0,0},{1,0,0},{0,1,0},{0,-1,0}
    }};
    const glm::dmat4 transform=
        glm::translate(glm::dmat4(1.0),center)*
        glm::rotate(glm::dmat4(1.0),yaw,glm::dvec3(0,1,0))*
        glm::rotate(glm::dmat4(1.0),tiltZ,glm::dvec3(0,0,1))*
        glm::rotate(glm::dmat4(1.0),tiltX,glm::dvec3(1,0,0))*
        glm::scale(glm::dmat4(1.0),size);
    const glm::dmat3 normalMatrix=glm::transpose(glm::inverse(glm::dmat3(transform)));
    for(std::size_t face=0;face<faces.size();++face) {
        const auto base=static_cast<std::uint32_t>(mesh.vertices.size());
        const glm::dvec3 normal=glm::normalize(normalMatrix*normals[face]);
        for(int corner=0;corner<4;++corner) {
            const auto local=points[static_cast<std::size_t>(faces[face][static_cast<std::size_t>(corner)])];
            const glm::dvec3 world=glm::dvec3(transform*glm::dvec4(local,1.0));
            const glm::vec2 uv((corner==1||corner==2)?1.0F:0.0F,(corner>=2)?1.0F:0.0F);
            appendVertex(mesh,world,normal,uv,color);
        }
        mesh.indices.insert(mesh.indices.end(),{base,base+1U,base+2U,base,base+2U,base+3U});
    }
}

void appendCone(CpuMesh& mesh,const glm::dvec3& center,double radius,double height,double yaw,
                const glm::vec3& color,int sides=9) {
    for(int side=0;side<sides;++side) {
        const double a0=2.0*std::numbers::pi*side/sides+yaw;
        const double a1=2.0*std::numbers::pi*(side+1)/sides+yaw;
        const glm::dvec3 p0(center.x+radius*std::cos(a0),center.y,center.z+radius*std::sin(a0));
        const glm::dvec3 p1(center.x+radius*std::cos(a1),center.y,center.z+radius*std::sin(a1));
        const glm::dvec3 apex(center.x,center.y+height,center.z);
        const glm::dvec3 n0=glm::normalize(glm::dvec3(std::cos(a0),radius/height,std::sin(a0)));
        const glm::dvec3 n1=glm::normalize(glm::dvec3(std::cos(a1),radius/height,std::sin(a1)));
        const auto base=static_cast<std::uint32_t>(mesh.vertices.size());
        appendVertex(mesh,apex,glm::normalize(n0+n1),{0.5F,1},color);
        appendVertex(mesh,p0,n0,{0,0},color);
        appendVertex(mesh,p1,n1,{1,0},color);
        mesh.indices.insert(mesh.indices.end(),{base,base+1U,base+2U});
    }
}

void appendRock(CpuMesh& mesh,const glm::dvec3& center,double scale,double yaw,const glm::vec3& color) {
    const std::array<glm::dvec3,6> points{{
        {0,0.65,0},{0,-0.55,0},{-0.6,0,0},{0.6,0,0},{0,0,0.65},{0,0,-0.65}
    }};
    const std::array<std::array<int,3>,8> triangles{{
        {{0,2,4}},{{0,4,3}},{{0,3,5}},{{0,5,2}},
        {{1,4,2}},{{1,3,4}},{{1,5,3}},{{1,2,5}}
    }};
    for(const auto& triangle:triangles) {
        const glm::dvec3 a=points[static_cast<std::size_t>(triangle[0])];
        const glm::dvec3 b=points[static_cast<std::size_t>(triangle[1])];
        const glm::dvec3 c=points[static_cast<std::size_t>(triangle[2])];
        const glm::dvec3 normal=glm::normalize(glm::cross(b-a,c-a));
        const auto base=static_cast<std::uint32_t>(mesh.vertices.size());
        for(const auto& point:{a,b,c}) {
            const double x=point.x*scale,z=point.z*scale,y=point.y*scale;
            const glm::dvec3 rotated(
                x*std::cos(yaw)+z*std::sin(yaw),
                y,
                -x*std::sin(yaw)+z*std::cos(yaw)
            );
            appendVertex(mesh,center+rotated,normal,{static_cast<float>(point.x+0.5),static_cast<float>(point.z+0.5)},color);
        }
        mesh.indices.insert(mesh.indices.end(),{base,base+1U,base+2U});
    }
}

[[nodiscard]] bool projectChunk(const TrackChunk& chunk,double x,double z,TrackProjection& output) {
    double best=std::numeric_limits<double>::infinity();
    bool found=false;
    for(std::size_t i=0;i+1U<chunk.points.size();++i) {
        const auto& start=chunk.points[i];
        const auto& end=chunk.points[i+1U];
        const glm::dvec2 delta(end.position.x-start.position.x,end.position.z-start.position.z);
        const double lengthSquared=glm::dot(delta,delta);
        if(lengthSquared<=0.0001)continue;
        const glm::dvec2 relative(x-start.position.x,z-start.position.z);
        const double t=clamp(glm::dot(relative,delta)/lengthSquared,0.0,1.0);
        const glm::dvec2 closest(start.position.x+delta.x*t,start.position.z+delta.y*t);
        const glm::dvec2 difference(x-closest.x,z-closest.y);
        const double distanceSquared=glm::dot(difference,difference);
        if(distanceSquared>=best)continue;
        const double headingDelta=std::atan2(std::sin(end.heading-start.heading),std::cos(end.heading-start.heading));
        const double heading=std::atan2(std::sin(start.heading+headingDelta*t),std::cos(start.heading+headingDelta*t));
        output.center={closest.x,start.position.y+(end.position.y-start.position.y)*t,closest.y};
        output.heading=heading;
        output.bank=start.bank+(end.bank-start.bank)*t;
        output.lateralOffset=difference.x*std::cos(heading)-difference.y*std::sin(heading);
        output.roadHalfWidth=chunk.roadHalfWidth;
        output.biome=chunk.biome;
        best=distanceSquared;
        found=true;
    }
    const double blendRadius=chunk.roadHalfWidth+kShoulderClearance+kTerrainBlendWidth;
    return found&&best<=blendRadius*blendRadius;
}

[[nodiscard]] double sampleTerrain(const TrackChunk& chunk,double x,double z,double fallback) {
    TrackProjection projection{};
    const bool hasProjection=projectChunk(chunk,x,z,projection);
    return terrainSurfaceHeightAt(x,z,fallback,kWorldTerrainAmplitude,
        hasProjection?&projection:nullptr,chunk.biome,chunk.worldSeed);
}

[[nodiscard]] glm::vec3 propColor(PropKind kind) {
    switch(kind) {
        case PropKind::Pine:return {0.15F,0.37F,0.23F};
        case PropKind::Deciduous:return {0.34F,0.55F,0.27F};
        case PropKind::Boulder:return {0.43F,0.42F,0.39F};
        case PropKind::Cactus:return {0.23F,0.44F,0.27F};
        case PropKind::Mesa:return {0.66F,0.30F,0.17F};
        case PropKind::SnowPine:return {0.72F,0.84F,0.88F};
        case PropKind::SnowRock:return {0.82F,0.88F,0.91F};
        case PropKind::GrassClump:return {0.48F,0.61F,0.25F};
        case PropKind::ChevronLeft:
        case PropKind::ChevronRight:return {0.84F,0.15F,0.12F};
    }
    return glm::vec3(0.5F);
}

void appendProps(TrackTile& tile,const TrackChunk& chunk) {
    SeededRandom random(chunk.seed);
    const double minOffset=chunk.roadHalfWidth+18.0;
    const double maxOffset=kTerrainHalfWidth-12.0;

    for(std::size_t index=0;index<kMaxPropsPerTile;++index) {
        if(chunk.points.empty())break;
        const std::size_t sampleIndex=std::min(chunk.points.size()-1U,
            static_cast<std::size_t>(std::floor(((index+0.5)/kMaxPropsPerTile)*(chunk.points.size()-1U))));
        const auto& point=chunk.points[sampleIndex];
        const int side=index%2U==0U?-1:1;
        const double offset=minOffset+std::pow(random.next(),0.78)*(maxOffset-minOffset);
        const double lateral=offset*side;
        const double x=point.position.x+std::cos(point.heading)*lateral;
        const double z=point.position.z-std::sin(point.heading)*lateral;

        // Choose each prop from the climate field at its own world coordinate.
        // One streamed chunk can therefore contain multiple natural terrain types.
        const BiomeId localBiome=biomeAtWorldPosition(x,z,chunk.worldSeed);
        std::array<PropKind,3> kinds{};
        if(localBiome==BiomeId::Desert)kinds={PropKind::Cactus,PropKind::Boulder,PropKind::Mesa};
        else if(localBiome==BiomeId::Forest)kinds={PropKind::Pine,PropKind::Deciduous,PropKind::Boulder};
        else if(localBiome==BiomeId::Grassland)kinds={PropKind::GrassClump,PropKind::GrassClump,PropKind::Boulder};
        else if(localBiome==BiomeId::Snow)kinds={PropKind::SnowPine,PropKind::SnowRock,PropKind::SnowRock};
        else kinds={PropKind::Pine,PropKind::Boulder,PropKind::Mesa};

        const PropKind kind=kinds[static_cast<std::size_t>(random.integer(0,2))];
        const bool isTree=kind==PropKind::Pine||kind==PropKind::SnowPine||kind==PropKind::Deciduous;
        const bool isRock=kind==PropKind::Boulder||kind==PropKind::SnowRock;
        const bool isGrass=kind==PropKind::GrassClump;
        // The visible tree height is 3.05 scale units; choose it as a
        // car-length multiple. Rocks are sized from the 2 m car width.
        const double scale=isTree
            ?(kCarReferenceLength*(1.35+random.next()*0.9))/3.05
            :isRock?(kCarReferenceWidth*(0.55+random.next()*0.85))/1.2
            :isGrass?(0.75+random.next()*0.75)
            :(kCarReferenceLength*(0.30+random.next()*0.22))/2.1;
        const double ground=sampleTerrain(chunk,x,z,point.position.y);
        const double step=2.0;
        const double slopeX=(sampleTerrain(chunk,x+step,z,point.position.y)-sampleTerrain(chunk,x-step,z,point.position.y))/(step*2.0);
        const double slopeZ=(sampleTerrain(chunk,x,z+step,point.position.y)-sampleTerrain(chunk,x,z-step,point.position.y))/(step*2.0);
        const double bias=(kind==PropKind::Pine||kind==PropKind::SnowPine||kind==PropKind::Deciduous)?0.18:
            (kind==PropKind::Boulder||kind==PropKind::SnowRock)?0.72:(kind==PropKind::Mesa?0.35:0.22);
        const double tiltX=-std::atan(slopeZ)*bias,tiltZ=std::atan(slopeX)*bias;
        const double yaw=random.next()*2.0*std::numbers::pi;
        const glm::dvec3 origin(x,ground-0.2,z);
        const glm::vec3 foliage=propColor(kind);
        const glm::vec3 bark(0.34F,0.23F,0.15F);

        double colliderRadius=0.0;
        bool crashOnHit=false;
        if(kind==PropKind::Pine||kind==PropKind::SnowPine) {
            appendBox(tile.props,origin+glm::dvec3(0,0.8*scale,0),
                glm::dvec3(0.25*scale,1.6*scale,0.25*scale),yaw,bark,tiltX,tiltZ);
            appendCone(tile.props,origin+glm::dvec3(0,1.0*scale,0),
                0.75*scale,1.7*scale,yaw,foliage);
            appendCone(tile.props,origin+glm::dvec3(0,1.9*scale,0),
                0.52*scale,1.35*scale,yaw,foliage);
            colliderRadius=0.34*scale;crashOnHit=true;
        } else if(kind==PropKind::Deciduous) {
            appendBox(tile.props,origin+glm::dvec3(0,0.85*scale,0),
                glm::dvec3(0.28*scale,1.7*scale,0.28*scale),yaw,bark,tiltX,tiltZ);
            appendRock(tile.props,origin+glm::dvec3(0,2.2*scale,0),1.5*scale,yaw,foliage);
            colliderRadius=0.38*scale;crashOnHit=true;
        } else if(kind==PropKind::Boulder||kind==PropKind::SnowRock) {
            appendRock(tile.props,origin+glm::dvec3(0,0.55*scale,0),1.25*scale,yaw,foliage);
            colliderRadius=0.82*scale;crashOnHit=scale>=1.75;
        } else if(kind==PropKind::GrassClump) {
            appendCone(tile.props,origin+glm::dvec3(-0.20*scale,0.04*scale,0),
                0.24*scale,0.54*scale,yaw,foliage,5);
            appendCone(tile.props,origin+glm::dvec3(0.18*scale,0.04*scale,0.08*scale),
                0.21*scale,0.43*scale,yaw+1.1,foliage*1.04F,5);
            appendCone(tile.props,origin+glm::dvec3(0.02*scale,0.04*scale,-0.18*scale),
                0.18*scale,0.36*scale,yaw+2.0,foliage*0.92F,5);
        } else if(kind==PropKind::Cactus) {
            appendBox(tile.props,origin+glm::dvec3(0,1.05*scale,0),
                glm::dvec3(0.34*scale,2.1*scale,0.34*scale),yaw,foliage);
            appendBox(tile.props,origin+glm::dvec3(-0.36*scale,1.25*scale,0),
                glm::dvec3(0.2*scale,0.9*scale,0.2*scale),yaw,foliage);
            appendBox(tile.props,origin+glm::dvec3(0.36*scale,1.7*scale,0),
                glm::dvec3(0.2*scale,0.85*scale,0.2*scale),yaw,foliage);
            colliderRadius=0.38*scale;
        } else {
            appendBox(tile.props,origin+glm::dvec3(0,1.0*scale,0),
                glm::dvec3(2.4*scale,2.0*scale,2.4*scale),yaw,foliage);
            appendBox(tile.props,origin+glm::dvec3(0,2.15*scale,0),
                glm::dvec3(3.0*scale,0.3*scale,2.8*scale),yaw,foliage*1.05F);
            colliderRadius=1.65*scale;crashOnHit=true;
        }
        if(colliderRadius>0.0)tile.colliders.push_back({x,z,colliderRadius,crashOnHit});
    }

    if(std::abs(chunk.turnAngle)>=1.05) {
        const PropKind warning=chunk.turnAngle<0?PropKind::ChevronLeft:PropKind::ChevronRight;
        const int side=warning==PropKind::ChevronLeft?1:-1;
        for(const std::size_t sampleIndex:{8U,16U,24U,32U}) {
            if(sampleIndex>=chunk.points.size())continue;
            const auto& point=chunk.points[sampleIndex];
            const double lateral=(chunk.roadHalfWidth+12.0)*side;
            const double x=point.position.x+std::cos(point.heading)*lateral;
            const double z=point.position.z-std::sin(point.heading)*lateral;
            const double y=sampleTerrain(chunk,x,z,point.position.y)-0.04;
            const glm::dvec3 origin(x,y,z);
            appendBox(tile.props,origin+glm::dvec3(0,0.95,0),{0.12,1.9,0.12},point.heading,{0.18F,0.19F,0.20F});
            appendBox(tile.props,origin+glm::dvec3(0,2.05,0),{1.75,0.92,0.16},point.heading,{0.84F,0.15F,0.12F});
            for(const double stripeX:{-0.48,0.0,0.48}) {
                appendBox(tile.props,origin+glm::dvec3(stripeX,2.05,0.10),{0.13,0.74,0.08},
                    point.heading,{0.96F,0.93F,0.85F});
            }
        }
    }
}
} // namespace

std::unique_ptr<TrackTile> TilePool::acquire() {
    if(freeTiles_.empty())return std::make_unique<TrackTile>();
    auto tile=std::move(freeTiles_.back());
    freeTiles_.pop_back();
    return tile;
}
void TilePool::release(std::unique_ptr<TrackTile> tile) {
    if(!tile)return;
    tile->road.clear();tile->rails.clear();tile->props.clear();tile->colliders.clear();
    if(freeTiles_.size()<capacity_)freeTiles_.push_back(std::move(tile));
}
void TilePool::sync(const TrackWorld& world) {
    std::vector<std::size_t> desired;
    desired.reserve(world.chunks().size());
    for(const auto& chunk:world.chunks()) {
        desired.push_back(chunk->index);
        auto found=activeTiles_.find(chunk->index);
        if(found==activeTiles_.end()) {
            auto tile=acquire();
            buildTile(*tile,*chunk);
            activeTiles_.emplace(chunk->index,std::move(tile));
        } else if(found->second->seed!=chunk->seed) {
            buildTile(*found->second,*chunk);
        }
    }
    for(auto it=activeTiles_.begin();it!=activeTiles_.end();) {
        if(std::find(desired.begin(),desired.end(),it->first)==desired.end()) {
            auto tile=std::move(it->second);
            it=activeTiles_.erase(it);
            release(std::move(tile));
        } else ++it;
    }
    activeView_.clear();
    activeView_.reserve(activeTiles_.size());
    for(auto& [index,tile]:activeTiles_){(void)index;activeView_.push_back(tile.get());}
    std::sort(activeView_.begin(),activeView_.end(),
        [](const TrackTile* a,const TrackTile* b){return a->chunkIndex<b->chunkIndex;});
}

void TilePool::buildTile(TrackTile& tile,const TrackChunk& chunk) {
    tile.chunkIndex=chunk.index;tile.seed=chunk.seed;tile.biome=chunk.biome;tile.roadHalfWidth=chunk.roadHalfWidth;
    tile.road.clear();tile.rails.clear();tile.props.clear();tile.colliders.clear();
    const double texturePhase=std::fmod(std::fmod(chunk.startDistance,12.0)+12.0,12.0)/12.0;
    for(std::size_t index=0;index<chunk.points.size();++index) {
        const auto& point=chunk.points[index];
        const double rightX=std::cos(point.heading),rightZ=-std::sin(point.heading);
        for(const double side:{-1.0,1.0}) {
            const glm::dvec3 position(
                point.position.x+rightX*chunk.roadHalfWidth*side,
                point.position.y+std::sin(point.bank)*chunk.roadHalfWidth*side,
                point.position.z+rightZ*chunk.roadHalfWidth*side
            );
            const glm::vec3 normal=glm::normalize(glm::vec3(
                -std::sin(point.pitch)*std::sin(point.heading),
                std::cos(point.pitch),
                -std::sin(point.pitch)*std::cos(point.heading)
            ));
            const float uvV=static_cast<float>(texturePhase+(point.distance-chunk.startDistance)/12.0);
            const glm::vec3 asphaltColor=chunk.biome==BiomeId::Snow?glm::vec3(0.28F,0.31F,0.34F):
                chunk.biome==BiomeId::Desert?glm::vec3(0.26F,0.27F,0.28F):
                chunk.biome==BiomeId::Mountain?glm::vec3(0.23F,0.25F,0.25F):glm::vec3(0.22F,0.25F,0.22F);
            glm::vec3 color=asphaltColor;
            if(chunk.surface==SurfaceType::Gravel)
                color=chunk.biome==BiomeId::Desert?glm::vec3(0.47F,0.34F,0.22F):
                    glm::vec3(0.39F,0.34F,0.25F);
            else if(chunk.surface==SurfaceType::Mud)
                color={0.29F,0.22F,0.16F};
            else if(chunk.surface==SurfaceType::Ice)
                color={0.48F,0.61F,0.68F};
            tile.road.vertices.push_back({toFloat(position),normal,{side<0.0?0.0F:1.0F,uvV},color});
        }
        const double railOffset=chunk.roadHalfWidth+0.35;
        for(const double side:{-1.0,1.0}) {
            const glm::dvec3 railPos(
                point.position.x+rightX*railOffset*side,
                point.position.y+std::sin(point.bank)*railOffset*side+0.31,
                point.position.z+rightZ*railOffset*side
            );
            appendBox(tile.rails,railPos,{0.22,0.62,0.22},point.heading,{0.68F,0.69F,0.67F});
        }
        if(index>0) {
            const auto prev=static_cast<std::uint32_t>((index-1U)*2U);
            const auto base=static_cast<std::uint32_t>(index*2U);
            tile.road.indices.insert(tile.road.indices.end(),{prev,base,prev+1U,prev+1U,base,base+1U});
        }
    }
    appendProps(tile,chunk);
}

} // namespace racing::world
