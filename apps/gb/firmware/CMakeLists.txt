# gbrv-p4: Game Boy games on the PicoCalc's ESP32-P4: the interpreter, and code compiled on the host loaded from code
# images on the SD card (ESP-IDF v5.4.2). tools/fw-build.sh builds it:
#   source ~/esp/esp-idf-5.4.2/export.sh
#   idf.py -C firmware -B build/fw -D SDKCONFIG=build/fw/sdkconfig -D GBRV_GAMES="metroid2;sml;sml2" build
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(gbrv-p4)
