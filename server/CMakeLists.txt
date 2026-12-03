cmake_minimum_required(VERSION 3.21)

if(CMAKE_HOST_APPLE)
    # Keep local builds deterministic, while allowing the release matrix to
    # pass x86_64 for Intel Macs.  The native server must match the Electron
    # architecture that packages it; it cannot be a single arm64-only binary.
    if(NOT CMAKE_OSX_ARCHITECTURES)
        set(CMAKE_OSX_ARCHITECTURES "arm64" CACHE STRING
            "DW Cue macOS architecture (arm64 or x86_64)")
    endif()
    if(NOT CMAKE_OSX_DEPLOYMENT_TARGET)
        set(CMAKE_OSX_DEPLOYMENT_TARGET "13.3" CACHE STRING
            "Minimum macOS version for the desktop build")
    endif()
    if(NOT VCPKG_OVERLAY_TRIPLETS)
        set(VCPKG_OVERLAY_TRIPLETS "${CMAKE_CURRENT_SOURCE_DIR}/triplets"
            CACHE STRING "DW Cue vcpkg triplets" FORCE)
    endif()
    if(NOT VCPKG_TARGET_TRIPLET OR VCPKG_TARGET_TRIPLET STREQUAL "arm64-osx")
        if(CMAKE_OSX_ARCHITECTURES STREQUAL "x86_64")
            set(VCPKG_TARGET_TRIPLET "x64-osx-dwcue" CACHE STRING
                "DW Cue Intel dependency triplet" FORCE)
        else()
            set(VCPKG_TARGET_TRIPLET "arm64-osx-dwcue" CACHE STRING
                "DW Cue Apple Silicon dependency triplet" FORCE)
        endif()
    endif()
endif()

# vcpkg manifest mode: pick up the toolchain automatically when present.
# Set VCPKG_ROOT in your environment (CI does this for you).
if(DEFINED ENV{VCPKG_ROOT} AND NOT DEFINED CMAKE_TOOLCHAIN_FILE)
    set(CMAKE_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake"
        CACHE STRING "Vcpkg toolchain file")
endif()

# Read version from vcpkg.json to keep build version in sync with package manifest
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/vcpkg.json" VCPKG_JSON_CONTENT)
string(JSON LIVEPLAY_VERSION GET "${VCPKG_JSON_CONTENT}" "version-string")

project(liveplay-server
    VERSION ${LIVEPLAY_VERSION}
    DESCRIPTION "DonWells Cue headless audio engine and control server"
    LANGUAGES C CXX
)

if(MSVC)
    # Keep the packaged server self-contained on a clean Windows 11 install.
    # vcpkg deploys its DLLs beside the target; this adds the matching MSVC
    # runtime DLLs without running a separate redistributable installer.
    set(CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS_SKIP TRUE)
    include(InstallRequiredSystemLibraries)
    if(CMAKE_GENERATOR MATCHES "^Ninja")
        # App-local deployment scans the same DLL directory after each link.
        list(APPEND CMAKE_JOB_POOLS dwcue_app_local=1)
        set(CMAKE_JOB_POOL_LINK dwcue_app_local)
    endif()
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Export compile_commands.json for clangd / IDE integration.
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# ---------------------------------------------------------------------------
# Compile options
# ---------------------------------------------------------------------------
if(MSVC)
    # /bigobj — Crow's heavy template instantiation pushes control_server.cpp
    # past the default COFF section limit.
    add_compile_options(/W4 /permissive- /Zc:__cplusplus /utf-8 /bigobj)
    add_compile_definitions(
        _CRT_SECURE_NO_WARNINGS
        NOMINMAX
        WIN32_LEAN_AND_MEAN
        _WIN32_WINNT=0x0A00   # Target Windows 10+
    )
else()
    add_compile_options(-Wall -Wextra -Wpedantic -Wno-unused-parameter)
endif()

# ---------------------------------------------------------------------------
# Dependencies (resolved via vcpkg manifest — see vcpkg.json)
# ---------------------------------------------------------------------------
find_package(Threads REQUIRED)
# macOS supplies libcurl and its native certificate trust store in the SDK.
find_package(CURL 7.85 REQUIRED)
find_package(nlohmann_json CONFIG REQUIRED)
if(APPLE)
    enable_language(OBJC)
    add_executable(dwcue-display-modes src/mac_display_modes.m)
    target_compile_options(dwcue-display-modes PRIVATE -fobjc-arc)
    target_link_libraries(dwcue-display-modes PRIVATE "-framework Foundation" "-framework CoreGraphics" "-framework ColorSync" "-framework IOKit")
endif()
find_package(Crow CONFIG REQUIRED)
include(cmake/CrowAsyncHttp.cmake)
# TagLib's exported targets reference ZLIB::ZLIB in their link interface.
# We must resolve it here so the target exists when TagLib is consumed —
# otherwise CMake errors out on macOS / Linux with:
#   "the link interface of target 'taglib::tag' contains: ZLIB::ZLIB but
#    the target was not found."
find_package(ZLIB REQUIRED)
find_package(unofficial-taglib CONFIG QUIET)
if(NOT unofficial-taglib_FOUND)
    find_package(TagLib CONFIG REQUIRED)
endif()
# vcpkg's miniaudio is header-only; the implementation TU is compiled below.
find_path(MINIAUDIO_INCLUDE_DIR miniaudio.h REQUIRED)
# miniz — used for .dwcuepack/.lpa project archive import and export.
find_package(miniz CONFIG REQUIRED)
find_package(FFMPEG REQUIRED)

# ---------------------------------------------------------------------------
# miniaudio implementation translation unit
# Header-only libs need exactly one TU that defines MINIAUDIO_IMPLEMENTATION.
# ---------------------------------------------------------------------------
add_library(liveplay_miniaudio STATIC src/audio/miniaudio_impl.c)
target_include_directories(liveplay_miniaudio PUBLIC ${MINIAUDIO_INCLUDE_DIR})
# Suppress narrowing warnings inside the miniaudio header (third-party, not our code).
if(MSVC)
    target_compile_options(liveplay_miniaudio PRIVATE /wd4244)
endif()

if(APPLE)
    target_link_libraries(liveplay_miniaudio
        PUBLIC
            "-framework CoreAudio"
            "-framework AudioToolbox"
            "-framework AudioUnit"
            "-framework CoreFoundation"
    )
elseif(UNIX)
    find_package(ALSA)
    if(ALSA_FOUND)
        target_link_libraries(liveplay_miniaudio PUBLIC ALSA::ALSA)
    endif()
    target_link_libraries(liveplay_miniaudio PUBLIC ${CMAKE_DL_LIBS} Threads::Threads m)
elseif(WIN32)
    target_link_libraries(liveplay_miniaudio PUBLIC ole32 winmm avrt)
endif()

# ---------------------------------------------------------------------------
# Server executable
# ---------------------------------------------------------------------------
if(WIN32)
    # Embed the app icon and version info from the Windows resource script.
    # The .rc file uses a path relative to its own location, so set the
    # RC_FLAGS include directory to assets/ so the compiler finds app.ico.
    set(LIVEPLAY_RC
        "${CMAKE_CURRENT_SOURCE_DIR}/assets/server.rc"
        "${CMAKE_CURRENT_SOURCE_DIR}/assets/server.manifest"
    )
    set(CMAKE_RC_FLAGS "/I\"${CMAKE_CURRENT_SOURCE_DIR}/assets\"")
else()
    set(LIVEPLAY_RC "")
endif()

add_executable(liveplay-server
    src/main.cpp
    src/logger.cpp
    src/crash_handler.cpp
    ${LIVEPLAY_RC}

    # Milestone 2 — audio engine
    src/audio/meter.cpp
    src/audio/decoder.cpp
    src/audio/limiter.cpp
    src/audio/ltc_generator.cpp
    src/audio/mixer_channel.cpp
    src/audio/playback_item.cpp
    src/audio/engine.cpp

    # Milestone 3 — project state + control plane
    src/core/project_state.cpp
    src/core/project_file.cpp
    src/core/show_backups.cpp
    src/net/control_server.cpp
    src/net/project_archive.cpp
    src/net/discovery.cpp

    # Milestone 4 — metadata + waveform
    src/meta/metadata.cpp
    src/meta/waveform.cpp
)
set_target_properties(liveplay-server PROPERTIES OUTPUT_NAME "dwcue-server")

if(MSVC AND CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS)
    add_custom_command(TARGET liveplay-server POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            ${CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS}
            "$<TARGET_FILE_DIR:liveplay-server>"
        COMMAND_EXPAND_LISTS
        COMMENT "Staging MSVC runtime DLLs beside dwcue-server"
    )
endif()

target_include_directories(liveplay-server
    BEFORE PRIVATE ${DWCUE_CROW_ASYNC_INCLUDE_DIR}
    PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/include
        ${FFMPEG_INCLUDE_DIRS}
)

target_link_directories(liveplay-server PRIVATE ${FFMPEG_LIBRARY_DIRS})

target_link_libraries(liveplay-server
    PRIVATE
        Threads::Threads
        nlohmann_json::nlohmann_json
        Crow::Crow
        CURL::libcurl
        liveplay_miniaudio
        miniz::miniz
        ${FFMPEG_LIBRARIES}
)

# Link TagLib under whichever target name vcpkg exposed.
if(TARGET TagLib::tag)
    target_link_libraries(liveplay-server PRIVATE TagLib::tag)
elseif(TARGET TagLib::TagLib)
    target_link_libraries(liveplay-server PRIVATE TagLib::TagLib)
elseif(TARGET unofficial::taglib::tag)
    target_link_libraries(liveplay-server PRIVATE unofficial::taglib::tag)
endif()

if(WIN32)
    target_link_libraries(liveplay-server PRIVATE ws2_32 mswsock dbghelp mpr)
    # Modern Windows console: opt in to UTF-8 + VT for the banner.
    target_compile_definitions(liveplay-server PRIVATE UNICODE _UNICODE)
endif()

# Bake version + build identity into the binary.
target_compile_definitions(liveplay-server PRIVATE
    LIVEPLAY_SERVER_VERSION="${PROJECT_VERSION}"
    LIVEPLAY_SERVER_NAME="dwcue-server"
)

# Device-free regressions are opt-in and never part of a normal app build.
# Reuse the executable's actual dependencies/flags, but exclude entry points
# that start the engine or network services. Each source is freshly compiled.
option(DWCUE_BUILD_RECOVERY_TESTS "Enable device-free recovery regression target" OFF)
if(DWCUE_BUILD_RECOVERY_TESTS)
    get_target_property(DWCUE_RECOVERY_SOURCES liveplay-server SOURCES)
    list(FILTER DWCUE_RECOVERY_SOURCES EXCLUDE REGEX
        "(^|/)(main|control_server|discovery)\\.cpp$|\\.(rc|manifest)$")
    add_executable(dwcue-native-recovery EXCLUDE_FROM_ALL
        "${CMAKE_CURRENT_SOURCE_DIR}/../scripts/native-recovery.test.cpp"
        ${DWCUE_RECOVERY_SOURCES})
    target_include_directories(dwcue-native-recovery PRIVATE
        $<TARGET_PROPERTY:liveplay-server,INCLUDE_DIRECTORIES>)
    target_link_directories(dwcue-native-recovery PRIVATE
        $<TARGET_PROPERTY:liveplay-server,LINK_DIRECTORIES>)
    target_link_libraries(dwcue-native-recovery PRIVATE
        "$<TARGET_GENEX_EVAL:liveplay-server,$<TARGET_PROPERTY:liveplay-server,LINK_LIBRARIES>>")
    target_compile_definitions(dwcue-native-recovery PRIVATE
        $<TARGET_PROPERTY:liveplay-server,COMPILE_DEFINITIONS>)
    if(MSVC)
        target_compile_options(dwcue-native-recovery PRIVATE /UNDEBUG)
    else()
        target_compile_options(dwcue-native-recovery PRIVATE -UNDEBUG)
    endif()
    # CTest resolves the real target path, including MSVC's Release/*.exe.
    enable_testing()
    add_test(NAME dwcue-native-recovery COMMAND dwcue-native-recovery)
    set_tests_properties(dwcue-native-recovery PROPERTIES
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/.." TIMEOUT 60)
endif()

# ---------------------------------------------------------------------------
# Install rules — used by CI when staging the artifact directory.
# ---------------------------------------------------------------------------
include(GNUInstallDirs)
install(TARGETS liveplay-server RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR})
