/* scanf.c — the scanf family: one formatted-input loop over a source that is a string or a FILE (read one character
   at a time, with one character of look-ahead pushed back by ungetc). Conversions: d i u o x X p (integers, through
   the same digit rules as strtol), a e f g E F G A (the longest prefix that looks like a floating constant, converted
   by strtod), c s [set], n and %%; assignment suppression (*), field widths and the length modifiers hh h l ll j z
   t L. The result is the number of assignments, or EOF when the input ends before the first conversion. */
#include <ctype.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  const unsigned char *s; /* a string source, or null */
  FILE *f;                /* else a stream */
  long count;             /* characters consumed (for %n) */
  int eof;
} src;

static int get(src *in) {
  int c;
  if (in->s) c = *in->s ? *in->s++ : EOF;
  else c = fgetc(in->f);
  if (c == EOF) in->eof = 1;
  else in->count++;
  return c;
}

static void unget(src *in, int c) {
  if (c == EOF) return;
  in->count--;
  if (in->s) in->s--;
  else ungetc(c, in->f);
}

static void skip_space(src *in) {
  int c;
  while ((c = get(in)) != EOF && isspace(c)) {
  }
  unget(in, c);
}

/* store an integer through the argument for length `len` */
static void store_int(va_list *ap, char len, unsigned long long v) {
  switch (len) {
  case 'H': *va_arg(*ap, signed char *) = (signed char)v; break;
  case 'h': *va_arg(*ap, short *) = (short)v; break;
  case 'l': *va_arg(*ap, long *) = (long)v; break;
  case 'q': *va_arg(*ap, long long *) = (long long)v; break;
  case 'j': *va_arg(*ap, intmax_t *) = (intmax_t)v; break;
  case 'z': *va_arg(*ap, size_t *) = (size_t)v; break;
  case 't': *va_arg(*ap, ptrdiff_t *) = (ptrdiff_t)v; break;
  default: *va_arg(*ap, int *) = (int)v; break;
  }
}

static int digit(int c, int base) {
  int d = (unsigned)c - '0' < 10 ? c - '0' : (unsigned)(c | 32) - 'a' < 26 ? (c | 32) - 'a' + 10 : 99;
  return d < base ? d : -1;
}

/* an integer of at most `width` characters in `base` (0: by its prefix); 0 when no digit was read */
static int scan_int(src *in, int width, int base, unsigned long long *out) {
  char buf[80];
  int n = 0, c = get(in);
  if (width <= 0 || width > 79) width = 79;
  if ((c == '+' || c == '-') && n < width) {
    buf[n++] = (char)c;
    c = get(in);
  }
  if (c == '0' && n < width && (base == 0 || base == 16)) {
    buf[n++] = '0';
    c = get(in);
    if ((c | 32) == 'x' && n < width) {
      int x = c;
      c = get(in);
      if (digit(c, 16) < 0) {
        /* "0x" with no hex digit: the 0 is the number, the x stays unread (as far as one character allows) */
        unget(in, c);
        c = x;
        base = base ? base : 8;
      } else {
        buf[n++] = (char)x;
        base = 16;
      }
    } else if (base == 0)
      base = 8;
  }
  if (base == 0) base = 10;
  int digits = n > 0 && buf[n - 1] == '0';
  while (n < width && digit(c, base) >= 0) {
    buf[n++] = (char)c;
    digits = 1;
    c = get(in);
  }
  unget(in, c);
  if (!digits) return 0;
  buf[n] = 0;
  *out = strtoull(buf, 0, base); /* a '-' negates in the unsigned type, which the store converts back */
  return 1;
}

/* the longest prefix of a floating constant (at most `width` characters), converted by strtod */
static int scan_float(src *in, int width, double *out) {
  char buf[512];
  int n = 0, c = get(in);
  if (width <= 0 || width > 511) width = 511;
#define TAKE()                                                                                                         \
  do {                                                                                                                 \
    buf[n++] = (char)c;                                                                                                \
    c = get(in);                                                                                                       \
  } while (0)
  if ((c == '+' || c == '-') && n < width) TAKE();
  if ((c | 32) == 'i' || (c | 32) == 'n') {
    const char *word = (c | 32) == 'i' ? "infinity" : "nan";
    int k = 0;
    while (word[k] && n < width && (c | 32) == word[k]) {
      TAKE();
      k++;
    }
    unget(in, c);
    if (k < 3) return 0;
    buf[n] = 0;
    *out = strtod(buf, 0);
    return 1;
  }
  int hex = 0, digits = 0;
  if (c == '0' && n < width) {
    TAKE();
    digits = 1;
    if ((c | 32) == 'x' && n < width) {
      TAKE();
      hex = 1;
      digits = 0;
    }
  }
  while (n < width && (hex ? isxdigit(c) : isdigit(c))) {
    TAKE();
    digits = 1;
  }
  if (c == '.' && n < width) {
    TAKE();
    while (n < width && (hex ? isxdigit(c) : isdigit(c))) {
      TAKE();
      digits = 1;
    }
  }
  if (digits && (c | 32) == (hex ? 'p' : 'e') && n < width) {
    TAKE();
    if ((c == '+' || c == '-') && n < width) TAKE();
    while (n < width && isdigit(c)) TAKE();
  }
#undef TAKE
  unget(in, c);
  if (!digits) return 0;
  buf[n] = 0;
  *out = strtod(buf, 0);
  return 1;
}

static int vscan(src *in, const char *fmt, va_list ap0) {
  va_list ap;
  va_copy(ap, ap0);
  int assigned = 0, any = 0;
  for (const unsigned char *p = (const unsigned char *)fmt; *p; p++) {
    if (isspace(*p)) {
      skip_space(in);
      continue;
    }
    if (*p != '%' || p[1] == '%') {
      if (*p == '%') {
        p++;
        skip_space(in);
      }
      int c = get(in);
      if (c != *p) {
        unget(in, c);
        break;
      }
      continue;
    }
    p++;
    int suppress = 0, width = 0;
    if (*p == '*') {
      suppress = 1;
      p++;
    }
    while (isdigit(*p)) width = width * 10 + (*p++ - '0');
    char len = 0;
    if (*p == 'h') len = *++p == 'h' ? (p++, 'H') : 'h';
    else if (*p == 'l') len = *++p == 'l' ? (p++, 'q') : 'l';
    else if (*p == 'j' || *p == 'z' || *p == 't' || *p == 'L') len = (char)*p++;
    int conv = *p;
    if (!conv) break;
    if (conv == 'n') {
      if (!suppress) store_int(&ap, len, (unsigned long long)in->count);
      continue;
    }
    if (conv != 'c' && conv != '[') skip_space(in);
    if (in->eof) break;
    any = 1;
    switch (conv) {
    case 'd':
    case 'i':
    case 'u':
    case 'o':
    case 'x':
    case 'X':
    case 'p': {
      unsigned long long v;
      int base = conv == 'd' || conv == 'u' ? 10 : conv == 'i' ? 0 : conv == 'o' ? 8 : 16;
      if (!scan_int(in, width, base, &v)) goto done;
      if (!suppress) {
        if (conv == 'p') *va_arg(ap, void **) = (void *)(uintptr_t)v;
        else store_int(&ap, len, v);
        assigned++;
      }
      break;
    }
    case 'a':
    case 'e':
    case 'f':
    case 'g':
    case 'A':
    case 'E':
    case 'F':
    case 'G': {
      double v;
      if (!scan_float(in, width, &v)) goto done;
      if (!suppress) {
        if (len == 'l' || len == 'L') *va_arg(ap, double *) = v;
        else *va_arg(ap, float *) = (float)v;
        assigned++;
      }
      break;
    }
    case 'c': {
      if (width <= 0) width = 1;
      char *d = suppress ? 0 : va_arg(ap, char *);
      for (int k = 0; k < width; k++) {
        int c = get(in);
        if (c == EOF) goto done;
        if (d) d[k] = (char)c;
      }
      if (d) assigned++;
      break;
    }
    case 's':
    case '[': {
      unsigned char set[256];
      if (conv == 's') {
        for (int k = 0; k < 256; k++) set[k] = !isspace(k);
      } else {
        int neg = p[1] == '^';
        p += 1 + neg;
        memset(set, neg, 256);
        if (*p == ']') set[*p++] = (unsigned char)!neg;
        for (; *p && *p != ']'; p++) {
          if (p[1] == '-' && p[2] && p[2] != ']') {
            for (int k = p[0]; k <= p[2]; k++) set[k] = (unsigned char)!neg;
            p += 2;
          } else
            set[*p] = (unsigned char)!neg;
        }
        if (!*p) goto done;
      }
      char *d = suppress ? 0 : va_arg(ap, char *);
      int k = 0, c;
      if (width <= 0) width = 0x7fffffff;
      while (k < width && (c = get(in)) != EOF) {
        if (!set[c]) {
          unget(in, c);
          break;
        }
        if (d) d[k] = (char)c;
        k++;
      }
      if (!k) goto done;
      if (d) {
        d[k] = 0;
        assigned++;
      }
      break;
    }
    default:
      goto done;
    }
  }
done:
  va_end(ap);
  return !assigned && in->eof && !any ? EOF : assigned;
}

int vsscanf(const char *restrict s, const char *restrict fmt, va_list ap) {
  src in = {(const unsigned char *)s, 0, 0, 0};
  return vscan(&in, fmt, ap);
}
int vfscanf(FILE *restrict f, const char *restrict fmt, va_list ap) {
  src in = {0, f, 0, 0};
  return vscan(&in, fmt, ap);
}
int vscanf(const char *restrict fmt, va_list ap) { return vfscanf(stdin, fmt, ap); }

int sscanf(const char *restrict s, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vsscanf(s, fmt, ap);
  va_end(ap);
  return r;
}
int fscanf(FILE *restrict f, const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vfscanf(f, fmt, ap);
  va_end(ap);
  return r;
}
int scanf(const char *restrict fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int r = vfscanf(stdin, fmt, ap);
  va_end(ap);
  return r;
}
