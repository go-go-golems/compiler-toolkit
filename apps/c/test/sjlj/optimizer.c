/* an optimizer's work around calls that may unwind (written for CTK-008's tree passes, removed in CTK-015 phase 3; the
   shapes are the same for mid's optimizer and its inliner):
   - accumulator recursion `return n + sum(n - 1)` made a loop with its first iteration peeled; the function's other
     call may unwind, in the peeled copy and in the loop, and the copy's pad must be the copy's own;
   - a load must not be reused across a call (the callee writes the memory, then longjmps), nor an expression
     computed before the setjmp at the landing site;
   - loop-invariant code motion and strength reduction on a loop that a longjmp leaves from the middle;
   - a small leaf inlined into a function with setjmp, at the landing site too;
   - functions of every result type (i32, i64, f64, a struct by sret, void) and with a frame unwind. */
#include <setjmp.h>
#include <stdio.h>

static jmp_buf b;
static volatile int fire;
static int arr[64];

static void check(int n) {
  if (n == fire) longjmp(b, 100 + n);
}

/* frameless, one i32 result, `return X + self(args)`: tre.ts makes it a loop (and peels the first iteration) */
static int sum(int n) {
  if (n <= 0) {
    check(n);
    return 0;
  }
  return n + sum(n - 1);
}
/* the same with the call that may unwind in the added term */
static int sum2(int n) {
  if (n <= 0) return 0;
  return n * 2 + (check(n), 0) + sum2(n - 1);
}

static int bump(int i) {
  arr[i] += 7;
  check(i);
  return 1;
}
static int loads(int i) {
  int x = arr[i];
  bump(i);
  int y = arr[i]; /* reloaded: bump wrote it */
  return y - x;
}

static long long wide(int n) {
  check(n);
  return (long long)n << 33;
}
static double real(int n) {
  check(n);
  return n * 0.5;
}
struct big {
  int a[5];
};
static struct big mk(int n) {
  struct big r = { { n, n + 1, n + 2, n + 3, n + 4 } };
  check(n);
  return r;
}
static int framed(int n) {
  int local[40];
  for (int k = 0; k < 40; k++) local[k] = k * n;
  check(n);
  return local[n % 40];
}

/* loops: an invariant (k * 768 + base) and an induction address (arr + i * 4) around a call that may unwind */
static int loop(int k, int base, int stop) {
  int s = 0;
  for (int i = 0; i < 64; i++) {
    s += arr[i] + k * 768 + base;
    if (i == stop) check(i);
  }
  return s;
}

static inline int mix(int a, int c) { return (a ^ c) * 3; }

int main(void) {
  volatile int round = 0;
  int base = 5;
  int cached = base * 37 + 1; /* computed before the setjmp, read again after it */
  for (int i = 0; i < 64; i++) arr[i] = i;
  fire = -999;
  printf("sum %d sum2 %d\n", sum(10), sum2(10));
  int r = setjmp(b);
  round++;
  printf("round %d: r = %d, cached %d, again %d, mix %d\n", (int)round, r, cached, base * 37 + 1, mix(r, cached));
  switch ((int)round) {
  case 1:
    fire = 0; /* sum's base case: the first iteration (peeled) when sum(0) */
    sum(0);
    break;
  case 2:
    sum(12); /* the base case inside the loop */
    break;
  case 3:
    fire = 4;
    sum2(9);
    break;
  case 4:
    fire = 9;
    printf("loads %d\n", loads(3));
    loads(9);
    break;
  case 5:
    printf("arr[9] %d (written before the longjmp)\n", arr[9]);
    fire = 21;
    printf("wide %lld real %g framed %d\n", wide(3), real(4), framed(5));
    wide(21);
    break;
  case 6:
    real(21);
    break;
  case 7: {
    struct big x = mk(3);
    printf("mk %d %d\n", x.a[0], x.a[4]);
    x = mk(21);
    break;
  }
  case 8:
    framed(21);
    break;
  case 9:
    fire = 30;
    printf("loop %d\n", loop(2, base, 99));
    loop(2, base, 30);
    break;
  default:
    printf("done\n");
    return 0;
  }
  printf("not reached\n");
  return 1;
}
