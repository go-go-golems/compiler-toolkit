/* regressions: wrong code that the corpora found in ctk-c, each checked against gcc's behaviour */
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

/* va_arg of structs whose size is not a multiple of 4 (c-testsuite 00204) */
struct s1 { char x[1]; };
struct s3 { char x[3]; };
struct s9 { char x[9]; };
struct s10 { char x[10]; };
static void va_structs(int n, ...) {
  va_list ap;
  va_start(ap, n);
  for (int i = 0; i < n; i++) {
    int kind = va_arg(ap, int);
    if (kind == 1) printf("[%.1s]", va_arg(ap, struct s1).x);
    else if (kind == 3) printf("[%.3s]", va_arg(ap, struct s3).x);
    else if (kind == 9) printf("[%.9s]", va_arg(ap, struct s9).x);
    else printf("[%.10s]", va_arg(ap, struct s10).x);
  }
  va_end(ap);
  printf("\n");
}

/* a bit-field of an enum type without negative values is unsigned (c-testsuite 00218) */
enum code { SMALL = 1, BIG = 200 };
struct node { enum code c : 8; unsigned flag : 1; };

/* reaching the end of a non-void function is fine when the caller ignores the value (c-testsuite 00218) */
/* designators that choose an aggregate whose initializer then elides its braces (gcc torture pr33631 hung ctk-c) */
typedef union { int l; char c[4]; } U;
struct S2 { int a, b; };
struct T2 { int c; U m; struct S2 s; };
static void designated_elision(void) {
  struct { int c; U m; } r = { .m = 7 };
  struct S2 arr[3] = { [1] = 5, 6, [2].b = 9 };
  struct T2 t = { .s = 1, 2, .m = 3 };
  struct S2 arr2[4] = { [0 ... 1] = 4, [3] = { 8 } };
  printf("%d %d | %d %d %d %d %d %d | %d %d %d %d |", r.c, r.m.l, arr[0].a, arr[0].b, arr[1].a, arr[1].b, arr[2].a, arr[2].b, t.c, t.m.l, t.s.a, t.s.b);
  for (int i = 0; i < 4; i++) printf(" %d %d", arr2[i].a, arr2[i].b);
  printf("\n");
}

static int no_return(int x) {
  if (x) return 1;
}

int main(void) {
  struct s1 a = {"A"};
  struct s3 b = {"BCD"};
  struct s9 c = {"EFGHIJKLM"};
  struct s10 d = {"NOPQRSTUVW"};
  va_structs(6, 9, c, 9, c, 1, a, 3, b, 10, d, 9, c);
  va_structs(4, 3, b, 3, b, 1, a, 10, d);
  struct node nd;
  nd.c = BIG;
  nd.flag = 1;
  printf("%d %d %d\n", nd.c == BIG, (int)nd.c, nd.c > 0);
  enum code e = BIG;
  printf("%d\n", e - 201 > 0); /* unsigned arithmetic, as GCC's unsigned underlying type */
  no_return(0);
  printf("survived\n");
  designated_elision();
#define abort "111"
#pragma push_macro("abort")
#undef abort
#define abort "222"
  printf("%s ", abort);
#pragma pop_macro("abort")
  printf("%s\n", abort);
  return 0;
}
