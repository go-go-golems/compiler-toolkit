/* doom_p4.c — ctk-c's Doom on the PicoCalc (CTK-019 D5): the parts of the p4wasm firmware that Doom needs beyond the
 * runtime of the RV32 backend (wasmrt.c, which gained WASI's file calls and host modules for this):
 *
 *   the LCD        the ST7365P, 320x320 on SPI2 (from gb-riscv32's firmware/main/lcd.c: pins, init sequence, the two
 *                  DMA bounce buffers); Doom's 320x200 frame is converted to RGB565 and drawn at rows 60-259
 *   the keyboard   the STM32 at I2C 0x1F (from gb-riscv32's kbd.c: register reads, the FIFO's (state, code) pairs),
 *                  polled every 20 ms on core 0; events go to a queue that ctk_dg.get_key empties
 *   the SD card    the PicoCalc's slot on SPI3, FAT, mounted at /sd (from gb-riscv32's sdcard.c: pins, LDO channel 4,
 *                  20 MHz at most); `recv` writes uploads under /sd/doom/ as they arrive (no size limit)
 *   ctk_dg         init, draw_frame, sleep_ms, ticks_ms, get_key, set_title (doomgeneric_ctk.c's contract), for
 *                  `w host ctk_dg`
 *
 * Console (each reply ends with "#OK <command>"):
 *   sd [ls [REL]]                 the card; a directory under /sd/doom
 *   sd crc REL                    "#CRC REL BYTES CRC32" of /sd/doom/REL
 *   recv REL SIZE CRCHEX [BAUD]   an upload to /sd/doom/REL (gb-riscv32's protocol: blocks of 4096 bytes, each with
 *                                 its CRC-32; "#A k" or "#N k"; the blocks at BAUD, the rest at 115200); the file is
 *                                 written as it comes, then read back and its CRC checked: "#RECV {json}"
 *   dg lcd on|off|async           how frames are drawn: on (the default) pushes each frame to the panel inside
 *                                 draw_frame; async converts it into one of three RGB565 buffers and returns, and a
 *                                 task on core 0 pushes the newest (gb-riscv32's triple-buffer hand-off); off draws
 *                                 nothing (Doom's compute alone)
 *   dg lcd hz N                   the panel's SPI clock (60 MHz by default; 80, 60, 48, 40 MHz are reachable from the
 *                                 480 MHz SPLL; gb-riscv32 saw one unconfirmed report of ghosting at 80 MHz)
 *   dg hud on|off                 the counter under the picture (on by default): once a second, frames per second, the
 *                                 game's tics per second (35 at full speed), the mean ms per frame in draw_frame and in
 *                                 the rest (Doom's own work); the same line goes to the console every 5 seconds
 *   doomgcc ARG…                  the reference: the same Doom compiled by gcc -O2 natively (../gccdoom), with the same
 *                                 drawing, keys and clock; once per boot ("#EXIT CODE" at its end)
 *   dg                            "#DG ...": frames, time in draw_frame (all, converting, waiting for SPI), frames the
 *                                 async task pushed and dropped, the clocks
 *
 * Keys: arrows move, Ctrl or X fires, Space uses (doors), Shift runs, Alt strafes, `,` and `.` strafe, Enter, Esc
 * (the menu), Tab (the map), 1-7 weapons, Y/N in prompts, F1-F10. */
#include <dirent.h>
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/sdspi_host.h"
#include "driver/spi_master.h"
#include "driver/uart.h"
#include "esp_heap_caps.h"
#include "esp_ldo_regulator.h"
#include "esp_log.h"
#include "esp_private/esp_cache_private.h"
#include "esp_private/esp_clk.h"
#include "esp_timer.h"
#include "esp_vfs_fat.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "p4.h"
#include "sdmmc_cmd.h"
#include "font5x7.h"

/* ------------------------------------------------------------------ the LCD (gb-riscv32 firmware/main/lcd.c) */
#define PIN_SCK 3
#define PIN_MOSI 2
#define PIN_CS 7
#define PIN_DC 24
#define PIN_RST 25
#define ROWS_PER_CHUNK 32
#define CHUNK (ROWS_PER_CHUNK * 640) /* 20480 bytes: 32 rows of 320 RGB565 pixels */
#define TOP 60                       /* Doom's 200 rows centred on the 320 */

static spi_device_handle_t lcd;
static uint8_t *bounce[2];
enum { LCD_OFF, LCD_SYNC, LCD_ASYNC };
static int lcd_mode = LCD_SYNC, lcd_ok;
static uint32_t lcd_khz;
/* per game (reset by w host ctk_dg): frames Doom drew, microseconds in draw_frame, of them converting and waiting for
 * the SPI transactions (sync), frames the async task pushed and frames it never showed (a newer one replaced them) */
static uint32_t frames;
static uint64_t draw_us, conv_us, wait_us, push_us;
static uint32_t pushed, dropped;

static void lcd_cmd(uint8_t c, const uint8_t *data, int n) {
  spi_transaction_t t = {0};
  gpio_set_level(PIN_DC, 0);
  t.length = 8;
  t.flags = SPI_TRANS_USE_TXDATA;
  t.tx_data[0] = c;
  spi_device_polling_transmit(lcd, &t);
  if (n > 0) {
    gpio_set_level(PIN_DC, 1);
    memset(&t, 0, sizeof t);
    t.length = 8 * n;
    if (n <= 4) {
      t.flags = SPI_TRANS_USE_TXDATA;
      memcpy(t.tx_data, data, n);
    } else {
      t.tx_buffer = data;
    }
    spi_device_polling_transmit(lcd, &t);
  }
}

static void lcd_window(int x0, int y0, int x1, int y1) {
  uint8_t c[4] = {x0 >> 8, x0 & 0xff, x1 >> 8, x1 & 0xff};
  uint8_t r[4] = {y0 >> 8, y0 & 0xff, y1 >> 8, y1 & 0xff};
  lcd_cmd(0x2a, c, 4);
  lcd_cmd(0x2b, r, 4);
  lcd_cmd(0x2c, NULL, 0);
  gpio_set_level(PIN_DC, 1);
}

static void lcd_queue(spi_transaction_t *t, int b, int len) {
  memset(t, 0, sizeof *t);
  t->length = 8 * len;
  t->tx_buffer = bounce[b];
  spi_device_queue_trans(lcd, t, portMAX_DELAY);
}

/* rows [y0, y0 + h) of the panel from 320-wide RGB565 rows made by row(i, out) */
/* conv_at and wait_at (when not NULL) collect the microseconds spent making rows and waiting for the SPI */
static void lcd_rows(int y0, int h, void (*row)(int i, uint8_t *out, const void *arg), const void *arg, uint64_t *conv_at,
                     uint64_t *wait_at) {
  spi_transaction_t t[2], *done;
  int inflight = 0, b = 0;
  int64_t t0 = esp_timer_get_time(), conv = 0;
  lcd_window(0, y0, 319, y0 + h - 1);
  for (int i = 0; i < h; i += ROWS_PER_CHUNK) {
    int n = h - i < ROWS_PER_CHUNK ? h - i : ROWS_PER_CHUNK;
    if (inflight == 2) {
      spi_device_get_trans_result(lcd, &done, portMAX_DELAY);
      inflight--;
    }
    int64_t c0 = esp_timer_get_time();
    for (int k = 0; k < n; k++) row(i + k, bounce[b] + k * 640, arg);
    conv += esp_timer_get_time() - c0;
    lcd_queue(&t[b], b, n * 640);
    inflight++;
    b ^= 1;
  }
  while (inflight--) spi_device_get_trans_result(lcd, &done, portMAX_DELAY);
  if (conv_at) *conv_at += (uint64_t)conv;
  if (wait_at) *wait_at += (uint64_t)(esp_timer_get_time() - t0 - conv);
}

static void black_row(int i, uint8_t *out, const void *arg) { memset(out, 0, 640); }

static void lcd_add(int hz) {
  spi_device_interface_config_t cfg = {.clock_source = SPI_CLK_SRC_SPLL, .clock_speed_hz = hz, .mode = 0,
                                       .spics_io_num = PIN_CS, .queue_size = 4};
  lcd = NULL;
  if (spi_bus_add_device(SPI2_HOST, &cfg, &lcd) != ESP_OK) return;
  int k = 0;
  spi_device_get_actual_freq(lcd, &k);
  lcd_khz = (uint32_t)k;
}

static void lcd_init(int hz) {
  gpio_config_t io = {.pin_bit_mask = (1ULL << PIN_DC) | (1ULL << PIN_RST), .mode = GPIO_MODE_OUTPUT};
  gpio_config(&io);
  gpio_set_level(PIN_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(10));
  gpio_set_level(PIN_RST, 0);
  vTaskDelay(pdMS_TO_TICKS(30));
  gpio_set_level(PIN_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(150));
  spi_bus_config_t bus = {.mosi_io_num = PIN_MOSI, .miso_io_num = -1, .sclk_io_num = PIN_SCK, .quadwp_io_num = -1,
                          .quadhd_io_num = -1, .max_transfer_sz = CHUNK};
  if (spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO) != ESP_OK) return;
  lcd_add(hz);
  if (!lcd) return;
  size_t align = 0;
  esp_cache_get_alignment(MALLOC_CAP_DMA, &align);
  if (align < 4) align = 4;
  for (int i = 0; i < 2; i++)
    if (!(bounce[i] = heap_caps_aligned_alloc(align, CHUNK, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL))) return;
  lcd_cmd(0x01, NULL, 0); /* SWRESET */
  vTaskDelay(pdMS_TO_TICKS(150));
  lcd_cmd(0x11, NULL, 0); /* SLPOUT */
  vTaskDelay(pdMS_TO_TICKS(150));
  const uint8_t colmod = 0x55, madctl = 0x48;
  lcd_cmd(0x3a, &colmod, 1); /* 16 bits per pixel */
  vTaskDelay(pdMS_TO_TICKS(10));
  lcd_cmd(0x36, &madctl, 1); /* columns mirrored (MX), BGR panel */
  lcd_cmd(0x21, NULL, 0);    /* inversion on: this panel shows true colours with it */
  vTaskDelay(pdMS_TO_TICKS(10));
  lcd_cmd(0x29, NULL, 0); /* DISPON */
  vTaskDelay(pdMS_TO_TICKS(50));
  lcd_rows(0, 320, black_row, NULL, NULL, NULL);
  lcd_ok = 1;
}

/* the palette as RGB565 with its two bytes swapped, so that a 16-bit store puts them on the wire big-endian */
static uint16_t pal565[256];

/* set_palette: 256 XRGB8888 words */
void dgp4_palette(const uint32_t *pal) {
  for (int i = 0; i < 256; i++) {
    uint32_t p = pal[i];
    uint16_t c = (uint16_t)(((p >> 8) & 0xf800) | ((p >> 5) & 0x07e0) | ((p >> 3) & 0x001f));
    pal565[i] = (uint16_t)(c << 8 | c >> 8);
  }
}

/* one of Doom's rows (palette indices) as big-endian RGB565 */
static void doom_row(int i, uint8_t *out, const void *arg) {
  const uint8_t *px = (const uint8_t *)arg + i * 320;
  uint16_t *o = (uint16_t *)out;
  for (int x = 0; x < 320; x++) o[x] = pal565[px[x]];
}

/* one row of an RGB565 frame buffer (big-endian already) */
static void copy_row(int i, uint8_t *out, const void *arg) { memcpy(out, (const uint8_t *)arg + i * 640, 640); }

/* ------------------------------------------------------------------ async: three frame buffers, a task on core 0
 * draw_frame converts into a buffer that is neither on the wire nor waiting, makes it the waiting one (a waiting frame
 * it replaces was never shown: dropped) and wakes the task, which pushes the waiting frame. */
static void hud_draw(void); /* the counter, below */
static uint8_t *fb[3];
static int fb_wire = -1, fb_ready = -1;
static portMUX_TYPE fb_mux = portMUX_INITIALIZER_UNLOCKED;
static TaskHandle_t lcd_task_h;
static SemaphoreHandle_t lcd_bus; /* the panel's device: held by whoever drives it (the task, or a sync draw) */

static void lcd_task(void *arg) {
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    for (;;) {
      taskENTER_CRITICAL(&fb_mux);
      int b = fb_ready;
      fb_ready = -1;
      fb_wire = b;
      taskEXIT_CRITICAL(&fb_mux);
      if (b < 0) break;
      int64_t t0 = esp_timer_get_time();
      xSemaphoreTake(lcd_bus, portMAX_DELAY);
      lcd_rows(TOP, 200, copy_row, fb[b], NULL, NULL);
      hud_draw();
      xSemaphoreGive(lcd_bus);
      push_us += (uint64_t)(esp_timer_get_time() - t0);
      taskENTER_CRITICAL(&fb_mux);
      fb_wire = -1;
      pushed++;
      taskEXIT_CRITICAL(&fb_mux);
    }
  }
}

static void offer_frame(const uint8_t *px) {
  taskENTER_CRITICAL(&fb_mux);
  int b = 0;
  while (b == fb_wire || b == fb_ready) b++;
  taskEXIT_CRITICAL(&fb_mux);
  int64_t c0 = esp_timer_get_time();
  for (int i = 0; i < 200; i++) doom_row(i, fb[b] + i * 640, px);
  conv_us += (uint64_t)(esp_timer_get_time() - c0);
  taskENTER_CRITICAL(&fb_mux);
  if (fb_ready >= 0) dropped++;
  fb_ready = b;
  taskEXIT_CRITICAL(&fb_mux);
  xTaskNotifyGive(lcd_task_h);
}

/* ------------------------------------------------------------------ the counter (rows 270-301: two lines of text)
 * Updated from draw_frame once a second; drawn by whoever owns the panel next: draw_frame in sync mode, the task in
 * async mode. 26 characters a line, gb-riscv32's 5x7 font at scale 2. */
#define HUD_TOP 270
static int hud_on = 1;
static char hud[2][27];
static volatile int hud_pending;

static void hud_row(int i, uint8_t *out, const void *arg) {
  const char *s = hud[i / 16];
  int fy = (i % 16) / 2;
  for (int x = 0; x < 320; x++) {
    int ci = x / 12, cx = (x % 12) / 2;
    uint16_t c = 0;
    if (ci < 26 && cx < 5 && fy < 7) {
      int ch = (unsigned char)s[ci];
      if (ch >= 'a' && ch <= 'z') ch -= 32;
      if (ch < 32 || ch > 95) ch = 32;
      if (font5x7[ch - 32][cx] >> fy & 1) c = 0xffe0; /* yellow */
    }
    out[2 * x] = c >> 8;
    out[2 * x + 1] = c & 0xff;
  }
}
static void hud_draw(void) {
  if (!hud_pending) return;
  hud_pending = 0;
  lcd_rows(HUD_TOP, 32, hud_row, NULL, NULL, NULL);
}

/* ------------------------------------------------------------------ the keyboard (gb-riscv32 firmware/main/kbd.c) */
static i2c_master_bus_handle_t kbus;
static i2c_master_dev_handle_t kdev;
static volatile uint16_t keyq[256];
static volatile uint8_t kr, kw;
static volatile int kbd_ok;

static int kbd_read(uint8_t reg, uint8_t *dst, int n) {
  if (i2c_master_transmit(kdev, &reg, 1, 50) != ESP_OK) return -1;
  vTaskDelay(pdMS_TO_TICKS(2));
  return i2c_master_receive(kdev, dst, n, 50) == ESP_OK ? 0 : -1;
}

/* the PicoCalc's key code as doomkeys.h's, or -1 */
static int doom_key(uint8_t c) {
  switch (c) {
  case 0xb4: return 0xac;          /* left */
  case 0xb5: return 0xad;          /* up */
  case 0xb6: return 0xaf;          /* down */
  case 0xb7: return 0xae;          /* right */
  case 0x0a: case 0x0d: return 13; /* enter */
  case 0xb1: return 27;            /* esc */
  case 0x09: return 9;             /* tab */
  case 0x08: return 0x7f;          /* backspace */
  case 0x20: return 0xa2;          /* space: use */
  case 0xa5: return 0xa3;          /* ctrl: fire */
  case 'x': case 'X': return 0xa3; /* x: fire too */
  case 0xa2: case 0xa3: return 0x80 + 0x36; /* shift: run */
  case 0xa1: return 0x80 + 0x38;   /* alt: strafe */
  case ',': return 0xa0;           /* strafe left */
  case '.': return 0xa1;           /* strafe right */
  case '-': return 0x2d;
  case '=': return 0x3d;
  default:
    if (c >= 0x81 && c <= 0x8a) return 0x80 + 0x3b + (c - 0x81); /* F1-F10 */
    if (c >= 'A' && c <= 'Z') return c - 'A' + 'a';
    if (c >= 0x21 && c < 0x7f) return c;
    return -1;
  }
}

static void kbd_open(void) {
  i2c_master_bus_config_t bc = {.clk_source = I2C_CLK_SRC_DEFAULT, .i2c_port = I2C_NUM_0, .scl_io_num = 49,
                                .sda_io_num = 50, .glitch_ignore_cnt = 7, .flags.enable_internal_pullup = true};
  if (i2c_new_master_bus(&bc, &kbus) != ESP_OK) return;
  i2c_device_config_t dc = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = 0x1f, .scl_speed_hz = 10000};
  i2c_master_bus_add_device(kbus, &dc, &kdev);
}

static void kbd_task(void *arg) {
  esp_log_level_set("i2c.master", ESP_LOG_NONE);
  kbd_open();
  vTaskDelay(pdMS_TO_TICKS(100));
  int errors = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(20));
    uint8_t st = 0;
    if (!kdev || kbd_read(0x04, &st, 1)) {
      kbd_ok = 0;
      if (++errors % 25 == 0 && kdev) { /* gb-riscv32's recovery: a quiet bus, then a new master */
        printf("kbd: the keyboard controller does not answer\n");
        i2c_master_bus_rm_device(kdev);
        i2c_del_master_bus(kbus);
        kdev = NULL;
        vTaskDelay(pdMS_TO_TICKS(3500));
        kbd_open();
      }
      continue;
    }
    errors = 0;
    kbd_ok = 1;
    for (int count = st & 0x1f; count > 0; count--) {
      uint8_t ev[2];
      if (kbd_read(0x09, ev, 2) || !ev[0]) break;
      int k = doom_key(ev[1]);
      if (k < 0 || (ev[0] != 1 && ev[0] != 3) || (uint8_t)(kw + 1) == kr) continue; /* 2 is "held": not an event */
      keyq[kw] = (uint16_t)((ev[0] == 1) << 8 | k);
      kw++;
    }
  }
}

/* ------------------------------------------------------------------ the SD card (gb-riscv32 firmware/main/sdcard.c) */
static sdmmc_card_t *card;
static uint32_t crc_tab[256];

static uint32_t crc32_(uint32_t c, const uint8_t *p, size_t n) {
  c = ~c;
  while (n--) c = crc_tab[(c ^ *p++) & 0xff] ^ (c >> 8);
  return ~c;
}

static esp_err_t sd_mount(void) {
  static esp_ldo_channel_handle_t ldo4;
  esp_ldo_channel_config_t c = {.chan_id = 4, .voltage_mv = 3300}; /* GPIO46-48's I/O supply */
  if (!ldo4 && esp_ldo_acquire_channel(&c, &ldo4) != ESP_OK) ldo4 = NULL;
  vTaskDelay(pdMS_TO_TICKS(5));
  spi_bus_config_t bus = {.mosi_io_num = GPIO_NUM_33, .miso_io_num = GPIO_NUM_48, .sclk_io_num = GPIO_NUM_46,
                          .quadwp_io_num = -1, .quadhd_io_num = -1, .max_transfer_sz = 16384};
  esp_err_t err = spi_bus_initialize(SPI3_HOST, &bus, SPI_DMA_CH_AUTO);
  if (err != ESP_OK) return err;
  sdmmc_host_t host = SDSPI_HOST_DEFAULT();
  host.slot = SPI3_HOST;
  host.max_freq_khz = SDMMC_FREQ_DEFAULT; /* 20 MHz: high speed over SPI failed on this slot (GBRV-010) */
  sdspi_device_config_t dev = SDSPI_DEVICE_CONFIG_DEFAULT();
  dev.host_id = SPI3_HOST;
  dev.gpio_cs = GPIO_NUM_47;
  dev.gpio_cd = SDSPI_SLOT_NO_CD;
  esp_vfs_fat_sdmmc_mount_config_t mc = {.format_if_mount_failed = false, .max_files = 8, .allocation_unit_size = 16 * 1024};
  return esp_vfs_fat_sdspi_mount("/sd", &host, &dev, &mc, &card);
}

/* REL, a plain relative path, as /sd/doom/REL; 0 without a card, for an absolute path or one with ".." */
static int doom_path(const char *rel, char *out, size_t n) {
  if (!card || !rel || !*rel || rel[0] == '/' || strstr(rel, "..") || strchr(rel, '\\')) return 0;
  return snprintf(out, n, "/sd/doom/%s", rel) < (int)n;
}

static int file_crc(const char *full, uint32_t *n, uint32_t *crc) {
  FILE *f = fopen(full, "rb");
  if (!f) return -1;
  static uint8_t buf[16384];
  size_t k;
  *n = 0;
  *crc = 0;
  while ((k = fread(buf, 1, sizeof buf, f)) > 0) {
    *crc = crc32_(*crc, buf, k);
    *n += k;
  }
  fclose(f);
  return 0;
}

static void uart_say(const char *fmt, uint32_t v) {
  char m[32];
  int n = snprintf(m, sizeof m, fmt, v);
  uart_write_bytes(UART_NUM_0, m, (size_t)n);
}

#define RECV_BLOCK 4096
static void recv_file(int argc, char **argv) {
  char full[160], tmp[168];
  if (argc < 4 || !doom_path(argv[1], full, sizeof full)) {
    puts("#RECV {\"error\":\"usage: recv REL SIZE CRCHEX [BAUD]; REL under /sd/doom on a mounted card\"}");
    return;
  }
  uint32_t size = (uint32_t)strtoul(argv[2], NULL, 10), want = (uint32_t)strtoul(argv[3], NULL, 16);
  uint32_t baud = argc > 4 ? (uint32_t)strtoul(argv[4], NULL, 10) : 115200;
  uint8_t *blk = heap_caps_malloc(RECV_BLOCK + 4, MALLOC_CAP_INTERNAL);
  mkdir("/sd/doom", 0777);
  snprintf(tmp, sizeof tmp, "%s.part", full);
  FILE *f = blk ? fopen(tmp, "wb") : NULL;
  if (!f || baud < 9600 || baud > 6000000) {
    printf("#RECV {\"error\":\"cannot write %s or baud %" PRIu32 " not possible\"}\n", argv[1], baud);
    if (f) fclose(f);
    free(blk);
    return;
  }
  setvbuf(f, NULL, _IOFBF, 16384);
  printf("#RECV ready %" PRIu32 "\n", baud);
  fflush(stdout);
  uart_wait_tx_done(UART_NUM_0, pdMS_TO_TICKS(500));
  if (baud != 115200) uart_set_baudrate(UART_NUM_0, baud);
  uint32_t off = 0, k = 0, naks = 0, fails = 0, crc = 0, werr = 0;
  int64_t t0 = esp_timer_get_time();
  while (off < size) {
    uint32_t len = size - off < RECV_BLOCK ? size - off : RECV_BLOCK, c = 0;
    uint32_t wait_ms = 100 + 2 * (uint32_t)((uint64_t)(len + 4) * 10 * 1000 / baud);
    int got = uart_read_bytes(UART_NUM_0, blk, len + 4, pdMS_TO_TICKS(wait_ms));
    if (got == (int)len + 4) memcpy(&c, blk + len, 4);
    if (got == (int)len + 4 && c == crc32_(0, blk, len)) {
      if (fwrite(blk, 1, len, f) != len) {
        werr = 1;
        break;
      }
      crc = crc32_(crc, blk, len);
      off += len;
      uart_say("#A %" PRIu32 "\n", k++);
      fails = 0;
    } else {
      naks++;
      if (++fails > 8) break;
      vTaskDelay(pdMS_TO_TICKS(30));
      uart_flush_input(UART_NUM_0);
      uart_say("#N %" PRIu32 "\n", k);
    }
  }
  int64_t t1 = esp_timer_get_time();
  uart_wait_tx_done(UART_NUM_0, pdMS_TO_TICKS(500));
  if (baud != 115200) {
    vTaskDelay(pdMS_TO_TICKS(30));
    uart_set_baudrate(UART_NUM_0, 115200);
    vTaskDelay(pdMS_TO_TICKS(30));
    uart_flush_input(UART_NUM_0);
  }
  free(blk);
  if (fclose(f)) werr = 1;
  uint32_t n2 = 0, crc2 = 0;
  const char *why = werr ? "write" : off < size ? "transfer" : crc != want ? "crc" : NULL;
  if (!why && (file_crc(tmp, &n2, &crc2) || n2 != size || crc2 != want)) why = "verify";
  if (!why) {
    unlink(full);
    if (rename(tmp, full)) why = "rename";
  }
  if (why) {
    unlink(tmp);
    printf("#RECV {\"path\":\"%s\",\"error\":\"%s\",\"at\":%" PRIu32 ",\"naks\":%" PRIu32 "}\n", argv[1], why, off, naks);
  } else {
    printf("#RECV {\"path\":\"%s\",\"bytes\":%" PRIu32 ",\"crc\":\"%08" PRIx32 "\",\"baud\":%" PRIu32 ",\"naks\":%" PRIu32
           ",\"kbs\":%.0f}\n", argv[1], size, crc, baud, naks, size / 1.024 / ((t1 - t0) / 1000.0));
  }
}

/* ------------------------------------------------------------------ ctk_dg (doomgeneric_ctk.c) */
static void dg_init(const char *sig, const uint64_t *a, uint64_t *r) {
  if (a[0] != 320 || a[1] != 200) printf("dg: init %ux%u: only 320x200 is drawn\n", (unsigned)a[0], (unsigned)a[1]);
}
/* the counter's numbers: once a second from draw_frame (tic: Doom's gametic, draw_frame's fourth argument) */
static void hud_update(int64_t now, int32_t tic) {
  static int64_t t0;
  static uint32_t f0, p0, n;
  static int32_t tic0;
  static uint64_t d0;
  if (!t0 || frames < f0) { /* the first frame of a game */
    t0 = now, f0 = frames, p0 = pushed, tic0 = tic, d0 = draw_us;
    return;
  }
  int64_t dt = now - t0;
  if (dt < 1000000) return;
  uint32_t nf = frames - f0;
  double s = dt / 1e6, draw = (draw_us - d0) / 1000.0, ms = dt / 1000.0;
  snprintf(hud[0], sizeof hud[0], "FPS %4.1f  TIC/S %4.1f%s", nf / s, (tic - tic0) / s, lcd_mode == LCD_ASYNC ? " A" : "");
  snprintf(hud[1], sizeof hud[1], "MS/FR DRAW %4.1f REST %4.1f", nf ? draw / nf : 0.0, nf ? (ms - draw) / nf : 0.0);
  if (lcd_mode == LCD_ASYNC) {
    size_t k = strlen(hud[0]);
    snprintf(hud[0] + k, sizeof hud[0] - k, " %2.0f", (pushed - p0) / s);
  }
  for (int i = 0; i < 2; i++) /* pad: the strip is redrawn whole */
    for (size_t k = strlen(hud[i]); k < 26; k++) hud[i][k] = ' ';
  hud[0][26] = hud[1][26] = 0;
  if (hud_on) hud_pending = 1;
  if (++n % 5 == 0) printf("dg: %s| %s| shown %" PRIu32 "/s\n", hud[0], hud[1], (uint32_t)((pushed - p0) / s));
  t0 = now, f0 = frames, p0 = pushed, tic0 = tic, d0 = draw_us;
}

/* a frame of 320x200 palette indices (ctk_dg.draw_frame, and the gcc build's DG_DrawFrame) */
void dgp4_present(const uint8_t *px, int tic) {
  frames++;
  int64_t t0 = esp_timer_get_time();
  hud_update(t0, tic);
  if (lcd_mode == LCD_OFF || !lcd_ok) return;
  if (lcd_mode == LCD_ASYNC && fb[2]) {
    offer_frame(px);
  } else {
    xSemaphoreTake(lcd_bus, portMAX_DELAY);
    lcd_rows(TOP, 200, doom_row, px, &conv_us, &wait_us);
    hud_draw();
    xSemaphoreGive(lcd_bus);
  }
  draw_us += (uint64_t)(esp_timer_get_time() - t0);
}
static void dg_draw_frame(const char *sig, const uint64_t *a, uint64_t *r) {
  if (a[1] != 320 || a[2] != 200) return;
  dgp4_present(p4_wasm_mem((uint32_t)a[0], 320 * 200), (int)(int32_t)a[3]);
}
static void dg_set_palette(const char *sig, const uint64_t *a, uint64_t *r) {
  dgp4_palette((const uint32_t *)p4_wasm_mem((uint32_t)a[0], 1024));
}
static void dg_sleep_ms(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t ms = (uint32_t)a[0];
  vTaskDelay(ms ? pdMS_TO_TICKS(ms) : 1);
}
static void dg_ticks_ms(const char *sig, const uint64_t *a, uint64_t *r) { r[0] = (uint32_t)(esp_timer_get_time() / 1000); }
int dgp4_get_key(void) {
  if (kr == kw) return -1;
  int k = keyq[kr];
  kr++;
  return k;
}
static void dg_get_key(const char *sig, const uint64_t *a, uint64_t *r) { r[0] = (uint32_t)dgp4_get_key(); }
static void dg_set_title(const char *sig, const uint64_t *a, uint64_t *r) {
  uint32_t n = (uint32_t)a[1] > 60 ? 60 : (uint32_t)a[1];
  printf("dg: %.*s\n", (int)n, (const char *)p4_wasm_mem((uint32_t)a[0], n));
}

static const p4_hostfn_t CTK_DG[] = {
    {"init", "ii:", dg_init}, {"set_palette", "i:", dg_set_palette},          {"draw_frame", "iiii:", dg_draw_frame}, {"sleep_ms", "i:", dg_sleep_ms},
    {"ticks_ms", ":i", dg_ticks_ms},   {"get_key", ":i", dg_get_key},         {"set_title", "ii:", dg_set_title},
};

const p4_hostfn_t *p4_host_module(const char *name, uint32_t *n) {
  if (strcmp(name, "ctk_dg")) return NULL;
  *n = sizeof CTK_DG / sizeof *CTK_DG;
  kr = kw; /* a new game: forget keys pressed before it */
  frames = pushed = dropped = 0;
  draw_us = conv_us = wait_us = push_us = 0;
  return CTK_DG;
}

/* ------------------------------------------------------------------ boot and the console */
void p4_extra_init(void) {
  for (uint32_t i = 0; i < 256; i++) {
    uint32_t c = i;
    for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xedb88320u & (0u - (c & 1)));
    crc_tab[i] = c;
  }
  lcd_bus = xSemaphoreCreateMutex();
  lcd_init(60000000);
  for (int i = 0; i < 3; i++) fb[i] = heap_caps_malloc(320 * 200 * 2, MALLOC_CAP_SPIRAM);
  xTaskCreatePinnedToCore(lcd_task, "lcd", 4096, NULL, 6, &lcd_task_h, 0);
  esp_err_t e = sd_mount();
  printf("doom: cpu %" PRIu32 " Hz, lcd %s at %" PRIu32 " kHz, sd %s\n", (uint32_t)esp_clk_cpu_freq(),
         lcd_ok ? "ok" : "failed", lcd_khz, esp_err_to_name(e));
  if (e == ESP_OK) mkdir("/sd/doom", 0777);
  xTaskCreatePinnedToCore(kbd_task, "kbd", 4096, NULL, 5, NULL, 0);
}

void gccdoom_run(int argc, char **argv); /* ../gccdoom: the reference, gcc -O2 natively */

int p4_extra_command(int argc, char **argv) {
  const char *c = argv[0];
  if (!strcmp(c, "doomgcc")) {
    kr = kw;
    frames = pushed = dropped = 0;
    draw_us = conv_us = wait_us = push_us = 0;
    gccdoom_run(argc, argv);
  } else if (!strcmp(c, "recv")) {
    recv_file(argc, argv);
  } else if (!strcmp(c, "sd")) {
    char full[160];
    if (argc > 2 && !strcmp(argv[1], "crc")) {
      uint32_t n = 0, crc = 0;
      if (!doom_path(argv[2], full, sizeof full) || file_crc(full, &n, &crc))
        printf("#ERR sd crc: %s: no such file\n", argv[2]);
      else
        printf("#CRC %s %" PRIu32 " %08" PRIx32 "\n", argv[2], n, crc);
    } else if (argc > 1 && !strcmp(argv[1], "ls")) {
      if (!card) {
        printf("#ERR no card\n");
        return 1;
      }
      snprintf(full, sizeof full, "/sd/doom%s%s", argc > 2 ? "/" : "", argc > 2 ? argv[2] : "");
      DIR *d = opendir(full);
      struct dirent *e;
      while (d && (e = readdir(d))) {
        char p[440];
        struct stat st;
        snprintf(p, sizeof p, "%s/%s", full, e->d_name);
        printf("%s %ld\n", e->d_name, stat(p, &st) ? -1L : (long)st.st_size);
      }
      if (d) closedir(d);
    } else if (card) {
      printf("#SD {\"name\":\"%s\",\"mb\":%" PRIu64 ",\"khz\":%" PRIu32 "}\n", card->cid.name,
             (uint64_t)card->csd.capacity * card->csd.sector_size / (1024 * 1024), (uint32_t)card->max_freq_khz);
    } else {
      printf("#ERR no card\n");
    }
  } else if (!strcmp(c, "dg")) {
    if (argc > 3 && !strcmp(argv[1], "lcd") && !strcmp(argv[2], "hz")) {
      xSemaphoreTake(lcd_bus, portMAX_DELAY);
      if (lcd) spi_bus_remove_device(lcd);
      lcd_add(atoi(argv[3]));
      xSemaphoreGive(lcd_bus);
      if (!lcd) lcd_ok = 0;
    } else if (argc > 2 && !strcmp(argv[1], "hud")) {
      hud_on = !strcmp(argv[2], "on");
      if (!hud_on) { /* clear the strip */
        memset(hud, ' ', sizeof hud);
        hud[0][26] = hud[1][26] = 0;
        hud_pending = 1;
        xSemaphoreTake(lcd_bus, portMAX_DELAY);
        if (lcd_ok) hud_draw();
        xSemaphoreGive(lcd_bus);
      }
    } else if (argc > 2 && !strcmp(argv[1], "lcd")) {
      lcd_mode = !strcmp(argv[2], "off") ? LCD_OFF : !strcmp(argv[2], "async") ? LCD_ASYNC : LCD_SYNC;
    }
    static const char *const MODES[] = {"off", "on", "async"};
    printf("#DG frames %" PRIu32 " draw_us %" PRIu64 " conv_us %" PRIu64 " wait_us %" PRIu64 " push_us %" PRIu64
           " pushed %" PRIu32 " dropped %" PRIu32 " lcd %s lcd_khz %" PRIu32 " cpu_hz %" PRIu32 " kbd %s\n",
           frames, draw_us, conv_us, wait_us, push_us, pushed, dropped, MODES[lcd_mode], lcd_khz,
           (uint32_t)esp_clk_cpu_freq(), kbd_ok ? "ok" : "no");
  } else {
    return 0;
  }
  return 1;
}
