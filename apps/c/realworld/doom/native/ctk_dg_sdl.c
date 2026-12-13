// ctk_dg_sdl.c — the import module `ctk_dg` (doomgeneric_ctk.c's contract) on SDL2, for ctk-run's native WASI host:
// linked with packages/run/src/native/wasi-host.c it makes `ctkc-doom`, which plays ctk-c's Doom compiled to x86-64 in a window.
// Only this host links SDL; the module is the same one the browser and the PicoCalc run.
//
//   ctkc-doom --dir DIR doom.so doom [-iwad freedoom1.wad] [-warp 1 1] [-skill 3] [-timedemo demo1] …
//
// DIR holds the WAD (and receives Doom's config file); build.ts builds ctkc-doom and doom.so, play.ts runs them.
// The window is 960×720 (320×200 at 4:3; CTKC_DOOM_SCALE=N for N×320 wide), resizable; closing it ends the game.
// Keys as doomgeneric's own SDL port: arrows, Ctrl fire, Space use, Shift run, Alt strafe, Esc, Enter, Tab, F1-F12.
//
// For tests (SDL_VIDEODRIVER=dummy: no window):
//   CTKC_DOOM_STATS=1           at exit, on stderr: `ctkc-doom: frames N ms T last F` (F: FNV-1a of the last frame)
//   CTKC_DOOM_SCRIPT="F:EV …"   at the F-th frame (counted by draw_frame), EV: `+up`/`-up`, `+left`/`-left`,
//                               `+fire`/`-fire`, `+use`/`-use`, `+esc`/`-esc`, `+enter`/`-enter` (key down/up, queued as
//                               SDL key events through the same mapping as a keyboard's), `state` (prints
//                               `ctkc-doom: state frame F gametic G gamestate S x X y Y angle A health H ammo B`, from the
//                               module's export doom_state), `quit` (as closing the window)

#include "runtime.h"

#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

uint8_t *ctkc_host_mem(uint32_t addr, uint64_t len);
ctkw_instance *ctkc_host_instance(void);
void ctkc_host_exit(int code);

// doomkeys.h
enum {
  K_RIGHT = 0xae, K_LEFT = 0xac, K_UP = 0xad, K_DOWN = 0xaf, K_USE = 0xa2, K_FIRE = 0xa3, K_ESCAPE = 27, K_ENTER = 13,
  K_TAB = 9, K_BACKSPACE = 0x7f, K_PAUSE = 0xff, K_EQUALS = 0x3d, K_MINUS = 0x2d, K_RSHIFT = 0x80 + 0x36,
  K_RALT = 0x80 + 0x38, K_F1 = 0x80 + 0x3b,
};

static SDL_Window *window;
static SDL_Renderer *renderer;
static SDL_Texture *texture;
static int width, height;
static unsigned frames;
static uint32_t palette[256], *rgb; /* XRGB8888: the palette, and the frame converted through it */
static uint32_t t0, last_hash;
static unsigned short keyq[256];
static unsigned char kr, kw;

static int doom_key(SDL_Keycode k) {
  switch (k) {
  case SDLK_RETURN: return K_ENTER;
  case SDLK_ESCAPE: return K_ESCAPE;
  case SDLK_LEFT: return K_LEFT;
  case SDLK_RIGHT: return K_RIGHT;
  case SDLK_UP: return K_UP;
  case SDLK_DOWN: return K_DOWN;
  case SDLK_LCTRL: case SDLK_RCTRL: return K_FIRE;
  case SDLK_SPACE: return K_USE;
  case SDLK_LSHIFT: case SDLK_RSHIFT: return K_RSHIFT;
  case SDLK_LALT: case SDLK_RALT: return K_RALT;
  case SDLK_TAB: return K_TAB;
  case SDLK_BACKSPACE: return K_BACKSPACE;
  case SDLK_PAUSE: return K_PAUSE;
  case SDLK_EQUALS: case SDLK_PLUS: return K_EQUALS;
  case SDLK_MINUS: return K_MINUS;
  default:
    if (k >= SDLK_F1 && k <= SDLK_F10) return K_F1 + (int)(k - SDLK_F1);
    if (k == SDLK_F11) return 0x80 + 0x57;
    if (k == SDLK_F12) return 0x80 + 0x58;
    if (k > 0 && k < 128) return k >= 'A' && k <= 'Z' ? k - 'A' + 'a' : (int)k;
    return -1;
  }
}

static void pump(void) {
  SDL_Event e;
  while (SDL_PollEvent(&e)) {
    if (e.type == SDL_QUIT) {
      ctkc_host_exit(0);
      _exit(0);
    }
    if ((e.type == SDL_KEYDOWN || e.type == SDL_KEYUP) && !e.key.repeat) {
      int k = doom_key(e.key.keysym.sym);
      if (k < 0 || (unsigned char)(kw + 1) == kr) continue;
      keyq[kw++] = (unsigned short)((e.type == SDL_KEYDOWN) << 8 | k);
    }
  }
}

// ------------------------------------------------------------------ CTKC_DOOM_SCRIPT and CTKC_DOOM_STATS
static void push_key(SDL_Keycode k, int down) {
  SDL_Event e;
  memset(&e, 0, sizeof e);
  e.type = down ? SDL_KEYDOWN : SDL_KEYUP;
  e.key.state = down ? SDL_PRESSED : SDL_RELEASED;
  e.key.keysym.sym = k;
  SDL_PushEvent(&e);
}

static int32_t state(int what) {
  ctkw_extern f;
  if (!ctkw_export(ctkc_host_instance(), "doom_state", 10, &f) || f.kind != CTKW_FUNC) return -1;
  uint64_t slots[1] = {(uint32_t)what};
  if (ctkw_call(f.ptr, slots)) return -1;
  return (int32_t)slots[0];
}

static void run_script(void) {
  static const char *script;
  static int init;
  if (!init) {
    script = getenv("CTKC_DOOM_SCRIPT");
    init = 1;
  }
  while (script && *script) {
    while (*script == ' ') script++;
    char *end;
    unsigned long f = strtoul(script, &end, 10);
    if (end == script || *end != ':') {
      fprintf(stderr, "ctkc-doom: bad CTKC_DOOM_SCRIPT at \"%s\"\n", script);
      exit(2);
    }
    if (f > frames) return;
    const char *ev = end + 1;
    size_t n = strcspn(ev, " ");
    static const struct { const char *name; SDL_Keycode k; } keys[] = {
        {"up", SDLK_UP}, {"down", SDLK_DOWN}, {"left", SDLK_LEFT}, {"right", SDLK_RIGHT}, {"fire", SDLK_LCTRL},
        {"use", SDLK_SPACE}, {"esc", SDLK_ESCAPE}, {"enter", SDLK_RETURN},
    };
    if (n == 5 && !memcmp(ev, "state", 5))
      fprintf(stderr, "ctkc-doom: state frame %u gametic %d gamestate %d x %d y %d angle %u health %d ammo %d\n", frames,
              state(0), state(1), state(2), state(3), (uint32_t)state(4), state(5), state(6));
    else if (n == 4 && !memcmp(ev, "quit", 4)) {
      SDL_Event e = {.type = SDL_QUIT};
      SDL_PushEvent(&e);
    } else {
      size_t i = 0;
      for (; i < sizeof keys / sizeof *keys; i++)
        if ((ev[0] == '+' || ev[0] == '-') && n - 1 == strlen(keys[i].name) && !memcmp(ev + 1, keys[i].name, n - 1)) break;
      if (i == sizeof keys / sizeof *keys) {
        fprintf(stderr, "ctkc-doom: bad CTKC_DOOM_SCRIPT event \"%.*s\"\n", (int)n, ev);
        exit(2);
      }
      push_key(keys[i].k, ev[0] == '+');
    }
    script = ev + n;
  }
}

/** called by the host's proc_exit (wasi-host.c), which ends the process with _exit */
void ctkc_host_exit(int code) {
  (void)code;
  if (getenv("CTKC_DOOM_STATS")) fprintf(stderr, "ctkc-doom: frames %u ms %u last %08x\n", frames, SDL_GetTicks() - t0, last_hash);
  if (window) SDL_Quit();
}

// ------------------------------------------------------------------ the module ctk_dg
static void dg_init(int32_t w, int32_t h) {
  if (SDL_Init(SDL_INIT_VIDEO)) {
    fprintf(stderr, "ctkc-doom: SDL_Init: %s\n", SDL_GetError());
    exit(2);
  }
  width = w;
  height = h;
  const char *s = getenv("CTKC_DOOM_SCALE");
  int scale = s ? atoi(s) : 3;
  if (scale < 1) scale = 1;
  window = SDL_CreateWindow("Doom (ctk-c)", SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, w * scale, w * scale * 3 / 4,
                            SDL_WINDOW_RESIZABLE);
  renderer = window ? SDL_CreateRenderer(window, -1, 0) : 0;
  if (!renderer) renderer = window ? SDL_CreateRenderer(window, -1, SDL_RENDERER_SOFTWARE) : 0;
  texture = renderer ? SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGB888, SDL_TEXTUREACCESS_STREAMING, w, h) : 0;
  if (!texture) {
    fprintf(stderr, "ctkc-doom: SDL: %s\n", SDL_GetError());
    exit(2);
  }
  t0 = SDL_GetTicks();
}

static void dg_set_palette(uint32_t ptr) {
  const uint8_t *p = ctkc_host_mem(ptr, 1024);
  if (!p) {
    fprintf(stderr, "ctkc-doom: set_palette: bad pointer %u\n", ptr);
    exit(2);
  }
  memcpy(palette, p, 1024);
}

static void dg_draw_frame(uint32_t ptr, int32_t w, int32_t h, int32_t tic) {
  (void)tic;
  const uint8_t *px = w == width && h == height ? ctkc_host_mem(ptr, (uint64_t)w * (uint64_t)h) : 0;
  if (!px) {
    fprintf(stderr, "ctkc-doom: draw_frame: bad frame %u %dx%d\n", ptr, w, h);
    exit(2);
  }
  if (!rgb) rgb = malloc((size_t)w * (size_t)h * 4);
  for (int i = 0; i < w * h; i++) rgb[i] = palette[px[i]];
  SDL_UpdateTexture(texture, NULL, rgb, w * 4);
  SDL_RenderClear(renderer);
  SDL_RenderCopy(renderer, texture, NULL, NULL);
  SDL_RenderPresent(renderer);
  frames++;
  uint32_t hash = 2166136261u;
  for (int i = 0; i < w * h; i++) hash = (hash ^ rgb[i]) * 16777619u;
  last_hash = hash;
  run_script();
  pump();
}

static void dg_sleep_ms(uint32_t ms) { SDL_Delay(ms); }

static uint32_t dg_ticks_ms(void) { return SDL_GetTicks(); }

static int32_t dg_get_key(void) {
  pump();
  return kr == kw ? -1 : keyq[kr++];
}

static void dg_set_title(uint32_t p, int32_t len) {
  const uint8_t *s = len >= 0 ? ctkc_host_mem(p, (uint64_t)len) : 0;
  if (!s || !window) return;
  char t[256];
  snprintf(t, sizeof t, "%.*s (ctk-c)", len > 200 ? 200 : len, (const char *)s);
  SDL_SetWindowTitle(window, t);
}

static const uint8_t I32 = CTKW_I32;
static const uint8_t P_I[] = {CTKW_I32}, P_II[] = {CTKW_I32, CTKW_I32},
                     P_IIII[] = {CTKW_I32, CTKW_I32, CTKW_I32, CTKW_I32}, NONE[] = {0};
static struct {
  const char *name;
  void *code;
  ctkw_type type;
  ctkw_func func;
} dg[] = {
    {"init", (void *)dg_init, {2, 0, P_II, NONE}},
    {"set_palette", (void *)dg_set_palette, {1, 0, P_I, NONE}},
    {"draw_frame", (void *)dg_draw_frame, {4, 0, P_IIII, NONE}},
    {"sleep_ms", (void *)dg_sleep_ms, {1, 0, P_I, NONE}},
    {"ticks_ms", (void *)dg_ticks_ms, {0, 1, NONE, &I32}},
    {"get_key", (void *)dg_get_key, {0, 1, NONE, &I32}},
    {"set_title", (void *)dg_set_title, {2, 0, P_II, NONE}},
};

ctkw_func *ctkc_host_lookup(const ctkw_import *im) {
  static const char M[] = "ctk_dg";
  if (im->kind != CTKW_FUNC || im->module_len != sizeof M - 1 || memcmp(im->module, M, sizeof M - 1)) return 0;
  for (size_t i = 0; i < sizeof dg / sizeof *dg; i++)
    if (im->name_len == strlen(dg[i].name) && !memcmp(im->name, dg[i].name, im->name_len)) {
      dg[i].func.code = dg[i].code;
      dg[i].func.type = &dg[i].type;
      dg[i].func.typeid = ctkw_type_id(&dg[i].type);
      return &dg[i].func;
    }
  return 0;
}
