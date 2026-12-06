/* sscanf against glibc: integers in every base and length, floats, strings, scan sets, %c, %n, suppression,
   widths, literal matching, early failure and EOF; scanf from stdin (scanf.stdin) */
#include <stdio.h>
#include <string.h>

/* the call first, then the printf (the order in which a call's arguments are evaluated is unspecified) */
#define T(call, fmt, ...)                                                                                              \
  do {                                                                                                                 \
    int r_ = (call);                                                                                                   \
    printf("%d: " fmt "\n", r_, __VA_ARGS__);                                                                          \
  } while (0)

int main(void) {
  int a = -1, b = -1, c = -1, n = -1;
  unsigned u = 0;
  long l = 0;
  long long ll = 0;
  short h = 0;
  signed char hh = 0;
  double d = 0;
  float f = 0;
  char s1[32] = "", s2[32] = "", ch[4] = "";
  T(sscanf("12 -34 +56", "%d %d %d", &a, &b, &c), "%d %d %d", a, b, c);
  T(sscanf("0x1f 017 99", "%i %i %i", &a, &b, &c), "%d %d %d", a, b, c);
  T(sscanf("ff 777 4000000000", "%x %o %u", &a, &b, &u), "%x %o %u", a, b, u);
  T(sscanf("-2000000000 9000000000 70000 300", "%ld %lld %hd %hhd", &l, &ll, &h, &hh), "%ld %lld %hd %hhd", l, ll, h, hh);
  T(sscanf("3.25e2 -0x1.8p1", "%lf %f", &d, &f), "%g %g", d, f);
  T(sscanf("  .5xyz", "%lf", &d), "%g", d);
  T(sscanf("inf", "%lf", &d), "%g", d);
  T(sscanf("  hello   world  ", "%s %s", s1, s2), "[%s] [%s]", s1, s2);
  T(sscanf("abc123def", "%[a-z]%[0-9]", s1, s2), "[%s] [%s]", s1, s2);
  T(sscanf("key=value;rest", "%*[^=]=%[^;]", s1), "[%s]", s1);
  T(sscanf("]bracket", "%[]a-z]", s1), "[%s]", s1);
  T(sscanf("x yz", "%c%c%c", &ch[0], &ch[1], &ch[2]), "[%c%c%c]", ch[0], ch[1], ch[2]);
  T(sscanf("abcdef", "%3c", s1), "[%.3s]", s1);
  T(sscanf("10,20 tail", "%d,%d%n", &a, &b, &n), "%d %d n=%d", a, b, n);
  T(sscanf("12345", "%3d", &a), "%d", a);
  T(sscanf("abcdefgh", "%4s", s1), "[%s]", s1);
  T(sscanf("abc", "%d", &a), "%s", "");
  T(sscanf("", "%d", &a), "%s", "");
  T(sscanf("   ", "%d", &a), "%s", "");
  T(sscanf("7 x", "%d %d", &a, &b), "%d", a);
  T(sscanf("1-2", "%d-%d", &a, &b), "%d %d", a, b);
  T(sscanf("100%", "%d%%", &a), "%d", a);
  T(sscanf("-0", "%u", &u), "%d", u);
  void *p = 0;
  T(sscanf("0x10", "%p", &p), "%d", p == (void *)16);
  int sum = 0, v;
  while (scanf("%d", &v) == 1) sum += v;
  printf("stdin sum %d\n", sum);
  char word[16];
  T(scanf("%15s", word), "[%s]", word);
  T(scanf("%d", &v), "%s", "");
  return 0;
}
