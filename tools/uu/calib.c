// tools/uu/calib.c — the effective clock of the CPU it runs on, in MHz: a chain of 4 dependent adds per iteration (one
// cycle each on x86-64), timed over about a quarter of a second. timed.sh runs it on the timed CPU before and after each
// run, and tools/bench before each round: acpi-cpufreq reports only P-states, not the boost clock the core ran at.
#include <stdio.h>
#include <time.h>
int main(void) {
  const long n = 250000000;
  unsigned long x = 0;
  struct timespec a, b;
  clock_gettime(CLOCK_MONOTONIC, &a);
  for (long i = 0; i < n; i++) __asm__ volatile("add $1, %0\n\tadd $1, %0\n\tadd $1, %0\n\tadd $1, %0" : "+r"(x));
  clock_gettime(CLOCK_MONOTONIC, &b);
  double s = (double)(b.tv_sec - a.tv_sec) + (double)(b.tv_nsec - a.tv_nsec) / 1e9;
  printf("%.0f\n", 4.0 * (double)n / s / 1e6);
  return x == 0;
}
