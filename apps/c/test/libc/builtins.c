/* builtins.c — GCC builtins ctk-c supports (bit operations, type-generic float tests, overflow arithmetic, alloca,
   __builtin_choose_expr, library builtins) against what gcc makes of them */
#include <stdio.h>
#include <alloca.h>
#include <limits.h>
#include <stdint.h>
#if defined(__clang__)
/* clang has no _p forms (ticket script 14 compiles this file with clang too) */
#define __builtin_add_overflow_p(a, b, c) ({ __typeof__(c) t_; __builtin_add_overflow(a, b, &t_); })
#define __builtin_mul_overflow_p(a, b, c) ({ __typeof__(c) t_; __builtin_mul_overflow(a, b, &t_); })
#endif
static int depth(int n) {
  char *p = __builtin_alloca(n + 1);
  for (int i = 0; i < n; i++) p[i] = 'a' + i % 26;
  p[n] = 0;
  return n ? (int)__builtin_strlen(p) + depth(n - 1) : 0;
}
int main(void) {
  printf("ffs %d %d %d %d %d\n", __builtin_ffs(0), __builtin_ffs(1), __builtin_ffs(0x80000000), __builtin_ffsll(0), __builtin_ffsll(1ll << 40));
  printf("parity %d %d %d\n", __builtin_parity(7), __builtin_parity(3), __builtin_parityll(1ll << 60 | 1));
  printf("clrsb %d %d %d %d %d\n", __builtin_clrsb(0), __builtin_clrsb(-1), __builtin_clrsb(1), __builtin_clrsb(INT_MIN), __builtin_clrsbll(-2));
  float nf = -0.0f;
  printf("signbit %d %d %d %d\n", !!__builtin_signbit(-0.0), !!__builtin_signbit(1.0), !!__builtin_signbit(nf), !!__builtin_signbit(-__builtin_nan("")));
  printf("isinf %d %d %d isnan %d %d\n", __builtin_isinf(1.0 / 0.0), __builtin_isinf(-1.0 / 0.0) != 0, __builtin_isinf(1e308), __builtin_isnan(0.0 / 0.0), __builtin_isnan(1.0f));
  int r;
  long long rl;
  unsigned u;
  unsigned char uc;
  int o1 = __builtin_add_overflow(INT_MAX, 1, &r);
  printf("add %d %d\n", o1, r);
  int o2 = __builtin_sub_overflow(0u, 1, &u);
  printf("sub %d %u\n", o2, u);
  int o3 = __builtin_mul_overflow(INT64_MAX, 2, &rl);
  printf("mul %d %lld\n", o3, rl);
  int o4 = __builtin_mul_overflow(-1, -1, &uc);
  printf("mul %d %d\n", o4, uc);
  int o5 = __builtin_mul_overflow(INT64_MIN, -1, &rl);
  printf("mul %d %lld\n", o5, rl);
  int o6 = __builtin_add_overflow(-5, 3u, &r);
  printf("add %d %d\n", o6, r);
  int o7 = __builtin_mul_overflow(0x100000000ll, 0x100000000ll, &rl);
  printf("mul %d %lld\n", o7, rl);
  int o8 = __builtin_mul_overflow(-3, 1ll << 62, &rl);
  printf("mul %d %lld\n", o8, rl);
  int o9 = __builtin_mul_overflow(INT64_MIN, 1, &rl);
  printf("mul %d %lld\n", o9, rl);
  int o10 = __builtin_sub_overflow(-128, 1, (signed char *)&uc);
  printf("sub %d %d\n", o10, (signed char)uc);
  printf("p %d %d\n", __builtin_add_overflow_p(INT_MAX, 1, (int)0), __builtin_mul_overflow_p(1000, 1000, (short)0));
  printf("alloca %d\n", depth(100));
  printf("choose %d\n", __builtin_choose_expr(sizeof(int) == 4, 11, 22));
  char buf[32];
  __builtin_sprintf(buf, "%d-%s", 42, "x");
  __builtin_printf("lib %s %d %d\n", buf, __builtin_memcmp("ab", "ac", 2) < 0, __builtin_abs(-7));
  __builtin_prefetch(buf, 0, 3);
  if (__builtin_strcmp(buf, "42-x")) __builtin_abort();
  return 0;
}
