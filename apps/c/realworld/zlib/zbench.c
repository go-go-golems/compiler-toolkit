/* zbench.c — a fixed zlib workload for the harness's time step (written for CTK-011): KBYTES KiB of generated
   text-like data deflated at level 6 and inflated back, ROUNDS times; prints the compressed size and the CRC-32 of
   the data and of the compressed stream, exits 1 if a round trip differs.

   usage: zbench [KBYTES [ROUNDS]]   (default 8192 5) */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "zlib.h"

int main(int argc, char **argv) {
  size_t len = (size_t)(argc > 1 ? atoi(argv[1]) : 8192) << 10;
  int rounds = argc > 2 ? atoi(argv[2]) : 5;
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "zlib ", "deflate ", "inflate ", "\n", "1234 ", "and "};
  unsigned char *in = malloc(len), *back = malloc(len);
  unsigned long x = 2463534242ul;
  for (size_t i = 0; i < len;) {
    x ^= x << 13 & 0xfffffffful;
    x ^= x >> 17;
    x ^= x << 5 & 0xfffffffful;
    const char *w = words[x % 14];
    while (*w && i < len) in[i++] = (unsigned char)*w++;
  }
  uLong bound = compressBound((uLong)len), clen = 0, crc = 0;
  unsigned char *c = malloc(bound);
  for (int r = 0; r < rounds; r++) {
    z_stream s;
    memset(&s, 0, sizeof s);
    deflateInit(&s, 6);
    s.next_in = in;
    s.avail_in = (uInt)len;
    s.next_out = c;
    s.avail_out = (uInt)bound;
    if (deflate(&s, Z_FINISH) != Z_STREAM_END) return 1;
    clen = s.total_out;
    deflateEnd(&s);
    memset(&s, 0, sizeof s);
    inflateInit(&s);
    s.next_in = c;
    s.avail_in = (uInt)clen;
    s.next_out = back;
    s.avail_out = (uInt)len;
    if (inflate(&s, Z_FINISH) != Z_STREAM_END || s.total_out != len || memcmp(in, back, len)) {
      printf("round %d: the round trip differs\n", r);
      return 1;
    }
    inflateEnd(&s);
    crc = crc32(0, c, (uInt)clen);
  }
  printf("zbench: %lu bytes -> %lu, crc32 %08lx of the data, %08lx compressed, %d rounds\n", (unsigned long)len, clen, crc32(0, in, (uInt)len), crc, rounds);
  return 0;
}
