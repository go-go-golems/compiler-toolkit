/* roundtrip.c — CTK-011's own checks of zlib (written for the harness, not taken from zlib): known checksums, then
   every input below deflated at every level with every strategy and with the three wrappers (zlib, gzip, raw), in
   small chunks so that the streaming paths run, and inflated back in small chunks; compress2/uncompress; a dictionary;
   a gzip file written with gzwrite/gzprintf/gzputs and read back with gzread/gzgets/gzseek. It prints the size and
   CRC-32 of each compressed stream (deflate is deterministic, so they must equal the reference build's), writes
   out.gz (compared with the reference's), and exits with the number of failed checks.

   usage: roundtrip [-n BYTES] [FILE…]   (BYTES: the size of the generated inputs, default 100000; the files are
   inputs too: the manifest copies zlib's README and a source file) */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "zlib.h"

static int checks, failures;

static void check(int ok, const char *what) {
  checks++;
  if (!ok) {
    failures++;
    printf("FAILED: %s\n", what);
  }
}

static unsigned long lcg = 12345;
static unsigned next(void) {
  lcg = lcg * 1103515245ul + 12345ul;
  return (unsigned)(lcg >> 16) & 0x7fff;
}

/* kind 0: words; 1: noise; 2: runs; 3: a slowly changing ramp */
static unsigned char *make(size_t n, int kind) {
  static const char *words[] = {"the ", "quick ", "brown ", "fox ", "jumps ", "over ", "lazy ", "dog ", "zlib ", "deflate ", "\n"};
  unsigned char *p = malloc(n);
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
    } else {
      p[i] = (unsigned char)(i / 97 + (i % 7));
      i++;
    }
  }
  return p;
}

static unsigned char *slurp(const char *path, size_t *len) {
  FILE *f = fopen(path, "rb");
  if (!f) return NULL;
  size_t cap = 4096, n = 0;
  unsigned char *p = malloc(cap);
  size_t got;
  while ((got = fread(p + n, 1, cap - n, f)) > 0) {
    n += got;
    if (n == cap) p = realloc(p, cap *= 2);
  }
  fclose(f);
  *len = n;
  return p;
}

/* deflate `in` with the given parameters, feeding `chunk` bytes at a time; the compressed length in *outlen */
static unsigned char *deflate_it(const unsigned char *in, size_t len, int level, int bits, int strategy, size_t chunk, size_t *outlen) {
  z_stream s;
  memset(&s, 0, sizeof s);
  if (deflateInit2(&s, level, Z_DEFLATED, bits, 8, strategy) != Z_OK) return NULL;
  size_t cap = deflateBound(&s, (uLong)len) + 64, pos = 0;
  unsigned char *out = malloc(cap);
  int ret;
  do {
    size_t take = len - pos < chunk ? len - pos : chunk;
    s.next_in = (Bytef *)in + pos;
    s.avail_in = (uInt)take;
    pos += take;
    int flush = pos == len ? Z_FINISH : Z_NO_FLUSH;
    do {
      s.next_out = out + s.total_out;
      s.avail_out = (uInt)(cap - s.total_out < 1000 ? cap - s.total_out : 1000);
      ret = deflate(&s, flush);
    } while (s.avail_out == 0 && ret != Z_STREAM_END);
  } while (pos < len || ret != Z_STREAM_END);
  *outlen = s.total_out;
  deflateEnd(&s);
  return out;
}

/* inflate, giving it `chunk` bytes of input and of output space at a time; 1 when the result is `want` */
static int inflate_it(const unsigned char *in, size_t len, int bits, size_t chunk, const unsigned char *want, size_t wantlen) {
  z_stream s;
  memset(&s, 0, sizeof s);
  if (inflateInit2(&s, bits) != Z_OK) return 0;
  unsigned char *out = malloc(wantlen + 1);
  size_t pos = 0;
  int ret = Z_OK;
  while (ret == Z_OK) {
    size_t take = len - pos < chunk ? len - pos : chunk;
    s.next_in = (Bytef *)in + pos;
    s.avail_in = (uInt)take;
    pos += take;
    do {
      s.next_out = out + s.total_out;
      size_t room = wantlen + 1 - s.total_out;
      s.avail_out = (uInt)(room < chunk ? room : chunk);
      ret = inflate(&s, Z_NO_FLUSH);
    } while (ret == Z_OK && s.avail_out == 0);
    if (ret == Z_BUF_ERROR && pos < len) ret = Z_OK;
  }
  int ok = ret == Z_STREAM_END && s.total_out == wantlen && !memcmp(out, want, wantlen);
  inflateEnd(&s);
  free(out);
  return ok;
}

static void roundtrips(const char *name, const unsigned char *in, size_t len) {
  static const int strategies[] = {Z_DEFAULT_STRATEGY, Z_FILTERED, Z_HUFFMAN_ONLY, Z_RLE, Z_FIXED};
  static const char *snames[] = {"default", "filtered", "huffman", "rle", "fixed"};
  static const int wrappers[] = {15, 31, -15};
  static const char *wnames[] = {"zlib", "gzip", "raw"};
  printf("%s: %lu bytes, crc32 %08lx, adler32 %08lx\n", name, (unsigned long)len, crc32(0, in, (uInt)len), adler32(1, in, (uInt)len));
  for (int w = 0; w < 3; w++)
    for (int st = 0; st < 5; st++) {
      printf("  %-4s %-8s", wnames[w], snames[st]);
      for (int level = 0; level <= 9; level++) {
        size_t clen;
        size_t chunk = 1 + (size_t)(level * 997 + st * 131 + w * 17) % 4096;
        unsigned char *c = deflate_it(in, len, level, wrappers[w], strategies[st], chunk, &clen);
        if (!c) {
          check(0, "deflateInit2");
          continue;
        }
        printf(" %lu:%04lx", (unsigned long)clen, crc32(0, c, (uInt)clen) & 0xffff);
        char what[96];
        snprintf(what, sizeof what, "%s %s %s level %d", name, wnames[w], snames[st], level);
        check(inflate_it(c, clen, wrappers[w], 1 + chunk / 3, in, len), what);
        free(c);
      }
      printf("\n");
    }
  /* the one-call API */
  uLongf blen = compressBound((uLong)len), ulen = (uLongf)len;
  unsigned char *b = malloc(blen), *u = malloc(len + 1);
  check(compress2(b, &blen, in, (uLong)len, 9) == Z_OK, "compress2");
  check(uncompress(u, &ulen, b, blen) == Z_OK && ulen == len && !memcmp(u, in, len), "uncompress");
  printf("  compress2 level 9: %lu bytes\n", (unsigned long)blen);
  free(b);
  free(u);
}

static void known(void) {
  const unsigned char *nine = (const unsigned char *)"123456789";
  check(crc32(0, nine, 9) == 0xcbf43926ul, "crc32 of 123456789");
  check(adler32(1, (const unsigned char *)"Wikipedia", 9) == 0x11e60398ul, "adler32 of Wikipedia");
  check(crc32(0, NULL, 0) == 0 && adler32(0, NULL, 0) == 1, "initial values");
  uLong a = crc32(0, nine, 4), b = crc32(0, nine + 4, 5);
  check(crc32_combine(a, b, 5) == 0xcbf43926ul, "crc32_combine");
  uLong x = adler32(1, nine, 4), y = adler32(1, nine + 4, 5);
  check(adler32_combine(x, y, 5) == adler32(1, nine, 9), "adler32_combine");
  check(!strcmp(zlibVersion(), ZLIB_VERSION), "zlibVersion");
  printf("zlib %s, compile flags %lx\n", zlibVersion(), zlibCompileFlags());
}

static void dictionary(void) {
  static const char dict[] = "hello, world: a dictionary of common words";
  static const char text[] = "hello, world: hello, world, a dictionary of words, of common words";
  z_stream s;
  memset(&s, 0, sizeof s);
  unsigned char c[256], d[256];
  check(deflateInit(&s, 9) == Z_OK, "deflateInit");
  check(deflateSetDictionary(&s, (const Bytef *)dict, sizeof dict) == Z_OK, "deflateSetDictionary");
  uLong id = s.adler;
  s.next_in = (Bytef *)text;
  s.avail_in = sizeof text;
  s.next_out = c;
  s.avail_out = sizeof c;
  check(deflate(&s, Z_FINISH) == Z_STREAM_END, "deflate with a dictionary");
  uLong clen = s.total_out;
  deflateEnd(&s);
  memset(&s, 0, sizeof s);
  check(inflateInit(&s) == Z_OK, "inflateInit");
  s.next_in = c;
  s.avail_in = (uInt)clen;
  s.next_out = d;
  s.avail_out = sizeof d;
  int ret = inflate(&s, Z_NO_FLUSH);
  check(ret == Z_NEED_DICT && s.adler == id, "inflate asks for the dictionary");
  check(inflateSetDictionary(&s, (const Bytef *)dict, sizeof dict) == Z_OK, "inflateSetDictionary");
  check(inflate(&s, Z_FINISH) == Z_STREAM_END && s.total_out == sizeof text && !memcmp(d, text, sizeof text), "inflate with the dictionary");
  inflateEnd(&s);
  printf("dictionary: %lu bytes, id %08lx\n", clen, id);
}

static void gzfiles(const unsigned char *in, size_t len) {
  gzFile f = gzopen("out.gz", "wb9");
  check(f != NULL, "gzopen for writing");
  if (!f) return;
  check(gzputs(f, "first line\n") == 11, "gzputs");
  check(gzprintf(f, "%s %d %05.2f\n", "second", 2, 3.14159) == 15, "gzprintf");
  check(gzwrite(f, in, (unsigned)len) == (int)len, "gzwrite");
  check(gzputc(f, 'Z') == 'Z', "gzputc");
  check(gzclose(f) == Z_OK, "gzclose after writing");
  f = gzopen("out.gz", "rb");
  check(f != NULL, "gzopen for reading");
  if (!f) return;
  char line[64];
  check(gzgets(f, line, sizeof line) && !strcmp(line, "first line\n"), "gzgets");
  check(gzgets(f, line, sizeof line) && !strcmp(line, "second 2 03.14\n"), "gzgets after gzprintf");
  unsigned char *back = malloc(len + 1);
  check(gzread(f, back, (unsigned)len) == (int)len && !memcmp(back, in, len), "gzread");
  check(gzgetc(f) == 'Z' && gzgetc(f) == -1 && gzeof(f), "gzgetc at the end");
  check(gzseek(f, 11, SEEK_SET) == 11 && gzgets(f, line, sizeof line) && !strcmp(line, "second 2 03.14\n"), "gzseek back");
  check(gztell(f) == 26, "gztell");
  check(gzclose(f) == Z_OK, "gzclose after reading");
  free(back);
  FILE *raw = fopen("out.gz", "rb");
  long size = -1;
  if (raw) {
    fseek(raw, 0, SEEK_END);
    size = ftell(raw);
    fclose(raw);
  }
  printf("out.gz: %ld bytes\n", size);
}

int main(int argc, char **argv) {
  size_t n = 100000;
  int first = 1;
  if (argc > 2 && !strcmp(argv[1], "-n")) {
    n = (size_t)strtoul(argv[2], NULL, 10);
    first = 3;
  }
  known();
  dictionary();
  for (int kind = 0; kind < 4; kind++) {
    static const char *names[] = {"words", "noise", "runs", "ramp"};
    size_t len = kind == 1 ? n / 5 : n;
    unsigned char *p = make(len, kind);
    roundtrips(names[kind], p, len);
    if (kind == 0) gzfiles(p, len);
    free(p);
  }
  roundtrips("empty", (const unsigned char *)"", 0);
  for (int i = first; i < argc; i++) {
    size_t len;
    unsigned char *p = slurp(argv[i], &len);
    check(p != NULL, argv[i]);
    if (p) roundtrips(argv[i], p, len);
    free(p);
  }
  printf("zlib roundtrip: %d checks, %d failed\n", checks, failures);
  return failures;
}
