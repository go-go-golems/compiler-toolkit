# The firmware component: the portable runtime (../../runtime), the PicoCalc's devices, the image engine, and the
# games. For each game in GBRV_GAMES (keys of ../../games.json) it embeds the ROM from GBRV_ROMS (a directory outside
# git, tools/roms.ts; tools/fw-build.sh passes it); ROMs are never committed.
# build/gbrv_games.c lists what was embedded. Compiled code is not linked: it comes from code images on the SD card.
set(GBRV_REQUIRES esp_driver_spi esp_driver_i2c esp_driver_i2s esp_driver_uart esp_driver_gpio esp_timer esp_psram heap
    esp_mm vfs hal esp_hw_support fatfs sdmmc esp_driver_sdspi esp_driver_sdmmc)
if(CMAKE_BUILD_EARLY_EXPANSION)
  # ESP-IDF first runs this file in script mode only to learn the requirements
  idf_component_register(PRIV_REQUIRES ${GBRV_REQUIRES})
  return()
endif()
set(GBRV_ROOT "${CMAKE_CURRENT_LIST_DIR}/../..")
get_filename_component(GBRV_ROOT "${GBRV_ROOT}" ABSOLUTE)
set(RT "${GBRV_ROOT}/runtime")
if(NOT DEFINED GBRV_ROMS)
  set(GBRV_ROMS "")
endif()
if(NOT DEFINED GBRV_GAMES)
  set(GBRV_GAMES "metroid2;sml;sml2")
endif()
file(READ "${GBRV_ROOT}/games.json" games_json)

set(srcs app_main.c lcd.c kbd.c sound.c snd0.c console.c sdcard.c image.c
    ${RT}/gb_core.c ${RT}/gb_ppu.c ${RT}/gb_interp.c ${RT}/gb_run.c ${RT}/ppu_span.c ${RT}/ppu_span_pie.c
    ${RT}/gb_script.c ${RT}/gb_apu.c ${RT}/gb_image.c)
set(roms "")
set(decls "")
set(entries "")
set(n 0)
foreach(g ${GBRV_GAMES})
  string(JSON rom ERROR_VARIABLE err GET "${games_json}" "${g}" "rom")
  if(err)
    message(FATAL_ERROR "gbrv: no game '${g}' in games.json")
  endif()
  string(JSON title GET "${games_json}" "${g}" "title")
  set(path "${GBRV_ROMS}/${rom}")
  if(GBRV_ROMS STREQUAL "" OR NOT EXISTS "${path}")
    message(WARNING "gbrv: no ROM for ${g} at ${path}; skipped")
    continue()
  endif()
  configure_file("${path}" "${CMAKE_BINARY_DIR}/rom_${g}.gb" COPYONLY)
  list(APPEND roms "${CMAKE_BINARY_DIR}/rom_${g}.gb")
  string(APPEND decls "extern const uint8_t _binary_rom_${g}_gb_start[], _binary_rom_${g}_gb_end[];\n")
  string(APPEND entries "  {\"${g}\", \"${title}\", _binary_rom_${g}_gb_start, _binary_rom_${g}_gb_end},\n")
  math(EXPR n "${n} + 1")
endforeach()
file(WRITE "${CMAKE_BINARY_DIR}/gbrv_games.c.in"
  "/* written by firmware/main/CMakeLists.txt */\n#include \"gbrv_games.h\"\n${decls}const gbrv_game gbrv_games[] = {\n${entries}  {0, 0, 0, 0}};\nconst int gbrv_ngames = ${n};\n")
configure_file("${CMAKE_BINARY_DIR}/gbrv_games.c.in" "${CMAKE_BINARY_DIR}/gbrv_games.c" COPYONLY)
list(APPEND srcs "${CMAKE_BINARY_DIR}/gbrv_games.c")

# The layout the compiler compiles for (compiler/gb-layout-rv32.json, tools/gb-layout.ts) must be this firmware's:
# a static assert per entry of runtime/gb_abi.h, so a stale file stops the build instead of every image being refused.
file(READ "${GBRV_ROOT}/compiler/gb-layout-rv32.json" layout_json)
string(JSON nfields LENGTH "${layout_json}")
math(EXPR last "${nfields} - 1")
set(layout_defs "")
foreach(k RANGE ${last})
  string(JSON key MEMBER "${layout_json}" ${k})
  string(JSON val GET "${layout_json}" "${key}")
  string(APPEND layout_defs "#define GB_LAYOUT_${key} ${val}\n")
endforeach()
file(WRITE "${CMAKE_BINARY_DIR}/gb_layout_check.c.in" "/* written by firmware/main/CMakeLists.txt from compiler/gb-layout-rv32.json */
#include \"gb_abi.h\"
${layout_defs}#define CHECK(n, v) _Static_assert((v) == GB_LAYOUT_##n, \"gb_t layout: \" #n \" differs from compiler/gb-layout-rv32.json (node --conditions=ctk-source tools/gb-layout.ts --write, then rebuild the images)\");
GB_ABI_FIELDS(CHECK)
")
configure_file("${CMAKE_BINARY_DIR}/gb_layout_check.c.in" "${CMAKE_BINARY_DIR}/gb_layout_check.c" COPYONLY)
list(APPEND srcs "${CMAKE_BINARY_DIR}/gb_layout_check.c")

idf_component_register(SRCS ${srcs}
                       INCLUDE_DIRS "." "${RT}"
                       EMBED_FILES ${roms}
                       PRIV_REQUIRES ${GBRV_REQUIRES})
target_compile_options(${COMPONENT_LIB} PRIVATE -Wno-unused-variable -Wno-unused-but-set-variable -Wno-unused-label)
# the PIE span renderer (the default renderer): ESP-IDF already compiles with -march=..._xesppie
target_compile_definitions(${COMPONENT_LIB} PRIVATE GBRV_PIE)
