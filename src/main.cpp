#if !defined(RACING_ANDROID)
#define SDL_MAIN_HANDLED
#endif
#include <SDL3/SDL_main.h>

#include "core/application.hpp"

#include <charconv>
#include <cstdint>
#include <exception>
#include <iostream>
#include <optional>
#include <string_view>

int main(int argc,char** argv) {
#if !defined(RACING_ANDROID)
    SDL_SetMainReady();
#endif
    std::optional<std::uint32_t> customSeed;
    for(int index=1;index<argc;++index) {
        const std::string_view argument(argv[index]);
        if(argument=="--seed"&&index+1<argc) {
            std::uint32_t parsed=0;
            const std::string_view value(argv[++index]);
            const auto result=std::from_chars(value.data(),value.data()+value.size(),parsed);
            if(result.ec!=std::errc{}||result.ptr!=value.data()+value.size()) {
                std::cerr<<"Invalid seed. Usage: endless_drive.exe [--seed unsigned_integer]\n";
                return 2;
            }
            customSeed=parsed;
        } else {
            std::cerr<<"Usage: endless_drive.exe [--seed unsigned_integer]\n";
            return 2;
        }
    }
    try {
        racing::core::Application application(customSeed);
        return application.run();
    } catch(const std::exception& error) {
        std::cerr<<"Endless Drive failed: "<<error.what()<<'\n';
        return 1;
    }
}
