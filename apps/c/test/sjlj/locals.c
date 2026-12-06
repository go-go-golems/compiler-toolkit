/* what survives a longjmp, as C11 7.13.2.1p3 defines it: volatile locals (scalars, arrays, structs, and one whose
   address a callee writes through) modified between the setjmp and the longjmp have their latest values; locals not
   modified keep theirs; static locals and globals hold what was last stored. Non-volatile automatic objects modified
   in between are indeterminate in C (gcc -O1 gives their old values) and are not printed here: nonvolatile.c shows
   what ctk-c gives them. */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;
static int g;
struct pt { int x, y; };

static void touch(volatile int *p, volatile struct pt *q, int *st) {
  *p += 5;
  q->y = 99;
  *st = 12;
  g = 3;
  longjmp(b, 1);
}

int main(void) {
  volatile int v = 1;
  volatile double d = 1.5;
  volatile long long w = 10;
  int kept = 42;
  volatile int arr[4] = { 1, 2, 3, 4 };
  volatile struct pt s = { 7, 8 };
  volatile int addr = 100;
  static int st = 1;
  g = 1;
  if (setjmp(b) == 0) {
    v = 2;
    d = 2.5;
    w = 1LL << 40;
    arr[2] = 30;
    s.x = 70;
    st = 11;
    touch(&addr, &s, &st);
  }
  printf("v %d d %g w %lld kept %d\n", (int)v, (double)d, (long long)w, kept);
  printf("arr %d %d %d %d s %d %d addr %d st %d g %d\n", arr[0], arr[1], arr[2], arr[3], s.x, s.y, (int)addr, st, g);
  return 0;
}
