/* sdcard.h — the SD card (GBRV-010; see sdcard.c) */
#ifndef SDCARD_H
#define SDCARD_H

#include <stdint.h>

/* at boot, on core 0: LDO channel 4 on, mount the PicoCalc's slot at /sd, start the save writer */
void sd_init(void);
/* on the console task: handles `sd ...` and `recv ...` there (core 0; recv reads binary from the UART) and prints
 * "#OK sd"/"#OK recv"; returns 0 for every other line */
int sd_console_line(const char *line);
/* console: sd [info] | sd cd | sd ldo on|off | sd mount pc|mod [KHZ] | sd umount | sd ls [PATH] | sd rm REL |
 *          sd crc REL | sd bench [MB] [raw] | sd savefail N (the next N save writes fail: a test of the retry);
 *          recv REL SIZE CRCHEX [BAUD]   (REL: relative to <mount>/gbrv/) */
void sd_command(int argc, char **argv);
/* "/sd" or "/sdm" while a card is mounted, else NULL */
const char *sd_mount_point(void);

/* battery saves at <mount>/gbrv/<rom crc32>/save.sav. post: copy ERAM for the writer task (core 0); waits at most
 * WAIT_MS for the buffer (0 in play), returns 1 when taken: from then on the writer owns the snapshot until it is on a
 * card (a failed write keeps it and tries again). load: this game's newest save into ERAM: a snapshot still pending,
 * else the card's file (after a write in flight); returns the bytes read, or -1 */
int sd_save_post(uint32_t rom_crc, const char *title, const uint8_t *eram, uint32_t n, int wait_ms);
int sd_save_load(uint32_t rom_crc, uint8_t *eram, uint32_t n);

/* code images (GBRV-012) at <mount>/gbrv/<rom crc32>/images/NAME.gbimg, under the card's lock. list: fn(NAME without
 * .gbimg, size) for each; returns how many, or -1 without a card. read: the whole file into a new PSRAM buffer (the
 * caller frees it); returns its size, or -1 (no card, no such image, empty, larger than MAX, a read error) */
int sd_image_list(uint32_t rom_crc, void (*fn)(const char *name, uint32_t size, void *arg), void *arg);
int sd_image_read(uint32_t rom_crc, const char *name, uint8_t **out, uint32_t max);

#endif
