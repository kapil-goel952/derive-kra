#if !defined(RACING_ANDROID)
#define SDL_MAIN_HANDLED
#endif
#include <SDL3/SDL_main.h>

#include "core/application.hpp"

#include <exception>
#include <iostream>

int main() {
#if !defined(RACING_ANDROID)
    SDL_SetMainReady();
#endif
    try {
        racing::core::Application application;
        return application.run();
    } catch(const std::exception& error) {
        std::cerr<<"Endless Drive failed: "<<error.what()<<'\n';
        return 1;
    }
}
