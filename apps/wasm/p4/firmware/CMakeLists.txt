# p4wasm: the ESP32-P4 firmware of CTK-007 phase R0; its host driver is apps/wasm/p4/host/p4.ts. ESP-IDF v5.4.2:
#   source ~/esp/esp-idf-5.4.2/export.sh
#   idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build build
#   idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build -p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00 app-flash
# The partition table (partitions.csv) is gb-riscv32's, byte for byte, so the board's NVS and /files survive.
#
# The engines build (WAMR AOT and fast interpreter, wasm3) is a second configuration of the same project, without the
# native benchmarks (their 23.6 MB of arrays leave too little PSRAM for an 8 MiB linear memory):
#   node apps/wasm/p4/host/p4.ts wasm-build          the .wasm modules and wamrc's .aot files, in apps/wasm/p4/build/wasm
#   idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build-engines -D P4_ENGINES=ON -D P4_NATIVE_BENCH=OFF
#          -D SDKCONFIG=apps/wasm/p4/firmware/build-engines/sdkconfig
#          -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.engines" build
# WAMR_ROOT and WASM3_ROOT name the sources (default: the worktrees' shared _third_party directory).
cmake_minimum_required(VERSION 3.16)
if(P4_ENGINES)
  get_filename_component(P4_THIRD_PARTY "${CMAKE_CURRENT_LIST_DIR}/../../../../../_third_party" ABSOLUTE)
  if(NOT DEFINED WAMR_ROOT)
    set(WAMR_ROOT "${P4_THIRD_PARTY}/wamr-2.4.6")
  endif()
  if(NOT DEFINED WASM3_ROOT)
    set(WASM3_ROOT "${P4_THIRD_PARTY}/wasm3")
  endif()
  foreach(d "${WAMR_ROOT}/core/iwasm/include" "${WASM3_ROOT}/source/wasm3.h")
    if(NOT EXISTS "${d}")
      message(FATAL_ERROR "P4_ENGINES: ${d} does not exist (set WAMR_ROOT / WASM3_ROOT)")
    endif()
  endforeach()
  # WAMR's own ESP-IDF component (build-scripts/esp-idf/wamr) and ours for wasm3 (engines/wasm3).
  set(EXTRA_COMPONENT_DIRS "${WAMR_ROOT}/build-scripts/esp-idf" "${CMAKE_CURRENT_LIST_DIR}/engines")
endif()
# CTK-019: Doom's firmware is this one with the component in apps/c/realworld/doom/p4 (the PicoCalc's LCD, keyboard and
# SD card, and the host module ctk_dg): idf.py -B build-doom -D P4_DOOM=1 -D P4_NATIVE_BENCH=OFF build
if(P4_DOOM)
  get_filename_component(P4_DOOM_DIR "${CMAKE_CURRENT_LIST_DIR}/../../../c/realworld/doom/p4" ABSOLUTE)
  list(APPEND EXTRA_COMPONENT_DIRS "${P4_DOOM_DIR}")
endif()
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
if(P4_DOOM)
  idf_build_set_property(P4_DOOM 1)
endif()
if(P4_ENGINES)
  # a build property, so that main/CMakeLists.txt sees it during IDF's early expansion (which runs in script mode,
  # without this project's cache variables) and lists wamr and wasm3 as requirements
  idf_build_set_property(P4_ENGINES 1)
endif()
project(p4wasm)
if(P4_ENGINES)
  # WAMR's allocator callbacks receive the allocation's use, so that linear memories go to PSRAM (main/engines.c).
  idf_component_get_property(wamr_lib wamr COMPONENT_LIB)
  target_compile_definitions(${wamr_lib} PUBLIC WASM_MEM_ALLOC_WITH_USAGE=1)
endif()
