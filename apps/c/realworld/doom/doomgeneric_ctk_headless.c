/* doomgeneric_ctk_headless.c — our headless platform layer for doomgeneric (CTK-019): the oracle of rung 12.
 *
 * WASI and standard C only, so that the same file runs on every engine of ctk-c and in the gcc reference build:
 *
 *   - every frame Doom draws is hashed (32-bit FNV-1a over the 320x200 XRGB8888 pixel values, which does not depend
 *     on byte order) and printed as `frame N tic T hash H`; the frame hashes are folded into a running digest,
 *     printed every 100 frames as `digest N D` and at exit as `final N D`;
 *   - the clock is deterministic: 1000 ms, plus 1000/35 ms per frame drawn, plus every millisecond Doom asked to
 *     sleep; nothing sleeps;
 *   - there is no input;
 *   - the screen buffer Doom draws into (I_VideoBuffer, allocated in the zone by I_InitGraphics and not cleared) is
 *     cleared before the first frame: the first screen wipe melts from it, and its contents are whatever the zone
 *     held there before (texture data, zone block headers with pointers in them), which differs between allocators,
 *     between LP64 and ILP32, and from run to run with ASLR (diary Step 2). Doom reads memory it never wrote; that is
 *     not something a compiler gets right or wrong, so the oracle takes it out;
 *   - Doom's exit functions end with ours: D_DoomMain registers G_CheckDemoStatus, which returns a boolean, as an
 *     atexit_func_t, void (*)(void) (d_main.c: `I_AtExit((atexit_func_t) G_CheckDemoStatus, true)`), and I_Error and
 *     I_Quit call it through that pointer: undefined behaviour (C11 6.3.2.3p8; clang's -fsanitize=function reports
 *     "i_system.c:400:13: runtime error: call to function G_CheckDemoStatus through pointer to incorrect function type
 *     'void (*)(void)'"), which native code survives and WebAssembly's call_indirect traps on (`indirect call type
 *     mismatch`). Exit functions run newest first, so ours, registered once D_DoomMain has registered Doom's (at the
 *     first DG_SetWindowTitle, from D_DoomLoop), run first and end the program as Doom would: exit(-1) after I_Error,
 *     exit(0) after I_Quit (having saved the configuration, as Doom's M_SaveDefaults would have).
 *
 * Our options, taken out of argv before Doom sees it:
 *   -ctkframes N        exit (status 0) after N frames
 *   -ctkrealclock       the real clock (CLOCK_MONOTONIC) and real sleeps, for timing; the hashes are still printed
 *   -ctkdump N,M,...    write frames N, M, ... as frame-NNNNN.ppm in the working directory (to look at them)
 *   -ctkquiet           no `frame` lines (the digests only)
 *   -ctkskip FILE       frame numbers (one per line) left out of the digest: frames drawn from memory Doom never
 *                       defined (bytes past the end of a texture's data, holes of composite textures), whose pixels
 *                       depend on the memory layout and differ between correct builds (diary Step 2); they are
 *                       printed as `frame* N tic T hash H`
 *
 * The engine's sources are doomgeneric's, unchanged; this file replaces doomgeneric_xlib.c and its siblings.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "doomgeneric.h"
#include "i_system.h" /* I_AtExit */
#include "m_config.h" /* M_SaveDefaults */

extern int gametic;                  /* d_loop.c */
extern unsigned char *I_VideoBuffer; /* i_video.c: byte *, SCREENWIDTH x SCREENHEIGHT (320 x 200) */

static uint32_t frames;
static uint32_t digest = 2166136261u;
static uint32_t maxframes;
static int realclock, quiet;
static uint32_t slept_ms;
static uint32_t dumps[64];
static int ndumps;
static unsigned char *skip; /* skip[n]: frame n is left out of the digest */
static uint32_t nskip;

static void read_skip(const char *path) {
  FILE *f = fopen(path, "r");
  if (!f) {
    fprintf(stderr, "ctk: cannot read %s\n", path);
    exit(2);
  }
  unsigned long n;
  while (fscanf(f, "%lu", &n) == 1) {
    if (n >= nskip) {
      uint32_t size = (uint32_t)n * 2 + 64;
      skip = realloc(skip, size);
      memset(skip + nskip, 0, size - nskip);
      nskip = size;
    }
    skip[n] = 1;
  }
  fclose(f);
}

static uint32_t fnv(uint32_t h, uint32_t v) { return (h ^ v) * 16777619u; }

static uint32_t real_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (uint32_t)((uint64_t)ts.tv_sec * 1000u + (uint64_t)ts.tv_nsec / 1000000u);
}

static void dump(uint32_t n) {
  char name[32];
  snprintf(name, sizeof name, "frame-%05u.ppm", (unsigned)n);
  FILE *f = fopen(name, "wb");
  if (!f) {
    fprintf(stderr, "ctk: cannot write %s\n", name);
    return;
  }
  fprintf(f, "P6\n%d %d\n255\n", DOOMGENERIC_RESX, DOOMGENERIC_RESY);
  for (int i = 0; i < DOOMGENERIC_RESX * DOOMGENERIC_RESY; i++) {
    uint32_t p = DG_ScreenBuffer[i];
    unsigned char rgb[3] = {(unsigned char)(p >> 16), (unsigned char)(p >> 8), (unsigned char)p};
    fwrite(rgb, 1, 3, f);
  }
  fclose(f);
}

static void at_exit(void) {
  printf("final %u %08x\n", (unsigned)frames, (unsigned)digest);
  fflush(stdout);
}

void DG_Init(void) {}

void DG_DrawFrame(void) {
  uint32_t h = 2166136261u;
  for (int i = 0; i < DOOMGENERIC_RESX * DOOMGENERIC_RESY; i++) h = fnv(h, DG_ScreenBuffer[i]);
  frames++;
  int skipped = frames < nskip && skip[frames];
  if (!skipped) digest = fnv(digest, h);
  if (!quiet) printf("frame%s %u tic %d hash %08x\n", skipped ? "*" : "", (unsigned)frames, gametic, (unsigned)h);
  if (frames % 100 == 0) printf("digest %u %08x\n", (unsigned)frames, (unsigned)digest);
  for (int i = 0; i < ndumps; i++)
    if (dumps[i] == frames) dump(frames);
  if (maxframes && frames >= maxframes) exit(0);
}

void DG_SleepMs(uint32_t ms) {
  if (realclock) {
    struct timespec ts = {(time_t)(ms / 1000), (long)(ms % 1000) * 1000000L};
    nanosleep(&ts, 0);
  } else
    slept_ms += ms;
}

uint32_t DG_GetTicksMs(void) {
  if (realclock) return real_ms();
  return 1000u + (uint32_t)((uint64_t)frames * 1000u / 35u) + slept_ms;
}

int DG_GetKey(int *pressed, unsigned char *key) {
  /* called from I_StartTic in TryRunTics, before every D_Display; I_VideoBuffer exists once I_InitGraphics ran */
  static int cleared;
  if (!cleared && I_VideoBuffer) {
    memset(I_VideoBuffer, 0, 320 * 200);
    cleared = 1;
  }
  (void)pressed;
  (void)key;
  return 0;
}

/* ours, the first of Doom's exit functions to run (see the top of the file) */
static void exit_after_error(void) { exit(-1); }
static void exit_after_quit(void) {
  M_SaveDefaults();
  exit(0);
}

void DG_SetWindowTitle(const char *title) {
  (void)title;
  static int registered;
  if (!registered) {
    /* I_AtExit prepends: exit_after_quit (not run on errors) runs first on I_Quit, exit_after_error on I_Error */
    I_AtExit(exit_after_error, true);
    I_AtExit(exit_after_quit, false);
    registered = 1;
  }
}

int main(int argc, char **argv) {
  char **args = malloc((size_t)(argc + 1) * sizeof *args);
  int n = 0;
  for (int i = 0; i < argc; i++) {
    if (!strcmp(argv[i], "-ctkframes") && i + 1 < argc) maxframes = (uint32_t)strtoul(argv[++i], 0, 10);
    else if (!strcmp(argv[i], "-ctkrealclock")) realclock = 1;
    else if (!strcmp(argv[i], "-ctkquiet")) quiet = 1;
    else if (!strcmp(argv[i], "-ctkskip") && i + 1 < argc) read_skip(argv[++i]);
    else if (!strcmp(argv[i], "-ctkdump") && i + 1 < argc) {
      for (char *s = argv[++i]; *s && ndumps < 64;) {
        dumps[ndumps++] = (uint32_t)strtoul(s, &s, 10);
        if (*s == ',') s++;
        else break;
      }
    } else args[n++] = argv[i];
  }
  args[n] = 0;
  atexit(at_exit);
  doomgeneric_Create(n, args);
  for (;;) doomgeneric_Tick();
}
