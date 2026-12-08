/* sort.c — the C library at work: qsort with a comparison through a function pointer, malloc, strings. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int by_length(const void *a, const void *b) {
  const char *x = *(const char *const *)a, *y = *(const char *const *)b;
  size_t m = strlen(x), n = strlen(y);
  return m < n ? -1 : m > n ? 1 : strcmp(x, y);
}

int main(void) {
  const char *words[] = {"structurizer", "ssa", "mid", "legalize", "gvn", "licm", "wasm", "inline", "rv32", "x86-64"};
  size_t n = sizeof words / sizeof *words;
  const char **copy = malloc(n * sizeof *copy);
  memcpy(copy, words, n * sizeof *copy);
  qsort(copy, n, sizeof *copy, by_length);
  for (size_t i = 0; i < n; i++) printf("%2zu %s\n", strlen(copy[i]), copy[i]);
  free(copy);
  return 0;
}
