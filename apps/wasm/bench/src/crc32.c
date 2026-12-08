/* crc32: i32 shifts and xors with a table lookup per byte: a serial dependency chain through loads. The reflected
 * CRC-32 of IEEE 802.3 (polynomial 0xEDB88320, as in zlib and PNG), one byte at a time with a 256-entry table; the
 * check value of "123456789" is 0xCBF43926. Passes over a 16 KiB buffer, each continuing the previous CRC. */
#include "bench.h"

#ifndef BUF_SIZE /* -DBUF_SIZE=... picks another buffer size */
#define BUF_SIZE 16384
#endif

static uint8_t buf[BUF_SIZE];
static uint32_t table[256];

static void make_table(void) {
  for (uint32_t i = 0; i < 256; i++) {
    uint32_t c = i;
    for (int k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
    table[i] = c;
  }
}

static uint32_t crc32_update(uint32_t crc, const uint8_t *p, uint32_t len) {
  crc = ~crc;
  for (uint32_t i = 0; i < len; i++) crc = table[(crc ^ p[i]) & 0xff] ^ (crc >> 8);
  return ~crc;
}

/* n: the number of 16 KiB passes. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  make_table();
  uint32_t seed = 0x2545f491;
  for (uint32_t i = 0; i < BUF_SIZE; i++) buf[i] = (uint8_t)xorshift32(&seed);
  uint32_t crc = 0;
  for (uint32_t r = 0; r < n; r++) crc = crc32_update(crc, buf, BUF_SIZE);
  return crc;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  static const uint8_t check[9] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  make_table();
  EXPECT(f, crc32_update(0, check, 9) == 0xCBF43926u);
  /* Continuing a CRC equals computing it over the concatenation. */
  EXPECT(f, crc32_update(crc32_update(0, check, 4), check + 4, 5) == 0xCBF43926u);
  return f;
}
#endif
