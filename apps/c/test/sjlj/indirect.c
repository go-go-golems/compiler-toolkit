/* longjmp through indirect calls: a table of handlers (only some of which longjmp; the others have the same
   signature, so every call through the table tests the flag), a callback passed down several levels, and qsort's
   comparator, which longjmps out of the C library's qsort (the library is part of the whole-program analysis). */
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>

static jmp_buf b;
static volatile int handled;

static int quiet(int x) { return x * 2; }
static int loud(int x) {
  if (x > 3) longjmp(b, x);
  return x + 100;
}
static int (*const table[])(int) = { quiet, loud, quiet };

static int apply(int (*f)(int), int x) { return f(x) + 1; }
static int twice(int (*f)(int), int x) { return apply(f, apply(f, x)); }

static int limit, compared;
static int cmp(const void *pa, const void *pb) {
  int a = *(const int *)pa, b2 = *(const int *)pb;
  if (++compared == limit) longjmp(b, 77);
  return (a > b2) - (a < b2);
}

int main(void) {
  for (volatile int i = 0; i < 6; i++) {
    int r = setjmp(b);
    if (r == 0) {
      int s = 0;
      for (int k = 0; k < 3; k++) s += table[k](i);
      printf("i=%d sum %d\n", (int)i, s);
    } else
      printf("i=%d landed with %d\n", (int)i, r);
  }
  int r = setjmp(b);
  if (r == 0) printf("twice: %d\n", twice(loud, 1));
  else printf("twice landed with %d\n", r);
  r = setjmp(b);
  if (r == 0) twice(loud, 3);
  else printf("twice(loud, 3) landed with %d\n", r);

  int v[64];
  for (int k = 0; k < 64; k++) v[k] = (k * 37) % 64;
  limit = 0;
  qsort(v, 64, sizeof v[0], cmp);
  printf("sorted: %d %d %d ... %d\n", v[0], v[1], v[2], v[63]);
  compared = 0;
  limit = 10;
  if ((r = setjmp(b)) == 0) {
    qsort(v, 64, sizeof v[0], cmp);
    printf("not reached\n");
  } else
    printf("qsort's comparator longjmped with %d after %d comparisons\n", r, compared);
  return 0;
}
