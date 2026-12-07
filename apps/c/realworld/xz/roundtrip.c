/* roundtrip.c — CTK-023's own checks of liblzma (written for the harness, not taken from xz): known CRC-32 and CRC-64
   values; every input below compressed with every preset 0-9 and 0e-9e (the dictionary capped at 1 MiB, so that preset
   9 needs no 674 MiB), with each integrity check (none, CRC-32, CRC-64, SHA-256), with each branch/call/jump filter
   (x86, PowerPC, IA-64, ARM, ARM-Thumb, ARM64, SPARC, RISC-V) and with delta before LZMA2, as .xz (single-call and
   streaming in small chunks), as .lzma (lzma_alone) and as raw LZMA1 and LZMA2; each decompressed back (single-call,
   streaming, and lzma_auto_decoder) and compared. It prints the size and a CRC-32 (our own, not liblzma's) of each
   compressed stream — liblzma's encoder is deterministic for given options, so they must equal the reference build's
   and gcc's — appends every stream to out.bin (compared with the reference's), prints one digest over all of them,
   and exits with the number of failed checks.

   usage: roundtrip [-n BYTES] [-p MAXPRESET] [FILE…]   (BYTES: the size of the generated inputs, default 100000;
   MAXPRESET: the highest preset, default 9; the files are inputs too) */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "lzma.h"

static int checks, failures;
static FILE *out;
static uint32_t digest = 0xffffffffu;
static uint64_t total;

static void check(int ok, const char *what) {
  checks++;
  if (!ok) {
    failures++;
    printf("FAILED: %s\n", what);
  }
}

static uint32_t crc_table[256];
static void crc_init(void) {
  for (uint32_t n = 0; n < 256; n++) {
    uint32_t c = n;
    for (int k = 0; k < 8; k++) c = c & 1 ? 0xedb88320u ^ (c >> 1) : c >> 1;
    crc_table[n] = c;
  }
}
static uint32_t crc_update(uint32_t c, const unsigned char *p, size_t n) {
  while (n--) c = crc_table[(c ^ *p++) & 0xff] ^ (c >> 8);
  return c;
}
static uint32_t crc32_of(const void *p, size_t n) { return crc_update(0xffffffffu, p, n) ^ 0xffffffffu; }

static uint32_t lcg = 12345;
static unsigned next(void) {
  lcg = lcg * 1103515245u + 12345u;
  return (lcg >> 16) & 0x7fff;
}

/* kind 0: words; 1: noise; 2: runs; 3: a slowly changing ramp; 4: x86-like code (E8/E9 calls with relative
   addresses, which the x86 filter converts) */
static unsigned char *make(size_t n, int kind) {
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "lzma ", "range coder ", "\n"};
  unsigned char *p = malloc(n ? n : 1);
  size_t i = 0;
  while (i < n) {
    if (kind == 0) {
      const char *w = words[next() % 11];
      while (*w && i < n) p[i++] = (unsigned char)*w++;
    } else if (kind == 1)
      p[i++] = (unsigned char)next();
    else if (kind == 2) {
      unsigned char c = (unsigned char)next();
      unsigned len = 1 + next() % 300;
      while (len-- && i < n) p[i++] = c;
    } else if (kind == 3) {
      p[i] = (unsigned char)(i / 97 + (i % 7));
      i++;
    } else {
      unsigned r = next() % 8;
      if (r < 2 && i + 5 <= n) {
        uint32_t target = (uint32_t)(next() % 64) * 256u - (uint32_t)i;
        p[i++] = r ? 0xe8 : 0xe9;
        for (int b = 0; b < 4; b++) p[i++] = (unsigned char)(target >> (8 * b));
      } else {
        static const unsigned char ops[] = {0x55, 0x48, 0x89, 0xe5, 0x8b, 0x45, 0xfc, 0x5d, 0xc3, 0x90, 0x31, 0xc0};
        p[i++] = ops[next() % 12];
      }
    }
  }
  return p;
}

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

static void emit(const unsigned char *c, size_t clen) {
  printf(" %lu:%04x", (unsigned long)clen, (unsigned)(crc32_of(c, clen) & 0xffff));
  digest = crc_update(digest, c, clen);
  total += clen;
  fwrite(c, 1, clen, out);
}

/* run a coder over `in` in `chunk`-byte pieces (out 777 bytes at a time); returns the bytes written or (size_t)-1 */
static size_t code(lzma_stream *s, const unsigned char *in, size_t len, unsigned char *o, size_t cap, size_t chunk, lzma_ret *last) {
  s->next_in = in;
  s->avail_in = 0;
  s->next_out = o;
  s->avail_out = 0;
  size_t fed = 0;
  lzma_ret r;
  for (;;) {
    if (s->avail_in == 0 && fed < len) {
      size_t take = len - fed < chunk ? len - fed : chunk;
      s->next_in = in + fed;
      s->avail_in = take;
      fed += take;
    }
    if (s->avail_out == 0) {
      size_t done = (size_t)(s->next_out - o);
      if (done == cap) {
        r = LZMA_BUF_ERROR;
        break;
      }
      s->avail_out = cap - done < 777 ? cap - done : 777;
    }
    r = lzma_code(s, fed == len && s->avail_in == 0 ? LZMA_FINISH : LZMA_RUN);
    if (r != LZMA_OK) break;
  }
  *last = r;
  return r == LZMA_STREAM_END ? (size_t)(s->next_out - o) : (size_t)-1;
}

/* decode `c` with a fresh decoder of kind `dec` (0: .xz stream, 1: auto, 2: .lzma alone, 3: raw with `filters`),
   streaming, and compare with `in` */
static void decode_check(int dec, const lzma_filter *filters, const unsigned char *c, size_t clen, const unsigned char *in, size_t len, const char *what) {
  lzma_stream s = LZMA_STREAM_INIT;
  lzma_ret r = dec == 0 ? lzma_stream_decoder(&s, UINT64_MAX, LZMA_CONCATENATED) : dec == 1 ? lzma_auto_decoder(&s, UINT64_MAX, 0) : dec == 2 ? lzma_alone_decoder(&s, UINT64_MAX) : lzma_raw_decoder(&s, filters);
  char msg[200];
  snprintf(msg, sizeof msg, "%s: decoder %d init (%d)", what, dec, (int)r);
  check(r == LZMA_OK, msg);
  if (r != LZMA_OK) return;
  unsigned char *back = malloc(len + 1);
  lzma_ret last;
  size_t n = code(&s, c, clen, back, len + 1, 1000, &last);
  snprintf(msg, sizeof msg, "%s: decoder %d (%d)", what, dec, (int)last);
  check(n == len && memcmp(back, in, len) == 0, msg);
  lzma_end(&s);
  free(back);
}

static const char *check_names[] = {"none", "crc32", "", "", "crc64", "", "", "", "", "", "sha256"};

static void input(const char *name, const unsigned char *in, size_t len, int maxpreset) {
  printf("%s: %lu bytes, crc32 %08x\n", name, (unsigned long)len, (unsigned)crc32_of(in, len));
  /* LZMA1 (.lzma, raw) has no uncompressed chunks as LZMA2 has: noise grows by more than the .xz bound */
  size_t cap = lzma_stream_buffer_bound(len) + len / 4 + 4096;
  unsigned char *c = malloc(cap), *back = malloc(len + 1);
  char what[200];
  lzma_options_lzma opt;
  lzma_filter filters[LZMA_FILTERS_MAX + 1];
  /* the presets, single-call, CRC-64; each decoded single-call and streaming */
  printf("  presets");
  for (int extreme = 0; extreme < 2; extreme++)
    for (int p = 0; p <= maxpreset; p++) {
      uint32_t preset = (uint32_t)p | (extreme ? LZMA_PRESET_EXTREME : 0);
      if (lzma_lzma_preset(&opt, preset)) {
        check(0, "lzma_lzma_preset");
        continue;
      }
      if (opt.dict_size > (1u << 20)) opt.dict_size = 1u << 20;
      filters[0].id = LZMA_FILTER_LZMA2;
      filters[0].options = &opt;
      filters[1].id = LZMA_VLI_UNKNOWN;
      size_t pos = 0;
      lzma_ret r = lzma_stream_buffer_encode(filters, LZMA_CHECK_CRC64, NULL, in, len, c, &pos, cap);
      snprintf(what, sizeof what, "%s preset %d%s", name, p, extreme ? "e" : "");
      check(r == LZMA_OK, what);
      if (r != LZMA_OK) continue;
      emit(c, pos);
      uint64_t memlimit = UINT64_MAX;
      size_t in_pos = 0, out_pos = 0;
      r = lzma_stream_buffer_decode(&memlimit, 0, NULL, c, &in_pos, pos, back, &out_pos, len + 1);
      check(r == LZMA_OK && in_pos == pos && out_pos == len && memcmp(back, in, len) == 0, what);
      decode_check(0, NULL, c, pos, in, len, what);
    }
  /* the easy encoder, each check, streaming in small chunks; decoded by the auto decoder */
  printf("\n  checks");
  static const lzma_check kinds[] = {LZMA_CHECK_NONE, LZMA_CHECK_CRC32, LZMA_CHECK_CRC64, LZMA_CHECK_SHA256};
  for (int k = 0; k < 4; k++)
    for (uint32_t p = 1; p <= 6 && (int)p <= maxpreset; p += 5) {
      lzma_stream s = LZMA_STREAM_INIT;
      snprintf(what, sizeof what, "%s easy preset %u check %s", name, p, check_names[kinds[k]]);
      check(lzma_easy_encoder(&s, p, kinds[k]) == LZMA_OK, what);
      lzma_ret last;
      size_t n = code(&s, in, len, c, cap, 1234, &last);
      lzma_end(&s);
      check(n != (size_t)-1, what);
      if (n == (size_t)-1) continue;
      emit(c, n);
      decode_check(1, NULL, c, n, in, len, what);
      /* the easy single-call encoder (its block header records the sizes, which the streaming one cannot know) */
      size_t pos = 0;
      check(lzma_easy_buffer_encode(p, kinds[k], NULL, in, len, c, &pos, cap) == LZMA_OK, what);
      emit(c, pos);
      decode_check(0, NULL, c, pos, in, len, what);
    }
  /* the branch/call/jump filters and delta before LZMA2 preset 2 */
  printf("\n  filters");
  static const lzma_vli bcj[] = {LZMA_FILTER_X86, LZMA_FILTER_POWERPC, LZMA_FILTER_IA64, LZMA_FILTER_ARM, LZMA_FILTER_ARMTHUMB, LZMA_FILTER_ARM64, LZMA_FILTER_SPARC, LZMA_FILTER_RISCV, LZMA_FILTER_DELTA};
  lzma_lzma_preset(&opt, 2);
  for (unsigned f = 0; f < sizeof bcj / sizeof *bcj; f++) {
    lzma_options_delta delta = {LZMA_DELTA_TYPE_BYTE, 4};
    lzma_options_bcj start = {0x1000};
    filters[0].id = bcj[f];
    filters[0].options = bcj[f] == LZMA_FILTER_DELTA ? (void *)&delta : f & 1 ? (void *)&start : NULL;
    filters[1].id = LZMA_FILTER_LZMA2;
    filters[1].options = &opt;
    filters[2].id = LZMA_VLI_UNKNOWN;
    lzma_stream s = LZMA_STREAM_INIT;
    snprintf(what, sizeof what, "%s filter %llx", name, (unsigned long long)bcj[f]);
    check(lzma_stream_encoder(&s, filters, LZMA_CHECK_CRC32) == LZMA_OK, what);
    lzma_ret last;
    size_t n = code(&s, in, len, c, cap, 4096, &last);
    lzma_end(&s);
    check(n != (size_t)-1, what);
    if (n == (size_t)-1) continue;
    emit(c, n);
    decode_check(0, NULL, c, n, in, len, what);
  }
  /* .lzma (alone), raw LZMA1 and raw LZMA2 */
  printf("\n  formats");
  lzma_lzma_preset(&opt, 6);
  opt.dict_size = 1u << 18;
  {
    lzma_stream s = LZMA_STREAM_INIT;
    snprintf(what, sizeof what, "%s alone", name);
    check(lzma_alone_encoder(&s, &opt) == LZMA_OK, what);
    lzma_ret last;
    size_t n = code(&s, in, len, c, cap, 3000, &last);
    lzma_end(&s);
    check(n != (size_t)-1, what);
    if (n != (size_t)-1) {
      emit(c, n);
      decode_check(2, NULL, c, n, in, len, what);
      decode_check(1, NULL, c, n, in, len, what);
    }
  }
  for (int raw = 0; raw < 2; raw++) {
    filters[0].id = raw ? LZMA_FILTER_LZMA2 : LZMA_FILTER_LZMA1;
    filters[0].options = &opt;
    filters[1].id = LZMA_VLI_UNKNOWN;
    size_t pos = 0;
    snprintf(what, sizeof what, "%s raw %s", name, raw ? "lzma2" : "lzma1");
    lzma_ret r = lzma_raw_buffer_encode(filters, NULL, in, len, c, &pos, cap);
    check(r == LZMA_OK, what);
    if (r != LZMA_OK) continue;
    emit(c, pos);
    /* LZMA1 raw has no end marker here: the decoder needs the exact size, so only LZMA2 is decoded by streaming */
    size_t in_pos = 0, out_pos = 0;
    r = lzma_raw_buffer_decode(filters, NULL, c, &in_pos, pos, back, &out_pos, len + (raw ? 1 : 0));
    check((r == LZMA_OK || r == LZMA_STREAM_END) && out_pos == len && memcmp(back, in, len) == 0, what);
    if (raw) decode_check(3, filters, c, pos, in, len, what);
  }
  printf("\n");
  free(c);
  free(back);
}

/* truncated and damaged streams must fail cleanly */
static void damaged(const unsigned char *in, size_t len) {
  size_t cap = lzma_stream_buffer_bound(len), pos = 0;
  unsigned char *c = malloc(cap), *back = malloc(len + 1);
  check(lzma_easy_buffer_encode(6, LZMA_CHECK_CRC64, NULL, in, len, c, &pos, cap) == LZMA_OK, "damaged: encode");
  int caught = 0, tries = 0, flips = 0, flipped = 0;
  for (size_t cut = 1; cut < pos; cut += pos / 13 + 1, tries++) {
    uint64_t memlimit = UINT64_MAX;
    size_t ip = 0, op = 0;
    caught += lzma_stream_buffer_decode(&memlimit, 0, NULL, c, &ip, cut, back, &op, len + 1) != LZMA_OK;
  }
  for (size_t at = 13; at < pos; at += pos / 17 + 1, flipped++) {
    c[at] ^= 0x5a;
    uint64_t memlimit = UINT64_MAX;
    size_t ip = 0, op = 0;
    lzma_ret r = lzma_stream_buffer_decode(&memlimit, 0, NULL, c, &ip, pos, back, &op, len + 1);
    flips += r != LZMA_OK;
    c[at] ^= 0x5a;
  }
  check(caught == tries && flips == flipped, "damaged streams are errors");
  printf("damaged: %d of %d truncations rejected, %d of %d bit flips detected\n", caught, tries, flips, flipped);
  free(c);
  free(back);
}

int main(int argc, char **argv) {
  size_t n = 100000;
  int maxpreset = 9, a = 1;
  for (; a + 1 < argc && argv[a][0] == '-'; a += 2) {
    if (!strcmp(argv[a], "-n")) n = (size_t)atol(argv[a + 1]);
    else if (!strcmp(argv[a], "-p")) maxpreset = atoi(argv[a + 1]);
  }
  crc_init();
  printf("liblzma %s\n", lzma_version_string());
  check(lzma_crc32((const uint8_t *)"123456789", 9, 0) == 0xcbf43926u, "lzma_crc32 of 123456789");
  check(lzma_crc64((const uint8_t *)"123456789", 9, 0) == 0x995dc9bbdf1939faull, "lzma_crc64 of 123456789");
  out = fopen("out.bin", "wb");
  if (!out) {
    printf("cannot write out.bin\n");
    return 1;
  }
  static const char *kinds[] = {"words", "noise", "runs", "ramp", "code"};
  unsigned char *first = NULL;
  for (int kind = 0; kind < 5; kind++) {
    unsigned char *in = make(n, kind);
    input(kinds[kind], in, n, maxpreset);
    if (kind == 0) first = in;
    else free(in);
  }
  input("empty", (const unsigned char *)"", 0, maxpreset);
  for (; a < argc; a++) {
    size_t len;
    unsigned char *in = slurp(argv[a], &len);
    if (!in) {
      check(0, argv[a]);
      continue;
    }
    if (len > n) len = n;
    input(argv[a], in, len, maxpreset);
    free(in);
  }
  damaged(first, n);
  fclose(out);
  printf("out.bin: %llu bytes, digest %08x\n", (unsigned long long)total, (unsigned)(digest ^ 0xffffffffu));
  printf("xz roundtrip: %d checks, %d failed\n", checks, failures);
  return failures != 0;
}
