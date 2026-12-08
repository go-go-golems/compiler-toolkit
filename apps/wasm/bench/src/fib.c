/* fib: recursive calls. The doubly recursive Fibonacci function, called with an argument the compiler cannot predict
 * (it depends on the running checksum), so no call can be hoisted or folded. Measures the cost of a call and a return:
 * prologue, epilogue, argument passing, and any per-call checks a runtime adds. */
#include "bench.h"

static uint32_t fib(uint32_t k) { return k < 2 ? k : fib(k - 1) + fib(k - 2); }

/* n: the number of calls of fib(27) or fib(28). */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t i = 0; i < n; i++) h = mix32(h, fib(27 + (h & 1)));
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  uint32_t f = 0;
  EXPECT(f, fib(20) == 6765);
  EXPECT(f, fib(28) == 317811);
  return f;
}
#endif
