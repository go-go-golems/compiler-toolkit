# The p4wasm firmware component: a console (console.c) with the ISA probe (isa_probe.c/.S), the native benchmarks
# (bench.c), run-time code execution (exec.c) and the PIE probe on it (pie_probe.c/.S), memory growth through the PSRAM MMU (mmu_grow.c) and, in every build,
# the runtime and loader of the RV32 backend's code images (wasmrt.c, wasmrt_asm.S; CTK-007 R3).
#
# The benchmarks are phase 0's C sources (../../../bench/src) at the P4 sizes of p4_sizes.cmake (generated from
# apps/wasm/bench/p4.ts by `p4.ts sizes`: -D overrides of their size macros). Each is compiled with ESP-IDF's flags (this
# directory's compile options, which idf_component_register sets, so the object libraries are created after it) plus
# -fno-data-sections and -fno-tree-loop-distribute-patterns (see below), then post-processed by objcopy:
#   --redefine-sym bench_run=bench_run_<name>       thirteen bench_run in one image
#   --localize-symbol=memcpy/memmove/memset         each benchmark keeps its own byte loops, as its wasm module does
#   --rename-section .bss=p4bench                   its static arrays go to the section p4bench, linked at P4_BENCH_BASE
#                                                   in the PSRAM virtual range; bench.c maps PSRAM there at boot, so
#                                                   sdkconfig.defaults stays gb-riscv32's (no .ext_ram.bss option)
# P4_NATIVE_BENCH=OFF (idf.py -D P4_NATIVE_BENCH=OFF) leaves them out.
#
# P4_ENGINES=ON (the engines build, see ../CMakeLists.txt) adds engines.c with WAMR and wasm3, and embeds the modules
# from apps/wasm/p4/build/wasm (NAME.wasm and NAME.aot, made by `p4.ts wasm-build`).
set(P4_REQUIRES esp_driver_uart esp_timer esp_psram heap esp_mm hal esp_hw_support spi_flash esp_app_format efuse json
    esp_rom)
idf_build_get_property(P4_ENGINES P4_ENGINES) # set by ../CMakeLists.txt; visible in the early expansion too
if(P4_ENGINES)
  list(APPEND P4_REQUIRES wamr wasm3 pthread)
endif()
idf_build_get_property(P4_DOOM P4_DOOM)
if(P4_DOOM)
  list(APPEND P4_REQUIRES ctkdoom) # CTK-019: apps/c/realworld/doom/p4/ctkdoom
endif()
if(CMAKE_BUILD_EARLY_EXPANSION)
  idf_component_register(PRIV_REQUIRES ${P4_REQUIRES})
  return()
endif()
if(NOT DEFINED P4_NATIVE_BENCH)
  set(P4_NATIVE_BENCH ON)
endif()

set(P4_SRCS app_main.c console.c isa_probe.c isa_probe.S bench.c exec.c pie_probe.c pie_probe.S mmu_grow.c wasmrt.c
    wasmrt_asm.S)
if(P4_ENGINES)
  list(APPEND P4_SRCS engines.c)
endif()
idf_component_register(SRCS ${P4_SRCS}
                       INCLUDE_DIRS "."
                       PRIV_REQUIRES ${P4_REQUIRES})

set(P4_BENCHES fib sieve matmul nbody mandelbrot fannkuch sha256 chacha20 crc32 quicksort xorshift64 jacobi2d
    binary_trees)
get_filename_component(P4_BENCH_SRC "${CMAKE_CURRENT_LIST_DIR}/../../../bench/src" ABSOLUTE)
if(P4_ENGINES)
  get_filename_component(P4_MODULES "${CMAKE_CURRENT_LIST_DIR}/../../build/wasm" ABSOLUTE)
  target_compile_definitions(${COMPONENT_LIB} PRIVATE P4_ENGINES=1)
  foreach(b ${P4_BENCHES})
    foreach(ext wasm aot)
      if(NOT EXISTS "${P4_MODULES}/${b}.${ext}")
        message(FATAL_ERROR "${P4_MODULES}/${b}.${ext} is missing: run node apps/wasm/p4/host/p4.ts wasm-build")
      endif()
      target_add_binary_data(${COMPONENT_TARGET} "${P4_MODULES}/${b}.${ext}" BINARY)
    endforeach()
  endforeach()
  # WASM_MEM_ALLOC_WITH_USAGE=1 for WAMR is set in ../CMakeLists.txt, after project(): its target does not exist yet here.
  # Executable memory for AOT code from engines.c's PSRAM arena instead of MALLOC_CAP_EXEC (engines.c explains).
  target_link_options(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=os_mmap" "-Wl,--wrap=os_munmap"
                      "-Wl,--wrap=os_icache_flush")
endif()
if(P4_NATIVE_BENCH)
  set(P4_BENCH_BASE 0x4A000000)
  target_compile_definitions(${COMPONENT_LIB} PRIVATE P4_NATIVE_BENCH=1 P4_BENCH_BASE=${P4_BENCH_BASE})
  target_link_options(${COMPONENT_LIB} INTERFACE "-Wl,--section-start=p4bench=${P4_BENCH_BASE}")
  include("${CMAKE_CURRENT_LIST_DIR}/p4_sizes.cmake") # P4_SIZES_<name>: the P4 sizes (apps/wasm/bench/p4.ts)
  foreach(b ${P4_BENCHES})
    add_library(p4b_${b} OBJECT "${P4_BENCH_SRC}/${b}.c")
    if(DEFINED P4_SIZES_${b})
      target_compile_definitions(p4b_${b} PRIVATE ${P4_SIZES_${b}})
    endif()
    # -Wno-error=array-bounds: GCC 14 warns about sha256.c:63 (pad[k] = k < rest ? msg[i + k] : 0), a false positive.
    # -fno-tree-loop-distribute-patterns: without it GCC 14 compiles bench.h's memset loop into a call to memset, which
    # is itself after objcopy localizes it (infinite recursion), and turns loops such as sieve's into memset calls.
    target_compile_options(p4b_${b} PRIVATE -O2 -fno-data-sections -Wno-error=array-bounds
                           -fno-tree-loop-distribute-patterns)
    set(out "${CMAKE_CURRENT_BINARY_DIR}/bench_${b}.o")
    add_custom_command(OUTPUT "${out}"
      COMMAND ${CMAKE_OBJCOPY} --redefine-sym bench_run=bench_run_${b} --localize-symbol=memcpy
              --localize-symbol=memmove --localize-symbol=memset --rename-section .bss=p4bench
              "$<TARGET_OBJECTS:p4b_${b}>" "${out}"
      DEPENDS p4b_${b} "$<TARGET_OBJECTS:p4b_${b}>"
      COMMAND_EXPAND_LISTS VERBATIM)
    set_source_files_properties("${out}" PROPERTIES EXTERNAL_OBJECT TRUE GENERATED TRUE)
    target_sources(${COMPONENT_LIB} PRIVATE "${out}")
  endforeach()
endif()
