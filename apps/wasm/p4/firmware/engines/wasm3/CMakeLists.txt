# wasm3 (WASM3_ROOT, set by the project's CMakeLists.txt) as an ESP-IDF component, configured as wasm3's own ESP-IDF
# example (platforms/embedded/esp32-idf): -DESP32 -DM3_IN_IRAM -O3 -freorder-blocks, and the interpreter's core
# (m3_core, m3_exec, m3_compile) in IRAM through linker.lf. No WASI, libc or tracer API: the modules import nothing.
set(m3 "${WASM3_ROOT}/source")
idf_component_register(SRCS "${m3}/m3_bind.c" "${m3}/m3_code.c" "${m3}/m3_compile.c" "${m3}/m3_core.c"
                            "${m3}/m3_env.c" "${m3}/m3_exec.c" "${m3}/m3_function.c" "${m3}/m3_info.c"
                            "${m3}/m3_module.c" "${m3}/m3_parse.c" "${m3}/m3_validate.c" "${m3}/m3_xxh64.c"
                            "${m3}/m3_deterministic.c" "${m3}/m3_snapshot.c"
                       INCLUDE_DIRS "${m3}"
                       LDFRAGMENTS linker.lf)
target_compile_definitions(${COMPONENT_LIB} PUBLIC ESP32 M3_IN_IRAM)
# -O3 after IDF's -O2 wins. wasm3 is not -Wall -Werror clean under GCC 14.
target_compile_options(${COMPONENT_LIB} PRIVATE -O3 -freorder-blocks -Wno-error -Wno-unused-function
                       -Wno-unused-variable -Wno-unused-but-set-variable)
