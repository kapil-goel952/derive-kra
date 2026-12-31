#pragma once

#include "physics/car.hpp"
#include "world/noise.hpp"
#include "world/track_world.hpp"
#include "world/tile_pool.hpp"

#include <SDL3/SDL.h>

#include <cstdint>
#include <filesystem>
#include <memory>
#include <optional>
#include <string>
#include <vector>
#include <unordered_map>

namespace racing::render { class Renderer; }

namespace racing::core {
class Application {
public:
    explicit Application(std::optional<std::uint32_t> customSeed = std::nullopt);
    ~Application();
    Application(const Application&)=delete;
    Application& operator=(const Application&)=delete;
    [[nodiscard]] int run();
private:
    struct TouchControl { int control{}; };
    [[nodiscard]] physics::DrivingInput readInput() const;
    void handleEvent(const SDL_Event& event);
    void restart();
    void loadProgress();
    void saveProgress() const;
    void updateProgress(double frameTime);

    SDL_Window* window_{};
    SDL_GLContext glContext_{};
    bool running_{true};
    bool touchLeft_{},touchRight_{},touchBrake_{},touchThrottle_{},showTouchHud_{};
    std::unordered_map<SDL_FingerID,TouchControl> activeTouches_;
    std::optional<std::uint32_t> customSeed_;
    std::uint32_t activeSeed_{};
    world::TrackWorld track_;
    world::TilePool collisionTiles_{18U};
    std::vector<world::PropCollider> activeColliders_;
    physics::CarController car_;
    std::unique_ptr<render::Renderer> renderer_;
    std::filesystem::path progressPath_;
    double bestDistanceMeters_{};
    double lastSavedBestMeters_{};
    double raceDistanceMeters_{};
    double nextCheckpointMeters_{1000.0};
    double notificationSeconds_{};
    std::string notification_;
};
} // namespace racing::core
