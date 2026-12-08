/* main.c — counts the words of data/words.txt (or sums the numbers on stdin with "sum"), writes out.txt */
#include <stdlib.h>
#include <string.h>
#include "tiny_config.h"
#include "util.h"

int main(int argc, char **argv) {
  if (argc > 1 && !strcmp(argv[1], "sum")) {
    long s = 0, v;
    while (scanf("%ld", &v) == 1) s += v;
    printf("%s: sum %ld of %d arguments\n", TINY_GREETING, s, argc - 2);
    return 0;
  }
  FILE *f = fopen("data/words.txt", "r");
  if (!f) {
    perror("data/words.txt");
    return 1;
  }
  unsigned sum;
  int n = count_words(f, &sum);
  fclose(f);
  FILE *o = fopen("out.txt", "w");
  fprintf(o, "%d words, checksum %08x\n", n, sum);
  fclose(o);
  printf("%s: words: %d, checksum %08x\n", TINY_GREETING, n, sum);
  return 0;
}
