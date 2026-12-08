/* re-entering one setjmp site many times: a loop made of longjmps, 100000 rounds, each through two frames, with the
   count and a running checksum kept in volatile locals and in memory. */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;
static unsigned mem;

static void step(int v) { longjmp(b, v); }
static void relay(int v) {
  mem = mem * 31 + (unsigned)v;
  step(v);
}

int main(void) {
  volatile int n = 0;
  volatile unsigned sum = 0;
  int r = setjmp(b);
  sum += (unsigned)r;
  if (n < 100000) {
    n++;
    relay(n % 13 + 1);
  }
  printf("rounds %d, sum %u, mem %u\n", (int)n, (unsigned)sum, mem);
  return 0;
}
