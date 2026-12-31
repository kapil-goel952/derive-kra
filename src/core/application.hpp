#pragma once

#include "physics/car.hpp"
#include "world/noise.hpp"
#include "world/track_world.hpp"

#include <SDL3/SDL.h>

#include <memory>
#include <unordered_map>

namespace racing::render { class Renderer; }

namespace racing::core {
class Application {
public:
    Application();
    ~Application();
    Application(const Application&)=delete;
    Application& operator=(const Application&)=delete;
    [[nodiscard]] int run();
private:
    struct TouchControl { int control{}; };
    [[nodiscard]] physics::DrivingInput readInput() const;
    void handleEvent(const SDL_Event& event);
    void restart();

    SDL_Window* window_{};
    SDL_GLContext glContext_{};
    bool running_{true};
    bool touchLeft_{},touchRight_{},touchBrake_{},touchThrottle_{},showTouchHud_{};
    std::unordered_map<SDL_FingerID,TouchControl> activeTouches_;
    world::TrackWorld track_{world::kDefaultWorldSeed};
    physics::CarController car_{track_};
    std::unique_ptr<render::Renderer> renderer_;
};
} // namespace racing::core
