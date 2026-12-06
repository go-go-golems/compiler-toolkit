/* A small printf written in C on putchar: varargs, char arithmetic, unsigned 64-bit division, padding. */
#include "io.h"
#include <stdarg.h>
#include <stdint.h>
#include <stddef.h>

static int out_count;
static void out(char c) { putchar(c); out_count++; }

static void out_num(uint64_t v, unsigned base, int neg, int width, char pad, int upper) {
  char buf[24];
  int n = 0;
  const char *digits = upper ? "0123456789ABCDEF" : "0123456789abcdef";
  do { buf[n++] = digits[v % base]; v /= base; } while (v);
  if (neg) buf[n++] = '-';
  while (n < width) buf[n++] = pad;
  while (n) out(buf[--n]);
}

static int my_printf(const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  int start = out_count;
  for (const char *p = fmt; *p; p++) {
    if (*p != '%') { out(*p); continue; }
    p++;
    char pad = ' ';
    int width = 0, lng = 0;
    if (*p == '0') { pad = '0'; p++; }
    while (*p >= '0' && *p <= '9') width = width * 10 + (*p++ - '0');
    while (*p == 'l') { lng++; p++; }
    switch (*p) {
    case 'd': {
      int64_t v = lng >= 2 ? va_arg(ap, long long) : lng ? va_arg(ap, long) : va_arg(ap, int);
      out_num(v < 0 ? -(uint64_t)v : (uint64_t)v, 10, v < 0, width, pad, 0);
      break;
    }
    case 'u': case 'x': case 'X': {
      uint64_t v = lng >= 2 ? va_arg(ap, unsigned long long) : lng ? va_arg(ap, unsigned long) : va_arg(ap, unsigned);
      out_num(v, *p == 'u' ? 10 : 16, 0, width, pad, *p == 'X');
      break;
    }
    case 'c': out((char)va_arg(ap, int)); break;
    case 's': {
      const char *s = va_arg(ap, const char *);
      if (!s) s = "(null)";
      size_t len = 0;
      while (s[len]) len++;
      for (; (int)len < width; width--) out(pad);
      while (*s) out(*s++);
      break;
    }
    case '%': out('%'); break;
    default: out('?'); break;
    }
  }
  va_end(ap);
  return out_count - start;
}

struct point { int x, y; };
static const char *names[] = { "zero", "one", "two", 0 };

int main(void) {
  int n = my_printf("hello %s, %d + %d = %d\n", "world", 2, 3, 2 + 3);
  my_printf("[%5d] [%05d] [%x] [%X] [%08x]\n", 42, -42, 255u, 0xbeefu, 0xcafeu);
  my_printf("%lld %llu %lx\n", -1234567890123LL, 18446744073709551615ULL, 0xdeadbeefUL);
  my_printf("%c%c%c %% %s|%6s|\n", 'a', 'b', 'c', names[3], names[1]);
  struct point pts[] = { { 1, 2 }, { -3, 4 } };
  for (size_t i = 0; i < sizeof pts / sizeof pts[0]; i++) my_printf("pt %u: (%d, %d)\n", (unsigned)i, pts[i].x, pts[i].y);
  for (int i = 0; names[i]; i++) my_printf("%d:%s ", i, names[i]);
  my_printf("\n");
  return n;
}
