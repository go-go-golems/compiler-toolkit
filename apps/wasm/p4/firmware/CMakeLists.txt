# p4wasm: the ESP32-P4 firmware of CTK-007 phase R0; its host driver is apps/wasm/p4/host/p4.ts. ESP-IDF v5.4.2:
#   source ~/esp/esp-idf-5.4.2/export.sh
#   idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build build
#   idf.py -C apps/wasm/p4/firmware -B apps/wasm/p4/firmware/build -p /dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00 app-flash
# The partition table (partitions.csv) is gb-riscv32's, byte for byte, so the board's NVS and /files survive.
cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(p4wasm)
