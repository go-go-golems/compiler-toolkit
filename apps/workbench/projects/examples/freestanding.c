/* freestanding.c — no C library (-nostdlib): exported functions and nothing else, the smallest IR to read. Run calls
 * each export the run configuration names. A function is exported by name with export_name; the others are kept only
 * where an export reaches them. */
#define EXPORT(name) __attribute__((export_name(name)))

EXPORT("add") int add(int a, int b) { return a + b; }

EXPORT("clamp") int clamp(int x, int lo, int hi) { return x < lo ? lo : x > hi ? hi : x; }

EXPORT("popcount") int popcount(unsigned x) {
  int n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
}

EXPORT("sum_to") int sum_to(int n) {
  int s = 0;
  for (int i = 1; i <= n; i++) s += i;
  return s;
}
