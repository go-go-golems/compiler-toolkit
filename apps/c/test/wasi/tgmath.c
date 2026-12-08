/* tgmath.c — <tgmath.h> (musl's, through ctk-c's overlay): a type-generic call has C11's type (libc-test's
   functional/tgmath.c checks the same with clang). */
#include <stdio.h>
#include <tgmath.h>
int main(void) {
  printf("%d %d %d %d\n", (int)sizeof sqrt(2.0f), (int)sizeof sqrt(2.0), (int)sizeof sqrt(2), (int)sizeof pow(2.0, 0.5 + 0 * I));
  printf("%a %a %.3f\n", sqrt(2.0f), sqrt(2.0), creal(sqrt(-4.0 + 0 * I)) + cimag(sqrt(-4.0 + 0 * I)));
  printf("%ld %g\n", lrint(2.5), fabs(-1.5f));
  return 0;
}
