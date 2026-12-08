/* fib.c — recursion and tail recursion: tre turns gcd's tail call into a loop; fib stays recursive. */
#include <stdio.h>
#include <stdlib.h>

unsigned fib(unsigned n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }

unsigned gcd(unsigned a, unsigned b) { return b == 0 ? a : gcd(b, a % b); }

int main(int argc, char **argv) {
  unsigned n = argc > 1 ? (unsigned)atoi(argv[1]) : 24;
  printf("fib(%u) = %u\n", n, fib(n));
  printf("gcd(1071, 462) = %u\n", gcd(1071, 462));
  return 0;
}
