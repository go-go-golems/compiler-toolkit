/* neg-index.c — a global array indexed by a negative variable plus a constant: `buf[i + 1]` with i = -1. The peephole
 * that folds `x + c` into a load's or store's offset moved the constant (here buf + 1) into the offset and left x = i
 * = -1, and wasm computes x + offset without wrapping: "out of bounds memory access". SQLite's powerOfTen reads
 * `aScale[g + 13]` with g < 0, which the reassoc rules turn into `(g << 3) + (aScale + 104)` (CTK-011 rung 5). */
#include "io.h"

static const unsigned long long tab[26] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26};
static char buf[10] = "abcdefghi";
static int words[8] = {10, 11, 12, 13, 14, 15, 16, 17};
static struct { short a; int b; } recs[4] = {{1, 100}, {2, 200}, {3, 300}, {4, 400}};

__attribute__((noinline)) unsigned long long tab13(int g) { return tab[g + 13]; }
__attribute__((noinline)) int buf1(int i) { return buf[i + 1]; }
__attribute__((noinline)) int word3(int i) { return words[i + 3]; }
__attribute__((noinline)) void setword2(int i, int v) { words[i + 2] = v; }
__attribute__((noinline)) int recb(int i) { return recs[i + 2].b + recs[i + 3].a; }
__attribute__((noinline)) void setrec(int i, int v) { recs[i + 1].b = v; recs[2 - i].a = (short)v; }

int main(void) {
  volatile int m13 = -13, m1 = -1, m3 = -3, m2 = -2, z = 0;
  print_u64(tab13(m13)); NL();
  print_u64(tab13(z)); NL();
  print_int(buf1(m1)); NL();
  print_int(word3(m3)); NL();
  setword2(m2, 99);
  print_int(words[0]); NL();
  print_int(recb(m2)); NL();
  setrec(m1, 7);
  print_int(recs[0].b); NL();
  print_int(recs[3].a); NL();
  return 0;
}
