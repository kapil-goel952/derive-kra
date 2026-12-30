#include <SDL3/SDL_main.h>

#include "core/application.hpp"

#include <exception>
#include <iostream>

int main() {
    try {
        racing::core::Application application;
        return application.run();
    } catch(const std::exception& error) {
        std::cerr<<"Endless Drive failed: "<<error.what()<<'\n';
        return 1;
    }
}
