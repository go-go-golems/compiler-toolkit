/* zbench.c — a fixed zstd workload for timing (CTK-023, written for the harness, as zlib's zbench.c): KBYTES KiB of
   generated text-like data compressed at levels 1, 3 and 9 and decompressed back, ROUNDS times; prints each
   level's compressed size and the CRC-32 of the data and of each frame (our own CRC), exits 1 if a round trip differs.

   usage: zbench [KBYTES [ROUNDS]]   (default 4096 2) */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "zstd.h"

static uint32_t crc(const unsigned char *p, size_t n) {
  uint32_t c = 0xffffffffu;
  while (n--) {
    c ^= *p++;
    for (int k = 0; k < 8; k++) c = c & 1 ? 0xedb88320u ^ (c >> 1) : c >> 1;
  }
  return c ^ 0xffffffffu;
}

int main(int argc, char **argv) {
  size_t len = (size_t)(argc > 1 ? atoi(argv[1]) : 4096) << 10;
  int rounds = argc > 2 ? atoi(argv[2]) : 2;
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "zstd ", "frame ", "block ", "\n", "1234 ", "and "};
  unsigned char *in = malloc(len), *back = malloc(len);
  uint32_t x = 2463534242u;
  for (size_t i = 0; i < len;) {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    const char *w = words[x % 14];
    while (*w && i < len) in[i++] = (unsigned char)*w++;
  }
  size_t bound = ZSTD_compressBound(len);
  unsigned char *c = malloc(bound);
  ZSTD_CCtx *cctx = ZSTD_createCCtx();
  ZSTD_DCtx *dctx = ZSTD_createDCtx();
  static const int levels[] = {1, 3, 9};
  size_t sizes[3] = {0};
  uint32_t crcs[3] = {0};
  for (int r = 0; r < rounds; r++)
    for (int l = 0; l < 3; l++) {
      size_t clen = ZSTD_compressCCtx(cctx, c, bound, in, len, levels[l]);
      if (ZSTD_isError(clen)) return 1;
      size_t got = ZSTD_decompressDCtx(dctx, back, len, c, clen);
      if (got != len || memcmp(in, back, len)) return 1;
      sizes[l] = clen;
      if (r == 0) crcs[l] = crc(c, clen);
    }
  printf("zbench: %lu bytes, crc32 %08x", (unsigned long)len, (unsigned)crc(in, len));
  for (int l = 0; l < 3; l++) printf("; level %d %lu %08x", levels[l], (unsigned long)sizes[l], (unsigned)crcs[l]);
  printf("\n");
  return 0;
}
