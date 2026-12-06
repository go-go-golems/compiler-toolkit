/* printf.c — the printf family, all on one formatter (__ctk_format) that writes through a callback.
 *
 * Conversions: d i u o x X c s p n % and the floating ones f F e E g G a A, with the flags - + space # 0, a width
 * and a precision (each may be *), and the length modifiers hh h l ll j z t L (q as ll).
 *
 * Floating-point output is exact, as glibc's is: a double is m * 2^e with m an integer, so its decimal expansion is
 * the integer m * 2^e (e >= 0) or m * 5^-e followed by -e decimal places (e < 0). Those digits are computed exactly
 * with multi-word integers (base 10^9, at most 767 digits for the smallest subnormal), then rounded to the requested
 * precision with ties to even (glibc's behaviour in the default rounding mode). No floating-point arithmetic is
 * involved, so every result is correctly rounded.
 */
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "__libc.h"

typedef void (*out_fn)(void *ctx, const char *s, size_t n);

/* ------------------------------------------------------------------ buffered output to the callback */
typedef struct {
  out_fn out;
  void *ctx;
  long total;
  int n;
  char b[128];
} sink;

static void flush_sink(sink *o) {
  if (o->n) o->out(o->ctx, o->b, (size_t)o->n);
  o->n = 0;
}
static void emit(sink *o, char c) {
  if (o->n == (int)sizeof o->b) flush_sink(o);
  o->b[o->n++] = c;
  o->total++;
}
static void emits(sink *o, const char *s, size_t n) {
  while (n--) emit(o, *s++);
}
static void pad(sink *o, char c, int n) {
  while (n-- > 0) emit(o, c);
}

/* ------------------------------------------------------------------ a conversion specification */
typedef struct {
  int left, plus, space, alt, zero;
  int width;
  int prec; /* -1: none */
  int len;  /* 'H' hh, 'h', 0, 'l', 'q' ll, 'j', 'z', 't', 'L' */
  char conv;
} spec;

/* the sign or prefix, zeros, the body, spaces: the layout every conversion shares. body is n bytes; zeros is the
   count of zeros between the prefix and the body (precision); the '0' flag widens it to fill the width */
static void field(sink *o, const spec *sp, const char *prefix, int zeros, const char *body, int n, int zero_ok) {
  int plen = (int)strlen(prefix);
  int len = plen + zeros + n;
  int fill = sp->width > len ? sp->width - len : 0;
  if (sp->left) {
    emits(o, prefix, (size_t)plen);
    pad(o, '0', zeros);
    emits(o, body, (size_t)n);
    pad(o, ' ', fill);
  } else if (sp->zero && zero_ok) {
    emits(o, prefix, (size_t)plen);
    pad(o, '0', zeros + fill);
    emits(o, body, (size_t)n);
  } else {
    pad(o, ' ', fill);
    emits(o, prefix, (size_t)plen);
    pad(o, '0', zeros);
    emits(o, body, (size_t)n);
  }
}

/* the part of a field before its body (spaces, or the sign and zeros); returns the spaces that follow the body */
static int pre(sink *o, const spec *sp, const char *sign, int body) {
  int slen = (int)strlen(sign);
  int fill = sp->width > slen + body ? sp->width - slen - body : 0;
  if (sp->left) {
    emits(o, sign, (size_t)slen);
    return fill;
  }
  if (sp->zero) {
    emits(o, sign, (size_t)slen);
    pad(o, '0', fill);
    return 0;
  }
  pad(o, ' ', fill);
  emits(o, sign, (size_t)slen);
  return 0;
}

/* ------------------------------------------------------------------ integers */
static void fmt_int(sink *o, const spec *sp, uint64_t v, int neg) {
  char buf[24];
  int n = 0;
  unsigned base = sp->conv == 'o' ? 8 : (sp->conv == 'x' || sp->conv == 'X' || sp->conv == 'p') ? 16 : 10;
  const char *dig = sp->conv == 'X' ? "0123456789ABCDEF" : "0123456789abcdef";
  for (uint64_t x = v; x; x /= base) buf[sizeof buf - 1 - n++] = dig[x % base];
  char *body = buf + sizeof buf - n;
  int prec = sp->prec < 0 ? 1 : sp->prec;
  int zeros = prec > n ? prec - n : 0;
  const char *prefix = "";
  if (sp->conv == 'd' || sp->conv == 'i') prefix = neg ? "-" : sp->plus ? "+" : sp->space ? " " : "";
  else if (sp->conv == 'p') prefix = "0x";
  else if (sp->alt && v && sp->conv == 'x') prefix = "0x";
  else if (sp->alt && v && sp->conv == 'X') prefix = "0X";
  else if (sp->alt && sp->conv == 'o' && zeros == 0 && (n == 0 || body[0] != '0')) zeros = 1;
  field(o, sp, prefix, zeros, body, n, sp->prec < 0);
}

/* ------------------------------------------------------------------ exact decimal digits of a double */
#define LIMBS 96
static const uint32_t POW5[14] = {1, 5, 25, 125, 625, 3125, 15625, 78125, 390625, 1953125, 9765625, 48828125, 244140625, 1220703125u};

/* a *= f, in base 10^9 */
static void mul_small(uint32_t *a, int *n, uint32_t f) {
  uint64_t c = 0;
  for (int i = 0; i < *n; i++) {
    uint64_t t = (uint64_t)a[i] * f + c;
    a[i] = (uint32_t)(t % 1000000000u);
    c = t / 1000000000u;
  }
  while (c) {
    a[(*n)++] = (uint32_t)(c % 1000000000u);
    c /= 1000000000u;
  }
}

/* the decimal digits of |x| (finite, not zero) into b (at least 800 bytes); the value is 0.b * 10^*dp. Returns the
   number of digits */
static int exact_digits(uint64_t m, int e, char *b, int *dp) {
  uint32_t a[LIMBS];
  int n = 0;
  a[n++] = (uint32_t)(m % 1000000000u);
  if (m >= 1000000000u) a[n++] = (uint32_t)(m / 1000000000u);
  int k = 0;
  if (e > 0)
    for (int r = e; r > 0; r -= 29) mul_small(a, &n, 1u << (r > 29 ? 29 : r));
  else if (e < 0) {
    k = -e;
    for (int r = k; r > 0; r -= 13) mul_small(a, &n, POW5[r > 13 ? 13 : r]);
  }
  /* most significant limb without leading zeros, the others with nine digits each */
  int len = 0;
  char t[10];
  int tn = 0;
  for (uint32_t x = a[n - 1]; x; x /= 10) t[tn++] = (char)('0' + x % 10);
  while (tn) b[len++] = t[--tn];
  for (int i = n - 2; i >= 0; i--) {
    uint32_t x = a[i];
    for (int j = 8; j >= 0; j--) {
      b[len + j] = (char)('0' + x % 10);
      x /= 10;
    }
    len += 9;
  }
  *dp = len - k;
  return len;
}

/* keep the first n digits of b (len digits), rounding to nearest with ties to even; returns the new length (0: the
   result is zero). A carry out of the first digit makes it "1000…" and adds one to *dp */
static int round_digits(char *b, int len, int n, int *dp) {
  if (n >= len) return len;
  if (n < 0) return 0;
  int rest = 0;
  for (int i = n + 1; i < len; i++)
    if (b[i] != '0') {
      rest = 1;
      break;
    }
  char d = b[n];
  int up = d > '5' || (d == '5' && (rest || (n > 0 && ((b[n - 1] - '0') & 1))));
  if (!up) return n;
  if (n == 0) {
    b[0] = '1';
    (*dp)++;
    return 1;
  }
  int i = n - 1;
  while (i >= 0 && b[i] == '9') b[i--] = '0';
  if (i < 0) {
    b[0] = '1';
    (*dp)++;
  } else
    b[i]++;
  return n;
}

/* the digit at position i of a digit string of length len ('0' outside it) */
static char dig_at(const char *b, int len, int i) { return i >= 0 && i < len ? b[i] : '0'; }

static void fmt_float(sink *o, const spec *sp, double x) {
  uint64_t bits;
  memcpy(&bits, &x, 8);
  int neg = (int)(bits >> 63);
  int bexp = (int)((bits >> 52) & 0x7ff);
  uint64_t frac = bits & ((1ull << 52) - 1);
  int upper = sp->conv == 'F' || sp->conv == 'E' || sp->conv == 'G' || sp->conv == 'A';
  const char *sign = neg ? "-" : sp->plus ? "+" : sp->space ? " " : "";
  if (bexp == 0x7ff) {
    const char *s = frac ? (upper ? "NAN" : "nan") : (upper ? "INF" : "inf");
    field(o, sp, sign, 0, s, 3, 0);
    return;
  }
  char conv = sp->conv | 32; /* f e g a */
  if (conv == 'a') {
    char out[48];
    int on = 0;
    /* hexadecimal: 0x1.hhhhp±d (0x0.hhhh for subnormals), exact; with a precision, rounded to nearest, ties to even */
    int lead = bexp ? 1 : 0;
    int e2 = bexp ? bexp - 1023 : (frac ? -1022 : 0);
    uint64_t v = ((uint64_t)lead << 52) | frac;
    int nd = 13;
    if (sp->prec >= 0 && sp->prec < 13) {
      int shift = 52 - 4 * sp->prec;
      uint64_t rem = v & ((1ull << shift) - 1), half = 1ull << (shift - 1);
      v >>= shift;
      if (rem > half || (rem == half && (v & 1))) v++;
      v <<= shift;
      nd = sp->prec;
    } else if (sp->prec < 0) {
      while (nd > 0 && !((v >> (4 * (13 - nd))) & 15)) nd--;
    }
    const char *hex = upper ? "0123456789ABCDEF" : "0123456789abcdef";
    out[on++] = (char)('0' + (int)(v >> 52));
    if (nd > 0 || sp->alt) out[on++] = '.';
    for (int i = 0; i < nd; i++) out[on++] = hex[(v >> (48 - 4 * i)) & 15];
    int extra = sp->prec > 13 ? sp->prec - 13 : 0; /* zeros after the 13 digits */
    char ex[8];
    int en = 0;
    ex[en++] = upper ? 'P' : 'p';
    ex[en++] = e2 < 0 ? '-' : '+';
    char t[8];
    int tn = 0;
    for (int ae = e2 < 0 ? -e2 : e2; ae || !tn; ae /= 10) t[tn++] = (char)('0' + ae % 10);
    while (tn) ex[en++] = t[--tn];
    char prefix[4];
    strcpy(prefix, sign);
    strcat(prefix, upper ? "0X" : "0x");
    int trail = pre(o, sp, prefix, on + extra + en);
    emits(o, out, (size_t)on);
    pad(o, '0', extra);
    emits(o, ex, (size_t)en);
    pad(o, ' ', trail);
    return;
  }
  /* decimal: the exact digits first */
  char b[820];
  int len, dp;
  if (bexp == 0 && frac == 0) {
    b[0] = '0';
    len = 1;
    dp = 1;
  } else {
    uint64_t m = bexp ? frac | (1ull << 52) : frac;
    int e = (bexp ? bexp : 1) - 1075;
    len = exact_digits(m, e, b, &dp);
  }
  int zero = len == 1 && b[0] == '0';
  int prec = sp->prec < 0 ? 6 : sp->prec;
  int style = conv; /* 'f' or 'e' */
  int strip = 0;
  if (conv == 'g') {
    int P = prec == 0 ? 1 : prec;
    int X = 0;
    if (!zero) {
      char c[820];
      memcpy(c, b, (size_t)len);
      int d2 = dp;
      round_digits(c, len, P, &d2);
      X = d2 - 1;
    }
    if (P > X && X >= -4) {
      style = 'f';
      prec = P - 1 - X;
    } else {
      style = 'e';
      prec = P - 1;
    }
    strip = !sp->alt;
  }
  /* the body is streamed (a precision may be large): its length first, for the padding */
  if (style == 'f') {
    int n = zero ? 0 : round_digits(b, len, dp + prec, &dp);
    if (n == 0) dp = 1; /* zero after rounding: 0.000… */
    int ipart = dp > 0 ? dp : 1;
    int fc = prec;
    if (strip) {
      /* the fraction's digits up to its last non-zero one */
      int last = n - dp; /* digits of b after the point */
      if (last < fc) fc = last < 0 ? 0 : last;
      while (fc > 0 && dig_at(b, n, dp + fc - 1) == '0') fc--;
    }
    int point = fc > 0 || sp->alt;
    int trail = pre(o, sp, sign, ipart + point + fc);
    for (int i = 0; i < ipart; i++) emit(o, dp > 0 ? dig_at(b, n, i) : '0');
    if (point) emit(o, '.');
    for (int i = 0; i < fc; i++) emit(o, dig_at(b, n, dp + i));
    pad(o, ' ', trail);
    return;
  }
  int X = 0;
  int n = 0;
  if (!zero) {
    n = round_digits(b, len, prec + 1, &dp);
    X = dp - 1;
  }
  int fc = prec;
  if (strip) {
    if (fc > n - 1) fc = n - 1 < 0 ? 0 : n - 1;
    while (fc > 0 && dig_at(b, n, fc) == '0') fc--;
  }
  int point = fc > 0 || sp->alt;
  int ax = X < 0 ? -X : X;
  char ex[8];
  int en = 0;
  ex[en++] = upper ? 'E' : 'e';
  ex[en++] = X < 0 ? '-' : '+';
  if (ax >= 100) ex[en++] = (char)('0' + ax / 100);
  ex[en++] = (char)('0' + ax / 10 % 10);
  ex[en++] = (char)('0' + ax % 10);
  int trail = pre(o, sp, sign, 1 + point + fc + en);
  emit(o, zero ? '0' : b[0]);
  if (point) emit(o, '.');
  for (int i = 1; i <= fc; i++) emit(o, zero ? '0' : dig_at(b, n, i));
  emits(o, ex, (size_t)en);
  pad(o, ' ', trail);
}

/* ------------------------------------------------------------------ the formatter */
#define ARG_SIGNED(ap, len)                                                                                            \
  ((len) == 'H'   ? (int64_t)(signed char)va_arg(ap, int)                                                              \
   : (len) == 'h' ? (int64_t)(short)va_arg(ap, int)                                                                    \
   : (len) == 'l' ? (int64_t)va_arg(ap, long)                                                                          \
   : (len) == 'q' || (len) == 'j' || (len) == 'L' ? (int64_t)va_arg(ap, long long)                                                     \
   : (len) == 'z' || (len) == 't' ? (int64_t)va_arg(ap, long)                                                          \
                  : (int64_t)va_arg(ap, int))
#define ARG_UNSIGNED(ap, len)                                                                                          \
  ((len) == 'H'   ? (uint64_t)(unsigned char)va_arg(ap, int)                                                           \
   : (len) == 'h' ? (uint64_t)(unsigned short)va_arg(ap, int)                                                          \
   : (len) == 'l' ? (uint64_t)va_arg(ap, unsigned long)                                                                \
   : (len) == 'q' || (len) == 'j' || (len) == 'L' ? (uint64_t)va_arg(ap, unsigned long long)                                           \
   : (len) == 'z' || (len) == 't' ? (uint64_t)va_arg(ap, unsigned long)                                                \
                  : (uint64_t)va_arg(ap, unsigned))

int __ctk_format(out_fn out, void *ctx, const char *fmt, __builtin_va_list ap0) {
  va_list ap;
  va_copy(ap, ap0);
  sink o;
  o.out = out;
  o.ctx = ctx;
  o.total = 0;
  o.n = 0;
  for (const char *p = fmt; *p; p++) {
    if (*p != '%') {
      emit(&o, *p);
      continue;
    }
    const char *start = p++;
    spec sp = {0, 0, 0, 0, 0, 0, -1, 0, 0};
    for (;; p++) {
      if (*p == '-') sp.left = 1;
      else if (*p == '+') sp.plus = 1;
      else if (*p == ' ') sp.space = 1;
      else if (*p == '#') sp.alt = 1;
      else if (*p == '0') sp.zero = 1;
      else break;
    }
    if (*p == '*') {
      sp.width = va_arg(ap, int);
      if (sp.width < 0) {
        sp.left = 1;
        sp.width = -sp.width;
      }
      p++;
    } else
      while ((unsigned)*p - '0' < 10) sp.width = sp.width * 10 + (*p++ - '0');
    if (*p == '.') {
      p++;
      sp.prec = 0;
      if (*p == '*') {
        sp.prec = va_arg(ap, int);
        if (sp.prec < 0) sp.prec = -1;
        p++;
      } else
        while ((unsigned)*p - '0' < 10) sp.prec = sp.prec * 10 + (*p++ - '0');
    }
    switch (*p) {
    case 'h':
      sp.len = p[1] == 'h' ? (p++, 'H') : 'h';
      p++;
      break;
    case 'l':
      sp.len = p[1] == 'l' ? (p++, 'q') : 'l';
      p++;
      break;
    case 'q':
    case 'j':
    case 'z':
    case 't':
    case 'L':
      sp.len = *p++;
      break;
    }
    sp.conv = *p;
    switch (sp.conv) {
    case 'd':
    case 'i': {
      int64_t v = ARG_SIGNED(ap, sp.len);
      fmt_int(&o, &sp, v < 0 ? 0 - (uint64_t)v : (uint64_t)v, v < 0);
      break;
    }
    case 'u':
    case 'o':
    case 'x':
    case 'X':
      fmt_int(&o, &sp, ARG_UNSIGNED(ap, sp.len), 0);
      break;
    case 'p': {
      void *v = va_arg(ap, void *);
      if (!v) {
        spec s2 = sp;
        s2.prec = -1;
        field(&o, &s2, "", 0, "(nil)", 5, 0);
      } else
        fmt_int(&o, &sp, (uintptr_t)v, 0);
      break;
    }
    case 'c': {
      char c = (char)va_arg(ap, int);
      field(&o, &sp, "", 0, &c, 1, 0);
      break;
    }
    case 's': {
      const char *s = va_arg(ap, const char *);
      if (!s) s = sp.prec < 0 || sp.prec >= 6 ? "(null)" : "";
      int n = (int)(sp.prec < 0 ? strlen(s) : strnlen(s, (size_t)sp.prec));
      field(&o, &sp, "", 0, s, n, 0);
      break;
    }
    case 'n': {
      void *q = va_arg(ap, void *);
      int t = (int)o.total;
      if (sp.len == 'H') *(signed char *)q = (signed char)t;
      else if (sp.len == 'h') *(short *)q = (short)t;
      else if (sp.len == 'q' || sp.len == 'j') *(long long *)q = t;
      else if (sp.len == 'l' || sp.len == 'z' || sp.len == 't') *(long *)q = t;
      else *(int *)q = t;
      break;
    }
    case 'f':
    case 'F':
    case 'e':
    case 'E':
    case 'g':
    case 'G':
    case 'a':
    case 'A': {
#if __SIZEOF_LONG_DOUBLE__ == 8
      double v = sp.len == 'L' ? (double)va_arg(ap, long double) : va_arg(ap, double);
      fmt_float(&o, &sp, v);
#else
      /* clang's wasm32 long double is binary128: not converted here (this file is compiled by clang only to check
         ctk-c against it) */
      if (sp.len == 'L') {
        (void)va_arg(ap, long double);
        emit(&o, '?');
      } else
        fmt_float(&o, &sp, va_arg(ap, double));
#endif
      break;
    }
    case '%':
      emit(&o, '%');
      break;
    default:
      /* not a conversion: print it as it was written */
      emits(&o, start, (size_t)(p - start + (*p ? 1 : 0)));
      if (!*p) p--;
      break;
    }
  }
  va_end(ap);
  flush_sink(&o);
  return o.total > 0x7fffffff ? -1 : (int)o.total;
}

/* ------------------------------------------------------------------ the family */
static void to_file(void *ctx, const char *s, size_t n) { fwrite(s, 1, n, (FILE *)ctx); }

int vfprintf(FILE *restrict f, const char *restrict fmt, __builtin_va_list ap) {
  int r = __ctk_format(to_file, f, fmt, ap);
  return ferror(f) ? -1 : r;
}
int vprintf(const char *restrict fmt, __builtin_va_list ap) { return vfprintf(stdout, fmt, ap); }

int fprintf(FILE *restrict f, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vfprintf(f, fmt, ap);
  va_end(ap);
  return r;
}

int printf(const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vfprintf(stdout, fmt, ap);
  va_end(ap);
  return r;
}

typedef struct {
  char *p;
  size_t left; /* room for characters, the terminating zero excluded */
} strbuf;

static void to_str(void *ctx, const char *s, size_t n) {
  strbuf *b = ctx;
  size_t k = n < b->left ? n : b->left;
  memcpy(b->p, s, k);
  b->p += k;
  b->left -= k;
}

int vsnprintf(char *restrict s, size_t n, const char *restrict fmt, __builtin_va_list ap) {
  char dummy;
  strbuf b = {n ? s : &dummy, n ? n - 1 : 0};
  int r = __ctk_format(to_str, &b, fmt, ap);
  if (n) *b.p = 0;
  return r;
}

int vsprintf(char *restrict s, const char *restrict fmt, __builtin_va_list ap) { return vsnprintf(s, (size_t)0x7fffffff, fmt, ap); }

int snprintf(char *restrict s, size_t n, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vsnprintf(s, n, fmt, ap);
  va_end(ap);
  return r;
}

int sprintf(char *restrict s, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vsnprintf(s, (size_t)0x7fffffff, fmt, ap);
  va_end(ap);
  return r;
}

typedef struct {
  int fd;
  int failed;
} fdbuf;

static void to_fd(void *ctx, const char *s, size_t n) {
  fdbuf *f = ctx;
  while (n && !f->failed) {
    __wasi_iovec v = {s, n};
    size_t done = 0;
    if (__wasi_fd_write(f->fd, &v, 1, &done) != 0 || !done) f->failed = 1;
    s += done;
    n -= done;
  }
}

int dprintf(int fd, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  fdbuf f = {fd, 0};
  int r = __ctk_format(to_fd, &f, fmt, ap);
  va_end(ap);
  return f.failed ? -1 : r;
}
