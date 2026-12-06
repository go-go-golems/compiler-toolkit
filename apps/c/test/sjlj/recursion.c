/* longjmp from deep recursion through frames that have large local arrays and alloca blocks; after the landing the
   shadow stack pointer must be where it was at the setjmp: the same depth of calls finds its locals at the same
   addresses again, and a thousand rounds do not exhaust the stack. */
#include <alloca.h>
#include <setjmp.h>
#include <stdio.h>
#include <string.h>

static jmp_buf b;
static char *probes[4];
static int nprobe;

/* where a callee's frame is: the address of a local array (the same at the same depth if the stack is back) */
static __attribute__((noinline)) void probe(void) {
  volatile char x[32];
  x[0] = 1;
  if (nprobe < 4) probes[nprobe] = (char *)x;
  nprobe++;
}

static int deep(int n, int mode) {
  char big[256];
  memset(big, n & 0xff, sizeof big);
  if (mode && n % 7 == 0) {
    char *p = alloca(100 + n);
    memset(p, 1, 100 + n);
  }
  if (n == 0) longjmp(b, 1000 + big[3]);
  return deep(n - 1, mode) + big[n % 256];
}

int main(void) {
  volatile int rounds = 0, sum = 0;
  probe();
  int r = setjmp(b);
  if (rounds < 1000) {
    if (r) sum += r;
    rounds++;
    char *a = alloca(200); /* after the setjmp: given back by each landing */
    a[0] = 0;
    deep(rounds % 3 == 0 ? 60 : 5, rounds & 1);
    printf("not reached\n");
  }
  probe();
  printf("rounds %d, sum %d\n", rounds, sum);
  printf("stack back: %s\n", probes[0] == probes[1] ? "yes" : "no");
  /* one longjmp from 150 frames (ctk-c's shadow stack is 64 KiB) */
  if (setjmp(b) == 0) deep(150, 0);
  probe();
  printf("after the deep one: %s\n", probes[0] == probes[2] ? "yes" : "no");
  return 0;
}
