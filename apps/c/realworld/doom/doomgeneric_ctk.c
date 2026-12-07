/* doomgeneric_ctk.c — our playable platform layer for doomgeneric (CTK-019): the six DG functions are calls of host
 * functions in the import module `ctk_dg`, so one module (ctk-c's) is the game on every host: a browser page, a native
 * host with SDL2 (ctkc-doom), the PicoCalc's firmware. The contract (the design doc's §3.2):
 *
 *   ctk_dg.init(width, height)                  open a window, canvas or screen for width x height pixels
 *   ctk_dg.set_palette(colors)                  the palette from now on: 256 XRGB8888 words at `colors`
 *   ctk_dg.draw_frame(pixels, width, height, tic)
 *                                               show the frame: width*height palette indices (bytes) at `pixels`;
 *                                               tic is Doom's gametic (for a host's counter of tics per second)
 *
 * The playable program is built with CMAP256 (build.ts): doomgeneric's i_video.c then hands over Doom's 8-bit frame
 * and its palette instead of converting every pixel to XRGB8888 first, so a host converts once, straight into what it
 * shows (the PicoCalc: RGB565 in the SPI's DMA buffers). The headless oracle layer is built without it.
 *   ctk_dg.sleep_ms(ms)                         sleep (a browser returns at once)
 *   ctk_dg.ticks_ms() -> i32                    a monotonic clock in milliseconds
 *   ctk_dg.get_key() -> i32                     the next key event, (pressed << 8) | doomkey (doomkeys.h), or -1
 *   ctk_dg.set_title(ptr, len)                  the window's title (may do nothing)
 *
 * Hosts that may block (native, the PicoCalc) call `_start`: main creates Doom and calls doomgeneric_Tick forever,
 * Doom pacing itself with ticks_ms and sleep_ms. A browser may not block, so it calls the exports instead:
 * `doom_start()` once (the arguments come from WASI's args_get, as crt1.c's _start reads them), then `doom_tick()`
 * from requestAnimationFrame, which runs Doom's loop once when a tic is due and returns 0 at once when none is.
 *
 * For tests and benchmarks: `doom_frame()` runs Doom's loop once whatever the clock (a timedemo, which runs one tic
 * per loop), and `doom_state(i)` reads a little of the game: 0 gametic, 1 gamestate, 2 and 3 the player's x and y
 * (fixed point), 4 its angle, 5 its health, 6 its bullets.
 *
 * Like the headless layer, it registers two exit functions of its own after Doom's (see doomgeneric_ctk_headless.c):
 * Doom calls G_CheckDemoStatus through void (*)(void) at exit, which WebAssembly traps on.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "doomgeneric.h"
#include "doomstat.h" /* players, consoleplayer, gamestate */
#include "i_system.h" /* I_AtExit */
#include "i_timer.h"  /* I_GetTime */
#include "i_video.h"  /* colors, palette_changed (CMAP256) */

#ifndef CMAP256
#error "doomgeneric_ctk.c: the playable program is built with CMAP256 (build.ts)"
#endif
#include "m_config.h" /* M_SaveDefaults */

#define CTK_DG(name) __attribute__((import_module("ctk_dg"), import_name(name)))
CTK_DG("init") void ctk_dg_init(int width, int height);
CTK_DG("set_palette") void ctk_dg_set_palette(const struct color *colors);
CTK_DG("draw_frame") void ctk_dg_draw_frame(const pixel_t *pixels, int width, int height, int tic);
CTK_DG("sleep_ms") void ctk_dg_sleep_ms(uint32_t ms);
CTK_DG("ticks_ms") uint32_t ctk_dg_ticks_ms(void);
CTK_DG("get_key") int ctk_dg_get_key(void);
CTK_DG("set_title") void ctk_dg_set_title(const char *title, int len);

/* WASI's arguments, for doom_start (the same calls as crt1.c's _start) */
__attribute__((import_module("wasi_snapshot_preview1"), import_name("args_sizes_get"))) int ctk_args_sizes_get(uint32_t *argc, uint32_t *size);
__attribute__((import_module("wasi_snapshot_preview1"), import_name("args_get"))) int ctk_args_get(char **argv, char *buf);

void DG_Init(void) { ctk_dg_init(DOOMGENERIC_RESX, DOOMGENERIC_RESY); }

extern int gametic; /* d_loop.c */

void DG_DrawFrame(void) {
  if (palette_changed) {
    ctk_dg_set_palette(colors);
    palette_changed = false;
  }
  ctk_dg_draw_frame(DG_ScreenBuffer, DOOMGENERIC_RESX, DOOMGENERIC_RESY, gametic);
}

void DG_SleepMs(uint32_t ms) { ctk_dg_sleep_ms(ms); }

uint32_t DG_GetTicksMs(void) { return ctk_dg_ticks_ms(); }

int DG_GetKey(int *pressed, unsigned char *key) {
  int k = ctk_dg_get_key();
  if (k < 0) return 0;
  *pressed = (k >> 8) & 1;
  *key = (unsigned char)k;
  return 1;
}

/* ours, the first of Doom's exit functions to run */
static void exit_after_error(void) { exit(-1); }
static void exit_after_quit(void) {
  M_SaveDefaults();
  exit(0);
}

void DG_SetWindowTitle(const char *title) {
  static int registered;
  if (!registered) {
    /* called from D_DoomLoop, after D_DoomMain registered Doom's exit functions; I_AtExit prepends */
    I_AtExit(exit_after_error, true);
    I_AtExit(exit_after_quit, false);
    registered = 1;
  }
  ctk_dg_set_title(title, (int)strlen(title));
}

__attribute__((export_name("doom_start"))) void doom_start(void) {
  uint32_t argc = 0, size = 0;
  char **argv = 0;
  if (ctk_args_sizes_get(&argc, &size) == 0 && argc) {
    argv = malloc((argc + 1) * sizeof *argv);
    char *buf = malloc(size ? size : 1);
    if (!argv || !buf || ctk_args_get(argv, buf) != 0) argc = 0;
    else argv[argc] = 0;
  }
  if (!argc) {
    static char *none[] = {"doom", 0};
    argv = none;
    argc = 1;
  }
  doomgeneric_Create((int)argc, argv);
}

/* Doom's loop once, when a tic is due by Doom's own clock (I_GetTime); 0 when none is, without waiting */
__attribute__((export_name("doom_tick"))) int doom_tick(void) {
  static int last = -1;
  int now = I_GetTime();
  if (now == last) return 0;
  last = now;
  doomgeneric_Tick();
  return 1;
}

__attribute__((export_name("doom_frame"))) void doom_frame(void) { doomgeneric_Tick(); }

__attribute__((export_name("doom_state"))) int doom_state(int what) {
  mobj_t *mo = players[consoleplayer].mo;
  switch (what) {
  case 0: return gametic;
  case 1: return (int)gamestate;
  case 2: return mo ? mo->x : 0;
  case 3: return mo ? mo->y : 0;
  case 4: return mo ? (int)mo->angle : 0;
  case 5: return players[consoleplayer].health;
  case 6: return players[consoleplayer].ammo[am_clip];
  default: return -1;
  }
}

int main(int argc, char **argv) {
  doomgeneric_Create(argc, argv);
  for (;;) doomgeneric_Tick();
}
