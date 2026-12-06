#include <ctype.h>
#include "util.h"

int count_words(FILE *f, unsigned *checksum) {
  int c, in = 0, n = 0;
  *checksum = 0;
  while ((c = fgetc(f)) != EOF) {
    *checksum = *checksum * 31 + (unsigned)c;
    if (isspace(c)) in = 0;
    else if (!in) {
      in = 1;
      n++;
    }
  }
  return n;
}
