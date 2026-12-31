#include "physics/car.hpp"
#include "world/noise.hpp"

#include <algorithm>
#include <cmath>

namespace racing::physics {
namespace {
constexpr double kMaxSteeringAngle=0.46,kSteeringResponse=19,kSteeringReturn=9,kMaxYawRate=0.48;
constexpr double kYawResponse=14,kReleaseYawResponse=18,kReverseAcceleration=16,kMaxReverseMph=24;
constexpr double kSafeFootprintLimit=0.86;
constexpr double kMaxSpeedMph=145,kEngineAcceleration=28,kServiceBraking=72,kCoastDeceleration=5.5;
constexpr double kMaxPhysicsStep=1.0/120.0,kCarBodyBottomOffset=0.325,kOrientationResponse=48;
constexpr double kRoadContactEpsilon=0.025,kGravity=22;
constexpr int kMaxPhysicsSubsteps=8;

[[nodiscard]] double clamp(double value,double minimum,double maximum) noexcept {
    return std::max(minimum,std::min(maximum,value));
}
[[nodiscard]] double roadHeightUnderCar(const world::TrackProjection& projection) noexcept {
    return projection.center.y+std::sin(projection.bank)*projection.lateralOffset;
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
} // namespace

double normalizeAngle(double angle) noexcept {
    return std::atan2(std::sin(angle),std::cos(angle));
}

void updateCarPhysics(
    CarState& car,const DrivingInput& input,double deltaTime,world::SurfaceType surface,
    double tractionMultiplier,double speedLimitMultiplier
) noexcept {
    const double dt=clamp(deltaTime,0.0,0.05);
    const double grip=world::surfaceGrip(surface)*clamp(tractionMultiplier,0.15,1.0);
    const double speedLimit=kMaxSpeedMph*clamp(speedLimitMultiplier,0.25,1.0);
    const double speedFactor=clamp(std::sqrt(std::max(std::abs(car.speedMph),1.0)/105.0),0.25,1.35);
    double speedChange=0.0;
    if(input.brake) speedChange=(car.speedMph>0.5?-kServiceBraking:-kReverseAcceleration)*dt;
    else if(input.throttle) speedChange=kEngineAcceleration*dt;
    else if(car.speedMph>0.0) speedChange=-kCoastDeceleration*dt;
    else if(car.speedMph<0.0) speedChange=kCoastDeceleration*dt;
    // Reduce excess speed progressively when leaving the road instead of
    // snapping the vehicle instantly down to the off-road speed target.
    if(car.speedMph>speedLimit)
        speedChange-=std::min(45.0,(car.speedMph-speedLimit)*2.0)*dt;
    car.speedMph=clamp(car.speedMph+speedChange,-kMaxReverseMph,kMaxSpeedMph);

    const double target=-static_cast<double>(input.steer)*kMaxSteeringAngle;
    const double steerResponse=input.steer==0?kSteeringReturn:kSteeringResponse;
    const double steerBlend=1.0-std::exp(-steerResponse*dt);
    car.steeringAngle+=(target-car.steeringAngle)*steerBlend;
    const double steeringRatio=car.steeringAngle/kMaxSteeringAngle;
    const double direction=car.speedMph<0.0?-1.0:1.0;
    const double targetYaw=input.steer==0?0.0:
        steeringRatio*kMaxYawRate*speedFactor*grip*direction;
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
    const double dt=clamp(deltaTime,0.0,0.05);
    car.lateralPosition=lateralPosition;
    car.headingAngle=normalizeAngle(car.worldHeading-roadHeading);
    const double safeHalfWidth=std::max(1.0,roadHalfWidth);
    const double carWidthRatio=1.5/safeHalfWidth;
    const double axleRatio=2.4/safeHalfWidth;
    const double headingOffset=std::sin(car.headingAngle)*axleRatio;
    const double frontExtent=std::abs(car.lateralPosition+headingOffset)+carWidthRatio;
    const double rearExtent=std::abs(car.lateralPosition-headingOffset)+carWidthRatio;
    const double extent=std::max(frontExtent,rearExtent);

    BoundaryResult result;
    result.footprintExtent=extent;
    if(extent>kSafeFootprintLimit) {
        result.roadCondition=extent>1.0?BoundaryResult::RoadCondition::Outside:BoundaryResult::RoadCondition::Shoulder;
        car.offRoadTime+=dt;
        const double deceleration=dt*(result.roadCondition==BoundaryResult::RoadCondition::Outside?34.0:17.0);
        if(car.speedMph>0.0) car.speedMph=std::max(0.0,car.speedMph-deceleration);
        else if(car.speedMph<0.0) car.speedMph=std::min(0.0,car.speedMph+deceleration);
    } else {
        car.offRoadTime=std::max(0.0,car.offRoadTime-dt*2.8);
    }
    // Leaving the road is recoverable. Only explicit world/projection failures
    // or future gameplay hazards should end a run.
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

bool CarController::update(world::TrackWorld& track,const DrivingInput& input,double deltaTime) {
    if(crashed)return true;
    const double dt=clamp(deltaTime,0.0,0.05);
    if(dt<=0.0)return false;
    const int steps=std::min(kMaxPhysicsSubsteps,
        std::max(1,static_cast<int>(std::ceil(dt/kMaxPhysicsStep))));
    const double stepTime=dt/static_cast<double>(steps);

    for(int step=0;step<steps;++step) {
        world::TrackProjection before{};
        const bool hasPreferredDistance=state.offRoadTime<=0.0;
        if(!track.projectPosition(state.x,state.z,before,hasPreferredDistance,state.distance)) {
            // Beyond the indexed road margin, keep the car controllable on the
            // seeded terrain. The driver can turn around and rejoin the road.
            updateCarPhysics(state,input,stepTime,world::SurfaceType::Gravel,0.25,0.30);
            height=world::terrainHeightAt(state.x,state.z,world::kWorldTerrainAmplitude,track.seed())
                -kCarBodyBottomOffset;
            pitch=0.0;bank=0.0;verticalVelocity=0.0;airborne=false;
            state.offRoadTime+=stepTime;
            continue;
        }
        const double normalizedLateral=std::abs(before.lateralOffset)/std::max(1.0,before.roadHalfWidth);
        // Account for the vehicle's half-width: the tyres begin leaving the
        // drivable surface before the vehicle centre reaches the road edge.
        const bool offRoad=normalizedLateral>0.66;
        const double traction=offRoad?clamp(0.72-(normalizedLateral-0.66)*0.52,0.28,0.72):1.0;
        const double speedLimit=normalizedLateral>0.80?0.42:(offRoad?0.68:1.0);
        updateCarPhysics(state,input,stepTime,before.surface,traction,speedLimit);
        world::TrackProjection projection{};
        if(!track.projectPosition(state.x,state.z,projection,
            state.offRoadTime<=0.0,before.distance)) {
            height=world::terrainHeightAt(state.x,state.z,world::kWorldTerrainAmplitude,track.seed())
                -kCarBodyBottomOffset;
            pitch=0.0;bank=0.0;verticalVelocity=0.0;airborne=false;
            state.offRoadTime+=stepTime;
            continue;
        }
        state.distance=projection.distance;
        (void)evaluateRoadBoundary(state,projection.lateralOffset/projection.roadHalfWidth,
            projection.heading,projection.roadHalfWidth,stepTime);

        const double roadY=roadHeightUnderCar(projection);
        const double groundedRootY=roadY-kCarBodyBottomOffset;
        const glm::dvec2 targetOrientation=orientationFromNormal(projection);
        const double orientationBlend=1.0-std::exp(-kOrientationResponse*stepTime);
        pitch+=normalizeAngle(targetOrientation.x-pitch)*orientationBlend;
        bank+=normalizeAngle(targetOrientation.y-bank)*orientationBlend;

        const bool launch=!airborne&&projection.launchRamp&&targetOrientation.x>0.12&&state.speedMph>38.0;
        if(launch) {
            const double speed=state.speedMph*0.44704;
            verticalVelocity=std::max(10.0,speed*std::sin(targetOrientation.x)+10.0);
            airborne=true;
        }
        if(airborne) {
            verticalVelocity-=kGravity*stepTime;
            const double nextHeight=height+verticalVelocity*stepTime;
            if(nextHeight+kCarBodyBottomOffset<=roadY+kRoadContactEpsilon) {
                height=groundedRootY;verticalVelocity=0.0;airborne=false;
            } else height=nextHeight;
        } else {
            height=groundedRootY;verticalVelocity=0.0;
        }
        if(!airborne&&height+kCarBodyBottomOffset<roadY-kRoadContactEpsilon) {
            height=groundedRootY;verticalVelocity=0.0;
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
