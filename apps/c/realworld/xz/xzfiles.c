/* xzfiles.c — xz's own test files (tests/files/, xz's test_files.sh) decoded by liblzma, as `xz -dc` decodes them
   (written for CTK-023's harness, not taken from xz): .xz with lzma_stream_decoder (concatenated streams, an
   unsupported check reported), .lzma with lzma_alone_decoder, .lz with lzma_lzip_decoder (concatenated members). A
   file whose name starts with good- must decode to its end; bad- and unsupported- must fail, as test_files.sh asks of
   xz. Prints each file's result, the decoded size and a CRC-32 of what was decoded (lzma_crc32), and the .xz files'
   index as lzma_file_info_decoder reads it (`xz -l`); exits with the number of files whose result is not the expected
   one.

   usage: xzfiles FILE… */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "lzma.h"

static unsigned char *slurp(const char *path, size_t *len) {
  FILE *f = fopen(path, "rb");
  if (!f) return NULL;
  size_t cap = 4096, n = 0, got;
  unsigned char *p = malloc(cap);
  while ((got = fread(p + n, 1, cap - n, f)) > 0) {
    n += got;
    if (n == cap) p = realloc(p, cap *= 2);
  }
  fclose(f);
  *len = n;
  return p;
}

static const char *ends(const char *s, const char *suffix) {
  size_t a = strlen(s), b = strlen(suffix);
  return a >= b && !strcmp(s + a - b, suffix) ? s + a - b : NULL;
}

/* decode the whole file, input in 512-byte pieces and output 4096 at a time; the last lzma_ret */
static lzma_ret decode(const char *name, const unsigned char *in, size_t len, uint64_t *size, uint32_t *crc) {
  lzma_stream s = LZMA_STREAM_INIT;
  lzma_ret r = ends(name, ".lzma") ? lzma_alone_decoder(&s, UINT64_MAX)
             : ends(name, ".lz")   ? lzma_lzip_decoder(&s, UINT64_MAX, LZMA_CONCATENATED)
                                   : lzma_stream_decoder(&s, UINT64_MAX, LZMA_CONCATENATED | LZMA_TELL_UNSUPPORTED_CHECK);
  if (r != LZMA_OK) return r;
  unsigned char buf[4096];
  size_t fed = 0;
  *size = 0;
  *crc = 0;
  for (;;) {
    if (s.avail_in == 0 && fed < len) {
      size_t take = len - fed < 512 ? len - fed : 512;
      s.next_in = in + fed;
      s.avail_in = take;
      fed += take;
    }
    s.next_out = buf;
    s.avail_out = sizeof buf;
    r = lzma_code(&s, fed == len && s.avail_in == 0 ? LZMA_FINISH : LZMA_RUN);
    size_t got = sizeof buf - s.avail_out;
    *size += got;
    *crc = lzma_crc32(buf, got, *crc);
    if (r != LZMA_OK) break;
  }
  lzma_end(&s);
  return r;
}

/* the index of an .xz file, as `xz -l` reads it: streams, blocks, uncompressed size; or the error */
static lzma_ret info(const unsigned char *in, size_t len, char *out, size_t cap) {
  lzma_stream s = LZMA_STREAM_INIT;
  lzma_index *idx = NULL;
  lzma_ret r = lzma_file_info_decoder(&s, &idx, UINT64_MAX, (uint64_t)len);
  if (r != LZMA_OK) return r;
  /* the whole file is in memory: a seek is a new position in it; running out of input is a truncated file */
  s.next_in = in;
  s.avail_in = len;
  for (;;) {
    r = lzma_code(&s, LZMA_RUN);
    if (r == LZMA_SEEK_NEEDED) {
      if (s.seek_pos > len) {
        r = LZMA_DATA_ERROR;
        break;
      }
      s.next_in = in + s.seek_pos;
      s.avail_in = len - (size_t)s.seek_pos;
      continue;
    }
    if (r != LZMA_OK) break;
    if (s.avail_in == 0) {
      r = LZMA_BUF_ERROR;
      break;
    }
  }
  if (r == LZMA_STREAM_END) {
    snprintf(out, cap, "streams %llu blocks %llu uncompressed %llu", (unsigned long long)lzma_index_stream_count(idx), (unsigned long long)lzma_index_block_count(idx),
             (unsigned long long)lzma_index_uncompressed_size(idx));
    lzma_index_end(idx, NULL);
  }
  lzma_end(&s);
  return r;
}

int main(int argc, char **argv) {
  int wrong = 0, files = 0;
  for (int a = 1; a < argc; a++) {
    const char *base = strrchr(argv[a], '/') ? strrchr(argv[a], '/') + 1 : argv[a];
    size_t len;
    unsigned char *in = slurp(argv[a], &len);
    if (!in) {
      printf("%s: cannot read\n", base);
      wrong++;
      continue;
    }
    files++;
    uint64_t size = 0;
    uint32_t crc = 0;
    lzma_ret r = decode(base, in, len, &size, &crc);
    int good = !strncmp(base, "good-", 5), ok = (r == LZMA_STREAM_END) == good;
    printf("%s: %s, ret %d, %llu bytes, crc32 %08x", base, ok ? "ok" : "WRONG", (int)r, (unsigned long long)size, (unsigned)crc);
    if (ends(base, ".xz")) {
      char line[200] = "";
      lzma_ret ri = info(in, len, line, sizeof line);
      if (ri == LZMA_STREAM_END) printf("; %s", line);
      else printf("; index ret %d", (int)ri);
    }
    printf("\n");
    wrong += !ok;
    free(in);
  }
  printf("xzfiles: %d files, %d wrong\n", files, wrong);
  return wrong != 0;
}
