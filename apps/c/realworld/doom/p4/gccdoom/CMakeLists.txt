# gccdoom — CTK-019's reference on the board: doomgeneric at the pinned commit (the Doom rung's sources, from the
# harness's extraction in $CTK_THIRD_PARTY; never in git) compiled by ESP-IDF's gcc -O2 natively, with a platform layer
# (doomgeneric_p4gcc.c) that calls the same LCD, keyboard and timer code as the module ctk_dg (ctkdoom/doom_p4.c).
# Console: `doomgcc ARG…` runs it (ctkdoom dispatches the command). Doom's .bss goes to PSRAM (gccdoom.lf; CONFIG_SPIRAM_ALLOW_BSS_SEG_EXTERNAL_MEMORY, sdkconfig.doom).
# The sources, include directory and defines come from ../../manifest.json, program `doom`, without its `ours:` file.
if(CMAKE_BUILD_EARLY_EXPANSION)
  idf_component_register(PRIV_REQUIRES esp_timer freertos)
  return()
endif()
get_filename_component(DOOM_DIR "${CMAKE_CURRENT_LIST_DIR}/../.." ABSOLUTE)
if(DEFINED ENV{CTK_THIRD_PARTY})
  set(TP "$ENV{CTK_THIRD_PARTY}")
else()
  get_filename_component(TP "${DOOM_DIR}/../../../../../_third_party" ABSOLUTE)
endif()
file(READ "${DOOM_DIR}/manifest.json" M)
string(JSON VERSION GET "${M}" version)
string(JSON NAME GET "${M}" name)
set(EXTRACT "${TP}/${NAME}-${VERSION}")
string(JSON INC GET "${M}" include 0)
set(SRCS doomgeneric_p4gcc.c)
string(JSON NSRC LENGTH "${M}" programs 0 sources)
math(EXPR LAST "${NSRC} - 1")
foreach(i RANGE ${LAST})
  string(JSON S GET "${M}" programs 0 sources ${i})
  if(NOT S MATCHES "^ours:")
    if(NOT EXISTS "${EXTRACT}/${S}")
      message(FATAL_ERROR "gccdoom: ${EXTRACT}/${S} is missing: run apps/c/realworld/realworld.ts fetch doom")
    endif()
    list(APPEND SRCS "${EXTRACT}/${S}")
  endif()
endforeach()
idf_component_register(SRCS ${SRCS}
                       INCLUDE_DIRS "."
                       PRIV_INCLUDE_DIRS "${EXTRACT}/${INC}"
                       PRIV_REQUIRES esp_timer freertos
                       LDFRAGMENTS gccdoom.lf)
string(JSON NDEF LENGTH "${M}" defines)
math(EXPR LAST "${NDEF} - 1")
foreach(i RANGE ${LAST})
  string(JSON K MEMBER "${M}" defines ${i})
  string(JSON V GET "${M}" defines ${K})
  target_compile_definitions(${COMPONENT_LIB} PRIVATE "${K}=${V}")
endforeach()
# CMAP256 as the playable module (doomgeneric_ctk.c); Doom's exit() ends the task, not the firmware (doomgeneric_p4gcc.c)
target_compile_definitions(${COMPONENT_LIB} PRIVATE CMAP256=1 exit=gccdoom_exit)
target_compile_options(${COMPONENT_LIB} PRIVATE -O2 -w)
