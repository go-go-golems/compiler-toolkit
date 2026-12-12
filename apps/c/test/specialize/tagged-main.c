/* The tagged toy (tagged.c) run as a program: sum(n) for a few n, past the int range into floats, then a loop of
 * sum(60000) for a timing. Built with and without -fno-specialize, the outputs must be the same. */
#include <stdio.h>
#include <stdlib.h>
#include "tagged.c"
static void show(int n) {
  int v = sum(n);
  if (ret_tag == INT) printf("sum(%d) = %d\n", n, v);
  else printf("sum(%d) = %.1f (float)\n", n, (double)as_float(ret_tag, v));
}
int main(int argc, char **argv) {
  int reps = argc > 1 ? atoi(argv[1]) : 0;
  for (int n = -1; n < 6; n++) show(n);
  show(1000);
  show(65535);
  show(65537);
  show(100000);
  unsigned acc = 0;
  for (int r = 0; r < reps; r++) acc += (unsigned)sum(60000 + (r & 1));
  printf("reps %d acc %u\n", reps, acc);
  return 0;
}
