/* The toy (toy.c) run as a program: sum(n) for a few n, then a loop of sum(60000) for a timing. Built with and
 * without -fno-specialize, the outputs must be the same. */
#include <stdio.h>
#include <stdlib.h>
#include "toy.c"
int main(int argc, char **argv) {
  int reps = argc > 1 ? atoi(argv[1]) : 0;
  for (int n = -1; n < 6; n++) printf("sum(%d) = %d\n", n, sum(n));
  printf("sum(1000) = %d\n", sum(1000));
  printf("sum(65535) = %d\n", sum(65535));
  printf("negsum(1000) = %d\n", negsum(1000));
  unsigned acc = 0;
  for (int r = 0; r < reps; r++) acc += (unsigned)sum(60000 + (r & 1));
  printf("reps %d acc %u\n", reps, acc);
  return 0;
}
