# ctkdoom — CTK-019's part of the p4wasm firmware (apps/wasm/p4/firmware, built with -D P4_DOOM=1): the PicoCalc's
# LCD, keyboard and SD card, the host module ctk_dg for ctk-c's Doom, and the console commands sd, recv and dg.
# Its symbols override weak ones of p4wasm's main component (p4_host_module, p4_extra_init, p4_extra_command), so the
# whole archive is linked.
# p4.h (the firmware's shared declarations) is in the main component's directory; main itself cannot be required.
get_filename_component(P4_MAIN "${CMAKE_CURRENT_LIST_DIR}/../../../../../wasm/p4/firmware/main" ABSOLUTE)
idf_component_register(SRCS doom_p4.c
                       INCLUDE_DIRS "."
                       PRIV_INCLUDE_DIRS "${P4_MAIN}"
                       PRIV_REQUIRES esp_driver_spi esp_driver_i2c esp_driver_gpio esp_driver_uart esp_timer heap
                                     fatfs sdmmc esp_driver_sdspi vfs esp_hw_support esp_mm gccdoom
                       WHOLE_ARCHIVE)
