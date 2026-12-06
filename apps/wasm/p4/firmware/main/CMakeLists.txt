# The p4wasm firmware component: a console (console.c) with the ISA probe (isa_probe.c/.S), the native benchmarks
# (bench.c), run-time code execution (exec.c) and memory growth through the PSRAM MMU (mmu_grow.c).
#
# The benchmarks are phase 0's C sources (../../../bench/src), unchanged. Each is compiled with ESP-IDF's flags (this
# directory's compile options, which idf_component_register sets, so the object libraries are created after it) plus
# -fno-data-sections and -fno-tree-loop-distribute-patterns (see below), then post-processed by objcopy:
#   --redefine-sym bench_run=bench_run_<name>       thirteen bench_run in one image
#   --localize-symbol=memcpy/memmove/memset         each benchmark keeps its own byte loops, as its wasm module does
#   --rename-section .bss=p4bench                   its static arrays go to the section p4bench, linked at P4_BENCH_BASE
#                                                   in the PSRAM virtual range; bench.c maps PSRAM there at boot, so
#                                                   sdkconfig.defaults stays gb-riscv32's (no .ext_ram.bss option)
# P4_NATIVE_BENCH=OFF (idf.py -D P4_NATIVE_BENCH=OFF) leaves them out.
set(P4_REQUIRES esp_driver_uart esp_timer esp_psram heap esp_mm hal esp_hw_support spi_flash esp_app_format efuse)
if(CMAKE_BUILD_EARLY_EXPANSION)
  idf_component_register(PRIV_REQUIRES ${P4_REQUIRES})
  return()
endif()
if(NOT DEFINED P4_NATIVE_BENCH)
  set(P4_NATIVE_BENCH ON)
endif()

idf_component_register(SRCS app_main.c console.c isa_probe.c isa_probe.S bench.c exec.c mmu_grow.c
                       INCLUDE_DIRS "."
                       PRIV_REQUIRES ${P4_REQUIRES})

set(P4_BENCHES fib sieve matmul nbody mandelbrot fannkuch sha256 chacha20 crc32 quicksort xorshift64 jacobi2d
    binary_trees)
get_filename_component(P4_BENCH_SRC "${CMAKE_CURRENT_LIST_DIR}/../../../bench/src" ABSOLUTE)
if(P4_NATIVE_BENCH)
  set(P4_BENCH_BASE 0x4A000000)
  target_compile_definitions(${COMPONENT_LIB} PRIVATE P4_NATIVE_BENCH=1 P4_BENCH_BASE=${P4_BENCH_BASE})
  target_link_options(${COMPONENT_LIB} INTERFACE "-Wl,--section-start=p4bench=${P4_BENCH_BASE}")
  foreach(b ${P4_BENCHES})
    add_library(p4b_${b} OBJECT "${P4_BENCH_SRC}/${b}.c")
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
