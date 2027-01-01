cmake_minimum_required(VERSION 3.26)
project(EndlessDriveNative VERSION 0.1.0 LANGUAGES C CXX)

option(RACING_BUILD_TESTS "Build native simulation tests" ON)
option(RACING_FETCH_DEPENDENCIES "Fetch SDL3, GLAD and GLM" ON)
option(RACING_BUILD_GAME "Build the SDL3/OpenGL game executable" ON)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

include(FetchContent)
set(SDL_SHARED OFF CACHE BOOL "" FORCE)
set(SDL_STATIC ON CACHE BOOL "" FORCE)
set(SDL_TESTS OFF CACHE BOOL "" FORCE)
set(SDL_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SDL_INSTALL OFF CACHE BOOL "" FORCE)
set(SDL_TEST_LIBRARY OFF CACHE BOOL "" FORCE)

if(RACING_FETCH_DEPENDENCIES)
    FetchContent_Declare(SDL3
        GIT_REPOSITORY https://github.com/libsdl-org/SDL.git
        GIT_TAG release-3.4.22
        GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(SDL3)

    FetchContent_Declare(glm
        GIT_REPOSITORY https://github.com/g-truc/glm.git
        GIT_TAG 1.0.3
        GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(glm)
else()
    find_package(glm CONFIG REQUIRED)
endif()

add_library(racing_core STATIC
    src/world/biomes.cpp
    src/world/random.cpp
    src/world/track_generator.cpp
    src/world/track_world.cpp
    src/world/noise.cpp
    src/world/landforms.cpp
    src/world/river_network.cpp
    src/world/terrain.cpp
    src/world/tile_pool.cpp
    src/physics/car.cpp)
target_include_directories(racing_core PUBLIC src)
target_link_libraries(racing_core PUBLIC glm::glm)
target_compile_features(racing_core PUBLIC cxx_std_20)

if(MSVC)
    target_compile_options(racing_core PRIVATE /W4 /permissive- /EHsc)
else()
    target_compile_options(racing_core PRIVATE -Wall -Wextra -Wpedantic -Wshadow)
endif()

if(RACING_BUILD_GAME)
    if(NOT RACING_FETCH_DEPENDENCIES)
        find_package(SDL3 CONFIG REQUIRED)
        find_package(Glad CONFIG REQUIRED)
    else()
        FetchContent_Declare(glad
            GIT_REPOSITORY https://github.com/Dav1dde/glad.git
            GIT_TAG v2.0.8
            GIT_SHALLOW TRUE
            SOURCE_SUBDIR cmake)
        FetchContent_MakeAvailable(glad)
    endif()

    if(ANDROID)
        glad_add_library(racing_glad STATIC REPRODUCIBLE API gles2=3.2)
        add_library(main SHARED
            src/main.cpp
            src/core/application.cpp
            src/render/mesh.cpp
            src/render/shader.cpp
            src/render/terrain_backdrop.cpp
            src/render/renderer.cpp)
        target_include_directories(main PRIVATE src)
        target_link_libraries(main PRIVATE racing_core SDL3::SDL3 racing_glad glm::glm EGL GLESv3 android log)
        target_compile_definitions(main PRIVATE RACING_ANDROID=1)
        if(MSVC)
            target_compile_options(main PRIVATE /W4 /permissive- /EHsc)
        else()
            target_compile_options(main PRIVATE -Wall -Wextra -Wpedantic -Wshadow)
        endif()
    else()
        glad_add_library(racing_glad STATIC REPRODUCIBLE API gl:core=3.1)
        find_package(OpenGL REQUIRED)
        add_executable(endless_drive
            src/main.cpp
            src/core/application.cpp
            src/render/mesh.cpp
            src/render/shader.cpp
            src/render/terrain_backdrop.cpp
            src/render/renderer.cpp)
        target_include_directories(endless_drive PRIVATE src)
        target_link_libraries(endless_drive PRIVATE racing_core SDL3::SDL3 racing_glad glm::glm OpenGL::GL)
        add_custom_command(TARGET endless_drive POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${CMAKE_CURRENT_SOURCE_DIR}/src/render/shaders"
                "$<TARGET_FILE_DIR:endless_drive>/shaders"
            COMMENT "Copying runtime GLSL shaders beside endless_drive")
        if(MSVC)
            target_compile_options(endless_drive PRIVATE /W4 /permissive- /EHsc)
        else()
            target_compile_options(endless_drive PRIVATE -Wall -Wextra -Wpedantic -Wshadow)
        endif()
        install(TARGETS endless_drive RUNTIME DESTINATION .)
        install(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/src/render/shaders" DESTINATION .)
    endif()
endif()

if(RACING_BUILD_TESTS AND NOT ANDROID)
    enable_testing()
    add_executable(racing_core_tests tests/core_tests.cpp)
    target_link_libraries(racing_core_tests PRIVATE racing_core)
    if(MSVC)
        target_compile_options(racing_core_tests PRIVATE /W4 /permissive- /EHsc /UNDEBUG)
    else()
        target_compile_options(racing_core_tests PRIVATE -Wall -Wextra -Wpedantic -Wshadow -UNDEBUG)
    endif()
    add_test(NAME racing_core_tests COMMAND racing_core_tests)

    add_executable(river_network_tests tests/river_network_tests.cpp)
    target_link_libraries(river_network_tests PRIVATE racing_core)
    target_compile_features(river_network_tests PRIVATE cxx_std_20)
    if(MSVC)
        target_compile_options(river_network_tests PRIVATE /W4 /permissive- /EHsc /UNDEBUG)
    else()
        target_compile_options(river_network_tests PRIVATE -Wall -Wextra -Wpedantic -Wshadow -UNDEBUG)
    endif()
    add_test(NAME river_network_tests COMMAND river_network_tests)

    add_executable(lake_basin_tests tests/lake_basin_tests.cpp)
    target_link_libraries(lake_basin_tests PRIVATE racing_core)
    target_compile_features(lake_basin_tests PRIVATE cxx_std_20)
    if(MSVC)
        target_compile_options(lake_basin_tests PRIVATE /W4 /permissive- /EHsc /UNDEBUG)
    else()
        target_compile_options(lake_basin_tests PRIVATE -Wall -Wextra -Wpedantic -Wshadow -UNDEBUG)
    endif()
    add_test(NAME lake_basin_tests COMMAND lake_basin_tests)

    # The CPU terrain mesh builder has no OpenGL dependency, so its LOD
    # topology can be validated on both Windows and Linux CI runners.
    add_executable(terrain_lod_tests
        tests/terrain_lod_tests.cpp
        src/render/terrain_backdrop.cpp)
    target_include_directories(terrain_lod_tests PRIVATE src)
    target_link_libraries(terrain_lod_tests PRIVATE racing_core)
    target_compile_features(terrain_lod_tests PRIVATE cxx_std_20)
    if(MSVC)
        target_compile_options(terrain_lod_tests PRIVATE /W4 /permissive- /EHsc /UNDEBUG)
    else()
        target_compile_options(terrain_lod_tests PRIVATE -Wall -Wextra -Wpedantic -Wshadow -UNDEBUG)
    endif()
    add_test(NAME terrain_lod_tests COMMAND terrain_lod_tests)
endif()
