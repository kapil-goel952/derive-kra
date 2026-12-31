#pragma once

#include "world/track_world.hpp"
#include "world/tile_pool.hpp"

#include <span>

namespace racing::physics {
struct DrivingInput { int steer{}; bool throttle{}; bool brake{}; };
struct CarState {
    double x{}, z{}, distance{}, totalDistanceMeters{}, speedMph{}, lateralPosition{}, worldHeading{};
    double headingAngle{}, steeringAngle{}, yawRate{}, offRoadTime{};
};
struct BoundaryResult {
    enum class RoadCondition { Asphalt, Shoulder, Outside };
    RoadCondition roadCondition{RoadCondition::Asphalt};
    double footprintExtent{};
    bool crashed{};
};
struct CarController {
    CarState state{};
    double height{}, verticalVelocity{}, pitch{}, bank{};
    bool airborne{}, crashed{};
    explicit CarController(const world::TrackWorld& track);
    [[nodiscard]] bool update(world::TrackWorld& track, const DrivingInput& input, double deltaTime,
                              std::span<const world::PropCollider> colliders = {});
    void restart(world::TrackWorld& track, std::uint32_t seed, double startDistance = 42.0);
};
[[nodiscard]] double normalizeAngle(double angle) noexcept;
void updateCarPhysics(
    CarState& car, const DrivingInput& input, double deltaTime,
    world::SurfaceType surface, double tractionMultiplier = 1.0,
    double speedLimitMultiplier = 1.0
) noexcept;
[[nodiscard]] BoundaryResult evaluateRoadBoundary(
    CarState& car, double lateralPosition, double roadHeading,
    double roadHalfWidth, double deltaTime
) noexcept;
} // namespace racing::physics
