/* image.h — the image engine: a game's code image from the SD card in the code cache (see image.c) */
#pragma once
#include <stdint.h>

#include "gb.h"

/* the code cache, at boot */
void img_init(void);
/* load image NAME of the ROM (rom_crc, nbanks) from <card>/gbrv/<crc>/images/NAME.gbimg; NAME NULL: the one named GAME,
 * else the only one. Replaces the loaded image: detach its program from the machine first. Returns NULL and sets
 * *prog, or says why not (and *prog is NULL) */
const char *img_load(uint32_t rom_crc, uint32_t nbanks, const char *game, const char *name, const gb_program **prog);
void img_unload(void);
/* the loaded image's name, or NULL */
const char *img_name(void);
/* "#IMAGE {...}": the loaded image, or none and `refused` (the last refusal; NULL: none tried) */
void img_print(const char *refused);
/* one line per image of the ROM on the card ("NAME BYTES [(loaded)]"); returns how many, -1 without a card */
int img_list(uint32_t rom_crc);
