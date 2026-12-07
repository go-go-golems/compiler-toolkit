// inlined-frame.c — -fgc-roots on a function whose only frame is an inlined callee's (CTK-024). f has no frame of its
// own; helper's (its array) is inlined into f's entry block after the first call to gc_alloc and left before the last.
// The pass once put its slot area into that frame: stores before the frame existed (verifySSA: "uses %N, which does
// not dominate it") and after it was left. With argv[0] "x" it prints 122.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
volatile int collections;
__attribute__((noinline)) void gc_collect(void) { collections++; }
__attribute__((noinline)) char *gc_alloc(int n) { gc_collect(); return malloc(n); }
static int helper(int fd, char *buf) { int tmp[4]; memset(tmp, 0, sizeof tmp); tmp[fd & 3] = buf[0]; return tmp[1]; }
__attribute__((noinline)) int f(char *q, int fd) { char *p = gc_alloc(16); p[0] = fd; int r = helper(fd, p); if (r == 7) gc_alloc(1); gc_alloc(4); return r + p[0] + q[0]; }
int main(int argc, char **argv) { printf("%d\n", f(argv[0], argc)); return 0; }
