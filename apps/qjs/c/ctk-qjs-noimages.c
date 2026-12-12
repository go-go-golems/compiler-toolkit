/* ctk-qjs-noimages.c — the program part of the interpreter-only build (`interp`): no images, no embedded program. A
   built program replaces this file by its own (src/images.ts): its images, stubs and bytecode. */
#include "quickjs.h"
#include "ctk-qjs.h"

const CtkImage *const ctk_images[1] = { 0 };
const uint32_t ctk_image_count = 0;
const uint8_t qjs_program[1] = { 0 };
const uint32_t qjs_program_size = 0;
