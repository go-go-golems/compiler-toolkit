/* ctk-only: expectations hand-checked, not from clang (scripts/21-sjlj-expected.ts leaves this file's alone).
   Non-volatile locals modified between setjmp and longjmp are indeterminate in C (7.13.2.1p3); ctk-c's longjmp
   returns through the frames instead of restoring registers, so every local, in a wasm local or in the frame, has its
   latest value at the landing site, at -O0 and -O1 and in the basic-block scheme. gcc -O1 and clang -O1 (x86-64,
   glibc) print "i 1 d 1.5 arr 3 s 7 8 addr 100" for the first line, and loop forever in the second part (n is 0 again
   at each landing). */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;
struct pt { int x, y; };

static void touch(int *p, struct pt *q) {
  *p += 5;
  q->y = 99;
  longjmp(b, 1);
}

int main(void) {
  int i = 1;
  double d = 1.5;
  int arr[4] = { 1, 2, 3, 4 };
  struct pt s = { 7, 8 };
  int addr = 100;
  int r = setjmp(b);
  if (r == 0) {
    i = 2;
    d = 2.5;
    arr[2] = 30;
    s.x = 70;
    touch(&addr, &s);
  }
  printf("i %d d %g arr %d s %d %d addr %d\n", i, d, arr[2], s.x, s.y, addr);
  /* a loop around the landing site: the counter is a plain local */
  int n = 0;
  if (setjmp(b) < 5) {
    n++;
    longjmp(b, n);
  }
  printf("n %d\n", n);
  return 0;
}
