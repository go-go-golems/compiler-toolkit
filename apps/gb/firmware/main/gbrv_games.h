/* The games embedded in the firmware (the table is written by main/CMakeLists.txt into the build). Their compiled code
 * is not linked: it comes from code images on the SD card (image.c). */
#pragma once
#include <stdint.h>

typedef struct {
  const char *name, *title;
  const uint8_t *rom_start, *rom_end;
} gbrv_game;

extern const gbrv_game gbrv_games[];
extern const int gbrv_ngames;
