/* util.h — the tiny project of the harness's test: a word counter in two files */
#ifndef TINY_UTIL_H
#define TINY_UTIL_H
#include <stdio.h>
int count_words(FILE *f, unsigned *checksum);
#endif
