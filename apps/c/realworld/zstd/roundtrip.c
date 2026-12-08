/* roundtrip.c — CTK-023's own checks of zstd (written for the harness, not taken from zstd): every input below
   compressed at levels -5…19, with each of the nine strategies set directly, with long-distance matching, with and
   without the content checksum; through the one-shot API (ZSTD_compress2), the streaming API in small chunks
   (ZSTD_compressStream2), and with a dictionary trained from the inputs (ZDICT_trainFromBuffer, then a CDict and a
   DDict); each frame decompressed back (one-shot, and streaming in small chunks) and compared. It prints the size and a
   CRC-32 (our own, not zstd's) of each compressed frame — zstd's compressor is deterministic for given parameters, so
   they must equal the reference build's and gcc's — appends every frame to out.zst (compared with the reference's),
   prints one digest over all of them, and exits with the number of failed checks.

   usage: roundtrip [-n BYTES] [-l MAXLEVEL] [FILE…]   (BYTES: the size of the generated inputs, default 100000;
   MAXLEVEL: the highest level, default 19; the files are inputs too) */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define ZSTD_STATIC_LINKING_ONLY
#include "zstd.h"
#include "zdict.h"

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

/* kind 0: words; 1: noise; 2: runs; 3: a slowly changing ramp; 4: words with long repeats far apart */
static unsigned char *make(size_t n, int kind) {
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "zstd ", "entropy ", "\n"};
  unsigned char *p = malloc(n ? n : 1);
  size_t i = 0;
  while (i < n) {
    if (kind == 0 || (kind == 4 && i < 4096)) {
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
      size_t from = next() % 4096, len = 64 + next() % 1024;
      while (len-- && i < n) p[i++] = p[from++];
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

/* a frame: printed, digested, written to out.zst */
static void emit(const unsigned char *c, size_t clen) {
  uint32_t crc = crc32_of(c, clen);
  printf(" %lu:%04x", (unsigned long)clen, (unsigned)(crc & 0xffff));
  digest = crc_update(digest, c, clen);
  total += clen;
  fwrite(c, 1, clen, out);
}

/* decompress `c` one-shot and in small chunks, both with `dctx` (a DDict or none loaded), compare with `in` */
static void verify(ZSTD_DCtx *dctx, const ZSTD_DDict *ddict, const unsigned char *c, size_t clen, const unsigned char *in, size_t len, const char *what) {
  unsigned long long fcs = ZSTD_getFrameContentSize(c, clen);
  char msg[200];
  snprintf(msg, sizeof msg, "%s: frame content size", what);
  check(fcs == ZSTD_CONTENTSIZE_UNKNOWN || fcs == len, msg);
  snprintf(msg, sizeof msg, "%s: compressed size", what);
  check(ZSTD_findFrameCompressedSize(c, clen) == clen, msg);
  unsigned char *back = malloc(len + 1);
  size_t r = ddict ? ZSTD_decompress_usingDDict(dctx, back, len + 1, c, clen, ddict) : ZSTD_decompressDCtx(dctx, back, len + 1, c, clen);
  snprintf(msg, sizeof msg, "%s: one-shot (%s)", what, ZSTD_isError(r) ? ZSTD_getErrorName(r) : "ok");
  check(!ZSTD_isError(r) && r == len && memcmp(back, in, len) == 0, msg);
  /* streaming, 1000 bytes in and 777 out at a time */
  memset(back, 0, len + 1);
  ZSTD_DCtx_reset(dctx, ZSTD_reset_session_and_parameters);
  if (ddict) ZSTD_DCtx_refDDict(dctx, ddict);
  ZSTD_inBuffer ib = {c, 0, 0};
  ZSTD_outBuffer ob = {back, 0, 0};
  size_t ret = 1;
  while (ib.pos < clen || ret != 0) {
    ib.size = clen - ib.pos < 1000 ? clen : ib.pos + 1000;
    ob.size = len + 1 - ob.pos < 777 ? len + 1 : ob.pos + 777;
    size_t before = ib.pos + ob.pos;
    ret = ZSTD_decompressStream(dctx, &ob, &ib);
    if (ZSTD_isError(ret) || (ib.pos + ob.pos == before && ib.pos == clen)) break;
  }
  snprintf(msg, sizeof msg, "%s: streaming (%s)", what, ZSTD_isError(ret) ? ZSTD_getErrorName(ret) : "ok");
  check(!ZSTD_isError(ret) && ret == 0 && ob.pos == len && memcmp(back, in, len) == 0, msg);
  ZSTD_DCtx_reset(dctx, ZSTD_reset_session_and_parameters);
  free(back);
}

/* compress with the parameters `cctx` holds: one-shot into `c` (capacity `cap`), or streaming in `chunk`-byte pieces */
static size_t compress_with(ZSTD_CCtx *cctx, unsigned char *c, size_t cap, const unsigned char *in, size_t len, size_t chunk) {
  if (!chunk) return ZSTD_compress2(cctx, c, cap, in, len);
  ZSTD_inBuffer ib = {in, 0, 0};
  ZSTD_outBuffer ob = {c, 0, 0};
  size_t r;
  do {
    ib.size = len - ib.pos < chunk ? len : ib.pos + chunk;
    ob.size = cap - ob.pos < 911 ? cap : ob.pos + 911;
    r = ZSTD_compressStream2(cctx, &ob, &ib, ib.size == len ? ZSTD_e_end : ZSTD_e_continue);
    if (ZSTD_isError(r)) return r;
  } while (ib.pos < len || r != 0);
  return ob.pos;
}

static void one(ZSTD_CCtx *cctx, ZSTD_DCtx *dctx, const ZSTD_DDict *ddict, unsigned char *c, size_t cap, const unsigned char *in, size_t len, size_t chunk, const char *what) {
  size_t clen = compress_with(cctx, c, cap, in, len, chunk);
  char msg[200];
  snprintf(msg, sizeof msg, "%s: compress (%s)", what, ZSTD_isError(clen) ? ZSTD_getErrorName(clen) : "ok");
  check(!ZSTD_isError(clen), msg);
  if (ZSTD_isError(clen)) return;
  emit(c, clen);
  verify(dctx, ddict, c, clen, in, len, what);
}

static void input(const char *name, const unsigned char *in, size_t len, int maxlevel) {
  printf("%s: %lu bytes, crc32 %08x\n", name, (unsigned long)len, (unsigned)crc32_of(in, len));
  ZSTD_CCtx *cctx = ZSTD_createCCtx();
  ZSTD_DCtx *dctx = ZSTD_createDCtx();
  size_t cap = ZSTD_compressBound(len);
  unsigned char *c = malloc(cap);
  char what[200];
  static const int levels[] = {-5, -1, 1, 2, 3, 4, 5, 6, 7, 9, 12, 15, 17, 19, 22};
  printf("  levels");
  for (unsigned i = 0; i < sizeof levels / sizeof *levels; i++) {
    int level = levels[i];
    if (level > maxlevel) break;
    ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_compressionLevel, level);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_checksumFlag, i & 1);
    snprintf(what, sizeof what, "%s level %d", name, level);
    one(cctx, dctx, NULL, c, cap, in, len, 0, what);
  }
  printf("\n  strategies");
  for (int s = ZSTD_fast; s <= ZSTD_btultra2; s++) {
    ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_strategy, s);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_windowLog, 17);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_contentSizeFlag, s & 1);
    snprintf(what, sizeof what, "%s strategy %d", name, s);
    one(cctx, dctx, NULL, c, cap, in, len, 0, what);
  }
  printf("\n  streaming");
  for (int level = 1; level <= 9 && level <= maxlevel; level += 4) {
    ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_compressionLevel, level);
    ZSTD_CCtx_setParameter(cctx, ZSTD_c_checksumFlag, 1);
    snprintf(what, sizeof what, "%s streaming level %d", name, level);
    one(cctx, dctx, NULL, c, cap, in, len, 1234, what);
  }
  printf("\n  long-distance");
  ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
  ZSTD_CCtx_setParameter(cctx, ZSTD_c_compressionLevel, 3);
  ZSTD_CCtx_setParameter(cctx, ZSTD_c_enableLongDistanceMatching, ZSTD_ps_enable);
  ZSTD_CCtx_setParameter(cctx, ZSTD_c_windowLog, 20);
  snprintf(what, sizeof what, "%s ldm", name);
  one(cctx, dctx, NULL, c, cap, in, len, 0, what);
  printf("\n");
  /* the simple API, at the default level */
  size_t clen = ZSTD_compress(c, cap, in, len, ZSTD_CLEVEL_DEFAULT);
  snprintf(what, sizeof what, "%s ZSTD_compress", name);
  check(!ZSTD_isError(clen), what);
  if (!ZSTD_isError(clen)) {
    unsigned char *back = malloc(len + 1);
    size_t r = ZSTD_decompress(back, len + 1, c, clen);
    check(r == len && memcmp(back, in, len) == 0, what);
    free(back);
  }
  free(c);
  ZSTD_freeCCtx(cctx);
  ZSTD_freeDCtx(dctx);
}

/* a dictionary trained from 1 KiB samples of the inputs, then each input compressed with it (a CDict, and the
   dictionary loaded into the context), decompressed with a DDict */
static void dictionary(unsigned char **ins, size_t *lens, int n) {
  size_t nb = 0, total_samples = 0;
  size_t *sizes = malloc(sizeof(size_t) * 4096);
  unsigned char *samples = malloc(4096 * 1024);
  for (int k = 0; k < n; k++)
    for (size_t off = 0; off + 1024 <= lens[k] && nb < 4096; off += 1024 + 512 * (size_t)k) {
      memcpy(samples + total_samples, ins[k] + off, 1024);
      sizes[nb++] = 1024;
      total_samples += 1024;
    }
  size_t cap = 16384;
  unsigned char *dict = malloc(cap);
  size_t dlen = ZDICT_trainFromBuffer(dict, cap, samples, sizes, (unsigned)nb);
  check(!ZDICT_isError(dlen), "ZDICT_trainFromBuffer");
  if (ZDICT_isError(dlen)) {
    printf("dictionary: %s (%lu samples)\n", ZDICT_getErrorName(dlen), (unsigned long)nb);
    return;
  }
  printf("dictionary: %lu samples, %lu bytes, id %u, crc32 %08x\n", (unsigned long)nb, (unsigned long)dlen, ZDICT_getDictID(dict, dlen), (unsigned)crc32_of(dict, dlen));
  ZSTD_CCtx *cctx = ZSTD_createCCtx();
  ZSTD_DCtx *dctx = ZSTD_createDCtx();
  ZSTD_DDict *ddict = ZSTD_createDDict(dict, dlen);
  char what[100];
  for (int level = 1; level <= 19; level += 9) {
    ZSTD_CDict *cdict = ZSTD_createCDict(dict, dlen, level);
    printf("  level %d", level);
    for (int k = 0; k < n; k++) {
      size_t len = lens[k] < 20000 ? lens[k] : 20000, bound = ZSTD_compressBound(len);
      unsigned char *c = malloc(bound);
      size_t clen = ZSTD_compress_usingCDict(cctx, c, bound, ins[k], len, cdict);
      snprintf(what, sizeof what, "dictionary level %d input %d", level, k);
      check(!ZSTD_isError(clen), what);
      if (!ZSTD_isError(clen)) {
        emit(c, clen);
        verify(dctx, ddict, c, clen, ins[k], len, what);
      }
      ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
      ZSTD_CCtx_setParameter(cctx, ZSTD_c_compressionLevel, level);
      ZSTD_CCtx_loadDictionary(cctx, dict, dlen);
      snprintf(what, sizeof what, "dictionary loaded level %d input %d", level, k);
      one(cctx, dctx, ddict, c, bound, ins[k], len, 0, what);
      ZSTD_CCtx_reset(cctx, ZSTD_reset_session_and_parameters);
      free(c);
    }
    printf("\n");
    ZSTD_freeCDict(cdict);
  }
  ZSTD_freeDDict(ddict);
  ZSTD_freeCCtx(cctx);
  ZSTD_freeDCtx(dctx);
  free(dict);
  free(samples);
  free(sizes);
}

/* corrupted and truncated frames must fail cleanly, never crash */
static void damaged(const unsigned char *in, size_t len) {
  size_t cap = ZSTD_compressBound(len);
  unsigned char *c = malloc(cap), *back = malloc(len + 1);
  size_t clen = ZSTD_compress(c, cap, in, len, 3);
  int caught = 0, tries = 0;
  for (size_t cut = 1; cut < clen; cut += clen / 13 + 1, tries++)
    caught += ZSTD_isError(ZSTD_decompress(back, len + 1, c, cut));
  check(caught == tries, "truncated frames are errors");
  ZSTD_CCtx *cctx = ZSTD_createCCtx();
  ZSTD_CCtx_setParameter(cctx, ZSTD_c_checksumFlag, 1);
  clen = ZSTD_compress2(cctx, c, cap, in, len);
  int flips = 0;
  for (size_t at = 20; at < clen; at += clen / 17 + 1) {
    c[at] ^= 0x5a;
    size_t r = ZSTD_decompress(back, len + 1, c, clen);
    flips += ZSTD_isError(r) || (r == len && memcmp(back, in, len) != 0) ? 1 : 0;
    c[at] ^= 0x5a;
  }
  printf("damaged: %d of %d truncations rejected, %d bit flips detected\n", caught, tries, flips);
  ZSTD_freeCCtx(cctx);
  free(c);
  free(back);
}

int main(int argc, char **argv) {
  size_t n = 100000;
  int maxlevel = 19, a = 1;
  for (; a < argc && argv[a][0] == '-'; a += 2) {
    if (a + 1 >= argc) break;
    if (!strcmp(argv[a], "-n")) n = (size_t)atol(argv[a + 1]);
    else if (!strcmp(argv[a], "-l")) maxlevel = atoi(argv[a + 1]);
  }
  crc_init();
  printf("zstd %s\n", ZSTD_versionString());
  out = fopen("out.zst", "wb");
  if (!out) {
    printf("cannot write out.zst\n");
    return 1;
  }
  unsigned char *ins[16];
  size_t lens[16];
  int k = 0;
  static const char *kinds[] = {"words", "noise", "runs", "ramp", "repeats"};
  for (int kind = 0; kind < 5; kind++) {
    ins[k] = make(n, kind);
    lens[k] = n;
    input(kinds[kind], ins[k], lens[k], maxlevel);
    k++;
  }
  input("empty", (const unsigned char *)"", 0, maxlevel);
  input("one byte", (const unsigned char *)"x", 1, maxlevel);
  for (; a < argc && k < 16; a++) {
    ins[k] = slurp(argv[a], &lens[k]);
    if (!ins[k]) {
      check(0, argv[a]);
      continue;
    }
    if (lens[k] > n) lens[k] = n;
    input(argv[a], ins[k], lens[k], maxlevel);
    k++;
  }
  dictionary(ins, lens, k);
  damaged(ins[0], lens[0]);
  fclose(out);
  printf("out.zst: %llu bytes, digest %08x\n", (unsigned long long)total, (unsigned)(digest ^ 0xffffffffu));
  printf("zstd roundtrip: %d checks, %d failed\n", checks, failures);
  return failures != 0;
}
