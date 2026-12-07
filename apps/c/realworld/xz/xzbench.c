/* xzbench.c — a fixed liblzma workload for timing (CTK-023, written for the harness, as zlib's zbench.c): KBYTES KiB
   of generated text-like data compressed to .xz at presets 1 and 6 (CRC-64) and decompressed back, ROUNDS times;
   prints each preset's compressed size and the CRC-32 of the data and of each stream (lzma_crc32), exits 1 if a round
   trip differs.

   usage: xzbench [KBYTES [ROUNDS]]   (default 4096 1) */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "lzma.h"

int main(int argc, char **argv) {
  size_t len = (size_t)(argc > 1 ? atoi(argv[1]) : 4096) << 10;
  int rounds = argc > 2 ? atoi(argv[2]) : 1;
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "lzma ", "range ", "coder ", "\n", "1234 ", "and "};
  unsigned char *in = malloc(len), *back = malloc(len);
  uint32_t x = 2463534242u;
  for (size_t i = 0; i < len;) {
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    const char *w = words[x % 14];
    while (*w && i < len) in[i++] = (unsigned char)*w++;
  }
  size_t bound = lzma_stream_buffer_bound(len);
  unsigned char *c = malloc(bound);
  static const uint32_t presets[] = {1, 6};
  size_t sizes[2] = {0};
  uint32_t crcs[2] = {0};
  for (int r = 0; r < rounds; r++)
    for (int k = 0; k < 2; k++) {
      size_t clen = 0;
      if (lzma_easy_buffer_encode(presets[k], LZMA_CHECK_CRC64, NULL, in, len, c, &clen, bound) != LZMA_OK) return 1;
      uint64_t memlimit = UINT64_MAX;
      size_t in_pos = 0, out_pos = 0;
      if (lzma_stream_buffer_decode(&memlimit, 0, NULL, c, &in_pos, clen, back, &out_pos, len) != LZMA_OK) return 1;
      if (out_pos != len || memcmp(in, back, len)) return 1;
      sizes[k] = clen;
      crcs[k] = lzma_crc32(c, clen, 0);
    }
  printf("xzbench: %lu bytes, crc32 %08x", (unsigned long)len, (unsigned)lzma_crc32(in, len, 0));
  for (int k = 0; k < 2; k++) printf("; preset %u %lu %08x", (unsigned)presets[k], (unsigned long)sizes[k], (unsigned)crcs[k]);
  printf("\n");
  return 0;
}
