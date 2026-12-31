#include "physics/car.hpp"

#include "world/noise.hpp"
#include "world/terrain.hpp"

#include <algorithm>
#include <cmath>

namespace racing::physics {
namespace {
constexpr double kMaxSteeringAngle=0.46,kSteeringResponse=19,kSteeringReturn=9,kMaxYawRate=0.48;
constexpr double kYawResponse=14,kReleaseYawResponse=18,kReverseAcceleration=16,kMaxReverseMph=24;
constexpr double kMaxPhysicsStep=1.0/120.0,kCarBodyBottomOffset=0.05,kOrientationResponse=48;
constexpr double kRoadContactEpsilon=0.025,kGravity=22;
constexpr int kMaxPhysicsSubsteps=8;

[[nodiscard]] double clamp(double value,double minimum,double maximum) noexcept {
    return std::max(minimum,std::min(maximum,value));
}
[[nodiscard]] glm::dvec2 orientationFromNormal(const world::TrackProjection& projection) noexcept {
    const double forwardX=std::sin(projection.heading),forwardZ=std::cos(projection.heading);
    const double rightX=std::cos(projection.heading),rightZ=-std::sin(projection.heading);
    const double forwardNormal=projection.normal.x*forwardX+projection.normal.z*forwardZ;
    const double rightNormal=projection.normal.x*rightX+projection.normal.z*rightZ;
    return {
        std::atan2(-forwardNormal,projection.normal.y),
        std::asin(clamp(-rightNormal,-1.0,1.0))
    };
}
[[nodiscard]] double groundHeight(
    const CarState& car,const world::TrackWorld& track,
    world::TrackProjection* projectionOut=nullptr
) noexcept {
    world::TrackProjection projection{};
    const bool hasRoad=track.projectPosition(car.x,car.z,projection,false,0.0);
    if(projectionOut!=nullptr&&hasRoad)*projectionOut=projection;
    const auto biome=world::biomeAtWorldPosition(car.x,car.z,track.seed());
    // terrainSurfaceHeightAt deliberately lowers the visible ground by the
    // road-clearance amount so the terrain mesh cannot z-fight with the road.
    // Physics must add that offset back to contact the actual visible surface.
    return world::terrainSurfaceHeightAt(
        car.x,car.z,0.0,world::kWorldTerrainAmplitude,
        hasRoad?&projection:nullptr,biome,track.seed())+world::kRoadClearance;
}
} // namespace

double normalizeAngle(double angle) noexcept {
    return std::atan2(std::sin(angle),std::cos(angle));
}

void updateCarPhysics(
    CarState& car,const DrivingInput& input,double deltaTime,world::SurfaceType surface,
    double tractionMultiplier,double speedLimitMultiplier
) noexcept {
    (void)surface;
    (void)tractionMultiplier;
    (void)speedLimitMultiplier;
    const double dt=clamp(deltaTime,0.0,0.05);
    const double speedFactor=clamp(std::sqrt(std::max(std::abs(car.speedMph),1.0)/105.0),0.25,1.35);
    double speedChange=0.0;
    if(input.brake) speedChange=(car.speedMph>0.5?-72.0:-kReverseAcceleration)*dt;
    else if(input.throttle) speedChange=28.0*dt;
    else if(car.speedMph>0.0) speedChange=-5.5*dt;
    else if(car.speedMph<0.0) speedChange=5.5*dt;
    car.speedMph=clamp(car.speedMph+speedChange,-kMaxReverseMph,145.0);

    const double target=-static_cast<double>(input.steer)*kMaxSteeringAngle;
    const double steerResponse=input.steer==0?kSteeringReturn:kSteeringResponse;
    const double steerBlend=1.0-std::exp(-steerResponse*dt);
    car.steeringAngle+=(target-car.steeringAngle)*steerBlend;
    const double steeringRatio=car.steeringAngle/kMaxSteeringAngle;
    const double direction=car.speedMph<0.0?-1.0:1.0;
    const double targetYaw=input.steer==0?0.0:steeringRatio*kMaxYawRate*speedFactor*direction;
    const double yawResponse=input.steer==0?kReleaseYawResponse:kYawResponse;
    const double yawBlend=1.0-std::exp(-yawResponse*dt);
    car.yawRate+=(targetYaw-car.yawRate)*yawBlend;
    car.worldHeading=normalizeAngle(car.worldHeading+car.yawRate*dt);

    const double speedMetresPerSecond=car.speedMph*0.44704;
    car.x+=std::sin(car.worldHeading)*speedMetresPerSecond*dt;
    car.z+=std::cos(car.worldHeading)*speedMetresPerSecond*dt;
    car.totalDistanceMeters+=std::max(0.0,speedMetresPerSecond)*dt;
}

BoundaryResult evaluateRoadBoundary(
    CarState& car,double lateralPosition,double roadHeading,double roadHalfWidth,double deltaTime
) noexcept {
    (void)deltaTime;
    car.lateralPosition=lateralPosition;
    car.headingAngle=normalizeAngle(car.worldHeading-roadHeading);
    const double halfWidth=std::max(1.0,roadHalfWidth);
    const double headingOffset=std::sin(car.headingAngle)*(2.4/halfWidth);
    const double carWidthRatio=1.5/halfWidth;
    const double extent=std::max(
        std::abs(car.lateralPosition+headingOffset)+carWidthRatio,
        std::abs(car.lateralPosition-headingOffset)+carWidthRatio);
    BoundaryResult result;
    result.footprintExtent=extent;
    result.roadCondition=extent>1.0?BoundaryResult::RoadCondition::Outside:
        (extent>0.86?BoundaryResult::RoadCondition::Shoulder:BoundaryResult::RoadCondition::Asphalt);
    result.crashed=false;
    return result;
}

CarController::CarController(const world::TrackWorld& track) {
    world::PathSample start{};
    if(track.sampleAt(42.0,start)) {
        state.x=start.position.x;state.z=start.position.z;state.distance=start.distance;
        state.worldHeading=start.heading;height=start.position.y-kCarBodyBottomOffset;
        pitch=start.pitch;bank=start.bank;
    }
}

bool CarController::update(world::TrackWorld& track,const DrivingInput& input,double deltaTime,
                           std::span<const world::PropCollider> colliders) {
    if(crashed)return true;
    const double dt=clamp(deltaTime,0.0,0.05);
    if(dt<=0.0)return false;
    const int steps=std::min(kMaxPhysicsSubsteps,
        std::max(1,static_cast<int>(std::ceil(dt/kMaxPhysicsStep))));
    const double stepTime=dt/static_cast<double>(steps);

    for(int step=0;step<steps;++step) {
        // Vehicle movement is deliberately independent of road projection.
        // The exact same engine, steering and braking model runs everywhere.
        updateCarPhysics(state,input,stepTime,world::SurfaceType::Asphalt,1.0,1.0);

        // Circle-vs-circle checks are cheap enough for the fixed 120 Hz step.
        for(const auto& collider:colliders) {
            const double dx=state.x-collider.x,dz=state.z-collider.z;
            const double minimum=collider.radius+1.12;
            const double distanceSquared=dx*dx+dz*dz;
            if(distanceSquared>=minimum*minimum)continue;
            if(collider.crashOnHit) {crashed=true;return true;}
            const double distance=std::sqrt(std::max(distanceSquared,1.0e-8));
            const double push=(minimum-distance)+0.025;
            const double nx=distance>1.0e-4?dx/distance:std::cos(state.worldHeading);
            const double nz=distance>1.0e-4?dz/distance:-std::sin(state.worldHeading);
            state.x+=nx*push;state.z+=nz*push;
            state.speedMph*=0.72;
            state.yawRate+=((nx*std::cos(state.worldHeading)-nz*std::sin(state.worldHeading))>=0.0?1.0:-1.0)*0.12;
            break;
        }

        world::TrackProjection projection{};
        const double groundY=groundHeight(state,track,&projection);
        const bool hasRoad=track.projectPosition(state.x,state.z,projection,false,0.0);
        if(hasRoad) {
            state.distance=projection.distance;
            (void)evaluateRoadBoundary(state,
                projection.lateralOffset/std::max(1.0,projection.roadHalfWidth),
                projection.heading,projection.roadHalfWidth,stepTime);
            if(std::abs(projection.lateralOffset)<=projection.roadHalfWidth)
                state.offRoadTime=std::max(0.0,state.offRoadTime-stepTime*2.8);
            else
                state.offRoadTime+=stepTime;
        } else {
            state.offRoadTime+=stepTime;
            state.lateralPosition=0.0;
        }

        double targetPitch=0.0,targetBank=0.0;
        bool launch=false;
        if(hasRoad&&std::abs(projection.lateralOffset)<=projection.roadHalfWidth) {
            const glm::dvec2 orientation=orientationFromNormal(projection);
            targetPitch=orientation.x;
            targetBank=orientation.y;
            launch=!airborne&&projection.launchRamp&&targetPitch>0.12&&state.speedMph>38.0;
        }
        const double orientationBlend=1.0-std::exp(-kOrientationResponse*stepTime);
        pitch+=normalizeAngle(targetPitch-pitch)*orientationBlend;
        bank+=normalizeAngle(targetBank-bank)*orientationBlend;

        if(launch) {
            const double speed=state.speedMph*0.44704;
            verticalVelocity=std::max(10.0,speed*std::sin(targetPitch)+10.0);
            airborne=true;
        }
        const double groundRootY=groundY-kCarBodyBottomOffset;
        if(airborne) {
            verticalVelocity-=kGravity*stepTime;
            const double nextHeight=height+verticalVelocity*stepTime;
            if(nextHeight+kCarBodyBottomOffset<=groundY+kRoadContactEpsilon) {
                height=groundRootY;verticalVelocity=0.0;airborne=false;
            } else height=nextHeight;
        } else {
            height=groundRootY;
            verticalVelocity=0.0;
        }
    }
    return false;
}

void CarController::restart(world::TrackWorld& track,std::uint32_t seed,double startDistance) {
    track.reset(seed);
    world::PathSample start{};
    (void)track.sampleAt(startDistance,start);
    state={};
    state.x=start.position.x;state.z=start.position.z;state.distance=start.distance;state.worldHeading=start.heading;
    height=start.position.y-kCarBodyBottomOffset;verticalVelocity=0.0;
    pitch=start.pitch;bank=start.bank;airborne=false;crashed=false;
}

} // namespace racing::physics
