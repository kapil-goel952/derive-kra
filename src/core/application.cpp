#include "core/application.hpp"

#include "render/renderer.hpp"

#include <algorithm>
#include <cstdint>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>

#if defined(RACING_ANDROID)
#include <glad/gles2.h>
#else
#include <glad/gl.h>
#endif

namespace racing::core {
namespace {
constexpr int kWindowWidth=1280;
constexpr int kWindowHeight=720;
constexpr double kFixedStep=1.0/120.0;

[[nodiscard]] std::runtime_error sdlError(const char* operation) {
    return std::runtime_error(std::string(operation)+": "+SDL_GetError());
}
[[nodiscard]] bool loadGraphicsFunctions() {
#if defined(RACING_ANDROID)
    return gladLoadGLES2(reinterpret_cast<GLADloadfunc>(SDL_GL_GetProcAddress))!=0;
#else
    return gladLoadGL(reinterpret_cast<GLADloadfunc>(SDL_GL_GetProcAddress))!=0;
#endif
}
}

Application::Application()=default;

Application::~Application() {
    renderer_.reset();
    if(glContext_!=nullptr)SDL_GL_DestroyContext(glContext_);
    if(window_!=nullptr)SDL_DestroyWindow(window_);
    SDL_Quit();
}

physics::DrivingInput Application::readInput() const {
    const bool* keys=SDL_GetKeyboardState(nullptr);
    const bool left=keys[SDL_SCANCODE_A]||keys[SDL_SCANCODE_LEFT]||touchLeft_;
    const bool right=keys[SDL_SCANCODE_D]||keys[SDL_SCANCODE_RIGHT]||touchRight_;
    return {
        left?-1:right?1:0,
        keys[SDL_SCANCODE_W]||keys[SDL_SCANCODE_UP]||touchThrottle_,
        keys[SDL_SCANCODE_S]||keys[SDL_SCANCODE_DOWN]||touchBrake_
    };
}

void Application::restart() {
    const std::uint64_t ticks=SDL_GetTicksNS();
    const auto seed=static_cast<std::uint32_t>(ticks^(ticks>>32U));
    car_.restart(track_,seed,42.0);
    track_.update(0.0);
}

void Application::handleEvent(const SDL_Event& event) {
    switch(event.type) {
        case SDL_EVENT_QUIT:
        case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
            running_=false;
            break;
        case SDL_EVENT_KEY_DOWN:
            if(event.key.key==SDLK_ESCAPE)running_=false;
            if(event.key.key==SDLK_R&&!event.key.repeat)restart();
            break;
        case SDL_EVENT_FINGER_DOWN:
        case SDL_EVENT_FINGER_MOTION: {
            const auto& finger=event.tfinger;
            int control=0;
            if(finger.y>0.68F) {
                if(finger.x<0.24F)control=1;
                else if(finger.x<0.48F)control=2;
                else if(finger.x>0.76F)control=3;
                else control=4;
            }
            activeTouches_[finger.fingerID]={control};
            touchLeft_=touchRight_=touchThrottle_=touchBrake_=false;
            for(const auto& [fingerId,touch]:activeTouches_) {
                (void)fingerId;
                touchLeft_=touchLeft_||touch.control==1;
                touchRight_=touchRight_||touch.control==2;
                touchThrottle_=touchThrottle_||touch.control==3;
                touchBrake_=touchBrake_||touch.control==4;
            }
            break;
        }
        case SDL_EVENT_FINGER_UP:
            activeTouches_.erase(event.tfinger.fingerID);
            touchLeft_=touchRight_=touchThrottle_=touchBrake_=false;
            for(const auto& [fingerId,touch]:activeTouches_) {
                (void)fingerId;
                touchLeft_=touchLeft_||touch.control==1;
                touchRight_=touchRight_||touch.control==2;
                touchThrottle_=touchThrottle_||touch.control==3;
                touchBrake_=touchBrake_||touch.control==4;
            }
            break;
        default:
            break;
    }
}

int Application::run() {
    if(!SDL_Init(SDL_INIT_VIDEO|SDL_INIT_GAMEPAD))throw sdlError("SDL_Init failed");
#if defined(RACING_ANDROID)
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,2);
#else
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_CORE);
    // OpenGL 3.3 is a widely supported desktop baseline. The renderer only
    // uses 3.3-era features, so requiring 4.5 unnecessarily excludes older GPUs.
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,3);
#endif
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER,1);
    SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE,24);
    SDL_GL_SetAttribute(SDL_GL_STENCIL_SIZE,8);
    SDL_GL_SetAttribute(SDL_GL_MULTISAMPLEBUFFERS,0);

    const SDL_WindowFlags flags=static_cast<SDL_WindowFlags>(
        SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_HIGH_PIXEL_DENSITY);
    window_=SDL_CreateWindow("Endless Drive — Native C++20",kWindowWidth,kWindowHeight,flags);
    if(window_==nullptr)throw sdlError("SDL_CreateWindow failed");
    glContext_=SDL_GL_CreateContext(window_);
    if(glContext_==nullptr)throw sdlError("SDL_GL_CreateContext failed");
    if(!loadGraphicsFunctions())throw std::runtime_error("Failed to load OpenGL/GLES entry points.");
    (void)SDL_GL_SetSwapInterval(1);

    showTouchHud_=std::string(SDL_GetPlatform())=="Android";
    renderer_=std::make_unique<render::Renderer>();
    track_.update(0.0);

    std::uint64_t previous=SDL_GetPerformanceCounter();
    const std::uint64_t frequency=SDL_GetPerformanceFrequency();
    double accumulator=0.0,titleTimer=0.0;

    while(running_) {
        SDL_Event event{};
        while(SDL_PollEvent(&event))handleEvent(event);
        const std::uint64_t now=SDL_GetPerformanceCounter();
        const double frameTime=std::min(
            static_cast<double>(now-previous)/static_cast<double>(frequency),0.25);
        previous=now;
        accumulator+=frameTime;
        const auto input=readInput();

        while(accumulator>=kFixedStep) {
            track_.update(car_.state.distance);
            (void)car_.update(track_,input,kFixedStep);
            track_.update(car_.state.distance);
            accumulator-=kFixedStep;
        }

        int width=0,height=0;
        SDL_GetWindowSizeInPixels(window_,&width,&height);
        renderer_->draw(track_,car_,width,height,showTouchHud_);
        SDL_GL_SwapWindow(window_);

        titleTimer+=frameTime;
        if(titleTimer>=0.25) {
            std::ostringstream title;
            title<<"Endless Drive — "<<static_cast<int>(car_.state.speedMph)<<" MPH — "
                 <<world::biomeName(track_.biomeAt(car_.state.distance).current)
                 <<" — WASD / arrows • R restart";
            SDL_SetWindowTitle(window_,title.str().c_str());
            titleTimer=0.0;
        }
    }
    return 0;
}
} // namespace racing::core
