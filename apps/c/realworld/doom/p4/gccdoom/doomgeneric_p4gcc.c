/* doomgeneric_p4gcc.c — the reference: doomgeneric's platform layer for a native gcc build on the board (gccdoom), with
 * the same drawing, keys and clock as ctk-c's module gets through ctk_dg (ctkdoom/doom_p4.c's dgp4_* functions). Doom
 * runs in a task on core 1 (as `w call` does); its exit() is gccdoom_exit (CMakeLists.txt), which ends the task, so
 * reboot before running it again (Doom's globals are not reset). */
#include <setjmp.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "doomgeneric.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "i_video.h"

/* ctkdoom/doom_p4.c */
void dgp4_palette(const uint32_t *pal);
void dgp4_present(const uint8_t *px, int tic);
int dgp4_get_key(void);

extern int gametic;

void DG_Init(void) {}
void DG_DrawFrame(void) {
  if (palette_changed) {
    dgp4_palette((const uint32_t *)colors);
    palette_changed = false;
  }
  dgp4_present(DG_ScreenBuffer, gametic);
}
void DG_SleepMs(uint32_t ms) { vTaskDelay(ms ? pdMS_TO_TICKS(ms) : 1); }
uint32_t DG_GetTicksMs(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
int DG_GetKey(int *pressed, unsigned char *key) {
  int k = dgp4_get_key();
  if (k < 0) return 0;
  *pressed = (k >> 8) & 1;
  *key = (unsigned char)k;
  return 1;
}
void DG_SetWindowTitle(const char *title) { printf("doomgcc: %s\n", title); }

static SemaphoreHandle_t done;
static int nargs, code;
static char *args[24];

#undef exit
void gccdoom_exit(int c) {
  code = c & 255;
  fflush(stdout);
  fflush(stderr);
  xSemaphoreGive(done);
  vTaskDelete(NULL);
  for (;;) {
  }
}

static void task(void *arg) {
  doomgeneric_Create(nargs, args);
  for (;;) doomgeneric_Tick();
}

/* `doomgcc ARG…`: Doom with argv "doom ARG…"; waits for its exit and prints "#EXIT CODE" */
void gccdoom_run(int argc, char **argv) {
  static int ran;
  if (ran) {
    printf("#ERR doomgcc: Doom ran already since boot; reboot first\n");
    return;
  }
  ran = 1;
  done = xSemaphoreCreateBinary();
  nargs = 0;
  args[nargs++] = "doom";
  for (int i = 1; i < argc && nargs < 23; i++) args[nargs++] = strdup(argv[i]);
  args[nargs] = NULL;
  xTaskCreatePinnedToCore(task, "doomgcc", 65536, NULL, 5, NULL, 1);
  xSemaphoreTake(done, portMAX_DELAY);
  printf("#EXIT %d\n", code);
}
